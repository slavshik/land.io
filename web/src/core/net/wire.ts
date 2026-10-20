/**
 * Decoder for the game server's binary frames. The layout is defined, and
 * documented, by the encoder in `crates/server/src/wire.rs` (ADR 128); this
 * is its TypeScript twin. A frame is a change to the state the previous
 * frames built, so frames must be applied in order, starting from a keyframe.
 */

export const DELTA = 1;
export const KEYFRAME = 2;

/** Floats per player, in the engine's render-buffer order. */
export const FIELDS = 13;
/** Field indices used outside the decoder. */
export const F = { x: 0, y: 1, angle: 2, alive: 3, id: 4, zoneShare: 7 } as const;
export const COLLECTIBLE_STRIDE = 5;
export const COLLECT_EVENT_STRIDE = 6;

const TRAIL = 1;
const GROOVE = 2;
const ZONE = 4;
const CAPTURE = 8;
const KILLS = 16;

export interface NetPlayer {
    id: number;
    fields: Float32Array;
    trail: number[];
    groove: number[];
    zone: number[];
    capture: number[];
    kills: number[];
    /** Stamped from `WireState.stamp` each time a frame changes that buffer,
     *  so a reader can tell a new zone or capture from one it has passed on. */
    zoneVersion: number;
    captureVersion: number;
}

export interface NetCollectible {
    /** `COLLECTIBLE_STRIDE` floats, the first its id. */
    row: number[];
    /** `performance.now()` when the frame carrying it was applied: its ttl
     *  is as of then. */
    at: number;
}

export interface WireState {
    tick: number;
    /** Players in the server's slot order. */
    players: NetPlayer[];
    collectibles: NetCollectible[];
    /** Pickups on the last applied tick only. */
    collects: number[];
    grid: Uint8Array;
    /** Stamped when the grid or the collectible set changes. */
    gridVersion: number;
    collectiblesVersion: number;
    /** Only ever counts up, keyframes included, so a stamp is never reused. */
    stamp: number;
}

export function emptyState(): WireState {
    return {
        tick: 0,
        players: [],
        collectibles: [],
        collects: [],
        grid: new Uint8Array(0),
        gridVersion: 0,
        collectiblesVersion: 0,
        stamp: 0
    };
}

export class MalformedFrame extends Error {}

class Reader {
    private at = 0;
    private readonly view: DataView;
    constructor(private readonly bytes: Uint8Array) {
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    private need(n: number) {
        if (this.at + n > this.bytes.byteLength) throw new MalformedFrame("frame cut short");
    }
    u8(): number {
        this.need(1);
        return this.view.getUint8(this.at++);
    }
    u16(): number {
        this.need(2);
        const v = this.view.getUint16(this.at, true);
        this.at += 2;
        return v;
    }
    u32(): number {
        this.need(4);
        const v = this.view.getUint32(this.at, true);
        this.at += 4;
        return v;
    }
    f32(): number {
        this.need(4);
        const v = this.view.getFloat32(this.at, true);
        this.at += 4;
        return v;
    }
    bytesOf(n: number): Uint8Array {
        this.need(n);
        const s = this.bytes.subarray(this.at, this.at + n);
        this.at += n;
        return s;
    }
    delta(buf: number[], read: () => number) {
        const keep = this.u16();
        const count = this.u16();
        if (keep > buf.length) throw new MalformedFrame("kept more than there was");
        buf.length = keep;
        for (let i = 0; i < count; i++) buf.push(read());
    }
    done(): boolean {
        return this.at === this.bytes.byteLength;
    }
}

function newPlayer(id: number): NetPlayer {
    return {
        id,
        fields: new Float32Array(FIELDS),
        trail: [],
        groove: [],
        zone: [],
        capture: [],
        kills: [],
        zoneVersion: 0,
        captureVersion: 0
    };
}

/** Apply one frame. Throws `MalformedFrame` (state then half updated: drop
 *  the connection) on anything that does not parse. */
export function applyFrame(state: WireState, frame: Uint8Array, now = 0): void {
    const r = new Reader(frame);
    const kind = r.u8();
    if (kind === KEYFRAME) {
        Object.assign(state, { ...emptyState(), stamp: state.stamp });
    } else if (kind !== DELTA) {
        throw new MalformedFrame(`unknown frame kind ${kind}`);
    }
    state.tick = r.u32();
    const count = r.u8();
    const byId = new Map(state.players.map(p => [p.id, p]));
    const players: NetPlayer[] = [];
    const f32 = () => r.f32();
    const u8 = () => r.u8();
    for (let n = 0; n < count; n++) {
        const id = r.u8();
        const p = byId.get(id) ?? newPlayer(id);
        const mask = r.u16();
        for (let i = 0; i < FIELDS; i++) if (mask & (1 << i)) p.fields[i] = r.f32();
        const bufs = r.u8();
        if (bufs & TRAIL) r.delta(p.trail, f32);
        if (bufs & GROOVE) r.delta(p.groove, f32);
        if (bufs & ZONE) {
            r.delta(p.zone, f32);
            p.zoneVersion = ++state.stamp;
        }
        if (bufs & CAPTURE) {
            r.delta(p.capture, f32);
            p.captureVersion = ++state.stamp;
        }
        if (bufs & KILLS) r.delta(p.kills, u8);
        players.push(p);
    }
    state.players = players;

    const removed = r.u16();
    if (removed > 0) {
        const gone = new Set<number>();
        for (let i = 0; i < removed; i++) gone.add(r.u32());
        state.collectibles = state.collectibles.filter(c => !gone.has(c.row[0]));
    }
    const added = r.u16();
    for (let i = 0; i < added; i++) {
        const row: number[] = [];
        for (let k = 0; k < COLLECTIBLE_STRIDE; k++) row.push(r.f32());
        state.collectibles.push({ row, at: now });
    }
    if (removed > 0 || added > 0 || kind === KEYFRAME) state.collectiblesVersion = ++state.stamp;

    const events = r.u8();
    state.collects = [];
    for (let i = 0; i < events * COLLECT_EVENT_STRIDE; i++) state.collects.push(r.f32());

    const cells = r.u32();
    if (state.grid.length !== cells) {
        const grid = new Uint8Array(cells);
        grid.set(state.grid.subarray(0, Math.min(cells, state.grid.length)));
        state.grid = grid;
    }
    const runs = r.u16();
    for (let i = 0; i < runs; i++) {
        const start = r.u32();
        const n = r.u16();
        if (start + n > state.grid.length) throw new MalformedFrame("grid run out of range");
        state.grid.set(r.bytesOf(n), start);
    }
    if (runs > 0 || kind === KEYFRAME) state.gridVersion = ++state.stamp;
    if (!r.done()) throw new MalformedFrame("trailing bytes");
}
