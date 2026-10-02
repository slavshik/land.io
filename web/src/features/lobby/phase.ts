import { signal } from "@preact/signals";

/**
 * `lobby`: the start screen over a game the bots are already playing.
 * `globe`: picking a level on the globe.
 * `joining`: a level is starting; waiting for the frame that shows the human alive.
 * `playing`: in the game until the human dies, then `over`, or wins its
 *   level, then `won`.
 * `won`: the level's win card; Next joins, Menu returns to `lobby`.
 * `over`: the game over card; Play again joins, Menu returns to `lobby`.
 */
export type LobbyPhase = "lobby" | "globe" | "joining" | "playing" | "won" | "over";

export const lobbyPhase = signal<LobbyPhase>("lobby");

/** Gets the phase it was called from: `lobby`, `won` or `over`. */
type JoinHandler = (from: LobbyPhase) => void;
let onJoin: JoinHandler | null = null;
let onMenu: (() => void) | null = null;

/** main.ts supplies what Play does (start a level, or respawn the human). */
export function setJoinHandler(handler: JoinHandler) {
    onJoin = handler;
}

/** main.ts supplies what leaving for the menu does (park the human). */
export function setMenuHandler(handler: () => void) {
    onMenu = handler;
}

export function joinGame() {
    const from = lobbyPhase.value;
    if (from !== "lobby" && from !== "over" && from !== "won") return;
    lobbyPhase.value = "joining";
    onJoin?.(from);
}

export function backToMenu() {
    const from = lobbyPhase.value;
    if (from !== "over" && from !== "won" && from !== "globe") return;
    lobbyPhase.value = "lobby";
    onMenu?.();
}
