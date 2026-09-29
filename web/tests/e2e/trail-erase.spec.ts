import { test, expect } from "@playwright/test";
import {
    arcLengths,
    erasedSpan,
    eraseGroove,
    sliceByArc,
    taperEaten
} from "../../src/features/trails/trail-erase";

// An L: 10 east from the origin, then 10 north. Arc length 20.
const L = new Float32Array([0, 0, 10, 0, 10, 10]);

test("the erased stretch spreads from the cut and reaches both ends as the grace period ends", () => {
    expect(erasedSpan(20, 8, 0)).toEqual([8, 8]);
    expect(erasedSpan(20, 8, 0.5)).toEqual([4, 14]);
    expect(erasedSpan(20, 8, 1)).toEqual([0, 20]);
    // A cut beyond the end, as a trail that just shrank might report, clamps.
    expect(erasedSpan(20, 25, 0.5)).toEqual([10, 20]);
});

test("a run is cut out exactly at arc lengths along the trail", () => {
    const arcs = new Float32Array(3);
    expect(arcLengths(L, 3, arcs)).toBe(20);
    expect(Array.from(arcs)).toEqual([0, 10, 20]);

    const out = new Float32Array(16);
    let n = sliceByArc(L, 3, arcs, 0, 4, out);
    expect(Array.from(out.subarray(0, n * 2))).toEqual([0, 0, 4, 0]);
    n = sliceByArc(L, 3, arcs, 14, 20, out);
    expect(Array.from(out.subarray(0, n * 2))).toEqual([10, 4, 10, 10]);
    n = sliceByArc(L, 3, arcs, 5, 15, out);
    expect(Array.from(out.subarray(0, n * 2))).toEqual([5, 0, 10, 0, 10, 5]);
});

test("an eaten end thins to a point over the taper length, and only there", () => {
    // (x, y, halfWidth) triples: 0 → 10 on x, full width 0.5.
    const buf = new Float32Array(32);
    buf.set([0, 0, 0.5, 10, 0, 0.5]);
    const n = taperEaten(buf, 2, 0.6, false);
    expect(n).toBe(3);
    expect(Array.from(buf.subarray(0, 9)).map(v => Math.round(v * 1000) / 1000)).toEqual([0, 0, 0.5, 9.4, 0, 0.5, 10, 0, 0]);

    const start = new Float32Array(32);
    start.set([0, 0, 0.5, 10, 0, 0.5]);
    taperEaten(start, 2, 0.6, true);
    expect(start[2]).toBe(0);
    expect(start[3]).toBeCloseTo(0.6);
    expect(start[5]).toBe(0.5);
});

test("groove shadow under the erased stretch goes with it", () => {
    const arcs = new Float32Array(3);
    arcLengths(L, 3, arcs);
    // Groove points at arc 2, 9, 12 and 18, four floats each.
    const groove = new Float32Array([2, 0, 0, 0, 9, 0, 0, 0, 10, 2, 0, 0, 10, 8, 0, 0]);
    const out = eraseGroove(groove, L, 3, arcs, 5, 15, new Float32Array(64));
    expect(Array.from(out.subarray(0, 4))).toEqual([2, 0, 0, 0]);
    expect(out.subarray(4, 12).every(Number.isNaN)).toBe(true);
    expect(Array.from(out.subarray(12, 16))).toEqual([10, 8, 0, 0]);
});
