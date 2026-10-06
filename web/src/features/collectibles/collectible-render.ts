import * as THREE from "three";
import { C, COLLECTIBLE_STRIDE, P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { ownerAt } from "../../core/engine/owner-grid";
import { getCamera } from "../../core/scene/camera";
import { uploadPrefix } from "../../core/scene/upload";
import { viewport } from "../../core/scene/viewport";
import { landFlight, pendingCollects } from "./collect-events";
import { arriveAtCounter, counterIcon } from "./counter-flight";
import { coinModel, skullModel } from "./models";

/**
 * Collectibles in 3D: every skull and coin on the field, and each one flying
 * into the player who took it. One instanced draw call per kind, plus one
 * for all their shadows.
 *
 * Presentation only. The engine places each item and never moves it
 * (`collectible.rs`). Here it arrives: a skull is thrown up out of the dying
 * player and a coin falls from above, both land with a small bounce and then
 * spin in place. Near the end of its life an item shrinks away. One the
 * camera-followed player takes flies, still in 3D, across the screen into
 * its HUD counter, which pops as it lands (`counter-flight.ts`); one a bot
 * takes flies into the bot.
 */

/** `C.kind` values; match `collectible::Kind`. */
const SKULL = 0;
const COIN = 1;

/** Downward acceleration of an arrival, units/s². */
const GRAVITY = 30;
/** Upward speed a landing keeps, as a fraction of the speed it hit at. */
const BOUNCE = 0.3;

interface KindLook {
    /** Width, world units. */
    size: number;
    /** Height of the model over its width: where its centre sits. */
    aspect: number;
    /** Most on screen at once, flying ones included. */
    capacity: number;
    /** Resting spin, radians per second. */
    spin: number;
    /** Where an arrival starts and how high it goes, world units. */
    from: number;
    peak: number;
    /** Longest random wait before it starts, seconds, so a shower of coins
     *  does not land as one sheet. */
    stagger: number;
    /** Extra full turns spun while in the air. */
    airTurns: number;
}

const LOOKS: Record<number, KindLook> = {
    // About the old 38 px skull on a phone; thrown up out of the cube.
    [SKULL]: { size: 1.3, aspect: 245 / 263, capacity: 256, spin: 1.8, from: 0.6, peak: 1.8, stagger: 0, airTurns: 1 },
    [COIN]: { size: 1.2, aspect: 1, capacity: 4096 + 512, spin: 3.2, from: 2.6, peak: 2.6, stagger: 0.3, airTurns: 0 }
};

/** One arrival, worked out per kind: a throw or fall, then one bounce. */
interface Arrival {
    v0: number;
    land: number;
    bounceV: number;
    bounceT: number;
}

function arrival(look: KindLook): Arrival {
    const v0 = Math.sqrt(Math.max(0, 2 * GRAVITY * (look.peak - look.from)));
    const land = (v0 + Math.sqrt(v0 * v0 + 2 * GRAVITY * look.from)) / GRAVITY;
    const bounceV = (GRAVITY * land - v0) * BOUNCE;
    return { v0, land, bounceV, bounceT: (2 * bounceV) / GRAVITY };
}

/** Territory is an opaque slab with its top here (`ZONE_HEIGHT` in
 *  `renderer.ts`): an item on a zone stands on top of it, not inside. */
const ZONE_TOP = 0.75;
/** Rate (1/s) at which an item settles onto a slab or down off one. */
const LIFT_RATE = 10;
/** The last seconds of an item's life, over which it shrinks away. */
const FADE_OUT = 0.6;
/** Seconds a picked-up item takes to fly into the player. */
const FLY_TIME = 0.25;
const FLY_TARGET_Y = 0.6;
/** A capture can take hundreds of coins at once. */
const MAX_FLYING = 512;
/** Seconds a pickup takes to reach its HUD counter, and between pickups
 *  set off on the same frame, so a capture's haul streams in. */
const HUD_FLY_TIME = 0.65;
const HUD_STAGGER = 0.035;
/** Past this many heading for the HUD, a pickup counts at once: a capture
 *  can take hundreds. */
const MAX_HUD_FLIGHTS = 40;
/** How far above the straight line on screen the path arcs, CSS px. */
const HUD_ARC_PX = 80;
/** How far in front of the camera a flight ends, world units: nearer than
 *  anything in the scene, so nothing can hide it on the way. */
const HUD_DEPTH = 6;
const SHADOW_OPACITY = 0.3;
/** Shadows draw after the see-through floor, which would wash over them. */
const SHADOW_RENDER_ORDER = 10;

interface Item {
    kind: number;
    x: number;
    y: number;
    base: number;
    /** Seconds since first drawn, less its stagger, and seconds left. */
    age: number;
    ttl: number;
    phase: number;
    seen: number;
}

interface Flying {
    kind: number;
    player: number;
    fromX: number;
    fromY: number;
    fromH: number;
    yaw: number;
    t: number;
}

/**
 * A pickup on its way to the HUD. Its path is laid out on screen, from where
 * the item was to the counter icon, and mapped back into the scene each
 * frame at a view depth that runs from the item's to `HUD_DEPTH`. Its scale
 * makes its on-screen width run from the item's to the icon's.
 */
interface HudFlight {
    kind: number;
    /** Where it set off: screen point (CSS px), view depth, on-screen width. */
    sx: number;
    sy: number;
    depth: number;
    width: number;
    yaw: number;
    /** Seconds under way; negative while waiting its turn. */
    t: number;
}

interface KindMesh {
    mesh: THREE.InstancedMesh;
    look: KindLook;
    arrival: Arrival;
    n: number;
}

const items = new Map<number, Item>();
const flying: Flying[] = [];
const hudFlights: HudFlight[] = [];
/** Pickups set off for the HUD on the current frame, for the stagger. */
let launchedThisFrame = 0;
let meshes: Map<number, KindMesh> | null = null;
let shadows: THREE.InstancedMesh | null = null;
let shadowCount = 0;
let lastData: Float32Array | null = null;
let stamp = 0;

const matrix = new THREE.Matrix4();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const quat = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const flat = new THREE.Quaternion();
const ray = new THREE.Vector3();
const forward = new THREE.Vector3();
/** Reused by `playerAt`. */
const target: [number, number] = [0, 0];

/** Screen pixels (CSS) per world unit at view depth 1. */
function pixelsPerUnit(cam: THREE.PerspectiveCamera): number {
    return viewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
}

/** The world point on screen at `(sx, sy)` CSS px, `depth` in front of the
 *  camera (view depth, not distance along the ray). */
function worldAtScreen(cam: THREE.PerspectiveCamera, sx: number, sy: number, depth: number, out: THREE.Vector3) {
    ray.set((sx / viewport.width) * 2 - 1, 1 - (sy / viewport.height) * 2, 0.5).unproject(cam);
    ray.sub(cam.position).normalize();
    cam.getWorldDirection(forward);
    out.copy(cam.position).addScaledVector(ray, depth / ray.dot(forward));
}

/** Send a pickup at `(x, h, y)` to its HUD counter; it counts at once when
 *  it cannot go (no camera, or too many already on the way). */
function launchToHud(km: KindMesh, kind: number, x: number, h: number, y: number, yaw: number) {
    const cam = getCamera();
    if (!cam || hudFlights.length >= MAX_HUD_FLIGHTS) {
        landFlight(kind);
        return;
    }
    pos.set(x, h, y).applyMatrix4(cam.matrixWorldInverse);
    const depth = -pos.z;
    pos.set(x, h, y).project(cam);
    hudFlights.push({
        kind,
        sx: (pos.x * 0.5 + 0.5) * viewport.width,
        sy: (0.5 - pos.y * 0.5) * viewport.height,
        depth,
        width: (km.look.size / depth) * pixelsPerUnit(cam),
        yaw,
        t: -launchedThisFrame++ * HUD_STAGGER
    });
}

/** A stable number in [0, 1) per id, so items do not move in step. */
function hash01(id: number): number {
    let h = Math.imul(id + 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 8) / 16777216;
}

function groundAt(x: number, y: number): number {
    return ownerAt(x, y) !== 0 ? ZONE_TOP : 0;
}

function init(scene: THREE.Scene) {
    meshes = new Map();
    const models: Record<number, () => { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }> = {
        [SKULL]: skullModel,
        [COIN]: coinModel
    };
    for (const [kind, look] of Object.entries(LOOKS)) {
        const k = Number(kind);
        const { geometry, material } = models[k]();
        const mesh = new THREE.InstancedMesh(geometry, material, look.capacity);
        mesh.count = 0;
        mesh.frustumCulled = false;
        scene.add(mesh);
        meshes.set(k, { mesh, look, arrival: arrival(look), n: 0 });
    }

    const disc = new THREE.CircleGeometry(0.42, 20);
    disc.rotateX(-Math.PI / 2);
    shadows = new THREE.InstancedMesh(
        disc,
        new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: SHADOW_OPACITY,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1
        }),
        LOOKS[SKULL].capacity + LOOKS[COIN].capacity
    );
    shadows.count = 0;
    shadows.frustumCulled = false;
    shadows.renderOrder = SHADOW_RENDER_ORDER;
    scene.add(shadows);
}

