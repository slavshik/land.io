import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyFrame, emptyState, MalformedFrame } from "../src/core/net/wire";

/** Frames the Rust encoder wrote, and the state they decode to
 *  (`crates/server/src/wire.rs`, `write_web_fixture`). */
function frames(): Uint8Array[] {
    const file = new Uint8Array(readFileSync(join(import.meta.dir, "fixtures/wire-frames.bin")));
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const out: Uint8Array[] = [];
    for (let at = 0; at < file.length; ) {
        const len = view.getUint32(at, true);
        out.push(file.subarray(at + 4, at + 4 + len));
        at += 4 + len;
    }
    return out;
}

const expected = JSON.parse(readFileSync(join(import.meta.dir, "fixtures/wire-expected.json"), "utf8"));
const f32 = (xs: number[]) => xs.map(Math.fround);

describe("wire", () => {
    test("decodes the server's frames to the server's state", () => {
        const state = emptyState();
        for (const f of frames()) applyFrame(state, f);
        expect(state.tick).toBe(expected.tick);
        expect(state.players.map(p => p.id)).toEqual(expected.players.map((p: { id: number }) => p.id));
        state.players.forEach((p, i) => {
            const e = expected.players[i];
            expect(Array.from(p.fields)).toEqual(f32(e.fields));
            expect(p.trail).toEqual(f32(e.trail));
            expect(p.zone).toEqual(f32(e.zone));
            expect(p.kills).toEqual(e.kills);
            expect(p.groove.length).toBe(e.grooveLen);
        });
        expect(state.grid.length).toBe(expected.gridLen);
        expect(state.grid.reduce((a, b) => a + b, 0)).toBe(expected.gridSum);
        expect(state.collectibles.map(c => c.row[0]).sort((a, b) => a - b)).toEqual(expected.collectibles);
    });

    test("a keyframe alone catches up; stamps never repeat", () => {
        const all = frames();
        const state = emptyState();
        applyFrame(state, all[0]);
        const first = state.players.map(p => p.zoneVersion);
        applyFrame(state, all[0]);
        const again = state.players.map(p => p.zoneVersion);
        // Same zones, new stamps: a reader that already passed the first on
        // still sees the second as new.
        first.forEach((v, i) => v > 0 && expect(again[i]).toBeGreaterThan(v));
    });

    test("a cut-short or unknown frame is refused", () => {
        const f = frames()[0];
        expect(() => applyFrame(emptyState(), f.subarray(0, f.length - 1))).toThrow(MalformedFrame);
        expect(() => applyFrame(emptyState(), new Uint8Array([9]))).toThrow(MalformedFrame);
    });
});
