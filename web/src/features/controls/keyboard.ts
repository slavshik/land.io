import { isTyping } from "./typing";

interface KeyboardActions {
    toggleMinimap: () => void;
    requestSnapshot: () => void;
    reportBug?: () => void;
    toggleRays?: () => void;
    /** Escape: pause or resume a level. */
    togglePause?: () => void;
}

/**
 * Bind all keyboard shortcuts. Ignores key repeats for action keys.
 */
export function bindKeyboard(actions: KeyboardActions) {
    window.addEventListener("keydown", e => {
        if (e.repeat || isTyping(e)) return;

        switch (e.key.toLowerCase()) {
            case "m":
                actions.toggleMinimap();
                break;
            case "b":
                actions.reportBug?.();
                break;
            case "escape":
                actions.togglePause?.();
                break;
        }

        if (e.key === "S" && e.shiftKey) {
            actions.requestSnapshot();
        }
    });
}

/**
 * Bind debug-only keyboard shortcuts (ray debug toggle). Call behind `__DEBUG__`.
 */
export function bindDevKeyboard(actions: { toggleRays: () => void }) {
    window.addEventListener("keydown", e => {
        if (e.repeat || isTyping(e)) return;
        if (e.key.toLowerCase() === "r") {
            actions.toggleRays();
        }
    });
}
