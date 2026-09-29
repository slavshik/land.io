import { leaderboard, playersOnField } from "./standings";
import { hex } from "../../shared/lib/hex-color";
import styles from "./leaderboard.module.css";

/**
 * Top five by field share on a cream card under a red halftone header, with
 * the human's row in yellow, poking out of the card, added sixth when it is
 * not among them. Phones show the top three (see the CSS).
 */
export function Leaderboard() {
    const rows = leaderboard.value;
    if (rows.length === 0) return null;
    const count = playersOnField.value;
    return (
        <div className={styles.board} data-testid="leaderboard">
            <div className={styles.head}>
                <span className={styles.title}>LEADERBOARD</span>
                <span className={styles.count}>
                    {count} {count === 1 ? "PLAYER" : "PLAYERS"}
                </span>
            </div>
            <ol className={styles.rows}>
                {rows.map(row => (
                    <li
                        key={row.id}
                        className={row.isYou ? `${styles.row} ${styles.you}` : styles.row}
                        style={`--c: ${hex(row.color)}`}
                        data-rank={row.rank}
                        data-testid={row.isYou ? "leaderboard-you" : "leaderboard-row"}
                    >
                        <span className={styles.rank}>{row.rank}</span>
                        <span className={styles.swatch} />
                        <span className={styles.name}>
                            {row.name}
                            {row.isYou && <span className={styles.youTag}> (you)</span>}
                        </span>
                        <span className={styles.pct}>{(row.share * 100).toFixed(1)}%</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}
