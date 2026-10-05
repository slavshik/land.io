import { lobbyPhase } from "../lobby";
import { globeDived } from "./globe-state";
import { GlobeView } from "./globe-view";
import styles from "./globe.module.css";

/**
 * The globe: behind the start screen, turning slowly (idle), then the level
 * select. After Play it stays dived in while clouds close over it, and goes
 * once the screen is covered. Switches between it and a level happen behind
 * clouds, so it neither fades in nor out, and the game's canvas is hidden
 * while it is up: one canvas on screen at a time. Its code ships with the
 * game (a separate chunk made the bundler keep all of three.js in the main
 * one); only its country data loads on first open.
 */
export function GlobeScreen() {
    const phase = lobbyPhase.value;
    const open = phase === "lobby" || phase === "globe" || (phase === "joining" && globeDived.value);
    if (!open) return null;
    return (
        <div className={styles.screen} data-testid="globe">
            <GlobeView idle={phase === "lobby"} />
        </div>
    );
}
