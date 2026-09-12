import type { GameParams } from "./url-params";

const PLAYER_HEADER = 13;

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
    headers: Float32Array | null;
    trails: Float32Array | null;
    grooves: Float32Array | null;
    pendingZones: Map<number, { data: Float32Array; offset: number; len: number; color: number }>;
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
            frame.seq++;
            frame.ready = true;
            frame.ticksInFlight = Math.max(0, frame.ticksInFlight - 1);
            frame.alive = msg.alive;
            frame.pCount = msg.pCount;
            frame.tickMs = msg.tickMs ?? 0;
            frame.bytes = msg.bytes ?? 0;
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

export function requestSnapshot(worker: Worker): Promise<string> {
    return new Promise((resolve) => {
        snapshotResolve = resolve;
        worker.postMessage({ type: "snapshot" });
    });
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
