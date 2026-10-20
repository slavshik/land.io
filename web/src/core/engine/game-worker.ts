/**
 * Game Worker — runs WASM simulation off main thread.
 *
 * Messages IN:
 *   { type: "init", params, fieldOutline, online? } — `online` plays on a server
 *   { type: "tick", dt: number }    — main thread drives tick rate via rAF
 *   { type: "input", angle: number }
 *   { type: "respawn" }
 *   { type: "leave" }                — park the human (the lobby) until respawn
 *   { type: "revive" }               — bring the downed human back
 *   { type: "finishDeath" }          — the downed human dies after all
 *   { type: "addBot" }
 *   { type: "look", color }          — the human's colour
 *   { type: "loadLevel", level: LevelSetup, fieldOutline } — a fresh game; answers "ready"
 *
 * Messages OUT:
 *   { type: "ready", gridSize, cellSize, field, playerCount }
 *   { type: "frame", ... }
 *   Online only: { type: "net", status, rtt }, { type: "roster", players },
 *   { type: "grades", grades, xpGained }
 */

import init, { Game } from "paper-io-engine";
import { playerColor, setHumanColor } from "../identity/colors";
import type { GameParams } from "../../shared/config/url-params";
import { COLLECT_EVENT_STRIDE, COLLECTIBLE_STRIDE, P, PLAYER_HEADER } from "./frame-layout";
import type { LevelSetup, OnlineSetup } from "./worker-bridge";
import { NetGame, type SocketLike } from "../net/net-game";

let game: Game;
/** Online play: frames come from the server instead of `game` (ADR 129). */
let net: NetGame | null = null;
let memory: WebAssembly.Memory;
let stride: number;
let pendingAngle: number | null = null;
let sendWaypoints = false;

// Pre-allocated buffers to avoid GC
let trailBuf: Float32Array;
let zoneBuf: Float32Array;
let captureBuf: Float32Array;
let grooveBuf: Float32Array;
let killsBuf: Uint8Array;
const MAX_TRAIL_FLOATS = 512; // max trail points * 2
const MAX_ZONE_FLOATS = 2048; // max zone points * 2
// A capture piece is the trail plus the arc of boundary it cut across, so it is
// bounded by the trail length rather than by the zone's.
const MAX_CAPTURE_FLOATS = 1024;
// Shared pool across all players. Four floats per groove point — see
// `RenderBuffer::groove_buffers` — plus a NaN quad between runs.
const MAX_GROOVE_FLOATS = 2048;
// Matches `MAX_KILLS` in the engine.
const MAX_KILLS = 64;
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

async function initialize(params: GameParams, fieldOutline: number[]) {
    sendWaypoints = __DEBUG__ && !!params.waypoints;
    const wasm = await init();
    memory = wasm.memory;
    build({ ...params, winShare: 0, botRespawns: -1 }, fieldOutline);
}

/**
 * A new game in place of the current one: the start-up game, or a level.
 * Answers "ready" with what the main thread needs to rebuild its world.
 */
function build(
    { bots, gridSize, cellSize, autoplay, winShare, botRespawns, coinShare, revives = 0 }: LevelSetup,
    fieldOutline: number[]
) {
    game?.free();
    pendingAngle = null;
    game = new Game(gridSize, cellSize);
    // The level supplies normalized geometry. Rust owns validation and walls;
    // install it before bots spawn, then send the accepted outline to rendering.
    const half = game.grid_size() * game.cell_size() * 0.5;
    if (!game.set_field(new Float32Array(fieldOutline.map(n => n * half)))) {
        throw new Error("Unsupported field outline: the engine requires a simple polygon inside the grid");
    }
    if (autoplay) game.enable_autoplay();

    for (let i = 0; i < bots; i++) {
        game.add_bot();
    }
    game.configure_level(winShare, botRespawns, revives);
    if (coinShare !== undefined) game.set_coin_share(coinShare);

    stride = game.player_stride();
    if (game.collectible_stride() !== COLLECTIBLE_STRIDE || game.collect_event_stride() !== COLLECT_EVENT_STRIDE) {
        throw new Error("Collectible buffer layout differs between the engine and frame-layout.ts");
    }

    // Pre-allocate buffers
    // +1 for the main player, +4 headroom for bots added at runtime via `addBot`.
    maxPlayers = bots + 5;
    trailBuf = new Float32Array(maxPlayers * MAX_TRAIL_FLOATS);
    zoneBuf = new Float32Array(maxPlayers * MAX_ZONE_FLOATS);
    captureBuf = new Float32Array(maxPlayers * MAX_CAPTURE_FLOATS);
    grooveBuf = new Float32Array(maxPlayers * MAX_GROOVE_FLOATS);
    killsBuf = new Uint8Array(maxPlayers * MAX_KILLS);

    self.postMessage({
        type: "ready",
        gridSize: game.grid_size(),
        cellSize: game.cell_size(),
        field: Array.from(game.field_points()),
        playerCount: game.player_count()
    });
}

/** Join a room on the game server; "ready" waits for its welcome. */
function startOnline(online: OnlineSetup) {
    net = new NetGame(
        online.url,
        online.hello,
        {
            ready: info => self.postMessage({ type: "ready", ...info }),
            failed: code => self.postMessage({ type: "init-error", message: `online: ${code}` }),
            status: (status, rtt) => self.postMessage({ type: "net", status, rtt }),
            roster: players => self.postMessage({ type: "roster", players }),
            grades: (grades, xpGained) => self.postMessage({ type: "grades", grades, xpGained })
        },
        url => new WebSocket(url) as unknown as SocketLike
    );
}

