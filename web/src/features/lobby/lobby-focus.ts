import { P, PLAYER_HEADER } from "../../core/engine/frame-layout";

/**
 * Who the lobby camera watches: `currentId` while it lives, else the alive
 * bot with the most ground. Returns `[id, x, y]`, or id -1 when none is alive.
 */
export function lobbyFocus(headers: Float32Array, pCount: number, currentId: number): [number, number, number] {
    let best = -1;
    let bestShare = -1;
    for (let i = 1; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        if (headers[h + P.alive] <= 0) continue;
        if (headers[h + P.id] === currentId) {
            best = i;
            break;
        }
        if (headers[h + P.zoneShare] > bestShare) {
            bestShare = headers[h + P.zoneShare];
            best = i;
        }
    }
    if (best < 0) return [-1, 0, 0];
    const h = best * PLAYER_HEADER;
    return [headers[h + P.id], headers[h + P.x], headers[h + P.y]];
}
