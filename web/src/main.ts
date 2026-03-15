import * as THREE from "three";
import init, {Game} from "paper-io-engine";
import {Renderer} from "./renderer";
import {FollowCamera} from "./camera";
import {keyboardDirection} from "./input";
import {joystickDirection} from "./ui/joystick";
import {mountUI} from "./ui";
import type {GridDebugOverlay as GridDebugOverlayType} from "./grid-debug";
import type {FpsMeter as FpsMeterType} from "./fps-meter";
import {
    createIWorld,
    entitySyncSystem,
    deathDetectionSystem,
    wasmSyncSystem,
    trailSyncSystem,
    zoneSyncSystem,
    renderSystem,
    getCameraTargetPosition
} from "./ecs";

const RESPAWN_DELAY = 1.0;
const NUM_BOTS = 2;

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), {passive: false});
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    const wasm = await init();
    const memory = wasm.memory;
    const game = new Game();

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    const renderer = new Renderer(canvas, game.grid_size(), game.cell_size());
    let gridDebug: GridDebugOverlayType | null = null;
    let fpsMeter: FpsMeterType | null = null;
    if (import.meta.env.DEV) {
        const { GridDebugOverlay } = await import("./grid-debug");
        gridDebug = new GridDebugOverlay(game.grid_size());
        const { FpsMeter } = await import("./fps-meter");
        fpsMeter = new FpsMeter();
    }
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight);
    mountUI();

    if (import.meta.env.DEV) {
        window.addEventListener("keydown", e => {
            if (e.key.toLowerCase() === "g" && gridDebug) {
                gridDebug.setVisible(!gridDebug.isVisible());
            }
            if (e.key.toLowerCase() === "r") {
                renderer.setRaysVisible(!renderer.isRaysVisible());
            }
        });
    }

    // Create ECS world
    const world = createIWorld();

    // Spawn bots
    for (let i = 0; i < NUM_BOTS; i++) {
        game.add_bot();
    }

    const stride = game.player_stride();
    const timer = new THREE.Timer();
    let respawnTimer = -1;

    function loop(timestamp: number = 0) {
        requestAnimationFrame(loop);
        timer.update(timestamp);
        const dt = timer.getDelta();

        const alive = game.is_alive();

        if (!alive) {
            if (respawnTimer < 0) {
                respawnTimer = RESPAWN_DELAY;
            }
            respawnTimer -= dt;
            if (respawnTimer <= 0) {
                game.respawn();
                respawnTimer = -1;
            }
        } else {
            // Send input direction to WASM (joystick takes priority over keyboard)
            const joy = joystickDirection.value;
            const kb = keyboardDirection.value;
            const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
            if (dx !== 0 || dy !== 0) {
                game.set_target_angle(Math.atan2(-dy, -dx));
            }

            game.tick(dt);
        }

        // --- ECS Pipeline ---

        // Read WASM shared memory
        const pCount = game.player_count();
        const pPtr = game.players_ptr();
        const pLen = game.players_len();

        // Grid cell data (needed for zone cutouts + debug overlay)
        const gPtr = game.grid_cells_ptr();
        const gLen = game.grid_cells_len();
        const gridData = new Uint8Array(memory.buffer, gPtr, gLen);

        if (pLen > 0) {
            const pData = new Float32Array(memory.buffer, pPtr, pLen);

            const eidByIndex = entitySyncSystem(world, game, pData, pCount, stride);
            deathDetectionSystem(game, pData, pCount, stride);
            wasmSyncSystem(world, pData, pCount, stride, eidByIndex);
            trailSyncSystem(world, game, memory, pCount, eidByIndex);
            zoneSyncSystem(world, game, memory, pCount, eidByIndex);
            renderSystem(world, renderer);

            renderer.updateZoneCutouts();

            if (import.meta.env.DEV) {
                renderer.updateBotRays(pData, pCount, stride);
            }
        }

        if (game.grid_dirty()) {
            renderer.updateZoneGrid(gridData);
        }

        if (import.meta.env.DEV && gridDebug?.isVisible()) {
            const tPtr = game.trail_cells_ptr();
            const tLen = game.trail_cells_len();
            const trailData = new Uint8Array(memory.buffer, tPtr, tLen);
            gridDebug.update(gridData, trailData, owner => game.player_color(owner));
        }

        // Camera system
        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            followCam.update(new THREE.Vector3(camTarget.x, 0, camTarget.y));
        }
        renderer.render(followCam.camera);
        if (import.meta.env.DEV) fpsMeter?.tick();
    }

    loop();
}

start();
