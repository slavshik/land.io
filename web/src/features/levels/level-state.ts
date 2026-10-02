import { signal } from "@preact/signals";
import type { LevelDef } from "./level-table";
import { startTutorial } from "./tutorial";
import { resetWinCelebration } from "./win-celebration";

/** The level being played, or null in endless play and the lobby's game. */
export const currentLevel = signal<LevelDef | null>(null);

/** The main player's share of the field, to 0.1%: changes on captures and
 *  cuts only, so the HUD redraws then and not every frame. */
export const levelShare = signal(0);

/** The best share held in this attempt, for progress. */
let attemptBest = 0;

export function startAttempt(level: LevelDef) {
    currentLevel.value = level;
    levelShare.value = 0;
    attemptBest = 0;
    startTutorial(level.tutorial);
    resetWinCelebration();
}

export function noteLevelShare(share: number) {
    const rounded = Math.round(share * 1000) / 1000;
    if (rounded !== levelShare.peek()) levelShare.value = rounded;
    if (share > attemptBest) attemptBest = share;
}

export function attemptBestShare(): number {
    return attemptBest;
}

/** A won level, for its card. */
export interface LevelWin {
    level: LevelDef;
    share: number;
}

export const levelWin = signal<LevelWin | null>(null);
