/**
 * NetGameLoop — game-specific network loop for paper-io.
 *
 * Extends NetGameLoopBase with colored console logging for player events.
 */

import type { NakamaClient } from "./nakama-client";
import { NetGameLoopBase } from "./net-game-loop-base";
import { playerColor } from "../colors";

function colorHex(id: number): string {
    return `#${playerColor(id).toString(16).padStart(6, "0")}`;
}

export class NetGameLoop extends NetGameLoopBase {
    constructor(worker: Worker, client: NakamaClient) {
        super(worker, client);
    }

    protected onPlayerJoined(id: number, name: string) {
        const hex = colorHex(id);
        console.log(
            `%c■%c Player joined: %c${name}%c (id=${id})`,
            `color:${hex};font-size:16px`, "",
            `color:${hex};font-weight:bold`, "",
        );
    }

    protected onPlayerLeft(id: number) {
        const hex = colorHex(id);
        console.log(
            `%c■%c Player left (id=${id})`,
            `color:${hex};font-size:16px`, "",
        );
    }

    protected onMatchJoined(myId: number, players: { id: number; name: string }[]) {
        const parts: string[] = [];
        const styles: string[] = [];
        parts.push("%c♦ Match joined%c — you are ");
        styles.push("font-weight:bold;font-size:14px", "");
        parts.push(`%cplayer ${myId}%c`);
        styles.push(`color:${colorHex(myId)};font-weight:bold`, "");
        parts.push("\nPlayers in match:");
        for (const p of players) {
            const tag = p.id === myId ? " (you)" : "";
            parts.push(`\n  %c■%c ${p.name} id=${p.id}${tag}`);
            styles.push(`color:${colorHex(p.id)};font-size:14px`, "");
        }
        console.log(parts.join(""), ...styles);
    }
}
