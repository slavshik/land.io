// ── Binary Protocol Encode/Decode ──────────────────────────────────────

/** Decode client input: [0x01, tick:u32LE, angle:f32LE] = 9 bytes */
function decodeInput(data: ArrayBuffer): { tick: number; angle: number } | null {
    if (data.byteLength < 9) return null;
    var view = new DataView(data);
    if (view.getUint8(0) !== OP_INPUT) return null;
    return {
        tick: view.getUint32(1, true),
        angle: view.getFloat32(5, true),
    };
}

/** Encode inputs broadcast: [0x02, tick:u32LE, count:u8, (pid:u8, angle:f32LE)...] */
function encodeInputsBroadcast(
    tick: number,
    inputs: { id: number; angle: number }[]
): ArrayBuffer {
    var count = Math.min(inputs.length, 255);
    var buf = new ArrayBuffer(6 + count * 5);
    var view = new DataView(buf);
    view.setUint8(0, OP_INPUTS_BROADCAST);
    view.setUint32(1, tick, true);
    view.setUint8(5, count);
    for (var i = 0; i < count; i++) {
        var offset = 6 + i * 5;
        view.setUint8(offset, inputs[i].id);
        view.setFloat32(offset + 1, inputs[i].angle, true);
    }
    return buf;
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

/** Validate angle is in [-PI, PI] range. */
function isValidAngle(angle: number): boolean {
    return Number.isFinite(angle) && angle >= -Math.PI && angle <= Math.PI;
}
