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

/** Latest confirmed input per network player (JS-side, bypasses Rust tick-indexed buffer). */
const latestInputs = new Map<number, number>();
/** Per-player input queues (batched protocol). Each queue is ordered by tick. */
const inputQueues = new Map<number, { tick: number; angle: number }[]>();
/** Map server/network player IDs to engine-local player IDs. */
const networkToEnginePlayerId = new Map<number, number>();
/** Exact engine-local ID for the multiplayer bot-controlled local player. */
let localBotEngineId: number | null = null;
/** Engine ID of the local player (bot or human). Used for frame localPlayerId. */
let localEngineId: number = 1;
/** Last sim tick for which a botInput was emitted (dedup between advance/predict). */
let lastBotInputTick = -1;

// Pre-allocated buffers to avoid GC
let trailBuf: Float32Array;
let zoneBuf: Float32Array;
let captureBuf: Float32Array;
let grooveBuf: Float32Array;
let runtimeParams: (GameParams & { multiplayer?: boolean; botMode?: boolean }) | null = null;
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
    runtimeParams = params;
    const wasm = await init();
    memory = wasm.memory;
    game = new Game(params.gridSize, params.cellSize);
    // Before the bots, so they spawn inside it.
    if (params.field === "circle") game.set_field_circle(64);

    if (!isMultiplayer) {
        // The engine starts empty (`GameEngine::new`); single-player is the
        // human at index 0 plus bots, which is what `set_target_angle`,
        // `is_alive` and `respawn` all address.
        game.add_human_player();
        for (let i = 0; i < params.bots; i++) {
            game.add_bot();
        }
    } else if (params.botMode) {
        // Bot debug mode: remove the default human player, replace with a bot.
        // The bot runs AI automatically — no joystick/keyboard needed.
        game.remove_player(1);
        game.add_bot();
        const initSnapshot = JSON.parse(game.snapshot());
        const initPlayerIds = Array.isArray(initSnapshot.players)
            ? initSnapshot.players.map((p: { state: { id: number } }) => p.state.id)
            : [];
        // In bot mode after replacing the default human, there should be one local player left.
        // Derive its real runtime ID from the snapshot instead of trusting add_bot() return value.
        if (initPlayerIds.length === 0) {
            throw new Error("[MP] Bot init failed: no players in snapshot after add_bot()");
        }
        localBotEngineId = initPlayerIds[0];
        localEngineId = initPlayerIds[0];
        console.log("[MP] bot init snapshot", { initPlayerIds, localBotEngineId, localEngineId });
        // Network→engine mapping is deferred until join_ack via netSetLocalPlayerId.
        // Tell main thread which ID to follow with the camera
        self.postMessage({ type: "botPlayer", id: localEngineId });
    } else if (isMultiplayer) {
        // The engine starts empty, so the local player must be spawned here.
        // It gets no BotAI: its input arrives from the net loop via apply_input.
        localEngineId = game.add_remote_player();
        // Network→engine mapping is deferred until join_ack via netSetLocalPlayerId.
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
        self.postMessage({
            type: "frame",
            alive,
            dt: 0,
            pCount: 0,
            tickMs: lastTickMs,
            bytes: 0,
            localPlayerId: localEngineId
        });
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
    let gridSlice: Uint8Array<ArrayBuffer> | null = null;
    if (gridDirty) {
        const gPtr = game.grid_cells_ptr();
        const gLen = game.grid_cells_len();
        gridSlice = new Uint8Array(memory.buffer, gPtr, gLen).slice();
        transferables.push(gridSlice.buffer as ArrayBuffer);
    }

    self.postMessage(
        {
            type: "frame",
            alive,
            dt: 0,
            pCount,
            localPlayerId: localEngineId,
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

        case "netSetLocalPlayerId": {
            const networkId: number = msg.networkId;
            // Both modes spawn the local player during init; reuse that ID
            // instead of assuming the engine numbered it 1.
            const engineId = localBotEngineId ?? localEngineId;
            networkToEnginePlayerId.set(networkId, engineId);
            localEngineId = engineId;
            console.log("[MP] netSetLocalPlayerId", { networkId, engineId });
            break;
        }

        case "netInputs": {
            // Batched: append per-player input sequences to queues
            if (!game) break;
            const players: { playerId: number; inputs: { tick: number; angle: number }[] }[] = msg.players;
            for (const p of players) {
                let queue = inputQueues.get(p.playerId);
                if (!queue) {
                    queue = [];
                    inputQueues.set(p.playerId, queue);
                }
                for (const inp of p.inputs) {
                    queue.push(inp);
                }
                // Also keep latestInputs updated for prediction fallback
                if (p.inputs.length > 0) {
                    latestInputs.set(p.playerId, p.inputs[p.inputs.length - 1].angle);
                }
            }
            break;
        }

        case "netAdvance": {
            // Advance simulation: apply inputs then tick_fixed for each step.
            if (!game) break;
            const toTick: number = msg.toTick;
            while (game.sim_tick() < toTick) {
                // Pop one input per player from their queue each tick
                for (const [networkPid, queue] of inputQueues) {
                    if (queue.length > 0) {
                        const inp = queue.shift()!;
                        const enginePid = networkToEnginePlayerId.get(networkPid) ?? networkPid;
                        game.apply_input(enginePid, inp.angle);
                        latestInputs.set(networkPid, inp.angle);
                    }
                }
                game.tick_fixed();
                // Emit bot input from confirmed ticks (authoritative)
                if (runtimeParams?.multiplayer && runtimeParams?.botMode && localBotEngineId != null) {
                    const t = game.sim_tick();
                    if (t > lastBotInputTick) {
                        lastBotInputTick = t;
                        const angle = game.get_player_angle(localBotEngineId);
                        self.postMessage({ type: "botInput", angle, tick: t });
                    }
                }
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
                for (const [networkPid, angle] of latestInputs) {
                    const enginePid = networkToEnginePlayerId.get(networkPid) ?? networkPid;
                    game.apply_input(enginePid, angle);
                }
                // Override with local player's latest input (map network→engine ID)
                if (msg.angle != null) {
                    const localEngineId = networkToEnginePlayerId.get(msg.localId) ?? msg.localId;
                    game.apply_input(localEngineId, msg.angle);
                }
                game.tick_fixed();
                // Only emit bot input from prediction if no confirmed advance has happened yet
                // (bootstrap: need prediction to kick-start the input→server→broadcast loop)
                if (runtimeParams?.multiplayer && runtimeParams?.botMode && localBotEngineId != null) {
                    const t = game.sim_tick();
                    if (t > lastBotInputTick) {
                        lastBotInputTick = t;
                        const angle = game.get_player_angle(localBotEngineId);
                        self.postMessage({ type: "botInput", angle, tick: t });
                    }
                }
            }
            buildAndSendFrame();
            break;
        }

        case "netSnapshot": {
            // Restore game state from snapshot (late-join or desync correction).
            // After restore, rebuild network→engine ID mappings since the engine
            // state now matches the authority's state, not our local init.
            if (!game) break;

            const myNetworkId: number | undefined = msg.myNetworkId;

            // Unwrap: authority embeds idMap alongside the engine snapshot.
            // Fall back to raw JSON for backward compat (direct snapshot without wrapper).
            let engineJson: string;
            let authorityIdMap: Record<string, number> | null = null;
            try {
                const parsed = JSON.parse(msg.json);
                if (parsed.engine && parsed.idMap) {
                    engineJson = JSON.stringify(parsed.engine);
                    authorityIdMap = parsed.idMap;
                } else {
                    engineJson = msg.json;
                }
            } catch {
                engineJson = msg.json;
            }

            game.restore_from_snapshot_json(engineJson);

            // Flush all stale state — snapshot resets the sim clock, so old
            // queued inputs would cause divergence if applied to the new state.
            latestInputs.clear();
            inputQueues.clear();

            // Rebuild mappings: prefer authority's idMap (reliable), fall back to
            // order-based matching with join_ack playerList (fragile — hecs iteration
            // order may not match server join order).
            const playerList: { id: number; name: string }[] | undefined = msg.playerList;
            if (authorityIdMap) {
                networkToEnginePlayerId.clear();
                for (const [netIdStr, engId] of Object.entries(authorityIdMap)) {
                    networkToEnginePlayerId.set(Number(netIdStr), engId);
                }
            } else if (playerList) {
                // Legacy fallback: order-based matching
                const snap = JSON.parse(engineJson);
                const engineIds: number[] = Array.isArray(snap.players)
                    ? snap.players.map((p: { state: { id: number } }) => p.state.id)
                    : [];
                networkToEnginePlayerId.clear();
                for (let i = 0; i < Math.min(playerList.length, engineIds.length); i++) {
                    networkToEnginePlayerId.set(playerList[i].id, engineIds[i]);
                }
            }

            // Update local engine ID to match the restored snapshot
            const myEngineId = myNetworkId != null ? networkToEnginePlayerId.get(myNetworkId) : undefined;
            console.log("[MP] netSnapshot localEngineId update", {
                myNetworkId, myEngineId,
                localEngineIdBefore: localEngineId,
                localEngineIdAfter: myEngineId ?? localEngineId,
            });
            if (myEngineId != null) {
                localEngineId = myEngineId;
                if (runtimeParams?.botMode) {
                    localBotEngineId = myEngineId;
                }
                self.postMessage({ type: "botPlayer", id: myEngineId });
            }

            // Swap bot AI: our player needs AI, all others become remote
            if (runtimeParams?.botMode && myEngineId != null) {
                const snap = JSON.parse(engineJson);
                const engineIds: number[] = Array.isArray(snap.players)
                    ? snap.players.map((p: { state: { id: number } }) => p.state.id)
                    : [];
                for (const eid of engineIds) {
                    if (eid === myEngineId) {
                        game.make_player_bot(eid);
                    } else {
                        game.make_player_remote(eid);
                    }
                }
            }

            console.log("[MP] netSnapshot rebuilt mappings", {
                myNetworkId,
                myEngineId,
                authorityIdMap: !!authorityIdMap,
                map: Object.fromEntries(networkToEnginePlayerId),
            });

            self.postMessage({ type: "simTick", tick: game.sim_tick() });
            break;
        }

        case "netAddPlayer": {
            if (!game) break;
            const networkId: number | undefined = msg.playerId;
            if (typeof networkId === "number" && networkToEnginePlayerId.has(networkId)) {
                self.postMessage({ type: "playerAdded", id: networkToEnginePlayerId.get(networkId), playerId: networkId });
                break;
            }
            const id = game.add_remote_player();
            if (typeof networkId === "number") {
                networkToEnginePlayerId.set(networkId, id);
            }
            self.postMessage({ type: "playerAdded", id, playerId: networkId });
            break;
        }

        case "netRemovePlayer": {
            if (!game) break;
            const networkId: number | undefined = msg.id;
            const engineId = typeof networkId === "number" ? (networkToEnginePlayerId.get(networkId) ?? networkId) : msg.id;
            if (typeof networkId === "number") {
                networkToEnginePlayerId.delete(networkId);
                latestInputs.delete(networkId);
                inputQueues.delete(networkId);
            }
            game.remove_player(engineId);
            break;
        }

        case "netSnapshotRequest": {
            if (!game) break;
            const engineSnapshot = game.snapshot();
            const tick = game.sim_tick();
            // Wrap with network→engine ID mapping so late joiners don't rely
            // on snapshot player order matching the server's join order.
            const wrappedJson = JSON.stringify({
                engine: JSON.parse(engineSnapshot),
                idMap: Object.fromEntries(networkToEnginePlayerId),
            });
            self.postMessage({ type: "netSnapshotResponse", json: wrappedJson, tick });
            break;
        }
    }
});
