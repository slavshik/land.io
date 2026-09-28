import { leaderboard } from "../leaderboard";
import { formatShare } from "../capture-events";
import styles from "./leaderboard.module.css";

function hex(color: number): string {
    return `#${color.toString(16).padStart(6, "0")}`;
}

/** Top players by field share, with the human's own row always last. */
export function Leaderboard() {
    const rows = leaderboard.value;
    if (rows.length === 0) return null;
    return (
        <ol className={styles.board} data-testid="leaderboard">
            {rows.map(row => (
                <li
                    key={row.id}
                    className={row.isYou ? `${styles.row} ${styles.you}` : styles.row}
                    style={`--row-color: ${hex(row.color)}`}
                    data-testid={row.isYou ? "leaderboard-you" : undefined}
                >
                    <span className={styles.rank}>{row.rank}</span>
                    <span className={styles.share}>{formatShare(row.share)}</span>
                    <span className={styles.name}>{row.isYou ? "You" : `Bot ${row.id}`}</span>
                </li>
            ))}
        </ol>
    );
}
