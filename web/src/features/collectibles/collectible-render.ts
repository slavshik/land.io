import * as THREE from "three";
import { C, COLLECTIBLE_STRIDE, P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { ownerAt } from "../../core/engine/owner-grid";
import { getCamera } from "../../core/scene/camera";
import { pendingCollects } from "./collect-events";
import { QUAD_PER_ICON, coinTexture, skullTexture } from "./icons";

/**
 * Collectibles on screen: flat pictures that always face the camera, one
 * instanced quad per item, one draw call per kind.
 *
 * Presentation only. The engine places them and never moves them
 * (`collectible.rs`); this pops each in as the old 2D death skull did, spins
 * the coins, fades each out over its last moments, and flies a picked-up one
 * into whoever took it.
 */

/** `C.kind` values; match `collectible::Kind`. */
const SKULL = 0;
const COIN = 1;

interface KindLook {
    /** The picture's edge, world units (the shadow padding comes on top). */
    size: number;
    /** Most on screen at once, flying ones included. */
    capacity: number;
    spins: boolean;
}

/** The old skull was 38 px on a phone: about 1.3 units at the follow camera. */
const LOOKS: Record<number, KindLook> = {
    [SKULL]: { size: 1.3, capacity: 256, spins: false },
    [COIN]: { size: 0.85, capacity: 4096 + 64, spins: true }
};

/** Territory is an opaque slab with its top here (`ZONE_HEIGHT` in
 *  `renderer.ts`): an item on a zone stands on top of it, not inside. */
const ZONE_TOP = 0.75;
/** Rate (1/s) at which an item settles onto a slab or down off one. */
const LIFT_RATE = 10;
/** The old skull's keyframes, seconds: in by 0.225 at 1.2×, settled by
 *  0.375; and at the end, up half its height, down to 0.8× and gone. */
const POP_PEAK = 0.225;
const POP_SETTLE = 0.375;
const FADE_OUT = 0.6;
/** Coin spin, radians per second of the turn. */
const SPIN_RATE = 3.5;
/** Seconds a picked-up item takes to fly into the player. */
const FLY_TIME = 0.25;
const FLY_TARGET_Y = 0.6;
const MAX_FLYING = 64;
/** Drawn after the other transparent things, the floor above all. */
const RENDER_ORDER = 10;

interface Item {
    kind: number;
    x: number;
    y: number;
    base: number;
    /** Seconds since first drawn, and seconds left to live. */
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
    t: number;
}

interface KindMesh {
    mesh: THREE.InstancedMesh;
    opacity: THREE.InstancedBufferAttribute;
    look: KindLook;
    n: number;
}

const items = new Map<number, Item>();
const flying: Flying[] = [];
let meshes: Map<number, KindMesh> | null = null;
let lastData: Float32Array | null = null;
let stamp = 0;

const matrix = new THREE.Matrix4();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const facing = new THREE.Quaternion();
/** Reused by `playerAt`. */
const target: [number, number] = [0, 0];

/** A stable number in [0, 1) per id, so coins do not spin in step. */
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

/**
 * Basic material plus a per-instance opacity, which three's instancing does
 * not offer: the pop-in and the fade-out are opacity as much as scale.
 */
function spriteMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
    mat.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nattribute float instanceOpacity;\nvarying float vOpacity;")
            .replace("#include <begin_vertex>", "#include <begin_vertex>\nvOpacity = instanceOpacity;");
        shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", "#include <common>\nvarying float vOpacity;")
            .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.a *= vOpacity;");
    };
    return mat;
}

function init(scene: THREE.Scene): Map<number, KindMesh> {
    const out = new Map<number, KindMesh>();
    const textures: Record<number, () => THREE.Texture> = { [SKULL]: skullTexture, [COIN]: coinTexture };
    for (const [kind, look] of Object.entries(LOOKS)) {
        const k = Number(kind);
        const geo = new THREE.PlaneGeometry(1, 1);
        const opacity = new THREE.InstancedBufferAttribute(new Float32Array(look.capacity), 1);
        opacity.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute("instanceOpacity", opacity);
        const mesh = new THREE.InstancedMesh(geo, spriteMaterial(textures[k]()), look.capacity);
        mesh.count = 0;
        mesh.frustumCulled = false;
        // After the see-through floor: the sprites write no depth, so a floor
        // drawn later would wash over them wherever no zone hides it.
        mesh.renderOrder = RENDER_ORDER;
        scene.add(mesh);
        out.set(k, { mesh, opacity, look, n: 0 });
    }
    return out;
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
            const x = data[o + C.x];
            const y = data[o + C.y];
            it = { kind: data[o + C.kind], x, y, base: groundAt(x, y), age: 0, ttl: 0, phase: hash01(id) * Math.PI * 2, seen: 0 };
            items.set(id, it);
        }
        it.ttl = data[o + C.ttl];
        it.seen = stamp;
    }
    for (const [id, it] of items) {
        if (it.seen !== stamp) items.delete(id);
    }
}

