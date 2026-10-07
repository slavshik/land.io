import { signal } from "@preact/signals";
import { LEVELS, V2_COUNTRY_IDS, levelById, type LevelDef } from "./level-table";

/**
 * How far the player has got: each level's country fills up run by run, and
 * a full one opens the next level. A run is credited with the share of the
 * field it captured beyond its starting circle, over the level's `winShare`
 * (what would take the whole country in one run). Kept in `localStorage`; without it (private mode,
 * blocked storage) progress lasts the session.
 */
export interface Progress {
    v: 3;
    /** The furthest level open to play. */
    unlocked: number;
    /** Each level's country fill by id, 0..1; 1 is conquered. */
    fill: Record<number, number>;
}

const KEY = "paperio.progress";
/** Fills this close to 1 count as full, against float drift. */
const FULL = 1 - 1e-6;

function fresh(): Progress {
    return { v: 3, unlocked: 1, fill: {} };
}

function clampUnlocked(n: number): number {
    return Math.min(LEVELS.length, Math.max(1, n));
}

/** Level `id` of the version 2 campaign, in today's: same country. */
function fromV2(id: number): number {
    const country = V2_COUNTRY_IDS[id - 1];
    return LEVELS.findIndex(l => l.country.id === country) + 1;
}

/** A stored value, or a fresh start if it is missing or not ours. Version 1
 *  (a best share per level) becomes full countries below its unlocked level;
 *  version 2 numbered a shorter campaign, so its levels move to their
 *  countries' places, and the furthest open level stays the same country. */
export function parseProgress(raw: string | null): Progress {
    if (!raw) return fresh();
    try {
        const p = JSON.parse(raw);
        if (!p || !Number.isInteger(p.unlocked)) return fresh();
        const old = p.v === 1 || p.v === 2;
        const level = (id: number) => (old ? fromV2(Math.min(V2_COUNTRY_IDS.length, id)) : id);
        const unlocked = clampUnlocked(level(p.unlocked));
        if (p.v === 1) {
            const fill: Record<number, number> = {};
            for (let id = 1; id < p.unlocked && id <= V2_COUNTRY_IDS.length; id++) fill[level(id)] = 1;
            return { v: 3, unlocked, fill };
        }
        if ((p.v !== 2 && p.v !== 3) || typeof p.fill !== "object" || !p.fill) return fresh();
        const fill: Record<number, number> = {};
        for (const [id, f] of Object.entries(p.fill)) {
            const n = Number(id);
            if (!Number.isInteger(n) || n < 1 || (old && n > V2_COUNTRY_IDS.length)) continue;
            if (typeof f === "number" && f > 0 && f <= 1) fill[level(n)] = f;
        }
        // Version 2's last level, conquered, opens the countries added after it.
        const next = old && (fill[unlocked] ?? 0) >= FULL ? clampUnlocked(unlocked + 1) : unlocked;
        return { v: 3, unlocked: next, fill };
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

/** How full `id`'s country is, 0..1. */
export function levelFill(id: number): number {
    return progress.peek().fill[id] ?? 0;
}

/** What a run that captured `gain` of the field adds to its country, before
 *  capping. */
export function runCredit(level: LevelDef, gain: number): number {
    return Math.max(0, gain) / level.winShare;
}

/** The capture, beyond the starting circle, that finishes `level`'s country
 *  this run: what is left of it. A conquered country is played again for the
 *  full target. */
export function runTarget(level: LevelDef): number {
    const left = 1 - levelFill(level.id);
    return level.winShare * (left > 1 - FULL ? left : 1);
}

/** A finished run, for the fill screen. */
export interface RunResult {
    level: LevelDef;
    /** The country's fill before and after this run, 0..1. */
    before: number;
    after: number;
    /** The run took the rest of the country. */
    won: boolean;
    /** This run filled the country for the first time, opening the next level. */
    conquered: boolean;
}

/** Bank a finished run: the most it `gain`ed, `won` if it took the rest. */
export function recordRun(level: LevelDef, gain: number, won: boolean): RunResult {
    const p = progress.peek();
    const before = p.fill[level.id] ?? 0;
    const after = won ? 1 : Math.min(1, before + runCredit(level, gain));
    const conquered = after >= FULL;
    const unlocked = conquered ? clampUnlocked(Math.max(p.unlocked, level.id + 1)) : p.unlocked;
    save({ v: 3, unlocked, fill: { ...p.fill, [level.id]: conquered ? 1 : after } });
    return { level, before, after: conquered ? 1 : after, won, conquered: conquered && before < FULL };
}

/** The player has conquered at least one country. */
export function hasConquered(): boolean {
    return Object.values(progress.peek().fill).some(f => f >= FULL);
}

/** The level Play starts: the furthest one open. */
export function nextLevel(): LevelDef {
    return levelById(progress.peek().unlocked);
}
