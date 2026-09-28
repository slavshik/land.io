import { humanScore } from "./collect-events";
import { SKULL_PATH } from "./icons";
import styles from "./score-chip.module.css";

/**
 * Top-left: the points this life has collected. Rerenders only when the
 * score changes; the number is keyed on it so each pickup replays the bump.
 */
export function ScoreChip() {
    const score = humanScore.value;
    return (
        <div className={styles.chip} data-testid="score">
            <svg className={styles.icon} viewBox="0 0 263 245" aria-hidden="true">
                <path d={SKULL_PATH} fill-rule="evenodd" />
            </svg>
            <span key={score} className={score > 0 ? styles.bump : styles.value}>
                {score}
            </span>
        </div>
    );
}
