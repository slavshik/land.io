import { describe, expect, test } from "bun:test";
import { toGameOutline } from "../src/core/engine/level-field";

const area = (flat: number[]) => {
    let a = 0;
    for (let i = 0; i < flat.length; i += 2) {
        const j = (i + 2) % flat.length;
        a += flat[i] * flat[j + 1] - flat[j] * flat[i + 1];
    }
    return a / 2;
};

describe("toGameOutline", () => {
    // An L: east arm along the bottom, so a mirror is visible.
    const svg = [0, 0, 1, 0, 1, 0.3, 0.3, 0.3, 0.3, 1, 0, 1];

    test("mirrors x once, keeping y and the counter-clockwise winding", () => {
        const game = toGameOutline(svg);
        expect(area(svg)).toBeGreaterThan(0);
        expect(area(game)).toBeCloseTo(area(svg), 9);
        const xs = game.filter((_, i) => i % 2 === 0).sort();
        expect(xs).toEqual(svg.filter((_, i) => i % 2 === 0).map(x => -x).sort());
        // The east arm's tip (1, 0) is now west, at (-1, 0).
        expect(game.join()).toContain([-1, 0].join());
    });

    test("is its own inverse: applied twice is the original", () => {
        expect(toGameOutline(toGameOutline(svg))).toEqual(svg);
    });
});
