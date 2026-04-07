/**
 * NetGameLoopBase — Deterministic lockstep with client prediction.
 *
 * Owns: tick budget, confirmed advance, prediction, input buffering,
 * snapshot caching, and Nakama event routing to the worker.
 *
 * Subclass hooks: onPlayerJoined, onPlayerLeft, onMatchJoined, onSnapshotRequest.
 */

import type { NakamaClient } from "./nakama-client";
import type { PlayerInputBatch, TickInput } from "./protocol";
import type { NakamaEvent } from "./types/NakamaEvent";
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

const FIXED_DT_MS = (1.0 / 60.0) * 1000;
const MAX_PREDICTION_WINDOW = 6;
const SNAPSHOT_CACHE_INTERVAL = 60;
const INPUT_BUFFER_SIZE = 128;
const FLUSH_INTERVAL_MS = 50; // 20Hz, matches server tick rate

// ── Types ──────────────────────────────────────────────────────────────

interface TickInputs {
    players: PlayerInputBatch[];
}

interface CachedSnapshot {
    tick: number;
    json: string;
}

// ── Base Class ─────────────────────────────────────────────────────────

export abstract class NetGameLoopBase {
    protected worker: Worker;
    protected client: NakamaClient;

    protected myId: number = 0;
    protected confirmedTick: number = 0;
    protected lastAdvancedTick: number = 0;
    protected localAngle: number | null = null;
    protected playerList: { id: number; name: string }[] = [];

    private running = false;
    private unsubscribe: (() => void) | null = null;
    private localInputTick = 0;
    private pendingInputs: TickInput[] = [];
    private lastFlushTime = 0;
    private inputHistory: (TickInputs | null)[] = new Array(INPUT_BUFFER_SIZE).fill(null);
    private snapshotCache: CachedSnapshot[] = [];
    private readonly maxSnapshots = 12;
    private snapshotPending = false;
    private accumulator = 0;
    private lastTime = 0;
    private frameInFlight = false;

    constructor(worker: Worker, client: NakamaClient) {
        this.worker = worker;
        this.client = client;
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

    setLocalInput(angle: number) {
        this.localAngle = angle;
        this.pendingInputs.push({ tick: this.localInputTick++, angle });
    }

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
        if (this.pendingInputs.length > 0 && now - this.lastFlushTime >= FLUSH_INTERVAL_MS) {
            this.lastFlushTime = now;
            this.client.sendInputBatch(this.pendingInputs);
            this.pendingInputs = [];
        }

        // Calculate tick budget from elapsed wall-clock time
        const elapsed = Math.min(now - this.lastTime, 50);
        this.lastTime = now;
        this.accumulator += elapsed;

        let tickBudget = 0;
        while (this.accumulator >= FIXED_DT_MS) {
            this.accumulator -= FIXED_DT_MS;
            tickBudget++;
        }

        if (tickBudget === 0) return;
        if (this.frameInFlight) return;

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

        // Predict with local input
        const predictTicks = Math.min(tickBudget, MAX_PREDICTION_WINDOW);
        sendNetPredict(this.worker, this.myId, this.localAngle, predictTicks);
        this.frameInFlight = true;
    }

    async getSnapshot(): Promise<string> {
        const { json } = await requestNetSnapshot(this.worker);
        return json;
    }

    // ── Event Routing ─────────────────────────────────────────────────

    private handleEvent(event: NakamaEvent) {
        switch (event.type) {
            case "inputs":
                this.onInputsBroadcast(event.tick, event.players);
                break;
            case "snapshot":
                this.onSnapshotReceived(event.json, event.tick);
                break;
            case "snapshot_request":
                this.onSnapshotRequested();
                break;
            case "player_joined":
                if (event.id !== this.myId) {
                    sendNetAddPlayer(this.worker, event.id);
                    this.onPlayerJoined(event.id, event.name);
                }
                break;
            case "player_left":
                if (event.id !== this.myId) {
                    sendNetRemovePlayer(this.worker, event.id);
                    this.onPlayerLeft(event.id);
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
                this.onMatchJoined(this.myId, event.data.players);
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

    private onSnapshotReceived(json: string, serverTick: number) {
        console.log("[MP] Snapshot received", {
            serverTick, myId: this.myId,
            confirmedTick: this.confirmedTick, playerList: this.playerList,
        });
        sendNetSnapshot(this.worker, json, this.playerList, this.myId);
        this.snapshotCache = [];
        // Skip replaying old inputs: the worker clears its queues in netSnapshot,
        // so just advance the counter to prevent the advance loop from re-sending
        // stale entries. New inputs from server broadcasts will flow normally.
        this.lastAdvancedTick = this.confirmedTick;
        this.onSnapshot(json, serverTick);
    }

    private async onSnapshotRequested() {
        const json = await this.getSnapshot();
        this.client.sendSnapshotResponse(json);
        this.onSnapshotRequest();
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

    // ── Subclass Hooks ────────────────────────────────────────────────

    protected abstract onPlayerJoined(id: number, name: string): void;
    protected abstract onPlayerLeft(id: number): void;
    protected abstract onMatchJoined(myId: number, players: { id: number; name: string }[]): void;
    protected onSnapshotRequest(): void {}
    protected onSnapshot(_json: string, _serverTick: number): void {}
}
