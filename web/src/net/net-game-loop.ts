/**
 * Network Game Loop — Deterministic Lockstep with Client Prediction.
 *
 * Drives the WASM engine in a Web Worker via postMessage.
 * Main thread handles Nakama WebSocket + rendering.
 * Worker handles all WASM simulation.
 *
 * Tick budget: uses wall-clock time to determine how many tick_fixed() calls
 * to request per frame. At 60Hz fixed dt, each frame gets ~1 tick (or 0 if
 * the frame came early). This prevents the simulation from running too fast.
 */

import type { NakamaClient, NakamaEvent } from "./nakama-client";
import type { PlayerInputBatch, TickInput } from "./protocol";
import {
    sendNetInputs,
    sendNetAdvance,
    sendNetPredict,
    sendNetSnapshot,
    sendNetAddPlayer,
    sendNetRemovePlayer,
    sendNetSetLocalPlayerId,
    requestNetSnapshot,
} from "../worker-bridge";

// ── Constants ──────────────────────────────────────────────────────────

/** Fixed timestep in seconds — must match Rust FIXED_DT. */
const FIXED_DT = 1.0 / 60.0;
const FIXED_DT_MS = FIXED_DT * 1000;
const MAX_PREDICTION_WINDOW = 6;
const SNAPSHOT_CACHE_INTERVAL = 60;
const INPUT_BUFFER_SIZE = 128;

// ── Types ──────────────────────────────────────────────────────────────

interface CachedSnapshot {
    tick: number;
    json: string;
}

interface TickInputs {
    players: PlayerInputBatch[];
}

export interface NetLoopCallbacks {
    onSnapshotRequest: () => void;
    onPlayerJoined: (id: number, name: string) => void;
    onPlayerLeft: (id: number) => void;
}

// ── Network Game Loop ──────────────────────────────────────────────────

export class NetGameLoop {
    private worker: Worker;
    private client: NakamaClient;
    private callbacks: NetLoopCallbacks;

    private myId: number = 0;
    private confirmedTick: number = 0;
    private lastAdvancedTick: number = 0;
    private localAngle: number | null = null;
    private running = false;
    private unsubscribe: (() => void) | null = null;

    /** Player list from join_ack — needed to rebuild ID mappings after snapshot restore. */
    private playerList: { id: number; name: string }[] = [];

    /** Per-tick confirmed input history (batched per player). */
    private inputHistory: (TickInputs | null)[] = new Array(INPUT_BUFFER_SIZE).fill(null);

    /** Buffered local inputs to send as a batch on next update(). */
    private pendingInputs: TickInput[] = [];

    /** Throttle: only flush input batches at server tick rate (~20Hz). */
    private lastFlushTime = 0;
    private static readonly FLUSH_INTERVAL_MS = 50; // 20Hz, matches server tick rate

    /** Snapshot cache for rollback. */
    private snapshotCache: CachedSnapshot[] = [];
    private readonly maxSnapshots = 12;
    private snapshotPending = false;

    /** Wall-clock accumulator for fixed timestep (ms). */
    private accumulator = 0;
    private lastTime = 0;

    /** Whether a frame is currently in-flight from the worker. */
    private frameInFlight = false;

    constructor(worker: Worker, client: NakamaClient, callbacks: NetLoopCallbacks) {
        this.worker = worker;
        this.client = client;
        this.callbacks = callbacks;
        this.myId = client.myPlayerId;
    }

    start() {
        this.running = true;
        this.lastTime = performance.now();
        this.unsubscribe = this.client.on((event) => this.handleEvent(event));
    }

    stop() {
        this.running = false;
        this.unsubscribe?.();
        this.unsubscribe = null;
    }

    /** Tick counter for buffered inputs. */
    private localInputTick = 0;

    setLocalInput(angle: number) {
        this.localAngle = angle;
        // Buffer every input with a local tick number — flushed as a batch in update()
        this.pendingInputs.push({ tick: this.localInputTick++, angle });
    }

    /** Notify that a frame was received from the worker. */
    onFrameReceived() {
        this.frameInFlight = false;
    }

