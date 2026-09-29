import { backToMenu, joinGame, lobbyPhase } from "./phase";
import { gameOver } from "./life-stats";
import { hex } from "../../shared/lib/hex-color";
import styles from "./game-over.module.css";
import buttons from "../../shared/ui/buttons.module.css";

const TITLES = {
    cut: "SPLAT.",
    self: "OOPS."
} as const;

/** m:ss */
function clock(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** After a death: what happened, how the life went, and the way back in. */
export function GameOver() {
    const over = gameOver.value;
    if (lobbyPhase.value !== "over" || !over) return null;
    const stats = [
        { value: `${(over.bestShare * 100).toFixed(1)}%`, label: "Best area", color: "var(--cyan)" },
        { value: String(over.kills), label: "Kills", color: "var(--pink)" },
        { value: String(over.skulls), label: "Skulls", color: "var(--red)" },
        { value: String(over.coins), label: "Coins", color: "var(--yellow)" },
        { value: clock(over.aliveMs), label: "Alive", color: "var(--cyan)" }
    ];
    return (
        <div className={styles.backdrop} data-testid="game-over">
            <div className={styles.column}>
                <div className={styles.titleWrap}>
                    <div className={styles.title}>{TITLES[over.cause]}</div>
                </div>
                <div className={styles.cause}>
                    {over.cause === "cut" ? (
                        <>
                            <span className={styles.killer} style={`--c: ${hex(over.killerColor)}`}>
                                {over.killerName}
                            </span>
                            <span>cut your trail</span>
                        </>
                    ) : (
                        <span>You ran into your own trail</span>
                    )}
                </div>
                <div className={styles.stats}>
                    {stats.map(stat => (
                        <div key={stat.label} className={styles.stat}>
                            <span className={styles.value} style={`--c: ${stat.color}`}>
                                {stat.value}
                            </span>
                            <span className={styles.label}>{stat.label}</span>
                        </div>
                    ))}
                </div>
                <div className={styles.buttons}>
                    <button
                        className={`${buttons.btn} ${buttons.primary} ${styles.again}`}
                        type="button"
                        onClick={joinGame}
                        data-testid="play-again"
                    >
                        <span className={buttons.text}>PLAY AGAIN</span>
                    </button>
                    <button
                        className={`${buttons.btn} ${buttons.secondary} ${styles.menu}`}
                        type="button"
                        onClick={backToMenu}
                        data-testid="menu"
                    >
                        <span className={buttons.text}>MENU</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
