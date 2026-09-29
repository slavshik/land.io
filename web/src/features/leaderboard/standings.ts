import { signal } from "@preact/signals";
import { P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { botName, displayName } from "../../core/identity/names";

/** One row of the top-right standings. */
export interface LeaderboardRow {
    id: number;
    /** 1-based place by field share. */
    rank: number;
    /** Fraction (0..1) of the field this player holds. */
    share: number;
    color: number;
    name: string;
    /** The camera-followed player (header index 0). */
    isYou: boolean;
}

/** Rows shown above the human's own row (mobile CSS shows the first 3). */
export const LEADERBOARD_TOP = 5;

/**
 * The leaders, then the human if it is not among them. Preact reads this
 * signal; it is refreshed at most every `REFRESH_MS`, not every tick.
 */
export const leaderboard = signal<LeaderboardRow[]>([]);

/** Players on the field, for the board's header. */
export const playersOnField = signal(0);

/** Id of the player holding the most ground, for the crown; -1 for none. */
export const leaderId = signal(-1);

const REFRESH_MS = 250;
let lastRefresh = -Infinity;

/** Rebuild the standings from a frame header, throttled. */
export function updateLeaderboard(headers: Float32Array, pCount: number) {
    const now = performance.now();
    if (now - lastRefresh < REFRESH_MS) return;
    lastRefresh = now;

    // Only players on the field: the dead, and the human in the lobby, hold
    // nothing and have no place.
    const all: LeaderboardRow[] = [];
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        if (headers[h + P.alive] <= 0) continue;
        const id = headers[h + P.id];
        all.push({
            id,
            rank: 0,
            share: headers[h + P.zoneShare],
            color: headers[h + P.color],
            name: i === 0 ? displayName() : botName(id),
            isYou: i === 0
        });
    }
    // Ties keep header order, so the list does not shuffle between equals.
    all.sort((a, b) => b.share - a.share);
    all.forEach((row, i) => (row.rank = i + 1));

    const rows = all.slice(0, LEADERBOARD_TOP);
    const you = all.find(r => r.isYou);
    if (you && you.rank > LEADERBOARD_TOP) rows.push(you);
    leaderboard.value = rows;
    playersOnField.value = all.length;
    leaderId.value = all.length > 0 ? all[0].id : -1;
}
