import { lobbyPhase, pauseGame } from "../lobby";
import { currentLevel, levelBanked, levelShare, levelStart } from "./level-state";
import { runCredit } from "./progress";
import styles from "./level-hud.module.css";

/** Whole percent, rounded down: 99.9% is not yet conquered. */
function percent(fill: number): string {
    return `${Math.floor(fill * 100 + 1e-6)}%`;
}

/**
 * The level and its country's fill: "LEVEL 3", a bar of what earlier runs
 * banked and, after it, what this run has captured so far, and the total.
 */
export function LevelHud() {
    const level = currentLevel.value;
    const phase = lobbyPhase.value;
    if (!level || (phase !== "playing" && phase !== "paused" && phase !== "won")) return null;
    const banked = levelBanked.value;
    const start = levelStart.value;
    const run = start < 0 ? 0 : Math.min(1 - banked, runCredit(level, levelShare.value - start));
    return (
        <div className={styles.chip} data-testid="level-hud">
            <button type="button" className={styles.pause} onClick={pauseGame} aria-label="Pause" data-testid="pause">
                <i />
                <i />
            </button>
            <span className={styles.level}>LEVEL {level.id}</span>
            <div className={styles.bar}>
                <div className={styles.banked} style={{ width: `${banked * 100}%` }} />
                <div className={styles.run} style={{ width: `${run * 100}%` }} />
            </div>
            <span className={styles.share} data-testid="level-share">
                {percent(banked + run)}
            </span>
        </div>
    );
}
