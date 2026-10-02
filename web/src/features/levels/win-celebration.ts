import { signal } from "@preact/signals";
import type * as THREE from "three";
import { spawnCaptureBurst } from "../zones";

/**
 * A won level celebrates on the field before its card: bursts of cubes go off
 * over the human's land, one after another, while the camera pulls back to
 * show it. The card fades in once that has played out.
 */

/** Seconds of celebration before the card. */
const CELEBRATION_S = 1.5;
/** Seconds between bursts over the land. */
const BURST_GAP = 0.13;
/** Bursts spread round the land, after the first at the player. */
const LAND_BURSTS = 8;
/** How far towards the land's centre each burst sits, from its edge. */
const INSET = 0.35;
/** Gain passed to each burst: enough for its fullest fountain. */
const BURST_GAIN = 0.05;
/** How far the camera pulls back, as a multiple of its follow distance. */
const PULL_BACK = 1.7;

interface Planned {
    x: number;
    y: number;
    at: number;
}

let plan: Planned[] = [];
let color = 0;
/** Seconds since the win; negative when nothing is celebrating. */
let t = -1;

/** The win card waits for this. */
export const winCardShown = signal(false);

/** Points round `zone` (flat x, y pairs), pulled in towards its centre. */
function landPoints(zone: ArrayLike<number> | undefined, count: number): [number, number][] {
    const n = zone ? Math.floor(zone.length / 2) : 0;
    if (!zone || n < 3) return [];
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
        cx += zone[2 * i];
        cy += zone[2 * i + 1];
    }
    cx /= n;
    cy /= n;
    const out: [number, number][] = [];
    for (let k = 0; k < count; k++) {
        const i = Math.floor((k / count) * n);
        const x = zone[2 * i];
        const y = zone[2 * i + 1];
        out.push([x + (cx - x) * INSET, y + (cy - y) * INSET]);
    }
    return out;
}

/** Start the celebration at the player, then round its land. */
export function startWinCelebration(player: [number, number], zone: ArrayLike<number> | undefined, playerColor: number) {
    color = playerColor;
    plan = [{ x: player[0], y: player[1], at: 0 }];
    landPoints(zone, LAND_BURSTS).forEach(([x, y], k) => plan.push({ x, y, at: (k + 1) * BURST_GAP }));
    t = 0;
    winCardShown.value = false;
}

/** Nothing celebrating, camera back in: a new level. */
export function resetWinCelebration() {
    plan = [];
    t = -1;
    winCardShown.value = false;
}

function easeOut(k: number): number {
    return 1 - (1 - k) * (1 - k) * (1 - k);
}

/**
 * Advance the celebration by the frame's `dt`. Returns the camera's pull-back
 * factor: 1 when not celebrating.
 */
export function winCelebrationSystem(scene: THREE.Scene, dt: number): number {
    if (t < 0) return 1;
    t += dt;
    while (plan.length > 0 && plan[0].at <= t) {
        const p = plan.shift()!;
        spawnCaptureBurst(scene, p.x, p.y, color, BURST_GAIN);
    }
    if (t >= CELEBRATION_S && !winCardShown.peek()) winCardShown.value = true;
    return 1 + (PULL_BACK - 1) * easeOut(Math.min(1, t / CELEBRATION_S));
}
