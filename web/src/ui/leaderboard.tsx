import { leaderboard, playersOnField } from "../leaderboard";
import { hex } from "./candy-color";
import styles from "./leaderboard.module.css";

const MEDALS = ["var(--medal-1)", "var(--medal-2)", "var(--medal-3)"];

/**
 * Top five by field share, each row filled in proportion to the leader, with
 * the human's own row added sixth when it is not among them. Mobile shows the
 * top three (see the CSS).
 */
export function Leaderboard() {
    const rows = leaderboard.value;
    if (rows.length === 0) return null;
    const lead = rows[0].share || 1;
    const count = playersOnField.value;
    return (
        <div className={styles.board} data-testid="leaderboard">
            <div className={styles.head}>
                <span className={styles.title}>Leaderboard</span>
                <span className={styles.count}>
                    {count} {count === 1 ? "player" : "players"}
                </span>
            </div>
            <ol className={styles.rows}>
                {rows.map(row => (
                    <li
                        key={row.id}
                        className={row.isYou ? `${styles.row} ${styles.you}` : styles.row}
                        style={`--c: ${hex(row.color)}; --fill: ${Math.min(100, (row.share / lead) * 100)}%; --medal: ${MEDALS[row.rank - 1] ?? "var(--medal-n)"}`}
                        data-rank={row.rank}
                        data-testid={row.isYou ? "leaderboard-you" : "leaderboard-row"}
                    >
                        <span className={styles.fill} />
                        <span className={styles.rank}>{row.rank}</span>
                        <span className={styles.name}>{row.name}</span>
                        <span className={styles.pct}>{(row.share * 100).toFixed(1)}%</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}
