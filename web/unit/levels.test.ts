import { describe, expect, test } from "bun:test";
import { LEVELS, levelById } from "../src/features/levels/level-table";
import { levelFill, nextLevel, parseProgress, progress, recordRun, runTarget } from "../src/features/levels/progress";
import { nextStep } from "../src/features/levels/tutorial";
import { selfIntersects } from "../src/features/levels/level-fields";

describe("level table", () => {
    test("grows level by level and ends at the plan's targets", () => {
        for (let i = 1; i < LEVELS.length; i++) {
            const [a, b] = [LEVELS[i - 1], LEVELS[i]];
            expect(b.id).toBe(a.id + 1);
            expect(b.gridSize).toBeGreaterThanOrEqual(a.gridSize);
            expect(b.bots).toBeGreaterThanOrEqual(a.bots);
            expect(b.botRespawns).toBeGreaterThanOrEqual(a.botRespawns);
            expect(b.skill).toBeGreaterThanOrEqual(a.skill);
            expect(b.winShare).toBeGreaterThanOrEqual(a.winShare);
        }
        expect(LEVELS[0].winShare).toBe(0.5);
        expect(LEVELS[1].winShare).toBeGreaterThanOrEqual(0.7);
        expect(LEVELS.at(-1)?.winShare).toBe(0.9);
        expect(LEVELS.every(l => l.gridSize % 2 === 0)).toBe(true);
    });

    test("starts with a small tutorial level whose bots stay dead", () => {
        const first = LEVELS[0];
        expect(first.tutorial).toBe(true);
        expect(first.botRespawns).toBe(0);
        expect(first.bots).toBeLessThanOrEqual(2);
        expect(first.gridSize).toBeLessThanOrEqual(30);
        expect(LEVELS.slice(1).every(l => !l.tutorial)).toBe(true);
    });

    test("clamps ids into the campaign", () => {
        expect(levelById(0).id).toBe(1);
        expect(levelById(Number.NaN).id).toBe(1);
        expect(levelById(999).id).toBe(LEVELS.length);
    });
});

describe("progress", () => {
    test("starts fresh from nothing, junk or an unknown version", () => {
        for (const raw of [null, "", "{", "[]", '{"v":3,"unlocked":5,"fill":{}}', '{"v":2,"unlocked":"5","fill":{}}']) {
            expect(parseProgress(raw)).toEqual({ v: 2, unlocked: 1, fill: {} });
        }
    });

    test("keeps valid fills, drops bad ones and clamps the unlocked level", () => {
        const p = parseProgress(JSON.stringify({ v: 2, unlocked: 999, fill: { 1: 1, 2: 0.4, 3: 1.5, 4: "x", 5: 0 } }));
        expect(p).toEqual({ v: 2, unlocked: LEVELS.length, fill: { 1: 1, 2: 0.4 } });
    });

    test("version 1 becomes full countries below its unlocked level", () => {
        expect(parseProgress('{"v":1,"unlocked":3,"best":{"1":0.8}}')).toEqual({ v: 2, unlocked: 3, fill: { 1: 1, 2: 1 } });
    });

    test("runs fill a country by what they captured over its target", () => {
        const level = LEVELS[0];
        expect(runTarget(level)).toBeCloseTo(level.winShare);
        const first = recordRun(level, level.winShare * 0.3, false);
        expect(first).toMatchObject({ before: 0, won: false, conquered: false });
        expect(first.after).toBeCloseTo(0.3);
        expect(runTarget(level)).toBeCloseTo(level.winShare * 0.7);
        expect(progress.value.unlocked).toBe(1);

        // A run never takes more than what is left, and nothing for nothing.
        expect(recordRun(level, -0.1, false).after).toBeCloseTo(0.3);
        const won = recordRun(level, level.winShare * 0.7, true);
        expect(won).toMatchObject({ after: 1, won: true, conquered: true });
        expect(progress.value.unlocked).toBe(2);
        expect(nextLevel().id).toBe(2);

        // Playing a conquered country again asks for the full target and
        // opens nothing new.
        expect(runTarget(level)).toBeCloseTo(level.winShare);
        expect(recordRun(level, 0.1, true)).toMatchObject({ won: true, conquered: false });
        expect(levelFill(level.id)).toBe(1);
    });
});

describe("tutorial", () => {
    const at = (steered: boolean, trail: boolean, captured: boolean) => ({ steered, trail, captured });

    test("waits for steering, then follows the trail out and back", () => {
        expect(nextStep("steer", at(false, true, false))).toBe("steer");
        expect(nextStep("steer", at(true, false, false))).toBe("leave");
        expect(nextStep("steer", at(true, true, false))).toBe("return");
        expect(nextStep("leave", at(true, true, false))).toBe("return");
        expect(nextStep("return", at(true, false, false))).toBe("leave");
    });

    test("a capture shows the goal, which only a timer ends", () => {
        expect(nextStep("return", at(true, false, true))).toBe("goal");
        expect(nextStep("leave", at(true, true, true))).toBe("goal");
        expect(nextStep("goal", at(true, true, false))).toBe("goal");
        expect(nextStep("done", at(true, true, true))).toBe("done");
    });
});

describe("level fields", () => {
    test("the baked fields match the level table and a fresh bake", async () => {
        const { bakeFields } = await import("../scripts/level-fields");
        const countries = JSON.parse(await Bun.file(new URL("../public/globe/countries.json", import.meta.url)).text());
        const baked = JSON.parse(await Bun.file(new URL("../public/levels/fields.json", import.meta.url)).text());
        // Exact: the bake is plain arithmetic, the same on every platform.
        expect(baked).toEqual(bakeFields(countries));
        const levels = baked.levels as { id: number }[];
        expect(levels.map(l => l.id)).toEqual(LEVELS.map(l => l.id));
    });

    test("every outline is simple, counter-clockwise and inside the grid", async () => {
        const baked = JSON.parse(await Bun.file(new URL("../public/levels/fields.json", import.meta.url)).text());
        for (const level of baked.levels as { outline: number[] }[]) {
            const ring: [number, number][] = [];
            for (let i = 0; i < level.outline.length; i += 2) ring.push([level.outline[i], level.outline[i + 1]]);
            expect(selfIntersects(ring)).toBe(false);
            let s = 0;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
            expect(s).toBeLessThan(0);
            expect(level.outline.every(v => Math.abs(v) <= 1)).toBe(true);
        }
    });

    test("the shapes run simple to ragged: the first is convex", async () => {
        const baked = JSON.parse(await Bun.file(new URL("../public/levels/fields.json", import.meta.url)).text());
        const first: number[] = baked.levels[0].outline;
        const n = first.length / 2;
        for (let i = 0; i < n; i++) {
            const [a, b, c] = [i, (i + 1) % n, (i + 2) % n].map(k => [first[2 * k], first[2 * k + 1]]);
            const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
            expect(turn).toBeGreaterThan(0);
        }
        expect(baked.levels.at(-1).outline.length).toBeGreaterThan(first.length * 4);
    });
});
