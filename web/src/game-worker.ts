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
import { P, PLAYER_HEADER } from "./frame-layout";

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
let captureBuf: Float32Array;
let grooveBuf: Float32Array;
const MAX_TRAIL_FLOATS = 512; // max trail points * 2
const MAX_ZONE_FLOATS = 2048; // max zone points * 2
// A capture piece is the trail plus the arc of boundary it cut across, so it is
// bounded by the trail length rather than by the zone's.
const MAX_CAPTURE_FLOATS = 1024;
// Shared pool across all players. Four floats per groove point — see
// `RenderBuffer::groove_buffers` — plus a NaN quad between runs.
const MAX_GROOVE_FLOATS = 2048;
/**
 * Sized from the actual player count at init, not a fixed 16.
 *
 * `?bots=` accepts up to 50 (51 players). With a hardcoded 16 the loop below
 * still iterated every player, but `trailOffset + tLen <= trailBuf.length`
 * stopped being true partway through — so trails for the later players were
 * silently dropped and never drawn.
 *
 * 16 remains the floor: in multiplayer the roster is not known at init.
 */
let maxPlayers = 16;

/** Cost of the last `game.tick()`, read by `buildAndSendFrame`. The two are
 *  separate functions now, and the on-screen meter needs the number. */
let lastTickMs = 0;

async function initialize(params: GameParams & { multiplayer?: boolean; botMode?: boolean }, isMultiplayer = false) {
    const wasm = await init();
    memory = wasm.memory;
    game = new Game(params.gridSize, params.cellSize);
    // Before the bots, so they spawn inside it.
    if (params.field === "circle") game.set_field_circle(64);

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
    // +1 for the human, +4 headroom for bots added at runtime via `addBot`.
    maxPlayers = Math.max(16, (params.bots ?? 0) + 5);
    trailBuf = new Float32Array(maxPlayers * MAX_TRAIL_FLOATS);
    zoneBuf = new Float32Array(maxPlayers * MAX_ZONE_FLOATS);
    captureBuf = new Float32Array(maxPlayers * MAX_CAPTURE_FLOATS);
    grooveBuf = new Float32Array(maxPlayers * MAX_GROOVE_FLOATS);

    self.postMessage({
        type: "ready",
        gridSize: game.grid_size(),
        cellSize: game.cell_size(),
        field: Array.from(game.field_points())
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
        self.postMessage({ type: "frame", alive, dt: 0, pCount: 0, tickMs: lastTickMs, bytes: 0 });
        return;
    }

    const pData = new Float32Array(memory.buffer, pPtr, pLen);

    // Field order lives in ./frame-layout, shared with the three readers.
    const headerBuf = new Float32Array(pCount * PLAYER_HEADER);

    let trailOffset = 0;
    let zoneOffset = 0;
    let captureOffset = 0;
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

        // Capture piece — the ground a closure just won, sent for one frame so
        // the renderer can raise it into place before redrawing the zone whole.
        const cPtr = game.capture_ptr(i);
        const cLen = game.capture_len(i);
        let captureLen = 0;
        if (cLen >= 6 && captureOffset + cLen <= captureBuf.length) {
            captureBuf.set(new Float32Array(memory.buffer, cPtr, cLen), captureOffset);
            captureLen = cLen;
        }

        // Zone (only copy when the engine is offering one)
        const zoneDirty = game.zone_dirty(i);
        let zLen = 0;
        if (zoneDirty) {
            const zPtr = game.zone_polygon_ptr(i);
            const zoneFloats = game.zone_polygon_len(i);
            if (zoneFloats < 6) {
                // Genuinely nothing to draw: the player is dead or respawning.
                zLen = -1;
            } else if (zoneOffset + zoneFloats <= zoneBuf.length) {
                zoneBuf.set(new Float32Array(memory.buffer, zPtr, zoneFloats), zoneOffset);
                zLen = zoneFloats;
            }
            // Out of room: say nothing at all. This used to fall into the same
            // "cleared" signal as an empty polygon, which told the renderer to
            // erase a zone whose owner was alive and still holding it, and
            // nothing would ever correct that. The engine re-offers every
            // player's zone on a rotation, so a skipped frame heals itself.
        }

        // Header
        const h = i * PLAYER_HEADER;
        headerBuf[h + P.id] = id;
        headerBuf[h + P.x] = pData[off];
        headerBuf[h + P.y] = pData[off + 1];
        headerBuf[h + P.angle] = pData[off + 2];
        headerBuf[h + P.alive] = pData[off + 3];
        headerBuf[h + P.dyingProgress] = pData[off + 5];
        headerBuf[h + P.color] = color;
        headerBuf[h + P.trailLen] = tLen >= 4 ? tLen : 0;
        headerBuf[h + P.zoneLen] = zoneDirty ? zLen : 0;
        headerBuf[h + P.trailOffset] = trailOffset;
        headerBuf[h + P.grooveOffset] = grooveOffset;
        headerBuf[h + P.grooveLen] = gLen;
        headerBuf[h + P.hunting] = pData[off + 6];
        headerBuf[h + P.captureOffset] = captureOffset;
        headerBuf[h + P.captureLen] = captureLen;
        headerBuf[h + P.zoneShare] = pData[off + 7];
        headerBuf[h + P.captureShare] = pData[off + 8];

        if (tLen >= 4) trailOffset += tLen;
        if (zoneDirty && zLen >= 6) zoneOffset += zLen;
        captureOffset += captureLen;
        grooveOffset += gLen;
    }

    // Copy only used portions
    const trailSlice = trailBuf.slice(0, trailOffset);
    const zoneSlice = zoneOffset > 0 ? zoneBuf.slice(0, zoneOffset) : null;
    const captureSlice = captureOffset > 0 ? captureBuf.slice(0, captureOffset) : null;
    const grooveSlice = grooveOffset > 0 ? grooveBuf.slice(0, grooveOffset) : null;
    transferables.push(trailSlice.buffer);
    if (zoneSlice) transferables.push(zoneSlice.buffer);
    if (captureSlice) transferables.push(captureSlice.buffer);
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
            dt: 0,
            pCount,
            headers: headerBuf,
            trails: trailSlice,
            zones: zoneSlice,
            captures: captureSlice,
            grooves: grooveSlice,
            gridData: gridSlice,
            gridDirty,
            // Surfaced in the on-screen meter so a stall in the simulation is
            // visible directly, instead of having to be inferred from an FPS
            // number that stays at 60 throughout one.
            tickMs: lastTickMs,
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

// ── Single-player tick ─────────────────────────────────────────────────

function doTick(dt: number) {
    if (!game) return;

    // Timed because the on-screen meter shows it: an FPS counter cannot see a
    // stall in the simulation, since rAF keeps firing at 60 while the worker is
    // late and the same positions simply get drawn twice.
    const t0 = performance.now();

    // Steering belongs to the human, so it waits for them to be alive. The
    // simulation does not: this used to skip `tick()` too, which froze every
    // bot for the whole respawn delay. Each engine system already skips dead
    // players (see `dead_human_tests`).
    if (game.is_alive() && pendingAngle !== null) {
        game.set_target_angle(pendingAngle);
    }
    game.tick(dt);
    lastTickMs = performance.now() - t0;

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
}
