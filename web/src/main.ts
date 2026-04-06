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
    deathEffectsSystem,
    deathFadeSystem,
    zoneGrowthSystem,
    cubeRenderSystem,
    trailRenderSystem,
    setTrailWeaveEnabled,
    zoneRenderSystem,
    getCameraTargetPosition,
    loadSnapshot
} from "./ecs";
import type { GameSnapshot } from "./ecs";
import type { FpsMeter as FpsMeterType } from "./fps-meter";
import { parseGameParams } from "./url-params";
import type { GameParams } from "./url-params";
import { createFrameState, attachWorkerHandlers, waitForReady, setFrameReceivedCallback } from "./worker-bridge";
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

    // --- Multiplayer mode: connect to Nakama, run net game loop ---
    if (gameParams.multiplayer) {
        return startMultiplayerMode(canvas, gameParams);
    }

    const worker = new Worker(new URL("./game-worker.ts", import.meta.url), { type: "module" });
    setTrailWeaveEnabled(!!gameParams.weave);
    const world = new GameWorld();
    const frame = createFrameState();

    attachWorkerHandlers(worker, frame);

    const { gridSize, cellSize, field } = await waitForReady(worker, gameParams);

    const renderer = new Renderer(
        canvas,
        gridSize,
        cellSize,
        gameParams.preserveBuffer,
        !!gameParams.cells,
        field
    );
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
            timestamp: new Date().toISOString()
        }),
        forceRender: () => renderer.render(followCam.camera)
    });

    // --- Keyboard shortcuts ---
    renderer.setMinimapVisible(true);
    bindKeyboard({
        toggleMinimap: () => renderer.setMinimapVisible(!renderer.isMinimapVisible()),
        requestSnapshot: () => worker.postMessage({ type: "snapshot" }),
        reportBug: triggerBugReport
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

    // Real time that has elapsed but not yet been handed to the simulation.
    // Ticks are gated on frame.ticksInFlight, so on any
    // frame where the previous tick has not come back we must carry that
    // frame's time forward instead of discarding it — otherwise the sim
    // silently falls behind the wall clock and the game runs in slow motion
    // while rAF, and therefore the FPS counter, stays at 60.
    let pendingDt = 0;
    /** Last simulation frame whose state has been pushed into the ECS. */
    let appliedSeq = -1;
    /** Reused so the camera update does not allocate a Vector3 every frame. */
    const camVec = new THREE.Vector3();

    function loop(timestamp: number = 0) {
        requestAnimationFrame(loop);
        timer.update(timestamp);
        const frameDt = timer.getDelta();

        if (gamePaused.value) return;

        pendingDt += frameDt;
        // Still capped, so a long stall (backgrounded tab, breakpoint) cannot
        // produce one enormous step that tunnels players through trails.
        const dt = Math.min(pendingDt, 0.05);
        // This frame's own elapsed time, for the purely visual animations that
        // do not wait on a tick. Capped for the same reason `dt` is: coming
        // back to a backgrounded tab must not fling a burst across the map.
        const renderDt = Math.min(frameDt, 0.05);

        // Send input every frame; tick while fewer than two are in flight.
        const joy = joystickDirection.value;
        const kb = keyboardDirection.value;
        const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
        if (dx !== 0 || dy !== 0) {
            worker.postMessage({ type: "input", angle: Math.atan2(-dy, -dx) });
        }
        // Up to two ticks in flight — see FrameState.ticksInFlight. With a
        // strict one-at-a-time gate the worker's reply routinely landed just
        // after the next rAF had already checked, skipping that frame and
        // handing the following tick a doubled dt.
        if (frame.ticksInFlight < 2) {
            frame.ticksInFlight++;
            pendingDt = 0;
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
        // Sync only on a genuinely new simulation state. Re-running it on a
        // repeat would overwrite PrevPosition with the current one and destroy
        // the interpolation window — and it was redundant work regardless.
        if (frame.seq !== appliedSeq) {
            appliedSeq = frame.seq;
            // Sampled here rather than every rAF: on a repeat frame the worker
            // did no new work, and counting it again would dilute the average.
            if (import.meta.env.DEV) fpsMeter?.sampleWasm(frame.tickMs, frame.bytes);
            const eidByIndex = entitySyncSystem(world, frame.headers, frame.pCount);
            wasmSyncSystem(frame.headers, frame.pCount, eidByIndex);
            trailSyncSystem(
                world,
                frame.headers,
                frame.pCount,
                eidByIndex,
                frame.trails,
                frame.grooves
            );
            zoneSyncSystem(
                world,
                eidByIndex,
                frame.pendingZones,
                frame.headers,
                frame.pCount,
                frame.pendingCaptures
            );
            deathDetectionSystem(world, scene);
        }

        // NOTE: render-side interpolation was tried here and removed — it made
        // motion measurably worse (step-length cv 0.123 -> 0.300) while saving
        // only 0.3pp of stalled frames. Uneven frame arrival is already
        // absorbed by carrying unspent time forward in `pendingDt` above: a
        // late frame produces a proportionally larger step rather than a
        // freeze. See docs/PERF-JITTER.md.
        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);
        // Death effects run off the frame's own time, not the simulation step,
        // so the shards keep tumbling smoothly on frames where no tick landed.
        deathEffectsSystem(scene, renderDt);
        // Advanced last, after the two renderers above have read it: the first
        // frame of a death then draws whole, and no frame draws a fade that has
        // already finished. Captured ground rises on the same terms.
        deathFadeSystem(world, renderDt);
        zoneGrowthSystem(world, renderDt);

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
            camVec.set(camTarget.x, 0, camTarget.y);
            followCam.update(camVec);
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

async function startMultiplayerMode(
    canvas: HTMLCanvasElement,
    gameParams: GameParams
) {
    const { NakamaClient, NetGameLoop } = await import("./net");

    // WASM runs in the same Web Worker as single-player (performance)
    const worker = new Worker(new URL("./game-worker.ts", import.meta.url), { type: "module" });
    const world = new GameWorld();
    const frame = createFrameState();

    attachWorkerHandlers(worker, frame);

    // Track bot player ID if in bot mode
    let botPlayerId = 0;
    worker.addEventListener("message", (e: MessageEvent) => {
        if (e.data.type === "botPlayer") {
            botPlayerId = e.data.id;
            console.log(`[MP] Bot player ID: ${botPlayerId}`);
            return;
        }
        if (e.data.type === "botInput") {
            // console.log("[MP] botInput from worker", { angle: e.data.angle, tick: e.data.tick });
            netLoop.setLocalInput(e.data.angle);
            return;
        }
    });

    // Init worker in multiplayer mode (no bots)
    const { gridSize, cellSize } = await waitForReady(worker, {
        ...gameParams,
        bots: 0,
        multiplayer: true,
        botMode: gameParams.botMode,
    } as any);

    const renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer);
    const scene = renderer.scene;
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);
    renderer.setMinimapVisible(true);

    // --- Connect to Nakama ---
    const client = new NakamaClient({
        host: gameParams.serverHost ?? "localhost",
        port: gameParams.serverPort ?? 7350,
        ssl: false,
    });

    // --- Network game loop (drives worker via postMessage) ---
    // Must be created BEFORE joinMatch so it catches the join_ack event.
    const netLoop = new NetGameLoop(worker, client, {
        onSnapshotRequest: async () => {
            const json = await netLoop.getSnapshot();
            client.sendSnapshotResponse(json);
        },
        onPlayerJoined: (id, name) => {
            console.log(`[MP] Player joined: ${name} (id=${id})`);
        },
        onPlayerLeft: (id) => {
            console.log(`[MP] Player left: id=${id}`);
        },
    });

    // Start listening for events BEFORE joining match (join_ack fires during join)
    netLoop.start();
    setFrameReceivedCallback(() => netLoop.onFrameReceived());

    // Connect to Nakama for real multiplayer, including bot-controlled clients.
    // In bot mode, the local player input is AI-driven, but the client should
    // still authenticate, connect, and join a shared match.
    try {
        console.log("[MP] Boot params", {
            href: window.location.href,
            search: window.location.search,
            gameParams,
        });

        console.log("[MP] authenticate() start");
        await client.authenticate();
        console.log("[MP] authenticate() ok");

        console.log("[MP] connect() start");
        await client.connect();
        console.log("[MP] connect() ok");

        if (gameParams.matchId) {
            console.log(`[MP] joinMatch(existing) start: ${gameParams.matchId}`);
            await client.joinMatch(gameParams.matchId);
            console.log(`[MP] joinMatch(existing) ok: ${gameParams.matchId}`);
        } else {
            console.log("[MP] joinMatch(create) start");
            const matchId = await client.joinMatch();
            console.log(`[MP] joinMatch(create) ok: ${matchId}`);
            const url = new URL(window.location.href);
            url.searchParams.set("matchId", matchId);
            history.replaceState(null, "", url.toString());
            console.log(`[MP] Match created: ${matchId}`);
            console.log(`[MP] Share URL: ${url.toString()}`);
        }

        if (gameParams.botMode) {
            console.log("[MP] Bot mode: local player controlled by AI in networked match");
        }
    } catch (err) {
        console.error("[MP] Failed to connect to Nakama", err);
        console.error("[MP] Failure context", {
            href: window.location.href,
            search: window.location.search,
            gameParams,
        });
        netLoop.stop();
        return;
    }

    // localPlayerId is dynamic — join_ack arrives after joinMatch resolves
    const getLocalPlayerId = () => botPlayerId || client.myPlayerId || 1;

    // --- Debug hooks for testing (always exposed for Playwright) ---
    const PLAYER_HEADER = 13;
    (window as any).__mp = {
        get matchId() { return (client as any).matchId; },
        get myId() { return getLocalPlayerId(); },
        get networkId() { return client.myPlayerId; },
        playerCount: () => frame.pCount,
        get connected() { return client.connected; },
        /** Get positions of all players from latest frame headers. */
        getPlayerPositions() {
            if (!frame.headers) return [];
            const result: { id: number; x: number; y: number; angle: number; alive: number }[] = [];
            for (let i = 0; i < frame.pCount; i++) {
                const h = i * PLAYER_HEADER;
                result.push({
                    id: frame.headers[h],
                    x: frame.headers[h + 1],
                    y: frame.headers[h + 2],
                    angle: frame.headers[h + 3],
                    alive: frame.headers[h + 4],
                });
            }
            return result;
        },
    };

    // --- Render loop (identical ECS pipeline as single-player) ---
    const timer = new THREE.Timer();

    function loop(timestamp: number = 0) {
        requestAnimationFrame(loop);
        timer.update(timestamp);

        if (gamePaused.value) return;

        if (!gameParams.botMode) {
            // Send local input (skip in bot mode — AI controls the player)
            const joy = joystickDirection.value;
            const kb = keyboardDirection.value;
            const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
            if (dx !== 0 || dy !== 0) {
                netLoop.setLocalInput(Math.atan2(-dy, -dx));
            }
        }

        // Advance simulation (sends commands to worker)
        netLoop.update();

        // Render latest frame from worker
        if (!frame.ready || !frame.headers) {
            renderer.render(followCam.camera);
            return;
        }

        // ── ECS pipeline (same as single-player) ─────────────────
        const eidByIndex = entitySyncSystem(world, frame.headers, frame.pCount, getLocalPlayerId());
        wasmSyncSystem(frame.headers, frame.pCount, eidByIndex);
        trailSyncSystem(world, frame.headers, frame.pCount, eidByIndex, frame.trails, frame.grooves);
        zoneSyncSystem(world, eidByIndex, frame.pendingZones, frame.headers, frame.pCount);
        deathDetectionSystem(world);

        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);

        if (frame.pendingGridData) {
            renderer.updateZoneGrid(frame.pendingGridData);
            frame.pendingGridData = null;
        }

        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }

        renderer.render(followCam.camera);
    }

    loop();
}

async function startSnapshotMode(
    canvas: HTMLCanvasElement,
    gameParams: ReturnType<typeof parseGameParams>
) {
    setTrailWeaveEnabled(!!gameParams.weave);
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
            renderer = new Renderer(
                canvas,
                gridSize,
                cellSize,
                gameParams.preserveBuffer,
                !!gameParams.cells,
                snapshot.field?.points.flat()
            );
            followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);
            renderer.setMinimapVisible(true);
        }

        loadSnapshot(world, snapshot);

        const gridData = new Uint8Array(snapshot.grid.cells);
        renderer.updateZoneGrid(gridData);

        renderOnce();
    };

    // Snapshot mode is the deterministic surface the render tests drive, so let
    // them read what was actually loaded rather than infer it from pixels.
    (window as any).__world = world;
    (window as any).__snapshotReady = true;
}

start();
