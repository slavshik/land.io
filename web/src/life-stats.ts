import { signal } from "@preact/signals";

/** How the human's last life ended, for the game over screen. */
export interface GameOver {
    /** `cut`: another player killed it; `self`: its own trail. */
    cause: "cut" | "self";
    killerName: string;
    /** Largest field fraction held during the life, 0..1. */
    bestShare: number;
    kills: number;
    aliveMs: number;
}

export const gameOver = signal<GameOver | null>(null);

/** The life in progress, tracked from frames and kill events. */
const life = { startedAt: 0, bestShare: 0, kills: 0 };

export function startLife() {
    life.startedAt = performance.now();
    life.bestShare = 0;
    life.kills = 0;
}

export function noteShare(share: number) {
    if (share > life.bestShare) life.bestShare = share;
}

export function noteKill() {
    life.kills++;
}

/** Close the life and publish its summary. `killerName` is null for a self-kill. */
export function endLife(killerName: string | null) {
    gameOver.value = {
        cause: killerName ? "cut" : "self",
        killerName: killerName ?? "",
        bestShare: life.bestShare,
        kills: life.kills,
        aliveMs: performance.now() - life.startedAt
    };
}
