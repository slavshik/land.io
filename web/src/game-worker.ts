/**
 * Game Worker — runs WASM simulation off main thread.
 *
 * Single-player messages:
 *   IN:  init, tick, input, respawn, addBot, snapshot
 *   OUT: ready, frame, snapshot
 *
 * Multiplayer messages:
 *   IN:  initMultiplayer, netInputs, netAdvance, netPredict,
 *         netSnapshot, netAddPlayer, netRemovePlayer, netSnapshotRequest
 *   OUT: ready, frame, playerAdded, netSnapshotResponse, simTick
 */

import init, { Game } from "paper-io-engine";
import { playerColor } from "./colors";
import type { GameParams } from "./url-params";

let game: Game;
let memory: WebAssembly.Memory;
let stride: number;
let pendingAngle: number | null = null;
let mode: "single" | "multiplayer" = "single";

/** Latest confirmed input per player (JS-side, bypasses Rust tick-indexed buffer). */
const latestInputs = new Map<number, number>();

// Pre-allocated buffers to avoid GC
let trailBuf: Float32Array;
let zoneBuf: Float32Array;
let grooveBuf: Float32Array;
const MAX_TRAIL_FLOATS = 512;
const MAX_ZONE_FLOATS = 2048;
const MAX_GROOVE_FLOATS = 2048;
const MAX_PLAYERS = 16;

async function initialize(params: GameParams & { multiplayer?: boolean; botMode?: boolean }, isMultiplayer = false) {
    const wasm = await init();
    memory = wasm.memory;
    game = new Game(params.gridSize, params.cellSize);

    if (!isMultiplayer) {
        for (let i = 0; i < params.bots; i++) {
            game.add_bot();
        }
    } else if (params.botMode) {
        // Bot debug mode: remove the default human player, replace with a bot.
        // The bot runs AI automatically — no joystick/keyboard needed.
        game.remove_player(1);
        const botId = game.add_bot();
        // Tell main thread which ID to follow with the camera
        self.postMessage({ type: "botPlayer", id: botId });
    }

    mode = isMultiplayer ? "multiplayer" : "single";
    stride = game.player_stride();

    // Pre-allocate buffers
    trailBuf = new Float32Array(MAX_PLAYERS * MAX_TRAIL_FLOATS);
    zoneBuf = new Float32Array(MAX_PLAYERS * MAX_ZONE_FLOATS);
    grooveBuf = new Float32Array(MAX_PLAYERS * MAX_GROOVE_FLOATS);

    self.postMessage({
        type: "ready",
        gridSize: game.grid_size(),
        cellSize: game.cell_size()
    });
}

// ── Frame builder (shared between single-player and multiplayer) ───────

function buildAndSendFrame() {
    if (!game) return;

    const alive = game.is_alive();
    const pCount = game.player_count();
    const pPtr = game.players_ptr();
    const pLen = game.players_len();

    if (pLen === 0) {
        self.postMessage({ type: "frame", alive, dt: 0, pCount: 0 });
        return;
    }

    const pData = new Float32Array(memory.buffer, pPtr, pLen);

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

        // Groove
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
                zLen = -1;
            }
        }

        // Header
        const h = i * PLAYER_HEADER;
        headerBuf[h] = id;
        headerBuf[h + 1] = pData[off];     // x
        headerBuf[h + 2] = pData[off + 1]; // y
        headerBuf[h + 3] = pData[off + 2]; // angle
        headerBuf[h + 4] = pData[off + 3]; // alive
        headerBuf[h + 5] = pData[off + 5]; // dyingProgress
        headerBuf[h + 6] = color;
        headerBuf[h + 7] = tLen >= 4 ? tLen : 0;
        headerBuf[h + 8] = zoneDirty ? zLen : 0;
        headerBuf[h + 9] = trailOffset;
        headerBuf[h + 10] = grooveOffset;
        headerBuf[h + 11] = gLen;
        headerBuf[h + 12] = pData[off + 6]; // hunting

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
            dt: 0,
            pCount,
            headers: headerBuf,
            trails: trailSlice,
            zones: zoneSlice,
            grooves: grooveSlice,
            gridData: gridSlice,
            gridDirty
        },
        transferables as any
    );
}

// ── Single-player tick ─────────────────────────────────────────────────

function doTick(dt: number) {
    if (!game) return;

    const alive = game.is_alive();
    if (alive) {
        if (pendingAngle !== null) {
            game.set_target_angle(pendingAngle);
        }
        game.tick(dt);
    }

    buildAndSendFrame();
}

// ── Message handler ────────────────────────────────────────────────────

self.addEventListener("message", (e: MessageEvent) => {
    const msg = e.data;
    switch (msg.type) {
        // ── Single-player messages ─────────────────────────────────
        case "init":
            initialize(msg.params, msg.params?.multiplayer === true);
            break;
        case "tick":
            if (mode === "single") doTick(msg.dt);
            break;
        case "input":
            if (mode === "single") {
                pendingAngle = msg.angle;
            }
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

        // ── Multiplayer messages ───────────────────────────────────

        case "netInputs": {
            // Store latest angle per player (JS-side Map, bypasses Rust tick buffer).
            // The tick-indexed buffer has a mismatch between serverTick and simTick;
            // direct apply_input before each tick is simpler and correct.
            if (!game) break;
            const inputs: { playerId: number; angle: number }[] = msg.inputs;
            for (const inp of inputs) {
                latestInputs.set(inp.playerId, inp.angle);
            }
            break;
        }

        case "netAdvance": {
            // Advance simulation: apply latest inputs then tick_fixed for each step.
            if (!game) break;
            const toTick: number = msg.toTick;
            while (game.sim_tick() < toTick) {
                // Apply all known player inputs before each tick
                for (const [pid, angle] of latestInputs) {
                    game.apply_input(pid, angle);
                }
                game.tick_fixed();
            }
            if (msg.sendFrame !== false) {
                buildAndSendFrame();
            }
            self.postMessage({ type: "simTick", tick: game.sim_tick() });
            break;
        }

        case "netPredict": {
            // Run prediction ticks: apply all known inputs + local override
            if (!game) break;
            const ticks: number = msg.ticks || 1;
            for (let i = 0; i < ticks; i++) {
                // Apply all known remote inputs
                for (const [pid, angle] of latestInputs) {
                    game.apply_input(pid, angle);
                }
                // Override with local player's latest input
                if (msg.angle != null) {
                    game.apply_input(msg.localId, msg.angle);
                }
                game.tick_fixed();
            }
            buildAndSendFrame();
            break;
        }

        case "netSnapshot": {
            // Restore game state from snapshot
            if (!game) break;
            game.restore_from_snapshot_json(msg.json);
            self.postMessage({ type: "simTick", tick: game.sim_tick() });
            break;
        }

        case "netAddPlayer": {
            if (!game) break;
            const id = game.add_remote_player();
            self.postMessage({ type: "playerAdded", id });
            break;
        }

        case "netRemovePlayer": {
            if (!game) break;
            game.remove_player(msg.id);
            break;
        }

        case "netSnapshotRequest": {
            if (!game) break;
            const json = game.snapshot();
            const tick = game.sim_tick();
            self.postMessage({ type: "netSnapshotResponse", json, tick });
            break;
        }
    }
});
