// ── Binary Protocol Encode/Decode ──────────────────────────────────────

/** Convert Nakama message data to ArrayBuffer (handles goja runtime quirks). */
function toArrayBuffer(data: unknown): ArrayBuffer | null {
    if (!data) return null;
    // If it's already an ArrayBuffer
    if (data instanceof ArrayBuffer) return data;
    // If it's a Uint8Array with .buffer property
    var asUint8 = data as Uint8Array;
    if (asUint8.buffer instanceof ArrayBuffer) return asUint8.buffer;
    // If it's a Uint8Array-like without proper .buffer (goja quirk)
    if (typeof asUint8.byteLength === "number") {
        var buf = new ArrayBuffer(asUint8.byteLength);
        var view = new Uint8Array(buf);
        for (var i = 0; i < asUint8.byteLength; i++) {
            view[i] = asUint8[i];
        }
        return buf;
    }
    return null;
}

/** Encode snapshot message: [0x03, tick:u32LE, json_bytes...] */
function encodeSnapshot(tick: number, jsonBytes: ArrayBuffer): ArrayBuffer {
    var buf = new ArrayBuffer(5 + jsonBytes.byteLength);
    var view = new DataView(buf);
    view.setUint8(0, OP_SNAPSHOT);
    view.setUint32(1, tick, true);
    new Uint8Array(buf, 5).set(new Uint8Array(jsonBytes));
    return buf;
}

/** Decode client input batch: [0x04, count:u8, (simTick:u32LE, angle:f32LE)...] */
function decodeInputBatch(data: ArrayBuffer): { tick: number; angle: number }[] | null {
    if (!data || data.byteLength < 2) return null;
    var view = new DataView(data);
    if (view.getUint8(0) !== OP_INPUT_BATCH) return null;
    var count = view.getUint8(1);
    if (data.byteLength < 2 + count * 8) return null;
    var inputs: { tick: number; angle: number }[] = [];
    for (var i = 0; i < count; i++) {
        var off = 2 + i * 8;
        inputs.push({
            tick: view.getUint32(off, true),
            angle: view.getFloat32(off + 4, true),
        });
    }
    return inputs;
}

/** Encode inputs broadcast: per-player input batches.
 *  [0x05, serverTick:u32LE, playerCount:u8, (pid:u8, inputCount:u8, (simTick:u32LE, angle:f32LE)...)...]
 */
function encodeInputsBroadcast(
    tick: number,
    playerInputs: { id: number; inputs: { tick: number; angle: number }[] }[]
): ArrayBuffer {
    var totalInputs = 0;
    for (var p = 0; p < playerInputs.length; p++) {
        totalInputs += playerInputs[p].inputs.length;
    }
    var size = 6 + playerInputs.length * 2 + totalInputs * 8;
    var buf = new ArrayBuffer(size);
    var view = new DataView(buf);
    view.setUint8(0, OP_INPUTS_BROADCAST);
    view.setUint32(1, tick, true);
    view.setUint8(5, playerInputs.length);
    var offset = 6;
    for (var p = 0; p < playerInputs.length; p++) {
        var pi = playerInputs[p];
        view.setUint8(offset, pi.id);
        view.setUint8(offset + 1, pi.inputs.length);
        offset += 2;
        for (var i = 0; i < pi.inputs.length; i++) {
            view.setUint32(offset, pi.inputs[i].tick, true);
            view.setFloat32(offset + 4, pi.inputs[i].angle, true);
            offset += 8;
        }
    }
    return buf;
}

/** Validate angle is in [-PI, PI] range.
 *  The wire format is float32, and float32(PI) = 3.14159274 overshoots the
 *  double Math.PI, so an exact bound would drop every input pointing at PI.
 */
var ANGLE_EPSILON = 1e-4;

function isValidAngle(angle: number): boolean {
    return (
        Number.isFinite(angle) &&
        angle >= -Math.PI - ANGLE_EPSILON &&
        angle <= Math.PI + ANGLE_EPSILON
    );
}