/** Take a new collectibles buffer: add what is new, refresh what is known,
 *  forget what went. */
function applyData(data: Float32Array | null) {
    stamp++;
    const count = data ? Math.floor(data.length / COLLECTIBLE_STRIDE) : 0;
    for (let k = 0; k < count && data; k++) {
        const o = k * COLLECTIBLE_STRIDE;
        const id = data[o + C.id];
        let it = items.get(id);
        if (!it) {
            const kind = data[o + C.kind];
            const x = data[o + C.x];
            const y = data[o + C.y];
            const look = LOOKS[kind] ?? LOOKS[COIN];
            const r = hash01(id);
            it = { kind, x, y, base: groundAt(x, y), age: -r * look.stagger, ttl: 0, phase: r * Math.PI * 2, seen: 0 };
            items.set(id, it);
        }
        it.ttl = data[o + C.ttl];
        it.seen = stamp;
    }
    for (const [id, it] of items) {
        if (it.seen !== stamp) items.delete(id);
    }
}

/** How high an arrival is `t` seconds in, above where it comes to rest. */
function heightAt(a: Arrival, look: KindLook, t: number): number {
    if (t < a.land) return look.from + a.v0 * t - 0.5 * GRAVITY * t * t;
    const b = t - a.land;
    if (b < a.bounceT) return a.bounceV * b - 0.5 * GRAVITY * b * b;
    return 0;
}

