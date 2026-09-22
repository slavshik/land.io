import type { GameParams } from "./url-params";
import { P, PLAYER_HEADER } from "./frame-layout";
import { emitCapture } from "./capture-events";
import type { PlayerInputBatch } from "./net/protocol";

export interface FrameState {
    ready: boolean;
    /**
     * Ticks sent but not yet answered.
     *
     * This used to be a boolean, which meant exactly one tick could be in
     * flight: the next rAF could only send once the worker's reply had been
     * *processed*. But the reply arrives as its own task and runs after the
     * current rAF callback, so if it lands late the next rAF finds the gate
     * still shut and skips — pushing the following tick out to ~33ms. Measured
     * at ~18% of frames, with worker `gap` p99 of 23–31ms while the worker
     * itself was busy for under 3ms.
     *
     * Allowing a second tick in flight removes the race. The cap stops the
     * queue growing without bound if the worker ever is genuinely slower than
     * the frame budget.
     */
    ticksInFlight: number;
    /** Bumped on every `frame` message, so the render loop can tell a fresh
     *  simulation state from a repeat and only advance interpolation on real
     *  updates. See docs/PERF-JITTER.md. */
    seq: number;
    alive: boolean;
    pCount: number;
    /** Worker-side cost of the last `game.tick()`, milliseconds. */
    tickMs: number;
    /** Bytes in the last frame payload. */
    bytes: number;
    /** Engine ID of the local player (from worker, updated each frame). */
    localPlayerId: number;
    headers: Float32Array | null;
    trails: Float32Array | null;
    grooves: Float32Array | null;
    pendingZones: Map<number, { data: Float32Array; offset: number; len: number; color: number }>;
    /**
     * Capture pieces that have arrived but not yet been raised, by player id.
     *
     * A piece is live for a single frame, but the ECS only drains the worker on
     * a frame whose `seq` it has not applied yet, so it is queued here the same
     * way zones are rather than read straight off the message.
     */
    pendingCaptures: Map<number, Float32Array>;
    pendingGridData: Uint8Array | null;
}

export function createFrameState(): FrameState {
    return {
        ready: false,
        ticksInFlight: 0,
        seq: 0,
        alive: true,
        pCount: 0,
        tickMs: 0,
        bytes: 0,
        localPlayerId: 1,
        headers: null,
        trails: null,
        grooves: null,
        pendingZones: new Map(),
        pendingCaptures: new Map(),
        pendingGridData: null
    };
}

/**
 * Attach message handler to worker. Updates frame state on each "frame" message.
 */
export function attachWorkerHandlers(worker: Worker, frame: FrameState) {
    worker.addEventListener("message", (e: MessageEvent) => {
        const msg = e.data;
        if (msg.type === "frame") {
            frame.seq++;
            frame.ready = true;
            frame.ticksInFlight = Math.max(0, frame.ticksInFlight - 1);
            if (frameReceivedCallback) frameReceivedCallback();
            frame.alive = msg.alive;
            frame.pCount = msg.pCount;
            frame.tickMs = msg.tickMs ?? 0;
            frame.bytes = msg.bytes ?? 0;
            if (msg.localPlayerId != null) frame.localPlayerId = msg.localPlayerId;
            frame.headers = msg.headers ?? null;
            frame.trails = msg.trails ?? null;
            frame.grooves = msg.grooves ?? null;

            // Accumulate zone and capture data
            if (msg.headers) {
                let zoneOff = 0;
                for (let i = 0; i < msg.pCount; i++) {
                    const h = i * PLAYER_HEADER;
                    const id = msg.headers[h + P.id];
                    const zLen = msg.headers[h + P.zoneLen];
                    const color = msg.headers[h + P.color];
                    if (zLen > 0 && msg.zones) {
                        frame.pendingZones.set(id, {
                            data: msg.zones,
                            offset: zoneOff,
                            len: zLen,
                            color
                        });
                        zoneOff += zLen;
                    } else if (zLen < 0) {
                        frame.pendingZones.set(id, {
                            data: new Float32Array(0),
                            offset: 0,
                            len: 0,
                            color
                        });
                    }

                    const cLen = msg.headers[h + P.captureLen];
                    if (cLen > 0 && msg.captures) {
                        const cOff = msg.headers[h + P.captureOffset];
                        frame.pendingCaptures.set(id, msg.captures.subarray(cOff, cOff + cLen));
                    }

                    // Only the local player's captures get a popup; anyone
                    // else's would only be noise. Matched by id, not index: in
                    // multiplayer the local player need not be player 0.
                    const gain = msg.headers[h + P.captureShare];
                    if (id === frame.localPlayerId && gain > 0) {
                        emitCapture(
                            msg.headers[h + P.x],
                            msg.headers[h + P.y],
                            gain,
                            msg.headers[h + P.zoneShare]
                        );
                    }
                }
            }

            if (msg.gridDirty && msg.gridData) {
                frame.pendingGridData = msg.gridData;
            }
        } else if (msg.type === "snapshot") {
            if (snapshotResolve) {
                snapshotResolve(msg.data);
                snapshotResolve = null;
            } else {
                downloadSnapshot(msg.data);
            }
        } else if (msg.type === "playerAdded") {
            if (playerAddedResolve) {
                playerAddedResolve(msg.id);
                playerAddedResolve = null;
            }
        } else if (msg.type === "netSnapshotResponse") {
            if (netSnapshotResolve) {
                netSnapshotResolve({ json: msg.json, tick: msg.tick });
                netSnapshotResolve = null;
            }
        } else if (msg.type === "simTick") {
            if (simTickCallback) simTickCallback(msg.tick);
        }
    });
}

