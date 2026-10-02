import { useEffect, useState } from "preact/hooks";
import { lobbyPhase } from "../lobby";
import { GlobeView } from "./globe-view";
import styles from "./globe.module.css";

/** How long the globe takes to fade out once a level starts. */
const CLOSE_MS = 450;

/**
 * The globe screen while the lobby phase is `globe`, fading out after. Its
 * code ships with the game (a separate chunk made the bundler keep all of
 * three.js in the main one); only its country data loads on first open.
 */
export function GlobeScreen() {
    const open = lobbyPhase.value === "globe";
    const [shown, setShown] = useState(open);
    const [closing, setClosing] = useState(false);

    useEffect(() => {
        if (open) {
            setShown(true);
            setClosing(false);
            return;
        }
        if (!shown) return;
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
            <GlobeView />
        </div>
    );
}
