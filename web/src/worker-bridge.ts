import type { GameParams } from "./url-params";
import { COLLECT_EVENT_STRIDE, E, P, PLAYER_HEADER } from "./frame-layout";
import { emitCapture } from "./capture-events";
import { updateLeaderboard } from "./leaderboard";
import { emitKill } from "./kill-events";
import { noteKill, noteScore, noteShare } from "./life-stats";
import { humanScore, pendingCollects } from "./collect-events";
import { clearMinimapZone, setMinimapZone } from "./minimap-data";
import { botName } from "./names";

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
    /** Who killed the human, once it is dead: a player id, or 0 for itself. */
    killedBy: number;
    pCount: number;
    /** Worker-side cost of the last `game.tick()`, milliseconds. */
    tickMs: number;
    /** Bytes in the last frame payload. */
    bytes: number;
    headers: Float32Array | null;
    trails: Float32Array | null;
    grooves: Float32Array | null;
    /** Kill lists, sliced per player by `P.killsOffset`/`P.killsLen`. */
    kills: Uint8Array | null;
    /** Every collectible on the field, `COLLECTIBLE_STRIDE` floats each. */
    collectibles: Float32Array | null;
    /** Debug `?waypoints` only: `[id, kind, x, y]` quads, else null. */
    waypoints: Float32Array | null;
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
        killedBy: 0,
        pCount: 0,
        tickMs: 0,
        bytes: 0,
        headers: null,
        trails: null,
        grooves: null,
        kills: null,
        collectibles: null,
        waypoints: null,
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
            frame.alive = msg.alive;
            frame.killedBy = msg.killedBy ?? 0;
            frame.pCount = msg.pCount;
            frame.tickMs = msg.tickMs ?? 0;
            frame.bytes = msg.bytes ?? 0;
            frame.headers = msg.headers ?? null;
            frame.trails = msg.trails ?? null;
            frame.grooves = msg.grooves ?? null;
            frame.kills = msg.kills ?? null;
            frame.collectibles = msg.collectibles ?? null;
            if (msg.collects) queueCollects(msg.collects);
            frame.waypoints = msg.waypoints ?? null;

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
                        setMinimapZone(id, msg.zones.slice(zoneOff, zoneOff + zLen), color);
                        zoneOff += zLen;
                    } else if (zLen < 0) {
                        clearMinimapZone(id);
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

                    // The camera-followed player is always index 0, including
                    // autoplay. Only its captures get a cube burst.
                    const gain = msg.headers[h + P.captureShare];
                    if (i === 0 && gain > 0) {
                        emitCapture(msg.headers[h + P.x], msg.headers[h + P.y], gain, color);
                    }
                    if (i === 0) trackHuman(msg.headers, h, msg.kills);
                }
                updateLeaderboard(msg.headers, msg.pCount);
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
 * Queue each pickup for its fly-in. Read off every message, not per applied
 * frame: a pickup exists on one tick only, and the ECS may skip a frame.
 */
function queueCollects(events: Float32Array) {
    for (let o = 0; o + COLLECT_EVENT_STRIDE <= events.length; o += COLLECT_EVENT_STRIDE) {
        pendingCollects.push({
            id: events[o + E.id],
            player: events[o + E.player],
            kind: events[o + E.kind],
            x: events[o + E.x],
            y: events[o + E.y],
            value: events[o + E.value]
        });
    }
}

/** The human's kill-list length last frame; its list only grows in a life. */
let humanKills = 0;

/** Feed the human's life stats and raise a kill banner for each new victim. */
function trackHuman(headers: Float32Array, h: number, kills: Uint8Array | null) {
    if (headers[h + P.alive] <= 0) {
        humanKills = 0;
        return;
    }
    noteShare(headers[h + P.zoneShare]);
    const score = headers[h + P.score];
    if (score !== humanScore.peek()) humanScore.value = score;
    noteScore(score);
    const len = headers[h + P.killsLen];
    const off = headers[h + P.killsOffset];
    for (let k = humanKills; k < len && kills; k++) {
        emitKill(botName(kills[off + k]));
        noteKill();
    }
    humanKills = len;
}

/**
 * Wait for worker "ready" message and return grid params and the field
 * outline (flat x, y pairs).
 */
export function waitForReady(
    worker: Worker,
    gameParams: GameParams,
    fieldOutline: number[]
): Promise<{ gridSize: number; cellSize: number; field: number[] }> {
    return new Promise((resolve, reject) => {
        worker.addEventListener("message", function handler(e) {
            if (e.data.type === "ready") {
                worker.removeEventListener("message", handler);
                resolve(e.data);
            } else if (e.data.type === "init-error") {
                worker.removeEventListener("message", handler);
                worker.terminate();
                reject(new Error(e.data.message));
            }
        });
        worker.postMessage({ type: "init", params: gameParams, fieldOutline });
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
