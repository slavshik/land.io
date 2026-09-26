import * as THREE from "three";
import { PlayerData, Position, Steering } from "../components";
import { playerColor } from "../../colors";
import { P, PLAYER_HEADER } from "../../frame-layout";

/**
 * Kill tail: every player a life has killed follows it as a small cube in the
 * victim's colour, snake-style, newest right behind the player. A new kill
 * pops out behind the player and the rest slide back one place.
 *
 * Presentation only: the engine owns the kill list (`PlayerState::kills`);
 * this keeps the player's recent path and lays the cubes out along it.
 */

const TAIL_SIZE = 0.55;
/** Path distance between neighbouring tail cubes' centres. */
const SPACING = 0.75;
/** Path distance from the player's centre to the first tail cube's. */
const HEAD_GAP = 0.5 + 0.15 + TAIL_SIZE / 2;
/** Rates (1/s) at which a cube slides to its place and grows to full size. */
const SLIDE_RATE = 10;
const GROW_RATE = 9;
/** Path is recorded every this far the player moves. */
const SAMPLE = 0.12;
/** A single step longer than this is a respawn, not movement. */
const TELEPORT = 3;
/** Recorded path points per player: enough for a full tail of 64 kills. */
const HISTORY = 512;
const BOB_HEIGHT = 0.05;

interface TailCube {
    victim: number;
    /** Current distance along the path behind the player. */
    dist: number;
    scale: number;
}

interface Tail {
    /** The engine's list as last seen, oldest first. */
    victims: number[];
    /** Newest first: `cubes[k]` sits in slot `k` behind the player. */
    cubes: TailCube[];
    /** Ring of recorded path points, `x, y` pairs. */
    path: Float32Array;
    /** Ring index of the newest point, and how many are stored. */
    newest: number;
    count: number;
    lastX: number;
    lastY: number;
}

const tails = new Map<number, Tail>();
let mesh: THREE.InstancedMesh | null = null;
let clock = 0;

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const yAxis = new THREE.Vector3(0, 1, 0);
const color = new THREE.Color();
/** Reused output of `pointBehind`: x, y, heading. */
const at = new Float32Array(3);

function newTail(x: number, y: number): Tail {
    return {
        victims: [],
        cubes: [],
        path: new Float32Array(HISTORY * 2),
        newest: 0,
        count: 0,
        lastX: x,
        lastY: y
    };
}

/**
 * Bring each player's tail up to date with the engine's kill lists. Runs on
 * every new simulation frame.
 */
export function killTailSyncSystem(
    headers: Float32Array,
    pCount: number,
    eidByIndex: number[],
    kills: Uint8Array | null
) {
    const seen = new Set<number>();
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const eid = eidByIndex[i];
        seen.add(eid);
        const len = headers[h + P.killsLen];
        const off = headers[h + P.killsOffset];
        const list = len > 0 && kills ? kills.subarray(off, off + len) : null;

        let tail = tails.get(eid);
        if (!tail) {
            if (!list) continue;
            tail = newTail(Position.x[eid], Position.y[eid]);
            tails.set(eid, tail);
        }
        applyKills(tail, list);
    }
    for (const eid of tails.keys()) {
        if (!seen.has(eid)) tails.delete(eid);
    }
}

/**
 * Match `tail` to the engine's list. Kills only ever arrive at the newest end,
 * the oldest may drop off past the engine's cap, and a death clears it all.
 */
function applyKills(tail: Tail, list: Uint8Array | null) {
    const old = tail.victims;
    const next = list ?? [];
    if (old.length === next.length && old.every((v, i) => v === next[i])) return;

    // How many of the oldest dropped off: the rest of `old` must start `next`.
    let dropped = 0;
    while (dropped < old.length && !startsWith(next, old, dropped)) dropped++;
    tail.cubes.length -= dropped;

    for (let i = old.length - dropped; i < next.length; i++) {
        // Starts under the player, small, and slides out to the first slot.
        tail.cubes.unshift({ victim: next[i], dist: 0, scale: 0 });
    }
    tail.victims = Array.from(next);
}

/** Does `list` start with `old.slice(from)`? */
function startsWith(list: ArrayLike<number>, old: number[], from: number): boolean {
    if (old.length - from > list.length) return false;
    for (let i = from; i < old.length; i++) {
        if (list[i - from] !== old[i]) return false;
    }
    return true;
}

/**
 * Record each player's path and draw the tails. Runs every render frame, off
 * the frame's own time so the slide stays smooth between simulation ticks.
 */
