import { signal } from "@preact/signals";
import { LEVELS, levelById, type LevelDef } from "./level-table";

/**
 * How far the player has got: the highest level open to play and the best
 * share held on each. Kept in `localStorage`; without it (private mode,
 * blocked storage) progress lasts the session.
 */
export interface Progress {
    v: 1;
    unlocked: number;
    /** Best share by level id, 0..1. */
    best: Record<number, number>;
}

const KEY = "paperio.progress";

function fresh(): Progress {
    return { v: 1, unlocked: 1, best: {} };
}

/** A stored value, or a fresh start if it is missing or not ours. */
export function parseProgress(raw: string | null): Progress {
    if (!raw) return fresh();
    try {
        const p = JSON.parse(raw);
        if (p?.v !== 1 || !Number.isInteger(p.unlocked) || typeof p.best !== "object" || !p.best) return fresh();
        const best: Record<number, number> = {};
        for (const [id, share] of Object.entries(p.best)) {
            if (typeof share === "number" && share >= 0 && share <= 1) best[Number(id)] = share;
        }
        return { v: 1, unlocked: Math.min(LEVELS.length, Math.max(1, p.unlocked)), best };
    } catch {
        return fresh();
    }
}

function load(): Progress {
    try {
        return parseProgress(localStorage.getItem(KEY));
    } catch {
        return fresh();
    }
}

export const progress = signal<Progress>(load());

function save(p: Progress) {
    progress.value = p;
    try {
        localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
        // Session-only progress.
    }
}

function withBest(p: Progress, id: number, share: number): Record<number, number> {
    return share > (p.best[id] ?? 0) ? { ...p.best, [id]: share } : p.best;
}

/** A level ended: keep its best share, and open the next one on a win. */
export function recordResult(id: number, share: number, won: boolean) {
    const p = progress.peek();
    const unlocked = won ? Math.min(LEVELS.length, Math.max(p.unlocked, id + 1)) : p.unlocked;
    save({ v: 1, unlocked, best: withBest(p, id, share) });
}

/** The level Play starts: the furthest one open. */
export function nextLevel(): LevelDef {
    return levelById(progress.peek().unlocked);
}
