import * as THREE from "three";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { keyboardDirection } from "./input";
import { joystickDirection } from "./ui/joystick";
import { mountUI, showStartupError } from "./ui";
import {
    GameWorld,
    entitySyncSystem,
    wasmSyncSystem,
    trailSyncSystem,
    zoneSyncSystem,
    deathDetectionSystem,
    deathEffectsSystem,
    collectibleRenderSystem,
    deathFadeSystem,
    zoneGrowthSystem,
    cubeRenderSystem,
    killTailSyncSystem,
    killTailRenderSystem,
    captureBurstSystem,
    cutSparkSystem,
    spawnCaptureBurst,
    trailRenderSystem,
    setTrailWeaveEnabled,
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
import { updateNameTags } from "./ui/name-tags";
import { pendingCaptureBursts } from "./capture-events";
import { setOwnerGrid } from "./owner-grid";
import { gamePaused } from "./game-pause";
import { lobbyPhase, setJoinHandler } from "./lobby";
import { endLife, startLife } from "./life-stats";
import { botName } from "./names";
import { playerColor } from "./colors";
import { minimapVisible, setMinimapWorld, updateMinimap } from "./ui/minimap";
import { P, PLAYER_HEADER } from "./frame-layout";
import { DEFAULT_FIELD, SQUARE_FIELD, loadFieldOutline } from "./level-field";

const RESPAWN_DELAY = 1.0;
/** Seconds between the human's death and the game over card: long enough to see it. */
const GAME_OVER_DELAY = 1.0;
/** How fast the lobby camera eases toward the player it follows, per second. */
const LOBBY_CAMERA_EASE = 3;

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    initSentry();
    const gameParams = parseGameParams();

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    mountUI(!!gameParams.autoplay);

    // --- Snapshot mode: skip worker, render from JSON ---
    if (gameParams.snapshotMode) {
        return startSnapshotMode(canvas, gameParams);
    }

    const fieldOutline = await loadFieldOutline(gameParams.field === "square" ? SQUARE_FIELD : DEFAULT_FIELD);
    const worker = new Worker(new URL("./game-worker.ts", import.meta.url), { type: "module" });
    setTrailWeaveEnabled(!!gameParams.weave);
    const world = new GameWorld();
    const frame = createFrameState();

    attachWorkerHandlers(worker, frame);

    const { gridSize, cellSize, field } = await waitForReady(worker, gameParams, fieldOutline);

    // The start screen shows over a game already under way: the human is
    // parked until Play. Autoplay and `?play` skip it.
    const useLobby = !gameParams.autoplay && !gameParams.play;
    if (useLobby) {
        worker.postMessage({ type: "leave" });
        setJoinHandler(() => worker.postMessage({ type: "respawn" }));
    } else {
        lobbyPhase.value = "playing";
    }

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
    setMinimapWorld(gridSize * cellSize * 0.5, field);
    bindKeyboard({
        toggleMinimap: () => (minimapVisible.value = !minimapVisible.value),
        requestSnapshot: () => worker.postMessage({ type: "snapshot" }),
        reportBug: triggerBugReport
    });

    // --- Debug-only (`__DEBUG__`): fps meter + ray debug ---
    let fpsMeter: FpsMeterType | null = null;
    let devRayDebugSystem: ((world: GameWorld) => void) | null = null;
    let devWaypointSystem: (() => void) | null = null;

    if (__DEBUG__) {
        const { FpsMeter } = await import("./fps-meter");
        fpsMeter = new FpsMeter();

        // Hide FPS meter when game is paused (e.g. bug report modal)
        gamePaused.subscribe(paused => fpsMeter?.setVisible(!paused));

        const rayMod = await import("./ecs/systems/ray-debug");
        rayMod.initRayDebug(scene);
        devRayDebugSystem = world => rayMod.rayDebugSystem(world, !!gameParams.autoplay);

        if (gameParams.waypoints) {
            const waypointMod = await import("./ecs/systems/waypoint-debug");
            waypointMod.initWaypointDebug(scene, cellSize);
            devWaypointSystem = () => waypointMod.updateWaypointDebug(frame.waypoints, cellSize);
        }

        bindDevKeyboard({
            toggleRays: () => rayMod.setRaysVisible(!rayMod.isRaysVisible())
        });
    }

    // --- Game loop ---
    let respawnTimer = -1;
    let lobbyTimer = -1;
    /** The player the lobby camera follows, until it dies. */
    let lobbyFollowId = -1;
    let camReady = false;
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
        if (!gameParams.autoplay && (dx !== 0 || dy !== 0)) {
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

        // Lobby: Play respawns the human; dying shows the game over card.
        if (useLobby) {
            const phase = lobbyPhase.value;
            if (phase === "joining" && frame.alive) {
                lobbyPhase.value = "playing";
                startLife();
            } else if (phase === "playing" && !frame.alive) {
                if (lobbyTimer < 0) {
                    lobbyTimer = GAME_OVER_DELAY;
                    const killer = frame.killedBy;
                    endLife(killer > 0 ? botName(killer) : null, playerColor(killer));
                }
                lobbyTimer -= renderDt;
                if (lobbyTimer <= 0) {
                    lobbyTimer = -1;
                    lobbyPhase.value = "over";
                }
            }
        } else if (!gameParams.autoplay && !frame.alive) {
            // `?play`: respawn automatically. Autoplay uses the engine's bot
            // respawn timer.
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
            if (__DEBUG__) fpsMeter?.tick();
            return;
        }

        if (__DEBUG__) fpsMeter?.mark("update");

        // ── ECS pipeline ──────────────────────────────────────
        // Sync only on a genuinely new simulation state. Re-running it on a
        // repeat would overwrite PrevPosition with the current one and destroy
        // the interpolation window — and it was redundant work regardless.
        if (frame.seq !== appliedSeq) {
            appliedSeq = frame.seq;
            // Sampled here rather than every rAF: on a repeat frame the worker
            // did no new work, and counting it again would dilute the average.
            if (__DEBUG__) fpsMeter?.sampleWasm(frame.tickMs, frame.bytes);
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
            killTailSyncSystem(frame.headers, frame.pCount, eidByIndex, frame.kills);
            deathDetectionSystem(world, scene);
        }

        // NOTE: render-side interpolation was tried here and removed — it made
        // motion measurably worse (step-length cv 0.123 -> 0.300) while saving
        // only 0.3pp of stalled frames. Uneven frame arrival is already
        // absorbed by carrying unspent time forward in `pendingDt` above: a
        // late frame produces a proportionally larger step rather than a
        // freeze. See docs/PERF-JITTER.md.
        cubeRenderSystem(world, scene);
        killTailRenderSystem(scene, renderDt);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);
        // Death effects run off the frame's own time, not the simulation step,
        // so the shards keep tumbling smoothly on frames where no tick landed.
        deathEffectsSystem(scene, renderDt);
        collectibleRenderSystem(scene, frame.collectibles, frame.headers, frame.pCount, renderDt);
        for (const b of pendingCaptureBursts) spawnCaptureBurst(scene, b.worldX, b.worldY, b.color, b.gain);
        pendingCaptureBursts.length = 0;
        captureBurstSystem(scene, renderDt);
        cutSparkSystem(scene, frame.headers, renderDt);
        // Advanced last, after the two renderers above have read it: the first
        // frame of a death then draws whole, and no frame draws a fade that has
        // already finished. Captured ground rises on the same terms.
        deathFadeSystem(world, renderDt);
        zoneGrowthSystem(world, renderDt);

        if (__DEBUG__ && devRayDebugSystem) {
            devRayDebugSystem(world);
        }
        if (__DEBUG__ && devWaypointSystem) {
            devWaypointSystem();
        }

        if (__DEBUG__) fpsMeter?.measure("update");

        if (frame.pendingGridData) {
            renderer.updateZoneGrid(frame.pendingGridData);
            setOwnerGrid(frame.pendingGridData, gridSize, cellSize);
            frame.pendingGridData = null;
        }

        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            camVec.set(camTarget.x, 0, camTarget.y);
            followCam.update(camVec);
            camReady = true;
        } else if (useLobby && (lobbyPhase.value === "lobby" || lobbyPhase.value === "over")) {
            // Watch the game: follow a bot, easing across when it changes.
            const [pick, x, y] = lobbyFocus(frame.headers, frame.pCount, lobbyFollowId);
            if (pick >= 0) {
                lobbyFollowId = pick;
                const k = camReady ? 1 - Math.exp(-LOBBY_CAMERA_EASE * renderDt) : 1;
                camVec.x += (x - camVec.x) * k;
                camVec.z += (y - camVec.z) * k;
                followCam.update(camVec);
                camReady = true;
            }
        }

        if (__DEBUG__) fpsMeter?.mark("render");
        renderer.render(followCam.camera);
        // After the render, which has brought the camera's matrices up to date.
        updateNameTags(frame.headers, frame.pCount);
        updateMinimap(frame.headers);
        if (__DEBUG__) fpsMeter?.measure("render");
        if (__DEBUG__) fpsMeter?.tick();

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