/** The yaw an item has `t` seconds in: its extra turns in the air easing
 *  into the resting spin. */
function yawAt(it: Item, a: Arrival, look: KindLook, t: number): number {
    const air = Math.min(1, t / a.land);
    return it.phase + look.spin * t + Math.PI * 2 * look.airTurns * (1 - (1 - air) * (1 - air));
}

/** Start a flight for every pickup reported since the last frame: into the
 *  HUD for the camera-followed player's, into the taker for the rest. */
function takePickups() {
    for (const ev of pendingCollects) {
        const it = items.get(ev.id);
        items.delete(ev.id);
        const kind = it?.kind ?? ev.kind;
        const km = meshes?.get(kind);
        if (!km) {
            if (ev.toHud) landFlight(kind);
            continue;
        }
        const t = Math.max(0, it?.age ?? 0);
        const x = it?.x ?? ev.x;
        const y = it?.y ?? ev.y;
        const h =
            (it?.base ?? groundAt(ev.x, ev.y)) +
            km.look.size * km.look.aspect * 0.5 +
            (it ? heightAt(km.arrival, km.look, t) : 0);
        const yaw = it ? yawAt(it, km.arrival, km.look, t) : 0;
        if (ev.toHud) {
            launchToHud(km, kind, x, h, y, yaw);
            continue;
        }
        if (flying.length >= MAX_FLYING) flying.shift();
        flying.push({
            kind,
            player: ev.player,
            fromX: x,
            fromY: y,
            fromH: h,
            yaw,
            t: 0
        });
    }
    pendingCollects.length = 0;
}

/** Where player `id` is now, from the latest frame header; null if gone. */
function playerAt(headers: Float32Array | null, pCount: number, id: number): [number, number] | null {
    if (!headers) return null;
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        if (headers[h + P.id] !== id) continue;
        target[0] = headers[h + P.x];
        target[1] = headers[h + P.y];
        return target;
    }
    return null;
}

/**
 * Append one model at `(x, h, y)` turned `yaw` about the vertical, and
 * `face` of the way (0..1) towards facing the camera square on.
 */
function put(km: KindMesh, x: number, h: number, y: number, yaw: number, s: number, face = 0) {
    if (km.n >= km.look.capacity) return;
    pos.set(x, h, y);
    quat.setFromAxisAngle(up, yaw);
    // The camera's own rotation turns a model's +Z face straight at it.
    const cam = face > 0 ? getCamera() : null;
    if (cam) quat.slerp(cam.quaternion, face);
    scl.setScalar(km.look.size * s);
    matrix.compose(pos, quat, scl);
    km.mesh.setMatrixAt(km.n++, matrix);
}

/** Append a shadow on the ground at `base`, smaller the higher its owner. */
function shadow(x: number, base: number, y: number, size: number, height: number) {
    if (!shadows || shadowCount >= shadows.instanceMatrix.count) return;
    pos.set(x, base + 0.01, y);
    scl.setScalar(size / (1 + 0.5 * height));
    matrix.compose(pos, flat, scl);
    shadows.setMatrixAt(shadowCount++, matrix);
}

