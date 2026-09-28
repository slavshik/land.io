import { backToMenu, joinGame, lobbyPhase } from "../lobby";
import { gameOver } from "../life-stats";
import styles from "./game-over.module.css";
import buttons from "./buttons.module.css";

const TITLES = {
    cut: "SPLAT!",
    self: "OOPS!"
} as const;

function line(cause: "cut" | "self", killer: string): string {
    return cause === "cut" ? `${killer} cut your trail` : "You ran into your own trail";
}

/** m:ss */
function clock(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** After a death: what happened, how the life went, and the way back in. */
export function GameOver() {
    const over = gameOver.value;
    if (lobbyPhase.value !== "over" || !over) return null;
    return (
        <div className={styles.backdrop} data-testid="game-over">
            <div className={styles.card}>
                <div className={styles.title}>{TITLES[over.cause]}</div>
                <div className={styles.line}>{line(over.cause, over.killerName)}</div>
                <div className={styles.stats}>
                    <div className={styles.stat}>
                        <span className={styles.value} style="color: var(--yellow)">
                            {(over.bestShare * 100).toFixed(1)}%
                        </span>
                        <span className={styles.label}>Best area</span>
                    </div>
                    <div className={styles.stat}>
                        <span className={styles.value} style="color: var(--pink)">
                            {over.kills}
                        </span>
                        <span className={styles.label}>Kills</span>
                    </div>
                    <div className={styles.stat}>
                        <span className={styles.value} style="color: var(--teal)">
                            {clock(over.aliveMs)}
                        </span>
                        <span className={styles.label}>Alive</span>
                    </div>
                </div>
                <button
                    className={`${buttons.btn} ${buttons.play} ${styles.again}`}
                    type="button"
                    onClick={joinGame}
                    data-testid="play-again"
                >
                    <span className={buttons.gloss} />
                    <span className={buttons.label}>PLAY AGAIN</span>
                </button>
                <button
                    className={`${buttons.btn} ${buttons.secondary}`}
                    type="button"
                    onClick={backToMenu}
                    data-testid="menu"
                >
                    <span className={buttons.label}>Menu</span>
                </button>
            </div>
        </div>
    );
}
