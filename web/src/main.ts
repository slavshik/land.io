import * as THREE from "three";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { keyboardDirection } from "./input";
import { joystickDirection } from "./ui/joystick";
import { mountUI } from "./ui";
import {
    GameWorld,
    entitySyncSystem,
    wasmSyncSystem,
    trailSyncSystem,
    zoneSyncSystem,
    deathDetectionSystem,
    cubeRenderSystem,
    trailRenderSystem,
    zoneRenderSystem,
    getCameraTargetPosition,
    loadSnapshot
} from "./ecs";
import type { GameSnapshot } from "./ecs";
import type { FpsMeter as FpsMeterType } from "./fps-meter";
import { parseGameParams } from "./url-params";

const RESPAWN_DELAY = 1.0;
const PLAYER_HEADER = 13;

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    const gameParams = parseGameParams();

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    mountUI();

    // --- Snapshot mode: skip worker, render from JSON ---
    if (gameParams.snapshotMode) {
        return startSnapshotMode(canvas, gameParams);
    }

    const worker = new Worker(new URL("./game-worker.ts", import.meta.url), { type: "module" });

    // --- ECS world ---
    const world = new GameWorld();

    // --- Frame data (accumulated) ---
    let frameReady = false;
    let frameAlive = true;
    let framePCount = 0;
    let frameHeaders: Float32Array | null = null;
    let frameTrails: Float32Array | null = null;
    let frameGrooves: Float32Array | null = null;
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
            framePCount = msg.pCount;
            frameHeaders = msg.headers ?? null;
            frameTrails = msg.trails ?? null;
            frameGrooves = msg.grooves ?? null;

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
        } else if (msg.type === "snapshot") {
            const blob = new Blob([msg.data], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `snapshot-${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(url);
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
            worker.postMessage({ type: "init", params: gameParams });
        }
    );

    const renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer);
    const scene = renderer.scene;
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);

    let fpsMeter: FpsMeterType | null = null;
    let devRayDebugSystem: ((world: GameWorld, cellSize: number) => void) | null = null;

    // DEV-only: ray debug + fps meter
    if (import.meta.env.DEV) {
        const { FpsMeter } = await import("./fps-meter");
        fpsMeter = new FpsMeter();

        const rayMod = await import("./ecs/systems/ray-debug");
        rayMod.initRayDebug(scene);
        devRayDebugSystem = rayMod.rayDebugSystem;

        window.addEventListener("keydown", e => {
            if (e.key.toLowerCase() === "r") {
                rayMod.setRaysVisible(!rayMod.isRaysVisible());
            }
        });
    }

    // Minimap toggle (M key) + Snapshot (Shift+S)
    renderer.setMinimapVisible(true);
    window.addEventListener("keydown", e => {
        if (e.key.toLowerCase() === "m") {
            renderer.setMinimapVisible(!renderer.isMinimapVisible());
        }
        if (e.key === "S" && e.shiftKey) {
            worker.postMessage({ type: "snapshot" });
        }
    });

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

        if (import.meta.env.DEV) fpsMeter?.mark("update");

        // ── ECS pipeline ──────────────────────────────────────
        const eidByIndex = entitySyncSystem(world, frameHeaders, framePCount);
        wasmSyncSystem(frameHeaders, framePCount, eidByIndex);
        trailSyncSystem(world, frameHeaders, framePCount, eidByIndex, frameTrails, frameGrooves);
        zoneSyncSystem(world, eidByIndex, pendingZones, frameHeaders, framePCount);
        deathDetectionSystem(world);

        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);

        // DEV-only ray debug
        if (import.meta.env.DEV && devRayDebugSystem) {
            devRayDebugSystem(world, cellSize);
        }

        if (import.meta.env.DEV) fpsMeter?.measure("update");

        if (pendingGridData) {
            renderer.updateZoneGrid(pendingGridData);
            pendingGridData = null;
        }

        const camTarget = getCameraTargetPosition(world);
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

async function startSnapshotMode(
    canvas: HTMLCanvasElement,
    gameParams: ReturnType<typeof parseGameParams>
) {
    const world = new GameWorld();

    // Default grid params — will be overridden by snapshot
    let gridSize = gameParams.gridSize ?? 30;
    let cellSize = gameParams.cellSize ?? 5.0;
    let renderer: Renderer | null = null;
    let followCam: FollowCamera | null = null;

    function renderOnce() {
        if (!renderer || !followCam) return;
        const scene = renderer.scene;

        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);

        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }
        renderer.render(followCam.camera);
    }

    // Expose global for Playwright to call
    (window as any).__loadSnapshot = (snapshot: GameSnapshot) => {
        gridSize = snapshot.grid.size;
        cellSize = snapshot.grid.cell_size;

        if (!renderer) {
            renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer);
            followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);
            renderer.setMinimapVisible(true);
        }

        loadSnapshot(world, snapshot);

        // Update zone grid from snapshot cells
        const gridData = new Uint8Array(snapshot.grid.cells);
        renderer.updateZoneGrid(gridData);

        renderOnce();
    };

    // Signal ready
    (window as any).__snapshotReady = true;
}

start();