/** Move every HUD flight on, and hand each that arrives to its counter. */
function flyToHud(dt: number) {
    if (hudFlights.length === 0) return;
    const cam = getCamera();
    const perUnit = cam ? pixelsPerUnit(cam) : 1;
    for (let f = hudFlights.length - 1; f >= 0; f--) {
        const fl = hudFlights[f];
        fl.t += dt;
        const km = meshes?.get(fl.kind);
        const icon = counterIcon(fl.kind);
        const k = Math.max(0, fl.t) / HUD_FLY_TIME;
        if (k >= 1 || !km || !cam || !icon) {
            hudFlights.splice(f, 1);
            arriveAtCounter(fl.kind);
            continue;
        }
        // Eased both ways: it lifts off, races across, and settles into the
        // icon, growing a little on the way as if thrown towards the screen.
        const e = k * k * (3 - 2 * k);
        const tx = icon.left + icon.width / 2;
        const ty = icon.top + icon.height / 2;
        const cx = fl.sx + (tx - fl.sx) * 0.35;
        const cy = fl.sy + (ty - fl.sy) * 0.35 - HUD_ARC_PX;
        const u = 1 - e;
        const px = u * u * fl.sx + 2 * u * e * cx + e * e * tx;
        const py = u * u * fl.sy + 2 * u * e * cy + e * e * ty;
        const depth = fl.depth + (HUD_DEPTH - fl.depth) * e;
        const width = (fl.width + (icon.width - fl.width) * e) * (1 + 0.3 * Math.sin(Math.PI * k));
        // Spinning on the way, then turning square to the screen for the
        // second half, so it arrives face on, like the icon it lands in.
        const face = Math.min(1, Math.max(0, (k - 0.4) / 0.6));
        worldAtScreen(cam, px, py, depth, pos);
        put(
            km,
            pos.x,
            pos.y,
            pos.z,
            fl.yaw + k * Math.PI * 4,
            (width * depth) / perUnit / km.look.size,
            face * face * (3 - 2 * face)
        );
    }
}

/**
 * Draw every collectible. Runs every render frame off the frame's own `dt`,
 * so arriving, spinning and shrinking keep moving between ticks. `data` is
 * the latest full set from the worker; it is only re-read when it changes.
 */
export function collectibleRenderSystem(
    scene: THREE.Scene,
    data: Float32Array | null,
    headers: Float32Array | null,
    pCount: number,
    dt: number
) {
    if (!meshes) init(scene);
    if (!meshes || !shadows) return;

    launchedThisFrame = 0;
    takePickups();
    if (data !== lastData) {
        lastData = data;
        applyData(data);
    }
    for (const km of meshes.values()) km.n = 0;
    shadowCount = 0;

    const lift = 1 - Math.exp(-LIFT_RATE * dt);
    for (const it of items.values()) {
        const km = meshes.get(it.kind);
        if (!km) continue;
        it.age += dt;
        it.ttl -= dt;
        it.base += (groundAt(it.x, it.y) - it.base) * lift;
        if (it.age < 0) continue;

        const height = heightAt(km.arrival, km.look, it.age);
        const s = it.ttl < FADE_OUT ? Math.max(0, it.ttl) / FADE_OUT : 1;
        const centre = it.base + km.look.size * km.look.aspect * 0.5 * s + height;
        put(km, it.x, centre, it.y, yawAt(it, km.arrival, km.look, it.age), s);
        shadow(it.x, it.base, it.y, km.look.size * s, height);
    }

    for (let f = flying.length - 1; f >= 0; f--) {
        const fl = flying[f];
        const km = meshes.get(fl.kind);
        fl.t += dt;
        const k = fl.t / FLY_TIME;
        if (k >= 1 || !km) {
            flying.splice(f, 1);
            continue;
        }
        const at = playerAt(headers, pCount, fl.player);
        const tx = at ? at[0] : fl.fromX;
        const ty = at ? at[1] : fl.fromY;
        // Eased in: it lifts off gently and snaps into the player, spinning up.
        const e = k * k;
        put(
            km,
            fl.fromX + (tx - fl.fromX) * e,
            fl.fromH + (FLY_TARGET_Y - fl.fromH) * e,
            fl.fromY + (ty - fl.fromY) * e,
            fl.yaw + k * Math.PI * 4,
            1 - 0.7 * e
        );
    }

    flyToHud(dt);

    for (const km of meshes.values()) {
        km.mesh.count = km.n;
        uploadPrefix(km.mesh.instanceMatrix, km.n * 16);
    }
    shadows.count = shadowCount;
    uploadPrefix(shadows.instanceMatrix, shadowCount * 16);
}
