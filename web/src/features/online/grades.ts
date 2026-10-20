/**
 * Account level and league for display. The game server works grades out
 * and is their only writer (`crates/server/src/meta.rs`); these are the
 * same formulas, pinned to the same numbers on both sides
 * (`web/unit/grades.test.ts`), so the HUD can show progress to the next level.
 */

/** Total XP needed to reach `level`: `100 · (level − 1)^1.5`, rounded down. */
export function xpForLevel(level: number): number {
    return Math.floor(100 * Math.pow(Math.max(0, level - 1), 1.5));
}

export function levelForXp(xp: number): number {
    let level = 1;
    while (xpForLevel(level + 1) <= xp) level++;
    return level;
}

/** How far `xp` is from its level to the next, 0..1. */
export function levelProgress(xp: number): number {
    const level = levelForXp(xp);
    const from = xpForLevel(level);
    return (xp - from) / (xpForLevel(level + 1) - from);
}

/** League floors by rating, lowest first. */
export const LEAGUES: readonly (readonly [string, number])[] = [
    ["bronze", -Infinity],
    ["silver", 900],
    ["gold", 1100],
    ["platinum", 1300],
    ["diamond", 1500],
    ["legend", 1700]
];

export function leagueFor(mmr: number): string {
    let name = LEAGUES[0][0];
    for (const [league, floor] of LEAGUES) if (mmr >= floor) name = league;
    return name;
}
