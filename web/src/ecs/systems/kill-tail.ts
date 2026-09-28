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

/** Size of the newest cube; each one further back is `SHRINK` times the one
 *  before it, down to `MIN_SIZE` so a long tail stays visible to the end. */
const TAIL_SIZE = 0.45;
const SHRINK = 0.9;
const MIN_SIZE = 0.15;
/**
 * Territory is an opaque slab with its top at 0.75 (`ZONE_HEIGHT` in
 * `renderer.ts`); a tail on the ground would vanish inside it. So each cube
 * rides low over open ground and rises just above the slab while it is over
 * anyone's zone, easing between the two, and bobs upward only.
 */
const GROUND_BASE = 0.03;
const ZONE_BASE = 0.75 + 0.03;
/** Rate (1/s) at which a cube rises onto a zone or settles off it. */
const LIFT_RATE = 10;
const BOB_HEIGHT = 0.1;
/** Empty path between neighbouring cubes, and between the player and the
 *  first, edge to edge. */
const GAP = 0.5;
/** Rates (1/s) at which a cube slides to its place and grows to its size. */
const SLIDE_RATE = 10;
const GROW_RATE = 9;
/** Path is recorded every this far the player moves. */
const SAMPLE = 0.12;
/** A single step longer than this is a respawn, not movement. */
const TELEPORT = 3;
/** Recorded path points per player: enough for a full tail of 64 kills. */
const HISTORY = 512;
const MAX_SLOTS = 64;

/** Size of the cube in each slot, and its centre's distance behind the
 *  player's centre (half the player's unit cube, then gaps and cubes). */
const SLOT_SIZE = new Float32Array(MAX_SLOTS);
const SLOT_DIST = new Float32Array(MAX_SLOTS);
for (let k = 0, edge = 0.5; k < MAX_SLOTS; k++) {
    const size = Math.max(MIN_SIZE, TAIL_SIZE * SHRINK ** k);
    SLOT_SIZE[k] = size;
    SLOT_DIST[k] = edge + GAP + size / 2;
    edge = SLOT_DIST[k] + size / 2;
}

interface TailCube {
    victim: number;
    /** Current distance along the path behind the player. */
    dist: number;
    /** Current edge length; eases toward its slot's `SLOT_SIZE`. */
    size: number;
    /** Height of its underside; eases toward `GROUND_BASE` or `ZONE_BASE`.
     *  Negative until first placed, so a new cube starts at the right one. */
    base: number;
}

/**
 * Zone ownership per grid cell, the same buffer the renderer's grid draws
 * from, for asking whether a cube is over territory. Presentation only.
 */
let ownerCells: Uint8Array | null = null;
let gridSize = 0;
let cellSize = 1;

/** Hand the tail the latest ownership grid. Call whenever the grid changes. */
export function setKillTailGrid(cells: Uint8Array, size: number, cell: number) {
    ownerCells = cells;
    gridSize = size;
    cellSize = cell;
}

/** Is world point `x, y` inside anyone's zone, going by the grid? */
function overZone(x: number, y: number): boolean {
    if (!ownerCells) return false;
    const half = gridSize * cellSize * 0.5;
    const col = Math.floor((x + half) / cellSize);
    const row = Math.floor((y + half) / cellSize);
    if (col < 0 || row < 0 || col >= gridSize || row >= gridSize) return false;
    return ownerCells[row * gridSize + col] !== 0;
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
/**
 * Walks one player's path from the head backwards. The cubes are placed in
 * slot order, which is also distance order, so each continues from where the
 * last one stopped instead of searching the path from the head again.
 * `x, y, heading` is the output of `pointBehind`.
 */
const walk = { k: 0, px: 0, py: 0, dirX: 0, dirY: 0, walked: 0, x: 0, y: 0, heading: 0 };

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
        tail.cubes.unshift({ victim: next[i], dist: 0, size: 0, base: -1 });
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
    const lift = 1 - Math.exp(-LIFT_RATE * dt);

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

        startWalk(x, y, Steering.angle[eid]);
        for (let k = 0; k < tail.cubes.length; k++) {
            const cube = tail.cubes[k];
            const slot = Math.min(k, MAX_SLOTS - 1);
            cube.dist += (SLOT_DIST[slot] - cube.dist) * slide;
            cube.size += (SLOT_SIZE[slot] - cube.size) * grow;

            pointBehind(tail, x, y, Steering.angle[eid], cube.dist);
            const s = cube.size;
            const target = overZone(walk.x, walk.y) ? ZONE_BASE : GROUND_BASE;
            cube.base = cube.base < 0 ? target : cube.base + (target - cube.base) * lift;
            const bob = (1 - Math.cos(clock * 7 - k * 0.7)) * 0.5 * BOB_HEIGHT * (s / TAIL_SIZE);
            pos.set(walk.x, cube.base + s / 2 + bob, walk.y);
            // Same heading-to-yaw mapping as the player cube.
            quat.setFromAxisAngle(yAxis, Math.atan2(-Math.cos(walk.heading), -Math.sin(walk.heading)));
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

function startWalk(x: number, y: number, heading: number) {
    walk.k = 0;
    walk.px = x;
    walk.py = y;
    walk.dirX = Math.cos(heading);
    walk.dirY = Math.sin(heading);
    walk.walked = 0;
}

/**
 * The point `dist` back along the player's path from the head, and the
 * heading there, into `walk`. Past the end of the recorded path it carries
 * straight on behind the last direction known. Continues the current walk
 * when `dist` is no shorter than where it stands, else starts over.
 */
function pointBehind(tail: Tail, x: number, y: number, heading: number, dist: number) {
    if (dist < walk.walked) startWalk(x, y, heading);
    for (; walk.k < tail.count; walk.k++) {
        const r = (tail.newest - walk.k + HISTORY) % HISTORY;
        const qx = tail.path[r * 2];
        const qy = tail.path[r * 2 + 1];
        const seg = Math.hypot(walk.px - qx, walk.py - qy);
        if (seg < 1e-6) continue;
        walk.dirX = (walk.px - qx) / seg;
        walk.dirY = (walk.py - qy) / seg;
        if (walk.walked + seg >= dist) break;
        walk.walked += seg;
        walk.px = qx;
        walk.py = qy;
    }
    const left = dist - walk.walked;
    walk.x = walk.px - walk.dirX * left;
    walk.y = walk.py - walk.dirY * left;
    walk.heading = Math.atan2(walk.dirY, walk.dirX);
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
