import { useEffect, useRef } from "preact/hooks";
import { captureEvents, formatShare, removeCapture, type CaptureEvent } from "../capture-events";
import { worldToScreen } from "./world-to-screen";
import styles from "./capture-popups.module.css";

const ANIMATION_DURATION = 1200; // ms, matches the CSS animation

/** "+3.1% → 12.4%" over the spot the human closed its loop, floating up. */
function CapturePopup({ event }: { event: CaptureEvent }) {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const timeout = setTimeout(() => removeCapture(event.id), ANIMATION_DURATION);
        return () => clearTimeout(timeout);
    }, [event.id]);

    // Tracks the world point as the camera moves; translate3d keeps it off layout.
    useEffect(() => {
        let raf: number;
        function updatePos() {
            if (!ref.current) return;
            const pos = worldToScreen(event.worldX, event.worldY);
            if (pos) {
                ref.current.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
                ref.current.style.display = "";
            } else {
                ref.current.style.display = "none";
            }
            raf = requestAnimationFrame(updatePos);
        }
        updatePos();
        return () => cancelAnimationFrame(raf);
    }, [event.worldX, event.worldY]);

    return (
        <div ref={ref} className={styles.popupPos}>
            <div className={styles.popup} data-testid="capture-popup">
                <span className={styles.gain}>+{formatShare(event.gain)}</span>
                <span className={styles.arrow}>→</span>
                <span className={styles.total}>{formatShare(event.total)}</span>
            </div>
        </div>
    );
}

export function CapturePopups() {
    const events = captureEvents.value;
    return (
        <div className={styles.container}>
            {events.map(evt => (
                <CapturePopup key={evt.id} event={evt} />
            ))}
        </div>
    );
}
