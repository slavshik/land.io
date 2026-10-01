import { useEffect, useRef } from "preact/hooks";
import { worldToScreen } from "../../core/scene/world-to-screen";
import { captureEvents, formatShare, removeCapture, type CaptureEvent } from "./capture-events";
import styles from "./capture-popups.module.css";

const ANIMATION_DURATION = 3000; // ms, matches the CSS animation
/** The text sits above the human's name tag: the tag's height and lift, plus 76px. */
const LIFT = 136;
/** Gap between popups that are up at the same time. */
const STACK = 40;

/**
 * "+3.1%" over the human after a capture, popping then floating up, with a
 * halftone star flashing out from the cube.
 */
function CapturePopup({ event, slot }: { event: CaptureEvent; slot: number }) {
    const textRef = useRef<HTMLDivElement>(null);
    const flashRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const timeout = setTimeout(() => removeCapture(event.id), ANIMATION_DURATION);
        return () => clearTimeout(timeout);
    }, [event.id]);

    // Tracks the world point as the camera moves; translate3d keeps it off layout.
    useEffect(() => {
        let raf: number;
        function updatePos() {
            const text = textRef.current;
            const flash = flashRef.current;
            if (!text || !flash) return;
            const pos = worldToScreen(event.worldX, event.worldY);
            const display = pos ? "" : "none";
            text.style.display = display;
            flash.style.display = display;
            if (pos) {
                text.style.transform = `translate3d(${pos.x}px, ${pos.y - LIFT - slot * STACK}px, 0)`;
                flash.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
            }
            raf = requestAnimationFrame(updatePos);
        }
        updatePos();
        return () => cancelAnimationFrame(raf);
    }, [event.worldX, event.worldY, slot]);

    return (
        <>
            <div ref={flashRef} className={styles.pos}>
                <div className={styles.flash}>
                    <i />
                </div>
            </div>
            <div ref={textRef} className={styles.pos}>
                <div className={styles.popup} data-testid="capture-popup">
                    +{formatShare(event.gain)}
                </div>
            </div>
        </>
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
