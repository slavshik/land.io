import type { GroundName } from "../../core/scene/ground";

/**
 * The campaign, level by level. Each grows from the last: a bigger field,
 * more bots, smarter ones (from phase 4), more respawns for them, and a
 * higher target. Level 1 teaches the controls: a small field, one bot that
 * stays dead once killed, hints, and half the field to win.
 */
/** A level's country on the globe: world-atlas's ISO 3166-1 numeric id. */
export interface LevelCountry {
    id: string;
    name: string;
}

export interface LevelDef {
    /** 1-based, also the order of play. */
    id: number;
    name: string;
    country: LevelCountry;
    /** Playable country outline, with a circle/square fallback. */
    svg: string;
    field: "circle" | "square";
    /** Cells per side of the square grid; the field's longer side fills it. */
    gridSize: number;
    bots: number;
    /** How many times dead bots come back, in all. */
    botRespawns: number;
    /** Bot skill, 0..1. */
    skill: number;
    /** Share of the field that wins, 0..1. */
    winShare: number;
    /** Share of a killed player's cells that get a coin, 0..1: how many
     *  coins the level hands out (ADR 124). */
    coinShare: number;
    /** Show the how-to-play hints. */
    tutorial: boolean;
    /** What the field is made of; one per country in time, meadow for now. */
    ground: GroundName;
}

/**
 * The first chapter's countries, simplest shape first: each is less convex
 * and more ragged than the one before (area over its hull's, perimeter over
 * its hull's; see ADR 91). Long or thin countries are left out. A proposal
 * until the player picks the list (docs/LEVELS-PLAN.md).
 */
const COUNTRIES: readonly LevelCountry[] = [
    { id: "442", name: "Luxembourg" },
    { id: "616", name: "Poland" },
    { id: "440", name: "Lithuania" },
    { id: "056", name: "Belgium" },
    { id: "372", name: "Ireland" },
    { id: "233", name: "Estonia" },
    { id: "348", name: "Hungary" },
    { id: "642", name: "Romania" },
    { id: "203", name: "Czechia" },
    { id: "528", name: "Netherlands" },
    { id: "756", name: "Switzerland" },
    { id: "112", name: "Belarus" },
    { id: "724", name: "Spain" },
    { id: "276", name: "Germany" },
    { id: "703", name: "Slovakia" },
    { id: "250", name: "France" },
    { id: "804", name: "Ukraine" },
    { id: "428", name: "Latvia" },
    { id: "498", name: "Moldova" }
];

/** The campaign's countries before ADR 119, for progress saved by level id. */
export const V2_COUNTRY_IDS: readonly string[] = [
    "442", "616", "056", "372", "233", "348", "642", "203", "528", "756", "724", "276", "250", "804"
];

const COUNT = COUNTRIES.length;
const GRID = [20, 120];
const BOTS = [1, 22];
/** Respawns per bot, so the pool grows with both. */
const RESPAWNS_PER_BOT = [0, 2];
const SKILL = [0, 1];
const WIN = [0.7, 0.9];
/** Level 1 only teaches, so it asks for less. */
const TUTORIAL_WIN = 0.5;
/** Coins per killed player's cell, first level to last: the coin balance.
 *  Flat at the engine's old default until it is tuned. */
const COINS = [0.15, 0.15];

/** Ad-paid revives in one run of any level (ADR 97). */
export const REVIVES_PER_RUN = 1;

function ramp([from, to]: number[], t: number): number {
    return from + (to - from) * t;
}

export const LEVELS: readonly LevelDef[] = Array.from({ length: COUNT }, (_, i) => {
    const t = i / (COUNT - 1);
    const bots = Math.round(ramp(BOTS, t));
    return {
        id: i + 1,
        name: COUNTRIES[i].name,
        country: COUNTRIES[i],
        svg: `./levels/countries/${COUNTRIES[i].name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.svg`,
        field: i % 2 === 0 ? "circle" : "square",
        // Even, so the grid stays centred on whole cells.
        gridSize: Math.round(ramp(GRID, t) / 2) * 2,
        bots,
        botRespawns: Math.round(bots * ramp(RESPAWNS_PER_BOT, t)),
        skill: Math.round(ramp(SKILL, t) * 100) / 100,
        winShare: i === 0 ? TUTORIAL_WIN : Math.round(ramp(WIN, t) * 100) / 100,
        coinShare: Math.round(ramp(COINS, t) * 100) / 100,
        tutorial: i === 0,
        ground: "meadow"
    };
});

/** The level with `id`, clamped into the campaign. */
export function levelById(id: number): LevelDef {
    const i = Math.min(LEVELS.length, Math.max(1, Math.round(id) || 1)) - 1;
    return LEVELS[i];
}