export function killTailRenderSystem(scene: THREE.Scene, dt: number) {
    clock += dt;
    const slide = 1 - Math.exp(-SLIDE_RATE * dt);
    const grow = 1 - Math.exp(-GROW_RATE * dt);

    let total = 0;
    for (const tail of tails.values()) total += tail.cubes.length;
    const m = ensureMesh(scene, total);

    let n = 0;
    for (const [eid, tail] of tails) {
        const x = Position.x[eid];
        const y = Position.y[eid];
        const alive = PlayerData.alive[eid] > 0;
        record(tail, x, y, alive);
        if (!alive) continue;

        for (let k = 0; k < tail.cubes.length; k++) {
            const cube = tail.cubes[k];
            cube.dist += (HEAD_GAP + k * SPACING - cube.dist) * slide;
            cube.scale += (1 - cube.scale) * grow;

            pointBehind(tail, x, y, Steering.angle[eid], cube.dist);
            const s = TAIL_SIZE * cube.scale;
            const bob = Math.sin(clock * 7 - k * 0.7) * BOB_HEIGHT * cube.scale;
            pos.set(at[0], s / 2 + bob, at[1]);
            // Same heading-to-yaw mapping as the player cube.
            quat.setFromAxisAngle(yAxis, Math.atan2(-Math.cos(at[2]), -Math.sin(at[2])));
            scl.set(s, s, s);
            m.setMatrixAt(n, matrix.compose(pos, quat, scl));
            m.setColorAt(n, color.setHex(playerColor(cube.victim)));
            n++;
        }
    }

    m.count = n;
    m.visible = n > 0;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
}

/** Append the player's position to its path, or restart it on a respawn. */
function record(tail: Tail, x: number, y: number, alive: boolean) {
    const dx = x - tail.lastX;
    const dy = y - tail.lastY;
    const d2 = dx * dx + dy * dy;
    if (!alive || d2 > TELEPORT * TELEPORT) {
        tail.count = 0;
        tail.lastX = x;
        tail.lastY = y;
        return;
    }
    if (d2 < SAMPLE * SAMPLE) return;
    tail.newest = (tail.newest + 1) % HISTORY;
    tail.path[tail.newest * 2] = x;
    tail.path[tail.newest * 2 + 1] = y;
    tail.count = Math.min(tail.count + 1, HISTORY);
    tail.lastX = x;
    tail.lastY = y;
}

/**
 * The point `dist` back along the player's path from `(x, y)`, and the heading
 * there, into `at`. Past the end of the recorded path it carries straight on
 * behind the last direction known.
 */
function pointBehind(tail: Tail, x: number, y: number, heading: number, dist: number) {
    let px = x;
    let py = y;
    let left = dist;
    let dirX = Math.cos(heading);
    let dirY = Math.sin(heading);
    for (let k = 0; k < tail.count; k++) {
        const r = (tail.newest - k + HISTORY) % HISTORY;
        const qx = tail.path[r * 2];
        const qy = tail.path[r * 2 + 1];
        const seg = Math.hypot(px - qx, py - qy);
        if (seg < 1e-6) continue;
        dirX = (px - qx) / seg;
        dirY = (py - qy) / seg;
        if (seg >= left) {
            at[0] = px - dirX * left;
            at[1] = py - dirY * left;
            at[2] = Math.atan2(dirY, dirX);
            return;
        }
        left -= seg;
        px = qx;
        py = qy;
    }
    at[0] = px - dirX * left;
    at[1] = py - dirY * left;
    at[2] = Math.atan2(dirY, dirX);
}

/** One instanced mesh for every tail, regrown when it runs out of room. */
function ensureMesh(scene: THREE.Scene, needed: number): THREE.InstancedMesh {
    if (mesh && mesh.instanceMatrix.count >= needed) return mesh;
    let capacity = mesh ? mesh.instanceMatrix.count : 64;
    while (capacity < needed) capacity *= 2;
    if (mesh) {
        scene.remove(mesh);
        mesh.dispose();
    }
    const geo = mesh?.geometry ?? new THREE.BoxGeometry(1, 1, 1);
    const mat = (mesh?.material as THREE.Material) ?? new THREE.MeshLambertMaterial();
    mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.frustumCulled = false;
    mesh.count = 0;
    // Allocates the colour attribute up front, so `instanceColor` exists.
    mesh.setColorAt(0, color.setHex(0xffffff));
    scene.add(mesh);
    return mesh;
}
