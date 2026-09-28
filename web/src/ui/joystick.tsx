import {signal} from "@preact/signals";
import {useEffect, useRef} from "preact/hooks";
import type {Vec2} from "../input";
import styles from "./joystick.module.css";

const SENS_MIN_DISTANCE = 5;
const JOYSTICK_RADIUS = 60;
const JOYSTICK_KNOB_RADIUS = 25;

export const joystickDirection = signal<Vec2>([0, 0]);

export function Joystick() {
    const pointerId = useRef(-1);
    const startPos = useRef<Vec2>([0, 0]);
    const baseRef = useRef<HTMLDivElement>(null);
    const knobRef = useRef<HTMLDivElement>(null);

    // Hidden mid-drag (back to the lobby): let go, so the next life does not
    // start steering from a stale direction.
    useEffect(() => () => {
        joystickDirection.value = [0, 0];
    }, []);

    function onPointerDown(e: PointerEvent) {
        if (pointerId.current !== -1) return;
        pointerId.current = e.pointerId;
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        startPos.current = [e.clientX, e.clientY];

        const base = baseRef.current!;
        base.style.display = "block";
        base.style.left = e.clientX + "px";
        base.style.top = e.clientY + "px";
        knobRef.current!.style.transform = "translate(-50%, -50%)";
    }

    function onPointerMove(e: PointerEvent) {
        if (e.pointerId !== pointerId.current) return;

        const dx = e.clientX - startPos.current[0];
        const dy = e.clientY - startPos.current[1];
        const dist = Math.sqrt(dx ** 2 + dy ** 2);

        if (dist >= SENS_MIN_DISTANCE) {
            const nx = dx / dist;
            const ny = dy / dist;
            joystickDirection.value = [nx, ny];

            const clampedDist = Math.min(dist, JOYSTICK_RADIUS);
            knobRef.current!.style.transform = `translate(calc(-50% + ${nx * clampedDist}px), calc(-50% + ${ny * clampedDist}px))`;
        }
    }

    function onPointerUp(e: PointerEvent) {
        if (e.pointerId !== pointerId.current) return;
        pointerId.current = -1;
        joystickDirection.value = [0, 0];
        baseRef.current!.style.display = "none";
    }

    return (
        <div
            data-testid="joystick"
            className={styles.overlay}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
        >
            <div
                ref={baseRef}
                className={styles.base}
                style={{
                    "--joystick-radius": JOYSTICK_RADIUS,
                } as any}
            >
                <div
                    ref={knobRef}
                    className={styles.knob}
                    style={{
                        "--joystick-knob-radius": JOYSTICK_KNOB_RADIUS,
                    } as any}
                />
            </div>
        </div>
    );
}
