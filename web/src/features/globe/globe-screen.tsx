import { useEffect, useState } from "preact/hooks";
import { lobbyPhase } from "../lobby";
import { globeDived } from "./globe-state";
import { GlobeView } from "./globe-view";
import styles from "./globe.module.css";

/** How long the globe takes to fade out once a level's game takes over. */
const CLOSE_MS = 450;

/**
 * The globe: behind the start screen, turning slowly (idle), then the level
 * select. After Play it stays dived in while smoke closes over it and the
 * level loads behind the smoke; it is gone when the smoke clears on the
 * level's opening view. Its code ships with the game (a separate chunk made
 * the bundler keep all of three.js in the main one); only its country data
 * loads on first open.
 */
export function GlobeScreen() {
    const phase = lobbyPhase.value;
    const open = phase === "lobby" || phase === "globe" || (phase === "joining" && globeDived.value);
    const [shown, setShown] = useState(open);
    const [closing, setClosing] = useState(false);

    useEffect(() => {
        if (open) {
            setShown(true);
            setClosing(false);
            return;
        }
        // After a dive the level comes out of smoke: the globe is already
        // hidden behind it, so it goes at once rather than fading.
        const dived = globeDived.peek();
        globeDived.value = false;
        if (!shown) return;
        if (dived) {
            setShown(false);
            setClosing(false);
            return;
        }
        setClosing(true);
        const t = setTimeout(() => {
            setShown(false);
            setClosing(false);
        }, CLOSE_MS);
        return () => clearTimeout(t);
    }, [open]);

    if (!shown) return null;
    return (
        <div className={`${styles.screen} ${closing ? styles.closing : ""}`} data-testid="globe">
            <GlobeView idle={phase === "lobby"} />
        </div>
    );
}
