import { computed, signal } from "@preact/signals";

/**
 * Why the simulation is held. Each holder pauses and resumes its own reason,
 * so one ending (an ad closing) never unpauses another (the bug report still
 * open). `ad`: an ad is showing. `revive`: the revive offer. `result`: a
 * result card. `modal`: a modal over the game. `hidden`: the tab is hidden.
 */
export type PauseReason = "ad" | "revive" | "result" | "modal" | "hidden";

const reasons = signal<ReadonlySet<PauseReason>>(new Set());

/** True while any reason holds: the game loop sends no ticks and no input. */
export const gamePaused = computed(() => reasons.value.size > 0);

export function pause(reason: PauseReason) {
    if (reasons.peek().has(reason)) return;
    reasons.value = new Set(reasons.peek()).add(reason);
}

export function resume(reason: PauseReason) {
    if (!reasons.peek().has(reason)) return;
    const next = new Set(reasons.peek());
    next.delete(reason);
    reasons.value = next;
}

export function pausedFor(reason: PauseReason): boolean {
    return reasons.peek().has(reason);
}
