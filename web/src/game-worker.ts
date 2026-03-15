/**
 * Game Worker — runs WASM simulation off main thread.
 *
 * Messages IN:
 *   { type: "init" }
 *   { type: "input", angle: number }
 *   { type: "respawn" }
 *   { type: "addBot" }
 *
 * Messages OUT:
 *   { type: "ready", gridSize: number, cellSize: number }
 *   { type: "frame", frame: GameFrame }
 */

import init, { Game } from "paper-io-engine";

interface PlayerSnapshot {
    id: number;
    x: number;
    y: number;
    angle: number;
    alive: boolean;
    dyingProgress: number;
    color: number;
    trail: Float32Array;       // x,y pairs
    trailCount: number;
    zone: Float32Array | null; // x,y pairs (only when dirty)
    zoneCount: number;
    zoneDirty: boolean;
}

export interface GameFrame {
    players: PlayerSnapshot[];
    gridData: Uint8Array | null;  // only when dirty
    gridDirty: boolean;
    trailCells: Uint8Array | null; // for debug
}

const TICK_RATE = 1000 / 60; // 60fps target
const NUM_BOTS = 2;

let game: Game;
let memory: WebAssembly.Memory;
let stride: number;
let lastTime = 0;
let pendingAngle: number | null = null;

async function initialize() {
    const wasm = await init();
    memory = wasm.memory;
    game = new Game();

    for (let i = 0; i < NUM_BOTS; i++) {
        game.add_bot();
    }

    stride = game.player_stride();

    self.postMessage({
        type: "ready",
        gridSize: game.grid_size(),
        cellSize: game.cell_size(),
    });

    lastTime = performance.now();
    tick();
}

function tick() {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05); // cap at 50ms
    lastTime = now;

    const alive = game.is_alive();

    if (alive) {
        if (pendingAngle !== null) {
            game.set_target_angle(pendingAngle);
        }
        game.tick(dt);
    }

    // Build frame snapshot
    const pCount = game.player_count();
    const pPtr = game.players_ptr();
    const pLen = game.players_len();

    const players: PlayerSnapshot[] = [];
    const transferables: ArrayBuffer[] = [];

    if (pLen > 0) {
        const pData = new Float32Array(memory.buffer, pPtr, pLen);

        for (let i = 0; i < pCount; i++) {
            const off = i * stride;
            const id = pData[off + 4];
            const color = game.player_color(id);

            // Copy trail data
            const tPtr = game.trail_ptr(i);
            const tLen = game.trail_len(i);
            let trail: Float32Array;
            let trailCount = 0;
            if (tLen >= 4) {
                trail = new Float32Array(memory.buffer, tPtr, tLen).slice(); // copy
                trailCount = tLen / 2;
                transferables.push(trail.buffer);
            } else {
                trail = new Float32Array(0);
            }

            // Copy zone data (only when dirty)
            let zone: Float32Array | null = null;
            let zoneCount = 0;
            const zoneDirty = game.zone_dirty(i);
            if (zoneDirty) {
                const zPtr = game.zone_polygon_ptr(i);
                const zLen = game.zone_polygon_len(i);
                if (zLen >= 6) {
                    zone = new Float32Array(memory.buffer, zPtr, zLen).slice();
                    zoneCount = zLen / 2;
                    transferables.push(zone.buffer);
                }
            }

            players.push({
                id, color,
                x: pData[off],
                y: pData[off + 1],
                angle: pData[off + 2],
                alive: pData[off + 3] > 0.5,
                dyingProgress: pData[off + 5],
                trail, trailCount,
                zone, zoneCount, zoneDirty,
            });
        }
    }

    // Grid data (only when dirty)
    const gridDirty = game.grid_dirty();
    let gridData: Uint8Array | null = null;
    if (gridDirty) {
        const gPtr = game.grid_cells_ptr();
        const gLen = game.grid_cells_len();
        gridData = new Uint8Array(memory.buffer, gPtr, gLen).slice();
        transferables.push(gridData.buffer);
    }

    const frame: GameFrame = {
        players,
        gridData,
        gridDirty,
        trailCells: null,
    };

    self.postMessage({ type: "frame", frame, alive, dt }, transferables as any);

    setTimeout(tick, TICK_RATE);
}

self.addEventListener("message", (e: MessageEvent) => {
    const msg = e.data;
    switch (msg.type) {
        case "init":
            initialize();
            break;
        case "input":
            pendingAngle = msg.angle;
            break;
        case "respawn":
            game?.respawn();
            break;
        case "addBot":
            game?.add_bot();
            break;
    }
});
