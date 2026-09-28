import { signal } from "@preact/signals";

/** The human's latest kill, for the "SLICED!" banner. */
export interface KillBanner {
    /** Changes per kill, so a new kill remounts the banner and restarts it. */
    id: number;
    victim: string;
    /** Kills in a row, each within `COMBO_WINDOW_MS` of the last. */
    combo: number;
}

/** Seconds between kills that still count as one combo, in ms. */
const COMBO_WINDOW_MS = 4000;

/** The banner on screen, or null. A new kill replaces it rather than queueing. */
export const killBanner = signal<KillBanner | null>(null);

let nextId = 0;
let lastKillAt = -Infinity;
let combo = 0;

export function emitKill(victim: string) {
    const now = performance.now();
    combo = now - lastKillAt <= COMBO_WINDOW_MS ? combo + 1 : 1;
    lastKillAt = now;
    killBanner.value = { id: nextId++, victim, combo };
}

export function clearKillBanner(id: number) {
    if (killBanner.value?.id === id) killBanner.value = null;
}