    /**
     * Called each animation frame. Uses wall-clock accumulator to determine
     * how many ticks to advance, preventing sim from running too fast.
     */
    update() {
        if (!this.running) return;

        // Flush buffered local inputs to server as a batch (throttled to ~20Hz)
        const now = performance.now();
        if (this.pendingInputs.length > 0 && now - this.lastFlushTime >= NetGameLoop.FLUSH_INTERVAL_MS) {
            this.lastFlushTime = now;
            this.client.sendInputBatch(this.pendingInputs);
            this.pendingInputs = [];
        }

        // Calculate tick budget from elapsed wall-clock time
        const elapsed = Math.min(now - this.lastTime, 50); // cap at 50ms to avoid spiral
        this.lastTime = now;
        this.accumulator += elapsed;

        // How many ticks should we advance this frame?
        let tickBudget = 0;
        while (this.accumulator >= FIXED_DT_MS) {
            this.accumulator -= FIXED_DT_MS;
            tickBudget++;
        }

        if (tickBudget === 0) return; // not enough time for a tick yet
        if (this.frameInFlight) return; // still waiting for previous frame

        // Advance to confirmed tick if we have new confirmed inputs
        if (this.confirmedTick > this.lastAdvancedTick) {
            for (let t = this.lastAdvancedTick; t < this.confirmedTick; t++) {
                const slot = t % INPUT_BUFFER_SIZE;
                const data = this.inputHistory[slot];
                if (data) {
                    sendNetInputs(this.worker, t, data.players);
                }
            }
            sendNetAdvance(this.worker, this.confirmedTick, false);
            this.lastAdvancedTick = this.confirmedTick;

            if (this.confirmedTick % SNAPSHOT_CACHE_INTERVAL === 0 && !this.snapshotPending) {
                this.cacheSnapshot();
            }
        }

        // Predict with local input — use tick budget (clamped to prediction window)
        const predictTicks = Math.min(tickBudget, MAX_PREDICTION_WINDOW);
        sendNetPredict(this.worker, this.myId, this.localAngle, predictTicks);
        this.frameInFlight = true;
    }

    /** Get snapshot from worker (async). Used when we're the authority. */
    async getSnapshot(): Promise<string> {
        const { json } = await requestNetSnapshot(this.worker);
        return json;
    }

    // ── Event Handling ─────────────────────────────────────────────────

    private handleEvent(event: NakamaEvent) {
        switch (event.type) {
            case "inputs":
                this.onInputsBroadcast(event.tick, event.players);
                break;
            case "snapshot":
                this.onSnapshot(event.json);
                break;
            case "snapshot_request":
                this.handleSnapshotRequest();
                break;
            case "player_joined":
                if (event.id !== this.myId) {
                    sendNetAddPlayer(this.worker, event.id);
                    this.callbacks.onPlayerJoined(event.id, event.name);
                }
                break;
            case "player_left":
                if (event.id !== this.myId) {
                    sendNetRemovePlayer(this.worker, event.id);
                    this.callbacks.onPlayerLeft(event.id);
                }
                break;
            case "join_ack":
                this.myId = event.data.your_id;
                this.confirmedTick = event.data.tick;
                this.lastAdvancedTick = event.data.tick;
                this.playerList = event.data.players;
                sendNetSetLocalPlayerId(this.worker, event.data.your_id);
                for (const p of event.data.players) {
                    if (p.id !== this.myId) {
                        sendNetAddPlayer(this.worker, p.id);
                    }
                }
                break;
        }
    }

    private onInputsBroadcast(serverTick: number, players: PlayerInputBatch[]) {
        const slot = serverTick % INPUT_BUFFER_SIZE;
        this.inputHistory[slot] = { players };

        if (serverTick > this.confirmedTick) {
            this.confirmedTick = serverTick;
        }
    }

    private onSnapshot(json: string) {
        sendNetSnapshot(this.worker, json, this.playerList, this.myId);
        this.snapshotCache = [];
    }

    private async handleSnapshotRequest() {
        const json = await this.getSnapshot();
        this.client.sendSnapshotResponse(json);
    }

    private async cacheSnapshot() {
        this.snapshotPending = true;
        try {
            const { json, tick } = await requestNetSnapshot(this.worker);
            this.snapshotCache.push({ tick, json });
            while (this.snapshotCache.length > this.maxSnapshots) {
                this.snapshotCache.shift();
            }
        } finally {
            this.snapshotPending = false;
        }
    }
}
