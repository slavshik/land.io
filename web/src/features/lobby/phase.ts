import { signal } from "@preact/signals";

/**
 * `lobby`: the start screen over a game the bots are already playing.
 * `globe`: picking a level on the globe.
 * `joining`: a level is starting; waiting for the frame that shows the human alive.
 * `paused`: the pause menu over a level, the game held; Resume or Exit.
 * `playing`: in the game until the human dies, then `over`, or wins its
 *   level, then `won`.
 * `won`: the level's win card; Next joins, Menu returns to `lobby`.
 * `over`: the game over card; Play again joins, Menu returns to `lobby`.
 */
export type LobbyPhase = "lobby" | "globe" | "joining" | "playing" | "paused" | "won" | "over";

export const lobbyPhase = signal<LobbyPhase>("lobby");

/** Gets the phase it was called from: `lobby`, `won` or `over`. */
type JoinHandler = (from: LobbyPhase) => void;
let onJoin: JoinHandler | null = null;
/** Gets the phase it was called from. */
let onMenu: ((from: LobbyPhase) => void) | null = null;

/** Runs a switch of scene, e.g. behind clouds; at once until main.ts sets one. */
let cover: (change: () => void) => void = change => change();

/** main.ts supplies how a switch from a level to the globe is hidden. */
export function setSceneCover(run: (change: () => void) => void) {
    cover = run;
}

/** main.ts supplies what Play does (start a level, or respawn the human). */
export function setJoinHandler(handler: JoinHandler) {
    onJoin = handler;
}

/** main.ts supplies what leaving for the menu does (park the human). */
export function setMenuHandler(handler: (from: LobbyPhase) => void) {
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
    if (from !== "over" && from !== "won" && from !== "globe" && from !== "paused") return;
    const change = () => {
        // Something else (a second tap) moved on while the clouds closed.
        if (lobbyPhase.value !== from) return;
        lobbyPhase.value = "lobby";
        onMenu?.(from);
    };
    // From the globe the start screen is the same globe: nothing to hide.
    if (from === "globe") change();
    else cover(change);
}

/** Hold a level under the pause menu. */
export function pauseGame() {
    if (lobbyPhase.value === "playing") lobbyPhase.value = "paused";
}

export function resumeGame() {
    if (lobbyPhase.value === "paused") lobbyPhase.value = "playing";
}

/** Escape: pause a level, or carry on. */
export function togglePause() {
    if (lobbyPhase.value === "paused") resumeGame();
    else pauseGame();
}
