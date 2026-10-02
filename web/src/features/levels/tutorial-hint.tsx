import { lobbyPhase } from "../lobby";
import { currentLevel } from "./level-state";
import { tutorialStep, type TutorialStep } from "./tutorial";
import styles from "./tutorial-hint.module.css";

/** Touch screens steer by dragging; the rest by keys. */
const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

function text(step: TutorialStep, winShare: number): [string, string?] | null {
    switch (step) {
        case "steer":
            return touch ? ["DRAG TO STEER"] : ["STEER WITH ARROWS OR WASD"];
        case "leave":
            return ["LEAVE YOUR LAND", "and draw a loop outside it"];
        case "return":
            return ["BACK TO YOUR LAND!", "to claim the loop. Don't cross your trail"];
        case "goal":
            return ["NICE!", `Claim ${Math.round(winShare * 100)}% of the field to win`];
        default:
            return null;
    }
}

/** Level 1's hint sticker, above the player. */
export function TutorialHint() {
    const step = tutorialStep.value;
    const level = currentLevel.value;
    if (!step || !level || lobbyPhase.value !== "playing") return null;
    const lines = text(step, level.winShare);
    if (!lines) return null;
    return (
        // Keyed by step, so each new hint pops in.
        <div key={step} className={styles.hint} data-testid="tutorial-hint" data-step={step}>
            <span className={styles.title}>{lines[0]}</span>
            {lines[1] && <span className={styles.sub}>{lines[1]}</span>}
        </div>
    );
}
