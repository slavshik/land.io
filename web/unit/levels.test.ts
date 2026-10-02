import { describe, expect, test } from "bun:test";
import { LEVELS, levelById } from "../src/features/levels/level-table";
import { nextLevel, parseProgress, progress, recordResult } from "../src/features/levels/progress";
import { nextStep } from "../src/features/levels/tutorial";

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
    test("starts fresh from nothing, junk or another version", () => {
        for (const raw of [null, "", "{", "[]", '{"v":2,"unlocked":5,"best":{}}', '{"v":1,"unlocked":"5","best":{}}']) {
            expect(parseProgress(raw)).toEqual({ v: 1, unlocked: 1, best: {} });
        }
    });

    test("keeps valid shares, drops bad ones and clamps the unlocked level", () => {
        const p = parseProgress(JSON.stringify({ v: 1, unlocked: 999, best: { 1: 0.8, 2: 1.5, 3: "x", 4: -1 } }));
        expect(p).toEqual({ v: 1, unlocked: LEVELS.length, best: { 1: 0.8 } });
    });

    test("a win opens the next level, a loss only keeps the best share", () => {
        recordResult(1, 0.42, false);
        expect(progress.value.unlocked).toBe(1);
        expect(progress.value.best[1]).toBe(0.42);
        recordResult(1, 0.3, false);
        expect(progress.value.best[1]).toBe(0.42);
        recordResult(1, 0.71, true);
        expect(progress.value.unlocked).toBe(2);
        expect(nextLevel().id).toBe(2);
        recordResult(LEVELS.length, 0.95, true);
        expect(progress.value.unlocked).toBe(LEVELS.length);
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
