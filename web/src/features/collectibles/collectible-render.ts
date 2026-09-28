import * as THREE from "three";
import { C, COLLECTIBLE_STRIDE, P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { pendingCollects } from "./collect-events";
import { ownerAt } from "../../core/engine/owner-grid";
import { buildSkullGeometry } from "./skull-mesh";

/**
 * Collectibles in 3D: every skull on the field, and each one flying into the
 * player who picked it up.
 *
 * Presentation only. The engine moves them (`collectible.rs`) and sends
 * position, yaw, height and hop phase; this lays them on the ground or on a
 * zone's slab, tumbles them through a big hop, grows them in, shrinks them
 * out, and draws a soft shadow under each.
 */

/** Matches `MAX_COLLECTIBLES` in the engine. */
const MAX_ITEMS = 64;
const MAX_FLYING = 16;
const SKULL_SCALE = 1.6;
/**
 * Lying on the back of its head, face to the sky. The follow camera looks
 * down at 45°, so it sees the face whichever way the skull's yaw points it;
 * tilted less, half of all yaws showed only the back of the cranium.
 * Radians about the skull's own X.
 */
const REST_PITCH = -1.5;
/** Most lean a skull comes to rest with, side to side and back to front,
 *  radians; fixed per skull. */
const MAX_ROLL = 0.25;
const MAX_TILT = 0.15;
/** Territory is an opaque slab with its top here (`ZONE_HEIGHT` in
 *  `renderer.ts`): a skull on a zone lies on top of it, not inside. */
const ZONE_TOP = 0.75;
/** Rate (1/s) at which a skull settles onto a slab or down off one. */
const LIFT_RATE = 10;
/** A hop at least this high tumbles the skull once end over end. */
const TUMBLE_PEAK = 0.3;
/** Seconds to grow in from `APPEAR_FROM` of full size. */
const APPEAR = 0.15;
const APPEAR_FROM = 0.35;
/** The last seconds of its life, over which a skull shrinks away. */
const FADE_OUT = 0.6;
/** Seconds a collected skull takes to fly into the player. */
const FLY_TIME = 0.28;
/** How high the flight arcs, world units, and where on the cube it lands. */
const FLY_ARC = 0.8;
const FLY_TARGET_Y = 0.5;
const SHADOW_RADIUS = 0.42;
const SHADOW_OPACITY = 0.3;

interface Resting {
    base: number;
    roll: number;
    /** This skull's rest pitch. */
    rest: number;
    appear: number;
    seen: number;
    x: number;
    y: number;
    height: number;
    yaw: number;
    pitch: number;
    scale: number;
}

interface Flying {
    player: number;
    fromX: number;
    fromY: number;
    fromH: number;
    yaw: number;
    pitch: number;
    roll: number;
    scale: number;
    t: number;
}

const resting = new Map<number, Resting>();
const flying: Flying[] = [];
let stamp = 0;

let skulls: THREE.InstancedMesh | null = null;
let shadows: THREE.InstancedMesh | null = null;
/** Height of the skull's centre above the ground at rest, at scale 1. */
let restLift = 0;

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, "YXZ");
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const flat = new THREE.Quaternion();

/** A stable number in [0, 1) per id, so a skull always rests the same way. */
function hash01(id: number): number {
    let h = Math.imul(id + 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 8) / 16777216;
}

/** Game angle to the skull's yaw: its face (+Z) points along the heading. */
function yawOf(angle: number): number {
    return Math.atan2(Math.cos(angle), Math.sin(angle));
}

function groundAt(x: number, y: number): number {
    return ownerAt(x, y) !== 0 ? ZONE_TOP : 0;
}

function init(scene: THREE.Scene) {
    const geo = buildSkullGeometry();
    const rest = geo.clone();
    rest.rotateX(REST_PITCH);
    rest.computeBoundingBox();
    restLift = -(rest.boundingBox?.min.y ?? 0);
    rest.dispose();

    skulls = new THREE.InstancedMesh(
        geo,
        new THREE.MeshLambertMaterial({ vertexColors: true }),
        MAX_ITEMS + MAX_FLYING
    );
    skulls.count = 0;
    skulls.frustumCulled = false;
    scene.add(skulls);

    const disc = new THREE.CircleGeometry(SHADOW_RADIUS, 20);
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
        MAX_ITEMS
    );
    shadows.count = 0;
    shadows.frustumCulled = false;
    scene.add(shadows);
}

/** Reused by `playerAt`. */
const target: [number, number] = [0, 0];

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

