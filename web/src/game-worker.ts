/**
 * Game Worker — runs WASM simulation off main thread.
 *
 * Messages IN:
 *   { type: "init" }
 *   { type: "tick", dt: number }    — main thread drives tick rate via rAF
 *   { type: "input", angle: number }
 *   { type: "respawn" }
 *   { type: "addBot" }
 *
 * Messages OUT:
 *   { type: "ready", gridSize, cellSize }
 *   { type: "frame", ... }
 */

import init, { Game } from "paper-io-engine";

const NUM_BOTS = 2;

let game: Game;
let memory: WebAssembly.Memory;
let stride: number;
let pendingAngle: number | null = null;
let sendTrailCells = false;

// Pre-allocated buffers to avoid GC
let trailBuf: Float32Array;
let zoneBuf: Float32Array;
const MAX_TRAIL_FLOATS = 512;  // max trail points * 2
const MAX_ZONE_FLOATS = 2048;  // max zone points * 2
const MAX_PLAYERS = 8;

// Track what changed to avoid redundant copies
let prevTrailLens: number[] = [];
let lastSentGridDirty = false;

async function initialize() {
    const wasm = await init();
    memory = wasm.memory;
    game = new Game();

    for (let i = 0; i < NUM_BOTS; i++) {
        game.add_bot();
    }

    stride = game.player_stride();

    // Pre-allocate buffers
    trailBuf = new Float32Array(MAX_PLAYERS * MAX_TRAIL_FLOATS);
    zoneBuf = new Float32Array(MAX_PLAYERS * MAX_ZONE_FLOATS);
    prevTrailLens = new Array(MAX_PLAYERS).fill(0);

    self.postMessage({
        type: "ready",
        gridSize: game.grid_size(),
        cellSize: game.cell_size(),
    });
}

function doTick(dt: number) {
    if (!game) return;

    const alive = game.is_alive();

    if (alive) {
        if (pendingAngle !== null) {
            game.set_target_angle(pendingAngle);
        }
        game.tick(dt);
    }

    // Build frame — minimal allocations
    const pCount = game.player_count();
    const pPtr = game.players_ptr();
    const pLen = game.players_len();

    if (pLen === 0) {
        self.postMessage({ type: "frame", alive, dt, pCount: 0 });
        return;
    }

    const pData = new Float32Array(memory.buffer, pPtr, pLen);

    // Pack player data into a flat array: [id, x, y, angle, alive, dying, color, trailLen, zoneLen, zoneDirty]
    const PLAYER_HEADER = 10;
    const headerBuf = new Float32Array(pCount * PLAYER_HEADER);

    let trailOffset = 0;
    let zoneOffset = 0;
    const transferables: ArrayBuffer[] = [];

    for (let i = 0; i < pCount; i++) {
        const off = i * stride;
        const id = pData[off + 4];
        const color = game.player_color(id);

        // Trail
        const tPtr = game.trail_ptr(i);
        const tLen = game.trail_len(i);

        if (tLen >= 4 && trailOffset + tLen <= trailBuf.length) {
            const src = new Float32Array(memory.buffer, tPtr, tLen);
            trailBuf.set(src, trailOffset);
        }

        // Zone (only copy when dirty)
        const zoneDirty = game.zone_dirty(i);
        let zLen = 0;
        if (zoneDirty) {
            const zPtr = game.zone_polygon_ptr(i);
            zLen = game.zone_polygon_len(i);
            if (zLen >= 6 && zoneOffset + zLen <= zoneBuf.length) {
                const src = new Float32Array(memory.buffer, zPtr, zLen);
                zoneBuf.set(src, zoneOffset);
            }
        }

        // Header
        const h = i * PLAYER_HEADER;
        headerBuf[h]     = id;
        headerBuf[h + 1] = pData[off];      // x
        headerBuf[h + 2] = pData[off + 1];  // y
        headerBuf[h + 3] = pData[off + 2];  // angle
        headerBuf[h + 4] = pData[off + 3];  // alive
        headerBuf[h + 5] = pData[off + 5];  // dyingProgress
        headerBuf[h + 6] = color;
        headerBuf[h + 7] = tLen >= 4 ? tLen : 0;  // trailLen (floats)
        headerBuf[h + 8] = zoneDirty ? zLen : 0;   // zoneLen (floats, 0 if not dirty)
        headerBuf[h + 9] = trailOffset;             // trail data offset in trailBuf

        if (tLen >= 4) trailOffset += tLen;
        if (zoneDirty && zLen >= 6) zoneOffset += zLen;
    }

    // Copy only used portions
    const trailSlice = trailBuf.slice(0, trailOffset);
    const zoneSlice = zoneOffset > 0 ? zoneBuf.slice(0, zoneOffset) : null;
    transferables.push(trailSlice.buffer);
    if (zoneSlice) transferables.push(zoneSlice.buffer);

    // Grid
    const gridDirty = game.grid_dirty();
    let gridSlice: Uint8Array | null = null;
    if (gridDirty) {
        const gPtr = game.grid_cells_ptr();
        const gLen = game.grid_cells_len();
        gridSlice = new Uint8Array(memory.buffer, gPtr, gLen).slice();
        transferables.push(gridSlice.buffer);
    }

    // Trail cells (for debug overlay — only in dev)
    let trailCellsSlice: Uint8Array | null = null;
    if (sendTrailCells) {
        const tcPtr = game.trail_cells_ptr();
        const tcLen = game.trail_cells_len();
        trailCellsSlice = new Uint8Array(memory.buffer, tcPtr, tcLen).slice();
        transferables.push(trailCellsSlice.buffer);
    }

    self.postMessage({
        type: "frame",
        alive, dt, pCount,
        headers: headerBuf,
        trails: trailSlice,
        zones: zoneSlice,
        gridData: gridSlice,
        gridDirty,
        trailCells: trailCellsSlice,
    }, transferables as any);
}

self.addEventListener("message", (e: MessageEvent) => {
    const msg = e.data;
    switch (msg.type) {
        case "init":
            initialize();
            break;
        case "tick":
            doTick(msg.dt);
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
        case "debug":
            sendTrailCells = msg.enabled ?? false;
            break;
    }
});
