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
import { createFrameState, attachWorkerHandlers, waitForReady } from "./worker-bridge";
import { bindKeyboard, bindDevKeyboard } from "./keyboard";
import { initSentry } from "./sentry";
import { initBugReport } from "./bug-report";
import { triggerBugReport } from "./ui/bug-report-button";
import { gamePaused } from "./game-pause";

const RESPAWN_DELAY = 1.0;

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    initSentry();
    const gameParams = parseGameParams();

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    mountUI();

    // --- Snapshot mode: skip worker, render from JSON ---
    if (gameParams.snapshotMode) {
        return startSnapshotMode(canvas, gameParams);
    }

    const worker = new Worker(new URL("./game-worker.ts", import.meta.url), { type: "module" });
    const world = new GameWorld();
    const frame = createFrameState();

    attachWorkerHandlers(worker, frame);

    const { gridSize, cellSize } = await waitForReady(worker, gameParams);

    const renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer);
    const scene = renderer.scene;
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);

    // --- Bug report ---
    let fpsFrames = 0;
    let fpsLastTime = performance.now();
    let fpsValue = 60;

    initBugReport({
        canvas,
        worker,
        getDebugInfo: () => ({
            playerCount: frame.pCount,
            alive: frame.alive,
            fps: fpsValue,
            userAgent: navigator.userAgent,
            screen: `${window.innerWidth}x${window.innerHeight}`,
            pixelRatio: window.devicePixelRatio,
            timestamp: new Date().toISOString(),
        }),
        forceRender: () => renderer.render(followCam.camera),
    });

    // --- Keyboard shortcuts ---
    renderer.setMinimapVisible(true);
    bindKeyboard({
        toggleMinimap: () => renderer.setMinimapVisible(!renderer.isMinimapVisible()),
        requestSnapshot: () => worker.postMessage({ type: "snapshot" }),
        reportBug: triggerBugReport,
    });

    // --- DEV-only: fps meter + ray debug ---
    let fpsMeter: FpsMeterType | null = null;
    let devRayDebugSystem: ((world: GameWorld, cellSize: number) => void) | null = null;

    if (import.meta.env.DEV) {
        const { FpsMeter } = await import("./fps-meter");
        fpsMeter = new FpsMeter();

        // Hide FPS meter when game is paused (e.g. bug report modal)
        gamePaused.subscribe(paused => fpsMeter?.setVisible(!paused));

        const rayMod = await import("./ecs/systems/ray-debug");
        rayMod.initRayDebug(scene);
        devRayDebugSystem = rayMod.rayDebugSystem;

        bindDevKeyboard({
            toggleRays: () => rayMod.setRaysVisible(!rayMod.isRaysVisible())
        });
    }

    // --- Game loop ---
    let respawnTimer = -1;
    const timer = new THREE.Timer();

    function loop(timestamp: number = 0) {
        requestAnimationFrame(loop);
        timer.update(timestamp);
        const dt = Math.min(timer.getDelta(), 0.05);

        if (gamePaused.value) return;

        // Send input (always) + tick (only if previous frame was received)
        const joy = joystickDirection.value;
        const kb = keyboardDirection.value;
        const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
        if (dx !== 0 || dy !== 0) {
            worker.postMessage({ type: "input", angle: Math.atan2(-dy, -dx) });
        }
        if (!frame.tickInFlight) {
            frame.tickInFlight = true;
            worker.postMessage({ type: "tick", dt });
        }

        // Respawn logic
        if (!frame.alive) {
            if (respawnTimer < 0) respawnTimer = RESPAWN_DELAY;
            respawnTimer -= dt;
            if (respawnTimer <= 0) {
                worker.postMessage({ type: "respawn" });
                respawnTimer = -1;
            }
        }

        // Render latest frame
        if (!frame.ready || !frame.headers) {
            renderer.render(followCam.camera);
            if (import.meta.env.DEV) fpsMeter?.tick();
            return;
        }

        if (import.meta.env.DEV) fpsMeter?.mark("update");

        // ── ECS pipeline ──────────────────────────────────────
        const eidByIndex = entitySyncSystem(world, frame.headers, frame.pCount);
        wasmSyncSystem(frame.headers, frame.pCount, eidByIndex);
        trailSyncSystem(world, frame.headers, frame.pCount, eidByIndex, frame.trails, frame.grooves);
        zoneSyncSystem(world, eidByIndex, frame.pendingZones, frame.headers, frame.pCount);
        deathDetectionSystem(world);

        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);

        if (import.meta.env.DEV && devRayDebugSystem) {
            devRayDebugSystem(world, cellSize);
        }

        if (import.meta.env.DEV) fpsMeter?.measure("update");

        if (frame.pendingGridData) {
            renderer.updateZoneGrid(frame.pendingGridData);
            frame.pendingGridData = null;
        }

        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }

        if (import.meta.env.DEV) fpsMeter?.mark("render");
        renderer.render(followCam.camera);
        if (import.meta.env.DEV) fpsMeter?.measure("render");
        if (import.meta.env.DEV) fpsMeter?.tick();

        // Lightweight FPS tracking for bug reports
        fpsFrames++;
        const now = performance.now();
        if (now - fpsLastTime >= 1000) {
            fpsValue = fpsFrames;
            fpsFrames = 0;
            fpsLastTime = now;
        }
    }

    loop();
}

async function startSnapshotMode(
    canvas: HTMLCanvasElement,
    gameParams: ReturnType<typeof parseGameParams>
) {
    const world = new GameWorld();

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

    (window as any).__loadSnapshot = (snapshot: GameSnapshot) => {
        gridSize = snapshot.grid.size;
        cellSize = snapshot.grid.cell_size;

        if (!renderer) {
            renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer);
            followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);
            renderer.setMinimapVisible(true);
        }

        loadSnapshot(world, snapshot);

        const gridData = new Uint8Array(snapshot.grid.cells);
        renderer.updateZoneGrid(gridData);

        renderOnce();
    };

    (window as any).__snapshotReady = true;
}

start();