/** Start a fly-in for every pickup reported since the last frame. */
function takePickups() {
    for (const ev of pendingCollects) {
        const it = items.get(ev.id);
        if (flying.length >= MAX_FLYING) flying.shift();
        const kind = it?.kind ?? ev.kind;
        const size = (LOOKS[kind] ?? LOOKS[COIN]).size;
        flying.push({
            kind,
            player: ev.player,
            fromX: it?.x ?? ev.x,
            fromY: it?.y ?? ev.y,
            fromH: (it?.base ?? groundAt(ev.x, ev.y)) + size * 0.5,
            t: 0
        });
        items.delete(ev.id);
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

function easeOut(t: number): number {
    return 1 - (1 - t) * (1 - t);
}

/** Append one camera-facing quad. `sx` squashes it sideways (a coin's turn). */
function put(km: KindMesh, x: number, h: number, y: number, s: number, sx: number, alpha: number) {
    if (km.n >= km.look.capacity) return;
    const quad = km.look.size * QUAD_PER_ICON * s;
    pos.set(x, h, y);
    scl.set(quad * sx, quad, 1);
    matrix.compose(pos, facing, scl);
    km.mesh.setMatrixAt(km.n, matrix);
    km.opacity.setX(km.n, alpha);
    km.n++;
}

/**
 * Draw every collectible. Runs every render frame off the frame's own `dt`,
 * so popping, spinning and fading keep moving between ticks. `data` is the
 * latest full set from the worker; it is only re-read when it changes.
 */
export function collectibleRenderSystem(
    scene: THREE.Scene,
    data: Float32Array | null,
    headers: Float32Array | null,
    pCount: number,
    dt: number
) {
    if (!meshes) meshes = init(scene);
    const camera = getCamera();
    if (camera) facing.copy(camera.quaternion);

    takePickups();
    if (data !== lastData) {
        lastData = data;
        applyData(data);
    }
    for (const km of meshes.values()) km.n = 0;

    const lift = 1 - Math.exp(-LIFT_RATE * dt);
    for (const it of items.values()) {
        const km = meshes.get(it.kind);
        if (!km) continue;
        it.age += dt;
        it.ttl -= dt;
        it.base += (groundAt(it.x, it.y) - it.base) * lift;

        let s = 1;
        let alpha = 1;
        let rise = 0;
        if (it.age < POP_PEAK) {
            const t = easeOut(it.age / POP_PEAK);
            s = 0.3 + 0.9 * t;
            alpha = t;
        } else if (it.age < POP_SETTLE) {
            s = 1.2 - 0.2 * easeOut((it.age - POP_PEAK) / (POP_SETTLE - POP_PEAK));
        }
        if (it.ttl < FADE_OUT) {
            const t = easeOut(1 - Math.max(0, it.ttl) / FADE_OUT);
            s *= 1 - 0.2 * t;
            alpha *= 1 - t;
            rise = 0.5 * km.look.size * t;
        }
        const sx = km.look.spins ? Math.max(0.12, Math.abs(Math.cos(it.phase + it.age * SPIN_RATE))) : 1;
        put(km, it.x, it.base + km.look.size * 0.5 + rise, it.y, s, sx, alpha);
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
        // Eased in: it lifts off gently and snaps into the player.
        const e = k * k;
        put(
            km,
            fl.fromX + (tx - fl.fromX) * e,
            fl.fromH + (FLY_TARGET_Y - fl.fromH) * e,
            fl.fromY + (ty - fl.fromY) * e,
            1 - 0.7 * e,
            1,
            1 - 0.4 * e
        );
    }

    for (const km of meshes.values()) {
        km.mesh.count = km.n;
        km.mesh.instanceMatrix.needsUpdate = true;
        km.opacity.needsUpdate = true;
    }
}