/**
 * Wait for worker "ready" message and return grid params and the field
 * outline (flat x, y pairs).
 */
export function waitForReady(
    worker: Worker,
    gameParams: GameParams
): Promise<{ gridSize: number; cellSize: number; field: number[] }> {
    return new Promise(resolve => {
        worker.addEventListener("message", function handler(e) {
            if (e.data.type === "ready") {
                worker.removeEventListener("message", handler);
                resolve(e.data);
            }
        });
        worker.postMessage({ type: "init", params: gameParams });
    });
}

let snapshotResolve: ((json: string) => void) | null = null;
let playerAddedResolve: ((id: number) => void) | null = null;
let netSnapshotResolve: ((data: { json: string; tick: number }) => void) | null = null;
let simTickCallback: ((tick: number) => void) | null = null;
let frameReceivedCallback: (() => void) | null = null;

export function requestSnapshot(worker: Worker): Promise<string> {
    return new Promise((resolve) => {
        snapshotResolve = resolve;
        worker.postMessage({ type: "snapshot" });
    });
}

// ── Multiplayer bridge helpers ──────────────────────────────────────────

export function sendNetInputs(worker: Worker, tick: number, players: PlayerInputBatch[]) {
    worker.postMessage({ type: "netInputs", tick, players });
}

export function sendNetAdvance(worker: Worker, toTick: number, sendFrame = true) {
    worker.postMessage({ type: "netAdvance", toTick, sendFrame });
}

export function sendNetPredict(worker: Worker, localId: number, angle: number | null, ticks: number) {
    worker.postMessage({ type: "netPredict", localId, angle, ticks });
}

export function sendNetSnapshot(
    worker: Worker,
    json: string,
    playerList?: { id: number; name: string }[],
    myNetworkId?: number,
) {
    worker.postMessage({ type: "netSnapshot", json, playerList, myNetworkId });
}

export function sendNetAddPlayer(worker: Worker, playerId?: number): Promise<number> {
    return new Promise(resolve => {
        playerAddedResolve = resolve;
        worker.postMessage({ type: "netAddPlayer", playerId });
    });
}

export function sendNetSetLocalPlayerId(worker: Worker, networkId: number) {
    worker.postMessage({ type: "netSetLocalPlayerId", networkId });
}

export function sendNetRemovePlayer(worker: Worker, id: number) {
    worker.postMessage({ type: "netRemovePlayer", id });
}

export function requestNetSnapshot(worker: Worker): Promise<{ json: string; tick: number }> {
    return new Promise(resolve => {
        netSnapshotResolve = resolve;
        worker.postMessage({ type: "netSnapshotRequest" });
    });
}

export function setSimTickCallback(cb: ((tick: number) => void) | null) {
    simTickCallback = cb;
}

export function setFrameReceivedCallback(cb: (() => void) | null) {
    frameReceivedCallback = cb;
}

function downloadSnapshot(json: string) {
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `snapshot-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
}
