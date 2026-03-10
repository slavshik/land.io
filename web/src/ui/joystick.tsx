import {signal} from "@preact/signals";
import {useRef} from "preact/hooks";
import type {Vec2} from "../input";

const SENS_MIN_DISTANCE = 5;
const JOYSTICK_RADIUS = 60;
const JOYSTICK_KNOB_RADIUS = 25;

export const joystickDirection = signal<Vec2>([0, 0]);

export function Joystick() {
    const pointerId = useRef(-1);
    const startPos = useRef<Vec2>([0, 0]);
    const baseRef = useRef<HTMLDivElement>(null);
    const knobRef = useRef<HTMLDivElement>(null);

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
            style="position:fixed;inset:0;z-index:10;touch-action:none;"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
        >
            <div
                ref={baseRef}
                style={`position:absolute;width:${JOYSTICK_RADIUS * 2}px;height:${JOYSTICK_RADIUS * 2}px;border-radius:50%;background:rgba(255,255,255,0.1);border:2px solid rgba(255,255,255,0.2);display:none;transform:translate(-50%,-50%);pointer-events:none;`}
            >
                <div
                    ref={knobRef}
                    style={`position:absolute;width:${JOYSTICK_KNOB_RADIUS * 2}px;height:${JOYSTICK_KNOB_RADIUS * 2}px;border-radius:50%;background:rgba(255,255,255,0.3);left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;`}
                />
            </div>
        </div>
    );
}
