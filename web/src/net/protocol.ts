/**
 * Binary protocol encode/decode — mirrors crates/engine/src/protocol.rs.
 *
 * Hot-path messages use compact binary for minimal bandwidth.
 * Control messages (join, leave) use JSON separately.
 */

// ── Opcodes ────────────────────────────────────────────────────────────
export const OP_SNAPSHOT = 0x03;
export const OP_INPUT_BATCH = 0x04;
export const OP_INPUTS_BROADCAST = 0x05;

// JSON opcodes (must match server/src/index.ts)
export const OP_EVENT = 12;
export const OP_JOIN_ACK = 13;
export const OP_SNAPSHOT_REQUEST = 14;
export const OP_SNAPSHOT_RESPONSE = 15;

// ── Input Batch (Client → Server) ──────────────────────────────────────
// Layout: [0x04:u8, count:u8, (simTick:u32LE, angle:f32LE)...]

export interface TickInput {
    tick: number;
    angle: number;
}

export function encodeInputBatch(inputs: TickInput[]): ArrayBuffer {
    const count = Math.min(inputs.length, 255);
    const buf = new ArrayBuffer(2 + count * 8);
    const view = new DataView(buf);
    view.setUint8(0, OP_INPUT_BATCH);
    view.setUint8(1, count);
    for (let i = 0; i < count; i++) {
        const off = 2 + i * 8;
        view.setUint32(off, inputs[i].tick, true);
        view.setFloat32(off + 4, inputs[i].angle, true);
    }
    return buf;
}

// ── Inputs Broadcast (Server → Clients) ─────────────────────────────────
// Layout: [0x05:u8, serverTick:u32LE, playerCount:u8,
//   (pid:u8, inputCount:u8, (simTick:u32LE, angle:f32LE)...)...]

export interface PlayerInputBatch {
    playerId: number;
    inputs: TickInput[];
}

export function decodeInputsBroadcast(
    data: ArrayBuffer
): { tick: number; players: PlayerInputBatch[] } | null {
    if (data.byteLength < 6) return null;
    const view = new DataView(data);
    if (view.getUint8(0) !== OP_INPUTS_BROADCAST) return null;

    const tick = view.getUint32(1, true);
    const playerCount = view.getUint8(5);
    const players: PlayerInputBatch[] = [];
    let offset = 6;

    for (let p = 0; p < playerCount; p++) {
        if (offset + 2 > data.byteLength) break;
        const pid = view.getUint8(offset);
        const inputCount = view.getUint8(offset + 1);
        offset += 2;

        const inputs: TickInput[] = [];
        for (let i = 0; i < inputCount; i++) {
            if (offset + 8 > data.byteLength) break;
            inputs.push({
                tick: view.getUint32(offset, true),
                angle: view.getFloat32(offset + 4, true),
            });
            offset += 8;
        }
        players.push({ playerId: pid, inputs });
    }
    return { tick, players };
}

// ── Snapshot Message (Server → Client) ──────────────────────────────────
// Layout: [opcode:u8, tick:u32LE, json_bytes...]

export function decodeSnapshot(
    data: ArrayBuffer
): { tick: number; json: string } | null {
    if (data.byteLength < 6) return null;
    const view = new DataView(data);
    if (view.getUint8(0) !== OP_SNAPSHOT) return null;

    const tick = view.getUint32(1, true);
    const jsonBytes = new Uint8Array(data, 5);
    const json = new TextDecoder().decode(jsonBytes);
    return { tick, json };
}

// ── JSON Control Messages ──────────────────────────────────────────────

export interface JoinAckMessage {
    kind: "join_ack";
    your_id: number;
    tick: number;
    players: { id: number; name: string }[];
}

export interface PlayerJoinedEvent {
    kind: "player_joined";
    id: number;
    name: string;
    tick: number;
}

export interface PlayerLeftEvent {
    kind: "player_left";
    id: number;
    tick: number;
}

export type ControlEvent = PlayerJoinedEvent | PlayerLeftEvent;

export function decodeControlMessage(data: ArrayBuffer): JoinAckMessage | ControlEvent | null {
    try {
        const text = new TextDecoder().decode(data);
        return JSON.parse(text);
    } catch {
        return null;
    }
}
