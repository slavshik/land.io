import type { GameParams } from "./url-params";
import type { PlayerInputBatch } from "./net/protocol";

const PLAYER_HEADER = 13;

export interface FrameState {
    ready: boolean;
    tickInFlight: boolean;
    alive: boolean;
    pCount: number;
    /** Engine ID of the local player (from worker, updated each frame). */
    localPlayerId: number;
    headers: Float32Array | null;
    trails: Float32Array | null;
    grooves: Float32Array | null;
    pendingZones: Map<number, { data: Float32Array; offset: number; len: number; color: number }>;
    pendingGridData: Uint8Array | null;
}

export function createFrameState(): FrameState {
    return {
        ready: false,
        tickInFlight: false,
        alive: true,
        pCount: 0,
        localPlayerId: 1,
        headers: null,
        trails: null,
        grooves: null,
        pendingZones: new Map(),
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
            frame.ready = true;
            frame.tickInFlight = false;
            if (frameReceivedCallback) frameReceivedCallback();
            frame.alive = msg.alive;
            frame.pCount = msg.pCount;
            if (msg.localPlayerId != null) frame.localPlayerId = msg.localPlayerId;
            frame.headers = msg.headers ?? null;
            frame.trails = msg.trails ?? null;
            frame.grooves = msg.grooves ?? null;

            // Accumulate zone data
            if (msg.headers) {
                let zoneOff = 0;
                for (let i = 0; i < msg.pCount; i++) {
                    const h = i * PLAYER_HEADER;
                    const id = msg.headers[h];
                    const zLen = msg.headers[h + 8];
                    const color = msg.headers[h + 6];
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
 * Wait for worker "ready" message and return grid params.
 */
export function waitForReady(
    worker: Worker,
    gameParams: GameParams
): Promise<{ gridSize: number; cellSize: number }> {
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