/** Start a fly-in for every pickup reported since the last frame. */
function takePickups() {
    for (const ev of pendingCollects) {
        if (flying.length >= MAX_FLYING) flying.shift();
        const st = resting.get(ev.id);
        const roll = (hash01(ev.id) * 2 - 1) * MAX_ROLL;
        flying.push({
            player: ev.player,
            fromX: st?.x ?? ev.x,
            fromY: st?.y ?? ev.y,
            fromH: st ? st.base + st.height + restLift * st.scale : groundAt(ev.x, ev.y) + restLift * SKULL_SCALE,
            yaw: st?.yaw ?? 0,
            pitch: st?.pitch ?? REST_PITCH,
            roll,
            scale: st?.scale ?? SKULL_SCALE,
            t: 0
        });
        resting.delete(ev.id);
    }
    pendingCollects.length = 0;
}

/**
 * Draw every collectible. Runs every render frame, off the frame's own `dt`,
 * so growing in, shrinking out and flying keep moving between ticks.
 */
export function collectibleRenderSystem(
    scene: THREE.Scene,
    data: Float32Array | null,
    headers: Float32Array | null,
    pCount: number,
    dt: number
) {
    if (!skulls || !shadows) init(scene);
    if (!skulls || !shadows) return;
    stamp++;
    takePickups();

    let n = 0;
    let s = 0;
    const lift = 1 - Math.exp(-LIFT_RATE * dt);
    const count = data ? Math.min(MAX_ITEMS, Math.floor(data.length / COLLECTIBLE_STRIDE)) : 0;
    for (let k = 0; k < count && data; k++) {
        const o = k * COLLECTIBLE_STRIDE;
        const id = data[o + C.id];
        const x = data[o + C.x];
        const y = data[o + C.y];
        const height = data[o + C.height];
        const phase = data[o + C.hopPhase];

        let st = resting.get(id);
        if (!st) {
            st = {
                base: groundAt(x, y),
                roll: (hash01(id) * 2 - 1) * MAX_ROLL,
                rest: REST_PITCH + (hash01(id + 7919) * 2 - 1) * MAX_TILT,
                appear: 0,
                seen: 0,
                x,
                y,
                height,
                yaw: 0,
                pitch: REST_PITCH,
                scale: 0
            };
            resting.set(id, st);
        }
        st.seen = stamp;
        st.appear += dt;
        st.base += (groundAt(x, y) - st.base) * lift;

        // A hop of length T is at g·t·(T−t)/2, whose peak is height / 4p(1−p)
        // at phase p. Only the big first hop is worth a somersault.
        const peak = phase > 0.02 && phase < 0.98 ? height / (4 * phase * (1 - phase)) : 0;
        const tumble = peak > TUMBLE_PEAK ? phase * Math.PI * 2 : 0;

        const grow = Math.min(1, APPEAR_FROM + (1 - APPEAR_FROM) * (st.appear / APPEAR));
        const fade = Math.min(1, Math.max(0, data[o + C.ttl] / FADE_OUT));
        const scale = SKULL_SCALE * grow * fade;

        st.x = x;
        st.y = y;
        st.height = height;
        st.yaw = yawOf(data[o + C.angle]);
        st.pitch = st.rest + tumble;
        st.scale = scale;

        euler.set(st.pitch, st.yaw, st.roll);
        quat.setFromEuler(euler);
        pos.set(x, st.base + height + restLift * scale, y);
        scl.setScalar(scale);
        matrix.compose(pos, quat, scl);
        skulls.setMatrixAt(n++, matrix);

        // The shadow stays on the ground and shrinks as the skull rises.
        const shadow = (scale / SKULL_SCALE) * (1 - 0.6 * Math.min(1, height / 1.5));
        pos.set(x, st.base + 0.01, y);
        scl.setScalar(shadow);
        matrix.compose(pos, flat, scl);
        shadows.setMatrixAt(s++, matrix);
    }

    for (const [id, st] of resting) {
        if (st.seen !== stamp) resting.delete(id);
    }

    for (let f = flying.length - 1; f >= 0; f--) {
        const fl = flying[f];
        fl.t += dt;
        const k = fl.t / FLY_TIME;
        if (k >= 1) {
            flying.splice(f, 1);
            continue;
        }
        const at = playerAt(headers, pCount, fl.player);
        const tx = at ? at[0] : fl.fromX;
        const ty = at ? at[1] : fl.fromY;
        // Eased in, so it lifts off gently and snaps into the player.
        const e = k * k;
        pos.set(
            fl.fromX + (tx - fl.fromX) * e,
            fl.fromH + (FLY_TARGET_Y - fl.fromH) * e + Math.sin(Math.PI * k) * FLY_ARC,
            fl.fromY + (ty - fl.fromY) * e
        );
        euler.set(fl.pitch, fl.yaw + k * Math.PI * 3, fl.roll);
        quat.setFromEuler(euler);
        scl.setScalar(fl.scale * (1 - 0.75 * e));
        matrix.compose(pos, quat, scl);
        skulls.setMatrixAt(n++, matrix);
    }

    skulls.count = n;
    skulls.instanceMatrix.needsUpdate = true;
    shadows.count = s;
    shadows.instanceMatrix.needsUpdate = true;
}
