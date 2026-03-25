import * as THREE from "three";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { keyboardDirection } from "./input";
import { joystickDirection } from "./ui/joystick";
import { mountUI } from "./ui";
import { emitDeath } from "./death-events";
import type { FpsMeter as FpsMeterType } from "./fps-meter";
import { parseGameParams } from "./url-params";

const RESPAWN_DELAY = 1.0;
const PLAYER_HEADER = 13; // floats per player in header buffer

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    const gameParams = parseGameParams();

    const worker = new Worker(new URL("./game-worker.ts", import.meta.url), { type: "module" });

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    mountUI();

    // --- Frame data (accumulated) ---
    let frameReady = false;
    let frameAlive = true;
    let frameDt = 0;
    let framePCount = 0;
    let frameHeaders: Float32Array | null = null;
    let frameTrails: Float32Array | null = null;
    let frameGrooves: Float32Array | null = null;
    // ray debug now renderer-side (no WASM data needed)
    // Accumulated zone + grid data (persists until consumed by render)
    const pendingZones = new Map<
        number,
        { data: Float32Array; offset: number; len: number; color: number }
    >();
    let pendingGridData: Uint8Array | null = null;

    worker.addEventListener("message", (e: MessageEvent) => {
        const msg = e.data;
        if (msg.type === "frame") {
            frameReady = true;
            frameAlive = msg.alive;
            frameDt = msg.dt;
            framePCount = msg.pCount;
            frameHeaders = msg.headers ?? null;
            frameTrails = msg.trails ?? null;
            frameGrooves = msg.grooves ?? null;
            // frameRayDebug removed — rays now rendered from position+angle

            // Accumulate zone data
            if (msg.headers) {
                let zoneOff = 0;
                for (let i = 0; i < msg.pCount; i++) {
                    const h = i * PLAYER_HEADER;
                    const id = msg.headers[h];
                    const zLen = msg.headers[h + 8];
                    const color = msg.headers[h + 6];
                    if (zLen > 0 && msg.zones) {
                        pendingZones.set(id, {
                            data: msg.zones,
                            offset: zoneOff,
                            len: zLen,
                            color
                        });
                        zoneOff += zLen;
                    } else if (zLen < 0) {
                        // Zone cleared (player died)
                        pendingZones.set(id, {
                            data: new Float32Array(0),
                            offset: 0,
                            len: 0,
                            color
                        });
                    }
                }
            }

            if (msg.gridDirty && msg.gridData) {
                pendingGridData = msg.gridData;
            }
        }
    });

    // Wait for worker ready
    const { gridSize, cellSize } = await new Promise<{ gridSize: number; cellSize: number }>(
        resolve => {
            worker.addEventListener("message", function handler(e) {
                if (e.data.type === "ready") {
                    worker.removeEventListener("message", handler);
                    resolve(e.data);
                }
            });
            worker.postMessage({ type: "init", bots: gameParams.bots });
        }
    );

    const renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer);
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);

    let fpsMeter: FpsMeterType | null = null;
    if (import.meta.env.DEV) {
        const { FpsMeter } = await import("./fps-meter");
        fpsMeter = new FpsMeter();
    }

    // Minimap toggle (M key) + dev debug keys
    renderer.setMinimapVisible(true); // on by default
    window.addEventListener("keydown", e => {
        if (e.key.toLowerCase() === "m") {
            renderer.setMinimapVisible(!renderer.isMinimapVisible());
        }
        if (import.meta.env.DEV && e.key.toLowerCase() === "r") {
            renderer.setRaysVisible(!renderer.isRaysVisible());
        }
    });

    const prevDying = new Map<number, boolean>();
    let respawnTimer = -1;
    const timer = new THREE.Timer();

    function loop(timestamp: number = 0) {
        requestAnimationFrame(loop);
        timer.update(timestamp);
        const dt = Math.min(timer.getDelta(), 0.05);

        // Send input + tick to worker
        const joy = joystickDirection.value;
        const kb = keyboardDirection.value;
        const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
        if (dx !== 0 || dy !== 0) {
            worker.postMessage({ type: "input", angle: Math.atan2(-dy, -dx) });
        }
        worker.postMessage({ type: "tick", dt });

        // Respawn logic
        if (!frameAlive) {
            if (respawnTimer < 0) respawnTimer = RESPAWN_DELAY;
            respawnTimer -= dt;
            if (respawnTimer <= 0) {
                worker.postMessage({ type: "respawn" });
                respawnTimer = -1;
            }
        }

        // Render latest frame
        if (!frameReady || !frameHeaders) {
            renderer.render(followCam.camera);
            if (import.meta.env.DEV) fpsMeter?.tick();
            return;
        }

        let camTarget: { x: number; y: number } | null = null;

        if (import.meta.env.DEV) fpsMeter?.mark("update");
        for (let i = 0; i < framePCount; i++) {
            const h = i * PLAYER_HEADER;
            const id = frameHeaders[h];
            const x = frameHeaders[h + 1];
            const y = frameHeaders[h + 2];
            const angle = frameHeaders[h + 3];
            const alive = frameHeaders[h + 4] > 0.5;
            const dyingProgress = frameHeaders[h + 5];
            const color = frameHeaders[h + 6];
            const trailLen = frameHeaders[h + 7]; // in floats
            const trailOffset = frameHeaders[h + 9];
            const grooveOffset = frameHeaders[h + 10];
            const grooveLen = frameHeaders[h + 11]; // in floats
            // const hunting = frameHeaders[h + 12] > 0.5;

            renderer.ensurePlayer(id, color);
            renderer.updatePlayerTransform(id, x, y, angle, alive);
            // renderer.setPlayerHunting(id, hunting);

            // Bot ray debug — renderer-side, from position + angle (skip player 1 = human)
            if (id !== 1) {
                renderer.updatePlayerRays(id, x, y, angle, alive);
            }

            // Trail — use sub-view into shared trail buffer
            const grooveView =
                grooveLen > 0 && frameGrooves
                    ? frameGrooves.subarray(grooveOffset, grooveOffset + grooveLen)
                    : null;
            if (trailLen > 0 && frameTrails) {
                const trailView = frameTrails.subarray(trailOffset, trailOffset + trailLen);
                renderer.updateTrail(id, trailView, trailLen / 2, grooveView);
            } else {
                renderer.updateTrail(id, null, 0, null);
            }
            renderer.setTrailOpacity(id, 1.0 - dyingProgress);

            // Zone (accumulated)
            const pz = pendingZones.get(id);
            if (pz) {
                if (pz.len >= 6) {
                    const zoneView = pz.data.subarray(pz.offset, pz.offset + pz.len);
                    renderer.updateZonePolygon(id, zoneView, pz.len / 2, pz.color);
                } else {
                    renderer.clearZonePolygon(id);
                }
                pendingZones.delete(id);
            }

            // Death detection
            const isDying = dyingProgress > 0 || !alive;
            const wasDying = prevDying.get(id) ?? false;
            if (!wasDying && isDying) emitDeath(x, y, color);
            prevDying.set(id, isDying);

            if (id === 1 && alive) camTarget = { x, y };
        }

        if (import.meta.env.DEV) fpsMeter?.measure("update");

        // Bot ray debug — now handled per-player in the loop above (renderer-side)

        if (import.meta.env.DEV) fpsMeter?.mark("cutouts");
        renderer.updateZoneCutouts();
        if (import.meta.env.DEV) fpsMeter?.measure("cutouts");

        if (pendingGridData) {
            renderer.updateZoneGrid(pendingGridData);
            pendingGridData = null;
        }

        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }
        if (import.meta.env.DEV) fpsMeter?.mark("render");
        renderer.render(followCam.camera);
        if (import.meta.env.DEV) fpsMeter?.measure("render");
        if (import.meta.env.DEV) fpsMeter?.tick();
    }

    loop();
}

start();