function doTick(dt: number) {
    if (net) {
        const { msg, transfer } = net.frame(dt);
        self.postMessage(msg, transfer as any);
        return;
    }
    if (!game) return;

    // Timed because the on-screen meter shows it: an FPS counter cannot see a
    // stall in the simulation, since rAF keeps firing at 60 while the worker is
    // late and the same positions simply get drawn twice.
    const __t0 = performance.now();

    const alive = game.is_alive();

    // Steering belongs to the human, so it waits for them to be alive. The
    // simulation does not: this used to skip `tick()` too, which froze every
    // bot for the whole respawn delay. Each engine system already skips dead
    // players (see `dead_human_tests`).
    if (alive && pendingAngle !== null) {
        game.set_target_angle(pendingAngle);
    }
    game.tick(dt);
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

    // Field order lives in ./frame-layout, shared with its readers.
    const headerBuf = new Float32Array(pCount * PLAYER_HEADER);

    let trailOffset = 0;
    let zoneOffset = 0;
    let captureOffset = 0;
    let grooveOffset = 0;
    let killsOffset = 0;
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

        // Kill list: who this life has killed, drawn as a tail behind it.
        const kLen = game.kills_len(i);
        let killsLen = 0;
        if (kLen > 0 && killsOffset + kLen <= killsBuf.length) {
            killsBuf.set(new Uint8Array(memory.buffer, game.kills_ptr(i), kLen), killsOffset);
            killsLen = kLen;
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
        headerBuf[h + P.killsOffset] = killsOffset;
        headerBuf[h + P.killsLen] = killsLen;
        headerBuf[h + P.score] = pData[off + 9];
        headerBuf[h + P.skulls] = pData[off + 10];
        headerBuf[h + P.coins] = pData[off + 11];
        headerBuf[h + P.cutAt] = pData[off + 12];

        if (tLen >= 4) trailOffset += tLen;
        if (zoneDirty && zLen >= 6) zoneOffset += zLen;
        captureOffset += captureLen;
        grooveOffset += gLen;
        killsOffset += killsLen;
    }

    // Copy only used portions
    const trailSlice = trailBuf.slice(0, trailOffset);
    const zoneSlice = zoneOffset > 0 ? zoneBuf.slice(0, zoneOffset) : null;
    const captureSlice = captureOffset > 0 ? captureBuf.slice(0, captureOffset) : null;
    const grooveSlice = grooveOffset > 0 ? grooveBuf.slice(0, grooveOffset) : null;
    const killsSlice = killsOffset > 0 ? killsBuf.slice(0, killsOffset) : null;
    transferables.push(trailSlice.buffer);
    if (zoneSlice) transferables.push(zoneSlice.buffer);
    if (captureSlice) transferables.push(captureSlice.buffer);
    if (grooveSlice) transferables.push(grooveSlice.buffer);
    if (killsSlice) transferables.push(killsSlice.buffer);

    // Collectibles: the whole set, but only on a tick that changed it. It can
    // be thousands of coins, and most ticks change nothing. Pickups exist
    // only on the tick they happened.
    const collectibles = game.collectibles_dirty()
        ? new Float32Array(memory.buffer, game.collectibles_ptr(), game.collectibles_len()).slice()
        : null;
    if (collectibles) transferables.push(collectibles.buffer);
    const evLen = game.collect_events_len();
    const collects = evLen > 0
        ? new Float32Array(memory.buffer, game.collect_events_ptr(), evLen).slice()
        : null;
    if (collects) transferables.push(collects.buffer);

    // Bot ray debug — now handled renderer-side from position+angle

    // Bot waypoints — debug-only, copied out of WASM only when requested.
    let waypointData: Float32Array | null = null;
    if (__DEBUG__ && sendWaypoints) {
        waypointData = game.bot_waypoints();
        transferables.push(waypointData.buffer as ArrayBuffer);
    }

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
            // Read after the tick, so the game over screen can name the killer.
            killedBy: alive ? 0 : game.human_killed_by(),
            levelState: game.level_state(),
            dt,
            pCount,
            headers: headerBuf,
            trails: trailSlice,
            zones: zoneSlice,
            captures: captureSlice,
            grooves: grooveSlice,
            kills: killsSlice,
            collectibles,
            collects,
            gridData: gridSlice,
            gridDirty,
            waypoints: waypointData,
            // Surfaced in the on-screen meter so a stall in the simulation is
            // visible directly, instead of having to be inferred from an FPS
            // number that stays at 60 throughout one.
            tickMs,
            bytes:
                headerBuf.byteLength +
                trailSlice.byteLength +
                (zoneSlice?.byteLength ?? 0) +
                (grooveSlice?.byteLength ?? 0) +
                (killsSlice?.byteLength ?? 0) +
                (collectibles?.byteLength ?? 0) +
                (collects?.byteLength ?? 0) +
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
            if (msg.online) {
                startOnline(msg.online);
                break;
            }
            initialize(msg.params, msg.fieldOutline).catch(error => {
                self.postMessage({ type: "init-error", message: String(error) });
            });
            break;
        case "loadLevel":
            try {
                build(msg.level, msg.fieldOutline);
            } catch (error) {
                self.postMessage({ type: "init-error", message: String(error) });
            }
            break;
        case "tick":
            doTick(msg.dt);
            break;
        case "input":
            pendingAngle = msg.angle;
            net?.input(msg.angle);
            break;
        case "respawn":
            if (net) net.respawn();
            else game?.respawn();
            break;
        case "leave":
            game?.leave();
            break;
        case "revive":
            game?.revive_human();
            break;
        case "finishDeath":
            game?.finish_human_death();
            break;
        case "addBot":
            game?.add_bot();
            break;
        case "look":
            setHumanColor(msg.color);
            break;
        case "snapshot":
            if (game) {
                const data = game.snapshot();
                self.postMessage({ type: "snapshot", data });
            }
            break;
    }
}
