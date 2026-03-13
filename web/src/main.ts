import * as THREE from "three";
import init, {Game} from "paper-io-engine";
import {Renderer} from "./renderer";
import {FollowCamera} from "./camera";
import {keyboardDirection} from "./input";
import {joystickDirection} from "./ui/joystick";
import {mountUI} from "./ui";
import {GridDebugOverlay} from "./grid-debug";
import {
    createIWorld,
    ensurePlayerEntity,
    setCameraTarget,
    wasmSyncSystem,
    trailSyncSystem,
    zoneSyncSystem,
    renderSystem,
    getCameraTargetPosition
} from "./ecs";
import {emitDeath} from "./death-events";

const RESPAWN_DELAY = 1.0;
const NUM_BOTS = 5;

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
    const gridDebug = new GridDebugOverlay(game.grid_size());
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight);
    mountUI();

    window.addEventListener("keydown", e => {
        if (e.key.toLowerCase() === "g") {
            gridDebug.setVisible(!gridDebug.isVisible());
        }
        if (e.key.toLowerCase() === "r") {
            renderer.setRaysVisible(!renderer.isRaysVisible());
        }
    });

    // Create ECS world
    const world = createIWorld();

    // Spawn bots
    for (let i = 0; i < NUM_BOTS; i++) {
        game.add_bot();
    }

    const stride = game.player_stride();
    const timer = new THREE.Timer();
    let respawnTimer = -1;

    // Track previous dying state per player id to detect death transitions
    const prevDying = new Map<number, boolean>();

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

        if (pLen > 0) {
            const pData = new Float32Array(memory.buffer, pPtr, pLen);

            // Ensure ECS entities exist for all WASM players
            const eidByIndex: number[] = [];
            for (let i = 0; i < pCount; i++) {
                const id = pData[i * stride + 4];
                const color = game.player_color(id);
                const eid = ensurePlayerEntity(world, id, color);
                eidByIndex.push(eid);

                // Human player (id=1) is camera target
                if (id === 1) {
                    setCameraTarget(world, eid);
                }
            }

            // Detect deaths: trigger skull when dying starts or player goes straight to dead
            for (let i = 0; i < pCount; i++) {
                const pid = pData[i * stride + 4];
                const dyingProgress = pData[i * stride + 5];
                const isAlive = pData[i * stride + 3] > 0.5;
                const isDying = dyingProgress > 0 || !isAlive;
                const wasDying = prevDying.get(pid) ?? false;
                if (!wasDying && isDying) {
                    const wx = pData[i * stride + 0];
                    const wy = pData[i * stride + 1];
                    const color = game.player_color(pid);
                    emitDeath(wx, wy, color);
                }
                prevDying.set(pid, isDying);
            }

            // System 1: Sync WASM → ECS components
            wasmSyncSystem(world, pData, pCount, stride, eidByIndex);

            // System 2: Sync trail data
            trailSyncSystem(world, game, memory, pCount, eidByIndex);

            // System 3: Sync zone data
            zoneSyncSystem(world, game, memory, pCount, eidByIndex);

            // System 4: Render (ECS → Three.js)
            renderSystem(world, renderer);

            // Bot ray debug (computed in JS from WASM player data)
            renderer.updateBotRays(pData, pCount, stride);
        }

        // Grid/trail debug data (global resources, not per-entity)
        const gPtr = game.grid_cells_ptr();
        const gLen = game.grid_cells_len();
        const gridData = new Uint8Array(memory.buffer, gPtr, gLen);

        if (game.grid_dirty()) {
            renderer.updateZoneGrid(gridData);
        }

        if (gridDebug.isVisible()) {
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
    }

    loop();
}

start();
