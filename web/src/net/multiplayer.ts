/**
 * Multiplayer mode entry point.
 *
 * Connects to Nakama, creates the net game loop, and drives the render loop.
 */

import * as THREE from "three";
import { Renderer } from "../renderer";
import { FollowCamera } from "../camera";
import { keyboardDirection } from "../input/input";
import { joystickDirection } from "../input/joystick";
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
    zoneRenderSystem,
    getCameraTargetPosition,
} from "../ecs";
import type { GameParams } from "../url-params";
import {
    createFrameState,
    attachWorkerHandlers,
    waitForReady,
    setFrameReceivedCallback,
} from "../worker-bridge";
import { gamePaused } from "../game-pause";
import type { FpsMeter as FpsMeterType } from "../debug/fps-meter";
import { NakamaClient } from "./nakama-client";
import { NetGameLoop } from "./net-game-loop";
import { P, PLAYER_HEADER } from "../frame-layout";

export async function startMultiplayerMode(
    canvas: HTMLCanvasElement,
    gameParams: GameParams
) {
    // WASM runs in the same Web Worker as single-player
    const worker = new Worker(new URL("../game-worker.ts", import.meta.url), { type: "module" });
    const world = new GameWorld();
    const frame = createFrameState();

    attachWorkerHandlers(worker, frame);

    // Forward bot AI inputs to the net loop
    worker.addEventListener("message", (e: MessageEvent) => {
        if (e.data.type === "botInput") {
            netLoop.setLocalInput(e.data.angle);
        }
    });

    // Init worker in multiplayer mode (no bots)
    const { gridSize, cellSize, field } = await waitForReady(worker, {
        ...gameParams,
        bots: 0,
        multiplayer: true,
        botMode: gameParams.botMode,
    } as any);

    const renderer = new Renderer(canvas, gridSize, cellSize, gameParams.preserveBuffer, !!gameParams.cells, field);
    const scene = renderer.scene;
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);
    renderer.setMinimapVisible(true);

    // --- Connect to Nakama ---
    // Default: use current host (Vite proxy forwards /v2 and /ws to Nakama).
    // This works both locally and through ngrok/tunnels.
    const client = new NakamaClient({
        host: gameParams.serverHost ?? window.location.hostname,
        port: gameParams.serverPort ?? (Number(window.location.port) || (window.location.protocol === "https:" ? 443 : 80)),
        ssl: window.location.protocol === "https:",
    });

    // --- Network game loop (drives worker via postMessage) ---
    // Must be created BEFORE joinMatch so it catches the join_ack event.
    const netLoop = new NetGameLoop(worker, client);

    // Start listening for events BEFORE joining match (join_ack fires during join)
    netLoop.start();
    setFrameReceivedCallback(() => netLoop.onFrameReceived());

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
            console.log("[MP] joinMatch(open field) start");
            const matchId = await client.joinMatch();
            console.log(`[MP] joinMatch(open field) ok: ${matchId}`);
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

    // --- Debug hooks for testing (always exposed for Playwright) ---
    (window as any).__mp = {
        get matchId() { return (client as any).matchId; },
        get myId() { return frame.localPlayerId; },
        get networkId() { return client.myPlayerId; },
        playerCount: () => frame.pCount,
        get connected() { return client.connected; },
        getPlayerPositions() {
            if (!frame.headers) return [];
            const result: { id: number; x: number; y: number; angle: number; alive: number }[] = [];
            for (let i = 0; i < frame.pCount; i++) {
                const h = i * PLAYER_HEADER;
                result.push({
                    id: frame.headers[h + P.id],
                    x: frame.headers[h + P.x],
                    y: frame.headers[h + P.y],
                    angle: frame.headers[h + P.angle],
                    alive: frame.headers[h + P.alive],
                });
            }
            return result;
        },
    };

    // --- DEV-only: fps meter ---
    let fpsMeter: FpsMeterType | null = null;
    if (import.meta.env.DEV) {
        const { FpsMeter } = await import("../debug/fps-meter");
        fpsMeter = new FpsMeter();
        gamePaused.subscribe(paused => fpsMeter?.setVisible(!paused));
    }

    // --- Render loop ---
    const timer = new THREE.Timer();

    let lastTimestamp = 0;
    function loop(timestamp: number = 0) {
        requestAnimationFrame(loop);
        timer.update(timestamp);
        // This frame's own elapsed time, for the visual animations that do not
        // wait on a tick. Capped so a backgrounded tab cannot fling a burst.
        const renderDt = lastTimestamp ? Math.min((timestamp - lastTimestamp) / 1000, 0.05) : 0;
        lastTimestamp = timestamp;

        if (gamePaused.value) return;

        if (!gameParams.botMode) {
            const joy = joystickDirection.value;
            const kb = keyboardDirection.value;
            const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
            if (dx !== 0 || dy !== 0) {
                netLoop.setLocalInput(Math.atan2(-dy, -dx));
            }
        }

        netLoop.update();

        if (!frame.ready || !frame.headers) {
            renderer.render(followCam.camera);
            if (import.meta.env.DEV) fpsMeter?.tick();
            return;
        }

        if (import.meta.env.DEV) fpsMeter?.mark("update");

        // ── ECS pipeline ─────────────────────────────────────────
        const eidByIndex = entitySyncSystem(world, frame.headers, frame.pCount, frame.localPlayerId, scene);
        wasmSyncSystem(frame.headers, frame.pCount, eidByIndex);
        trailSyncSystem(world, frame.headers, frame.pCount, eidByIndex, frame.trails, frame.grooves);
        zoneSyncSystem(world, eidByIndex, frame.pendingZones, frame.headers, frame.pCount, frame.pendingCaptures);
        deathDetectionSystem(world, scene);

        cubeRenderSystem(world, scene);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);
        // Same order as single-player (main.ts): effects after the renderers
        // have read this frame's state.
        deathEffectsSystem(scene, renderDt);
        deathFadeSystem(world, renderDt);
        zoneGrowthSystem(world, renderDt);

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
    }

    loop();
}
