import type { GameParams } from "../../shared/config/url-params";
import { P, PLAYER_HEADER } from "./frame-layout";

/**
 * The parts of a worker `frame` message that `onFrame` listeners read. The
 * worker sends more; see `game-worker.ts`.
 */
export interface FrameMessage {
    pCount: number;
    headers?: Float32Array | null;
    zones?: Float32Array | null;
    kills?: Uint8Array | null;
    /** This tick's pickups, `COLLECT_EVENT_STRIDE` floats each. */
    collects?: Float32Array | null;
}

/** What the worker builds a game from: the start-up game or a level. */
export interface LevelSetup {
    bots: number;
    gridSize: number | undefined;
    cellSize: number | undefined;
    /** Bot AI steers the main player. */
    autoplay?: boolean;
    /** Share of the field that wins; 0 is endless play. */
    winShare: number;
    /** Bot respawns in the whole game, shared; negative is unlimited. */
    botRespawns: number;
    /** Share of a killed player's cells that get a coin; the engine's default when unset. */
    coinShare?: number;
    /** Times the human may be revived; it is downed, not killed, while any are left. */
    revives?: number;
}

/** Where and as whom to play online (ADR 129). */
export interface OnlineSetup {
    /** The game server's WebSocket URL. */
    url: string;
    hello: { token?: string; name: string; color: number };
}

/** The worker's answer once a game is built. */
export interface ReadyInfo {
    gridSize: number;
    cellSize: number;
    /** The accepted field outline, flat game-space x, y pairs. */
    field: number[];
    playerCount: number;
}

/** Mirrors the engine's `LevelState`. */
export const enum LevelState {
    Playing = 0,
    Won = 1,
    Failed = 2,
    /** The human is downed: held, waiting on a revive or its death. */
    Down = 3
}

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
    levelState: LevelState;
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
    /**
     * Every collectible on the field, `COLLECTIBLE_STRIDE` floats each: the
     * latest set the worker sent. Kept across frames, because the worker
     * sends it only when it changes; a new array means a new set.
     */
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
        levelState: LevelState.Playing,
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
 * Attach message handler to worker. Updates frame state on each "frame"
 * message, then hands the message to `onFrame` for everything else that
 * keeps state from it (the app wires the features in there).
 */
export function attachWorkerHandlers(worker: Worker, frame: FrameState, onFrame: (msg: FrameMessage) => void) {
    worker.addEventListener("message", (e: MessageEvent) => {
        const msg = e.data;
        if (msg.type === "frame") {
            frame.seq++;
            frame.ready = true;
            frame.ticksInFlight = Math.max(0, frame.ticksInFlight - 1);
            frame.alive = msg.alive;
            frame.killedBy = msg.killedBy ?? 0;
            frame.levelState = msg.levelState ?? LevelState.Playing;
            frame.pCount = msg.pCount;
            frame.tickMs = msg.tickMs ?? 0;
            frame.bytes = msg.bytes ?? 0;
            frame.headers = msg.headers ?? null;
            frame.trails = msg.trails ?? null;
            frame.grooves = msg.grooves ?? null;
            frame.kills = msg.kills ?? null;
            if (msg.collectibles) frame.collectibles = msg.collectibles;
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
                }
            }

            if (msg.gridDirty && msg.gridData) {
                frame.pendingGridData = msg.gridData;
            }
            onFrame(msg);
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
 * Wait for worker "ready" message and return grid params and the field
 * outline (flat x, y pairs).
 */
/** Post `message` and resolve with the worker's next "ready". */
function untilReady(worker: Worker, message: unknown, terminateOnError: boolean): Promise<ReadyInfo> {
    return new Promise((resolve, reject) => {
        worker.addEventListener("message", function handler(e) {
            if (e.data.type === "ready") {
                worker.removeEventListener("message", handler);
                resolve(e.data);
            } else if (e.data.type === "init-error") {
                worker.removeEventListener("message", handler);
                if (terminateOnError) worker.terminate();
                reject(new Error(e.data.message));
            }
        });
        worker.postMessage(message);
    });
}

export function waitForReady(
    worker: Worker,
    gameParams: GameParams,
    fieldOutline: number[],
    online?: OnlineSetup
): Promise<ReadyInfo> {
    return untilReady(worker, { type: "init", params: gameParams, fieldOutline, online }, true);
}

/**
 * Replace the worker's game with a new one. Ticks already sent are answered
 * first, by the old game; every frame after "ready" is the new one's.
 */
export function loadLevel(worker: Worker, level: LevelSetup, fieldOutline: number[]): Promise<ReadyInfo> {
    return untilReady(worker, { type: "loadLevel", level, fieldOutline }, false);
}

/** Forget the previous game's frames: the next frame starts the new one. */
export function resetFrameState(frame: FrameState) {
    // Not alive until a frame of the new game says so.
    Object.assign(frame, createFrameState(), { alive: false });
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
