import { signal } from "@preact/signals";
import type { Grades } from "../../core/net/protocol";
import type { NetStatus } from "../../core/net/net-game";

/** Playing in a room on the game server (`?online`), for this page's life. */
export const online = signal(false);

/** The connection, while online. */
export const netStatus = signal<NetStatus>("connecting");
/** Round trip to the server, ms; 0 until measured. */
export const netRtt = signal(0);

/** This player's grades as the server last reported them. */
export const grades = signal<Grades | null>(null);
/** XP the last life earned, until its toast is gone; 0 for none. */
export const xpGained = signal(0);

export function noteGrades(next: Grades, gained: number) {
    grades.value = next;
    if (gained > 0) xpGained.value = gained;
}

/** Game servers this build can play on, or a local one in a debug build. */
export function onlineAvailable(): boolean {
    return __GAME_SERVERS__.length > 0 || __DEBUG__;
}

/** This page's address with `?online` added or taken away: online play
 *  starts on a fresh page, with a fresh worker. */
export function onlineHref(on: boolean, location: { search: string; pathname: string }): string {
    const params = new URLSearchParams(location.search);
    if (on) params.set("online", "");
    else {
        params.delete("online");
        params.delete("server");
    }
    const q = params.toString().replace(/=(?=&|$)/g, "");
    return `${location.pathname}${q ? `?${q}` : ""}`;
}
