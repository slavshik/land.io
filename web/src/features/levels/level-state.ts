import { signal } from "@preact/signals";
import type { LevelDef } from "./level-table";
import { levelFill, type RunResult } from "./progress";
import { startTutorial } from "./tutorial";
import { resetWinCelebration } from "./win-celebration";

/** The level being played, or null in endless play and the lobby's game. */
export const currentLevel = signal<LevelDef | null>(null);

/** The country's fill banked before this run, 0..1. */
export const levelBanked = signal(0);

/** The main player's share of the field, to 0.1%: changes on captures and
 *  cuts only, so the HUD redraws then and not every frame. */
export const levelShare = signal(0);

/** Its share at the start of the run: the starting circle, which is given
 *  rather than won. Negative until the first frame. */
export const levelStart = signal(-1);

/** The best share held in this attempt, for progress. */
let attemptBest = 0;

export function startAttempt(level: LevelDef) {
    currentLevel.value = level;
    levelBanked.value = levelFill(level.id);
    levelShare.value = 0;
    levelStart.value = -1;
    levelResult.value = null;
    attemptBest = 0;
    startTutorial(level.tutorial);
    resetWinCelebration();
}

export function noteLevelShare(share: number) {
    if (levelStart.peek() < 0) levelStart.value = share;
    const rounded = Math.round(share * 1000) / 1000;
    if (rounded !== levelShare.peek()) levelShare.value = rounded;
    if (share > attemptBest) attemptBest = share;
}

/** The most this attempt has captured beyond its starting circle. */
export function attemptGain(): number {
    return Math.max(0, attemptBest - Math.max(0, levelStart.peek()));
}

/** How the run ended, when it was a death: for the fill screen. */
export interface RunCause {
    /** Null when the human ran into its own trail. */
    killerName: string | null;
    killerColor: number;
}

/** The finished run, for the fill screen; null while playing. */
export const levelResult = signal<(RunResult & { cause?: RunCause }) | null>(null);
