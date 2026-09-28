import { signal } from "@preact/signals";

/** How the human's last life ended, for the game over screen. */
export interface GameOver {
    /** `cut`: another player killed it; `self`: its own trail. */
    cause: "cut" | "self";
    killerName: string;
    /** The killer's colour, `0xRRGGBB`, to highlight its name. */
    killerColor: number;
    /** Largest field fraction held during the life, 0..1. */
    bestShare: number;
    kills: number;
    /** Points from collectibles. */
    score: number;
    aliveMs: number;
}

export const gameOver = signal<GameOver | null>(null);

/** The life in progress, tracked from frames and kill events. */
const life = { startedAt: 0, bestShare: 0, kills: 0, score: 0 };

export function startLife() {
    life.startedAt = performance.now();
    life.bestShare = 0;
    life.kills = 0;
    life.score = 0;
}

export function noteShare(share: number) {
    if (share > life.bestShare) life.bestShare = share;
}

/** The engine's running score for this life; it only grows until death. */
export function noteScore(score: number) {
    life.score = score;
}

export function noteKill() {
    life.kills++;
}

/** Close the life and publish its summary. `killerName` is null for a self-kill. */
export function endLife(killerName: string | null, killerColor = 0) {
    gameOver.value = {
        cause: killerName ? "cut" : "self",
        killerName: killerName ?? "",
        killerColor,
        bestShare: life.bestShare,
        kills: life.kills,
        score: life.score,
        aliveMs: performance.now() - life.startedAt
    };
}
