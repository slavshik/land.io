import { lobbyPhase } from "../lobby";
import { currentLevel, levelShare } from "./level-state";
import styles from "./level-hud.module.css";

/** Whole percent, rounded down: 69.9% held is not yet 70%. */
function percent(share: number): string {
    return `${Math.floor(share * 100 + 1e-6)}%`;
}

/** The level and how far its target is: "LEVEL 3", a bar, "54% / 75%". */
export function LevelHud() {
    const level = currentLevel.value;
    const phase = lobbyPhase.value;
    if (!level || (phase !== "playing" && phase !== "won")) return null;
    const share = levelShare.value;
    const fill = Math.min(1, share / level.winShare);
    return (
        <div className={styles.chip} data-testid="level-hud">
            <span className={styles.level}>LEVEL {level.id}</span>
            <div className={styles.bar}>
                <div className={styles.fill} style={{ width: `${fill * 100}%` }} />
            </div>
            <span className={styles.share} data-testid="level-share">
                {percent(share)} / {percent(level.winShare)}
            </span>
        </div>
    );
}
