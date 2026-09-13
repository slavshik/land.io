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
import { playerColor } from "./colors";
import type { GameParams } from "./url-params";

let game: Game;
let memory: WebAssembly.Memory;
let stride: number;
let pendingAngle: number | null = null;

// Pre-allocated buffers to avoid GC
let trailBuf: Float32Array;
let zoneBuf: Float32Array;
let grooveBuf: Float32Array;
const MAX_TRAIL_FLOATS = 512; // max trail points * 2
const MAX_ZONE_FLOATS = 2048; // max zone points * 2
// Shared pool across all players. Four floats per groove point — see
// `RenderBuffer::groove_buffers` — plus a NaN quad between runs.
const MAX_GROOVE_FLOATS = 2048;
/**
 * Sized from the actual player count at init, not a fixed 16.
 *
 * `?bots=` accepts up to 50 (51 players). With a hardcoded 16 the loop below
 * still iterated every player, but `trailOffset + tLen <= trailBuf.length`
 * stopped being true partway through — so trails for the later players were
 * silently dropped and never drawn. Sizing to the real count fixes that
 * without over-allocating for a small game.
 */
let maxPlayers = 16;

// Track what changed to avoid redundant copies
let prevTrailLens: number[] = [];
let lastSentGridDirty = false;

async function initialize({ bots, gridSize, cellSize }: GameParams) {
    const wasm = await init();
    memory = wasm.memory;
    game = new Game(gridSize, cellSize);

    for (let i = 0; i < bots; i++) {
        game.add_bot();
    }

    stride = game.player_stride();

    // Pre-allocate buffers
    // +1 for the human, +4 headroom for bots added at runtime via `addBot`.
    maxPlayers = bots + 5;
    trailBuf = new Float32Array(maxPlayers * MAX_TRAIL_FLOATS);
    zoneBuf = new Float32Array(maxPlayers * MAX_ZONE_FLOATS);
    grooveBuf = new Float32Array(maxPlayers * MAX_GROOVE_FLOATS);
    prevTrailLens = new Array(maxPlayers).fill(0);

    self.postMessage({
        type: "ready",
        gridSize: game.grid_size(),
        cellSize: game.cell_size()
    });
}

function doTick(dt: number) {
    if (!game) return;

    // Timed because the on-screen meter shows it: an FPS counter cannot see a
    // stall in the simulation, since rAF keeps firing at 60 while the worker is
    // late and the same positions simply get drawn twice.
    const __t0 = performance.now();

    const alive = game.is_alive();

    if (alive) {
        if (pendingAngle !== null) {
            game.set_target_angle(pendingAngle);
        }
        game.tick(dt);
    }
    const tickMs = performance.now() - __t0;

    // Build frame — minimal allocations
    const pCount = game.player_count();
    const pPtr = game.players_ptr();
    const pLen = game.players_len();

    if (pLen === 0) {
        self.postMessage({ type: "frame", alive, dt, pCount: 0, tickMs, bytes: 0 });
        return;
    }

    const pData = new Float32Array(memory.buffer, pPtr, pLen);

    // Pack player data into a flat array: [id, x, y, angle, alive, dying, color, trailLen, zoneLen, trailOffset, maskOffset, maskLen, hunting]
    const PLAYER_HEADER = 13;
    const headerBuf = new Float32Array(pCount * PLAYER_HEADER);

    let trailOffset = 0;
    let zoneOffset = 0;
    let grooveOffset = 0;
    const transferables: ArrayBuffer[] = [];

    for (let i = 0; i < pCount; i++) {
        const off = i * stride;
        const id = pData[off + 4];
        const color = playerColor(id);

        // Trail
        const tPtr = game.trail_ptr(i);
        const tLen = game.trail_len(i);

        if (tLen >= 4 && trailOffset + tLen <= trailBuf.length) {
            const src = new Float32Array(memory.buffer, tPtr, tLen);
            trailBuf.set(src, trailOffset);
        }

        // Groove (sampled trail points over foreign zones)
        const gPtr = game.groove_ptr(i);
        const gLen = game.groove_len(i);
        if (gLen > 0 && grooveOffset + gLen <= grooveBuf.length) {
            const src = new Float32Array(memory.buffer, gPtr, gLen);
            grooveBuf.set(src, grooveOffset);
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
            } else {
                zLen = -1; // signal: zone cleared
            }
        }

        // Header
        const h = i * PLAYER_HEADER;
        headerBuf[h] = id;
        headerBuf[h + 1] = pData[off]; // x
        headerBuf[h + 2] = pData[off + 1]; // y
        headerBuf[h + 3] = pData[off + 2]; // angle
        headerBuf[h + 4] = pData[off + 3]; // alive
        headerBuf[h + 5] = pData[off + 5]; // dyingProgress
        headerBuf[h + 6] = color;
        headerBuf[h + 7] = tLen >= 4 ? tLen : 0; // trailLen (floats)
        headerBuf[h + 8] = zoneDirty ? zLen : 0; // zoneLen: >0=data, -1=cleared, 0=not dirty
        headerBuf[h + 9] = trailOffset; // trail data offset in trailBuf
        headerBuf[h + 10] = grooveOffset; // groove data offset in grooveBuf
        headerBuf[h + 11] = gLen; // groove length (floats)
        headerBuf[h + 12] = pData[off + 6]; // hunting flag

        if (tLen >= 4) trailOffset += tLen;
        if (zoneDirty && zLen >= 6) zoneOffset += zLen;
        grooveOffset += gLen;
    }

    // Copy only used portions
    const trailSlice = trailBuf.slice(0, trailOffset);
    const zoneSlice = zoneOffset > 0 ? zoneBuf.slice(0, zoneOffset) : null;
    const grooveSlice = grooveOffset > 0 ? grooveBuf.slice(0, grooveOffset) : null;
    transferables.push(trailSlice.buffer);
    if (zoneSlice) transferables.push(zoneSlice.buffer);
    if (grooveSlice) transferables.push(grooveSlice.buffer);

    // Bot ray debug — now handled renderer-side from position+angle

    // Grid
    const gridDirty = game.grid_dirty();
    let gridSlice: Uint8Array | null = null;
    if (gridDirty) {
        const gPtr = game.grid_cells_ptr();
        const gLen = game.grid_cells_len();
        gridSlice = new Uint8Array(memory.buffer, gPtr, gLen).slice();
        transferables.push(gridSlice.buffer);
    }

    self.postMessage(
        {
            type: "frame",
            alive,
            dt,
            pCount,
            headers: headerBuf,
            trails: trailSlice,
            zones: zoneSlice,
            grooves: grooveSlice,
            gridData: gridSlice,
            gridDirty,
            // Surfaced in the on-screen meter so a stall in the simulation is
            // visible directly, instead of having to be inferred from an FPS
            // number that stays at 60 throughout one.
            tickMs,
            bytes:
                headerBuf.byteLength +
                trailSlice.byteLength +
                (zoneSlice?.byteLength ?? 0) +
                (grooveSlice?.byteLength ?? 0) +
                (gridSlice?.byteLength ?? 0)
        },
        transferables as any
    );
}

self.addEventListener("message", (e: MessageEvent) => handleMessage(e));

function handleMessage(e: MessageEvent) {
    const msg = e.data;
    switch (msg.type) {
        case "init":
            initialize(msg.params);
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
        case "snapshot":
            if (game) {
                const data = game.snapshot();
                self.postMessage({ type: "snapshot", data });
            }
            break;
    }
}
