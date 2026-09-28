import { useEffect, useRef } from "preact/hooks";
import { captureEvents, formatShare, removeCapture, type CaptureEvent } from "../capture-events";
import { worldToScreen } from "./world-to-screen";
import styles from "./capture-popups.module.css";

const ANIMATION_DURATION = 3000; // ms, matches the CSS animation
/** Above the human's name tag: the tag's own height and lift, plus 76px. */
const LIFT = 136;
/** Gap between popups that are up at the same time. */
const STACK = 40;

/** "+3.1%" over the spot the human closed its loop, popping then floating up. */
function CapturePopup({ event, slot }: { event: CaptureEvent; slot: number }) {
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
                ref.current.style.transform = `translate3d(${pos.x}px, ${pos.y - LIFT - slot * STACK}px, 0)`;
                ref.current.style.display = "";
            } else {
                ref.current.style.display = "none";
            }
            raf = requestAnimationFrame(updatePos);
        }
        updatePos();
        return () => cancelAnimationFrame(raf);
    }, [event.worldX, event.worldY, slot]);

    return (
        <div ref={ref} className={styles.popupPos}>
            <div className={styles.popup} data-testid="capture-popup">
                +{formatShare(event.gain)}
            </div>
        </div>
    );
}

export function CapturePopups() {
    const events = captureEvents.value;
    return (
        <div className={styles.container}>
            {events.map((evt, i) => (
                <CapturePopup key={evt.id} event={evt} slot={i} />
            ))}
        </div>
    );
}
