import * as THREE from "three";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { keyboardDirection } from "./input";
import { joystickDirection } from "./ui/joystick";
import { mountUI } from "./ui";
import { emitDeath } from "./death-events";
import type { GridDebugOverlay as GridDebugOverlayType } from "./grid-debug";
import type { FpsMeter as FpsMeterType } from "./fps-meter";
import type { GameFrame } from "./game-worker";

const RESPAWN_DELAY = 1.0;

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    // Spawn game worker
    const worker = new Worker(
        new URL("./game-worker.ts", import.meta.url),
        { type: "module" }
    );

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    mountUI();

    // --- Frame buffer (set up BEFORE init to avoid race condition) ---
    let latestFrame: GameFrame | null = null;
    let latestAlive = true;
    let latestDt = 0;
    // Accumulate dirty flags + data across frames so render loop never misses them
    const pendingZones = new Map<number, { zone: Float32Array; count: number; color: number }>();
    let pendingGridData: Uint8Array | null = null;

    worker.addEventListener("message", (e: MessageEvent) => {
        if (e.data.type === "frame") {
            const frame: GameFrame = e.data.frame;
            // Accumulate zone dirty data
            for (const p of frame.players) {
                if (p.zoneDirty && p.zone) {
                    pendingZones.set(p.id, { zone: p.zone, count: p.zoneCount, color: p.color });
                }
            }
            if (frame.gridDirty && frame.gridData) {
                pendingGridData = frame.gridData;
            }
            latestFrame = frame;
            latestAlive = e.data.alive;
            latestDt = e.data.dt;
        }
    });

    // Wait for worker to initialize WASM and send grid info
    const { gridSize, cellSize } = await new Promise<{ gridSize: number; cellSize: number }>(
        resolve => {
            worker.addEventListener("message", function handler(e) {
                if (e.data.type === "ready") {
                    worker.removeEventListener("message", handler);
                    resolve(e.data);
                }
            });
            worker.postMessage({ type: "init" });
        }
    );

    const renderer = new Renderer(canvas, gridSize, cellSize);
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight);

    let gridDebug: GridDebugOverlayType | null = null;
    let fpsMeter: FpsMeterType | null = null;
    if (import.meta.env.DEV) {
        const { GridDebugOverlay } = await import("./grid-debug");
        gridDebug = new GridDebugOverlay(gridSize);
        const { FpsMeter } = await import("./fps-meter");
        fpsMeter = new FpsMeter();

        window.addEventListener("keydown", e => {
            if (e.key.toLowerCase() === "g" && gridDebug) {
                gridDebug.setVisible(!gridDebug.isVisible());
            }
            if (e.key.toLowerCase() === "r") {
                renderer.setRaysVisible(!renderer.isRaysVisible());
            }
        });
    }

    // Track death transitions
    const prevDying = new Map<number, boolean>();
    let alive = true;
    let respawnTimer = -1;

    // --- Input loop: send input to worker at 60fps ---
    function sendInput() {
        requestAnimationFrame(sendInput);
        const joy = joystickDirection.value;
        const kb = keyboardDirection.value;
        const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
        if (dx !== 0 || dy !== 0) {
            worker.postMessage({ type: "input", angle: Math.atan2(-dy, -dx) });
        }
    }
    sendInput();

    // --- Render loop ---
    function render() {
        requestAnimationFrame(render);

        const frame = latestFrame;
        if (!frame) return;

        alive = latestAlive;

        // Respawn logic
        if (!alive) {
            if (respawnTimer < 0) respawnTimer = RESPAWN_DELAY;
            respawnTimer -= latestDt;
            if (respawnTimer <= 0) {
                worker.postMessage({ type: "respawn" });
                respawnTimer = -1;
            }
        }

        // Update renderer from frame data
        let camTarget: { x: number; y: number } | null = null;

        for (const p of frame.players) {
            renderer.ensurePlayer(p.id, p.color);

            renderer.updatePlayerTransform(p.id, p.x, p.y, p.angle, p.alive);

            // Trail
            if (p.trailCount >= 2) {
                renderer.updateTrail(p.id, p.trail, p.trailCount);
            } else {
                renderer.updateTrail(p.id, null, 0);
            }
            renderer.setTrailOpacity(p.id, 1.0 - p.dyingProgress);

            // Zone (accumulated dirty data from worker)
            const pz = pendingZones.get(p.id);
            if (pz) {
                if (pz.count >= 3) {
                    renderer.updateZonePolygon(p.id, pz.zone, pz.count, pz.color);
                } else {
                    renderer.clearZonePolygon(p.id);
                }
                pendingZones.delete(p.id);
            }

            // Death detection
            const isDying = p.dyingProgress > 0 || !p.alive;
            const wasDying = prevDying.get(p.id) ?? false;
            if (!wasDying && isDying) {
                emitDeath(p.x, p.y, p.color);
            }
            prevDying.set(p.id, isDying);

            // Camera target (player id=1 = human)
            if (p.id === 1 && p.alive) {
                camTarget = { x: p.x, y: p.y };
            }
        }

        // Zone cutouts
        renderer.updateZoneCutouts();

        // Grid (accumulated)
        if (pendingGridData) {
            renderer.updateZoneGrid(pendingGridData);
            pendingGridData = null;
        }

        // Camera
        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }
        renderer.render(followCam.camera);
        if (import.meta.env.DEV) fpsMeter?.tick();
    }
    render();
}

start();
