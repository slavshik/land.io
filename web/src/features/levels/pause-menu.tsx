import { backToMenu, lobbyPhase, resumeGame } from "../lobby";
import { currentLevel } from "./level-state";
import styles from "./pause-menu.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** The level held: carry on, or leave for the start screen, banking the
 *  land this run has taken. */
export function PauseMenu() {
    const level = currentLevel.value;
    if (lobbyPhase.value !== "paused" || !level) return null;
    return (
        <div className={styles.backdrop} data-testid="pause-menu">
            <div className={styles.column}>
                <div className={styles.title}>PAUSED</div>
                <div className={styles.level}>
                    LEVEL {level.id} · {level.name.toUpperCase()}
                </div>
                <div className={styles.buttons}>
                    <button className={`${buttons.btn} ${buttons.primary}`} type="button" onClick={resumeGame} data-testid="resume">
                        <span className={buttons.text}>RESUME</span>
                    </button>
                    <button className={`${buttons.btn} ${buttons.secondary}`} type="button" onClick={backToMenu} data-testid="exit">
                        <span className={buttons.text}>EXIT</span>
                    </button>
                </div>
                <div className={styles.note}>Exit keeps the land this run has taken.</div>
            </div>
        </div>
    );
}
