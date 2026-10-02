import { backToMenu, joinGame, lobbyPhase } from "../lobby";
import { LEVELS } from "./level-table";
import { levelWin } from "./level-state";
import { winCardShown } from "./win-celebration";
import styles from "./level-won.module.css";
import buttons from "../../shared/ui/buttons.module.css";

/** A won level: the share it took, then on to the next or back to the menu.
 *  Fades in after the celebration on the field. */
export function LevelWon() {
    const win = levelWin.value;
    if (lobbyPhase.value !== "won" || !win || !winCardShown.value) return null;
    const last = win.level.id >= LEVELS.length;
    return (
        <div className={styles.backdrop} data-testid="level-won">
            <div className={styles.column}>
                <div className={styles.titleWrap}>
                    <div className={styles.title}>WIN!</div>
                </div>
                <div className={styles.summary}>
                    <span>LEVEL {win.level.id}</span>
                    <span className={styles.share}>{(win.share * 100).toFixed(1)}%</span>
                </div>
                <div className={styles.buttons}>
                    <button
                        className={`${buttons.btn} ${buttons.primary}`}
                        type="button"
                        onClick={joinGame}
                        data-testid="level-next"
                    >
                        <span className={buttons.text}>{last ? "PLAY AGAIN" : "NEXT LEVEL"}</span>
                    </button>
                    <button
                        className={`${buttons.btn} ${buttons.secondary}`}
                        type="button"
                        onClick={backToMenu}
                        data-testid="level-menu"
                    >
                        <span className={buttons.text}>MENU</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