/**
 * Who the lobby camera watches: `currentId` while it lives, else the alive
 * bot with the most ground. Returns `[id, x, y]`, or id -1 when none is alive.
 */
function lobbyFocus(headers: Float32Array, pCount: number, currentId: number): [number, number, number] {
    let best = -1;
    let bestShare = -1;
    for (let i = 1; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        if (headers[h + P.alive] <= 0) continue;
        if (headers[h + P.id] === currentId) {
            best = i;
            break;
        }
        if (headers[h + P.zoneShare] > bestShare) {
            bestShare = headers[h + P.zoneShare];
            best = i;
        }
    }
    if (best < 0) return [-1, 0, 0];
    const h = best * PLAYER_HEADER;
    return [headers[h + P.id], headers[h + P.x], headers[h + P.y]];
}

async function startSnapshotMode(
    canvas: HTMLCanvasElement,
    gameParams: ReturnType<typeof parseGameParams>
) {
    setTrailWeaveEnabled(!!gameParams.weave);
    const world = new GameWorld();

    let gridSize = gameParams.gridSize ?? 100;
    let cellSize = gameParams.cellSize ?? 2.0;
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

    (window as any).__loadSnapshot = async (snapshot: GameSnapshot) => {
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
        }

        loadSnapshot(world, snapshot);

        const gridData = new Uint8Array(snapshot.grid.cells);
        renderer.updateZoneGrid(gridData);

        await renderer.fieldTextureReady;
        renderOnce();
    };

    // Snapshot mode is the deterministic surface the render tests drive, so let
    // them read what was actually loaded rather than infer it from pixels.
    (window as any).__world = world;
    (window as any).__snapshotReady = true;
}

start().catch(error => {
    console.error(error);
    showStartupError();
});
