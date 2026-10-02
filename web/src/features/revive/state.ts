import { signal } from "@preact/signals";

/** Seconds the revive offer waits before it counts as declined. */
export const REVIVE_OFFER_S = 5;

export type ReviveChoice = "watch" | "decline";

/** The offer on screen, with its whole seconds left; null when none is. */
export const reviveOffer = signal<{ left: number } | null>(null);

let settle: ((choice: ReviveChoice) => void) | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

/** Offer a revive; settles on the player's choice, or `decline` once the
 *  countdown runs out. Wall-clock time: the game is paused under it. */
export function offerRevive(): Promise<ReviveChoice> {
    chooseRevive("decline");
    reviveOffer.value = { left: REVIVE_OFFER_S };
    timer = setInterval(() => {
        const left = (reviveOffer.peek()?.left ?? 0) - 1;
        if (left <= 0) chooseRevive("decline");
        else reviveOffer.value = { left };
    }, 1000);
    return new Promise(resolve => (settle = resolve));
}

export function chooseRevive(choice: ReviveChoice) {
    clearInterval(timer);
    reviveOffer.value = null;
    const done = settle;
    settle = null;
    done?.(choice);
}
