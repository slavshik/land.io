import { signal } from "@preact/signals";

/**
 * `lobby`: the start screen over a game the bots are already playing.
 * `joining`: Play was pressed; waiting for the frame that shows the human alive.
 * `playing`: in the game until the human dies, then `over`.
 * `over`: the game over card; Play again joins, Menu returns to `lobby`.
 */
export type LobbyPhase = "lobby" | "joining" | "playing" | "over";

export const lobbyPhase = signal<LobbyPhase>("lobby");

type JoinHandler = () => void;
let onJoin: JoinHandler | null = null;

/** main.ts supplies what Play does (tell the worker to respawn the human). */
export function setJoinHandler(handler: JoinHandler) {
    onJoin = handler;
}

export function joinGame() {
    if (lobbyPhase.value !== "lobby" && lobbyPhase.value !== "over") return;
    lobbyPhase.value = "joining";
    onJoin?.();
}

export function backToMenu() {
    if (lobbyPhase.value === "over") lobbyPhase.value = "lobby";
}
