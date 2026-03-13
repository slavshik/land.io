import { useEffect, useRef } from "preact/hooks";
import { deathEvents, removeDeath, type DeathEvent } from "../death-events";
import { getCamera } from "../camera";
import * as THREE from "three";

const SKULL_PATH = "M 48 17 L 32 28 L 18 43 L 8 61 L 3 75 L 0 90 L 0 123 L 5 141 L 11 154 L 26 175 L 38 186 L 66 204 L 66 221 L 68 230 L 72 239 L 77 243 L 84 244 L 90 241 L 98 226 L 103 238 L 112 244 L 123 239 L 129 226 L 133 236 L 140 243 L 151 242 L 155 238 L 161 226 L 164 235 L 170 242 L 177 244 L 181 243 L 185 240 L 190 231 L 193 205 L 217 191 L 240 170 L 248 159 L 258 138 L 262 121 L 262 91 L 258 70 L 248 47 L 234 30 L 216 17 L 199 9 L 165 1 L 98 1 L 74 6 Z M 130 130 L 133 130 L 137 134 L 150 154 L 151 159 L 146 166 L 139 165 L 130 158 L 123 164 L 118 166 L 113 165 L 110 161 L 111 151 L 115 145 Z M 179 74 L 188 72 L 204 77 L 216 87 L 225 101 L 230 115 L 231 132 L 227 142 L 217 151 L 206 155 L 191 154 L 183 149 L 176 142 L 166 125 L 162 111 L 163 93 L 167 84 Z M 84 72 L 94 77 L 103 90 L 105 99 L 105 109 L 103 118 L 93 138 L 81 150 L 72 154 L 59 154 L 47 149 L 39 141 L 36 134 L 36 117 L 42 99 L 50 87 L 63 76 L 73 72 Z";

const ANIMATION_DURATION = 1500; // ms

/** Project game world (x, y) to screen pixel coordinates via Three.js camera */
function worldToScreen(worldX: number, worldY: number): { x: number; y: number } | null {
    const cam = getCamera();
    if (!cam) return null;
    // Game world 2D (x, y) maps to 3D (x, 0, y)
    const v = new THREE.Vector3(worldX, 0.5, worldY);
    v.project(cam);
    // Check if behind camera
    if (v.z > 1) return null;
    return {
        x: (v.x * 0.5 + 0.5) * window.innerWidth,
        y: (0.5 - v.y * 0.5) * window.innerHeight,
    };
}

function SkullIcon({ event }: { event: DeathEvent }) {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        // Remove after animation completes
        const timeout = setTimeout(() => removeDeath(event.id), ANIMATION_DURATION);
        return () => clearTimeout(timeout);
    }, [event.id]);

    // Update position each frame to follow camera movement
    useEffect(() => {
        let raf: number;
        function updatePos() {
            if (!ref.current) return;
            const pos = worldToScreen(event.worldX, event.worldY);
            if (pos) {
                ref.current.style.left = pos.x + "px";
                ref.current.style.top = pos.y + "px";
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
        <div
            ref={ref}
            class="death-skull"
            style={{ position: "fixed", pointerEvents: "none" }}
        >
            <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 263 245"
                width="38"
                height="38"
                style={{ fill: event.color }}
            >
                <path d={SKULL_PATH} fill-rule="evenodd" />
            </svg>
        </div>
    );
}

export function DeathSkulls() {
    const events = deathEvents.value;
    return (
        <div style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 20 }}>
            <style>{`
                .death-skull {
                    transform: translate(-50%, -50%) scale(0);
                    opacity: 0;
                    animation: skull-anim ${ANIMATION_DURATION}ms ease-out forwards;
                    z-index: 20;
                    filter: drop-shadow(0 0 6px rgba(0,0,0,0.5));
                }
                @keyframes skull-anim {
                    0% {
                        opacity: 0;
                        transform: translate(-50%, -50%) scale(0.3);
                    }
                    15% {
                        opacity: 1;
                        transform: translate(-50%, -50%) scale(1.2);
                    }
                    25% {
                        transform: translate(-50%, -50%) scale(1.0);
                    }
                    60% {
                        opacity: 1;
                        transform: translate(-50%, -50%) scale(1.0);
                    }
                    100% {
                        opacity: 0;
                        transform: translate(-50%, -100%) scale(0.8);
                    }
                }
            `}</style>
            {events.map(evt => (
                <SkullIcon key={evt.id} event={evt} />
            ))}
        </div>
    );
}
