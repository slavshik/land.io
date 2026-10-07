import { describe, expect, test } from "bun:test";
import { LEVELS, levelById } from "../src/features/levels/level-table";
import { levelFill, nextLevel, parseProgress, progress, recordRun, runTarget } from "../src/features/levels/progress";
import { nextStep } from "../src/features/levels/tutorial";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bakeFields, fieldIndex } from "../scripts/level-fields";
import { countryField } from "../tests/helpers/country-field";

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
        for (const raw of [null, "", "{", "[]", '{"v":4,"unlocked":5,"fill":{}}', '{"v":2,"unlocked":"5","fill":{}}']) {
            expect(parseProgress(raw)).toEqual({ v: 3, unlocked: 1, fill: {} });
        }
    });

    test("keeps valid fills, drops bad ones and clamps the unlocked level", () => {
        const p = parseProgress(JSON.stringify({ v: 3, unlocked: 999, fill: { 1: 1, 2: 0.4, 3: 1.5, 4: "x", 5: 0 } }));
        expect(p).toEqual({ v: 3, unlocked: LEVELS.length, fill: { 1: 1, 2: 0.4 } });
    });

    test("version 1 becomes full countries below its unlocked level", () => {
        const at = (name: string) => LEVELS.findIndex(l => l.name === name) + 1;
        expect(parseProgress('{"v":1,"unlocked":3,"best":{"1":0.8}}')).toEqual({ v: 3, unlocked: at("Belgium"), fill: { 1: 1, 2: 1 } });
    });

    test("version 2 levels move to their countries' places", () => {
        const at = (name: string) => LEVELS.findIndex(l => l.name === name) + 1;
        expect(parseProgress(JSON.stringify({ v: 2, unlocked: 4, fill: { 1: 1, 2: 1, 3: 1, 4: 0.5 } }))).toEqual({
            v: 3,
            unlocked: at("Ireland"),
            fill: { 1: 1, 2: 1, [at("Belgium")]: 1, [at("Ireland")]: 0.5 }
        });
        // Conquering version 2's last country opens the ones added after it.
        const all = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i + 1, 1]));
        expect(parseProgress(JSON.stringify({ v: 2, unlocked: 14, fill: all })).unlocked).toBe(at("Ukraine") + 1);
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
    test("the country index matches every level and SVG path", async () => {
        const index = await Bun.file(new URL("../public/levels/countries/index.json", import.meta.url)).json();
        expect(index).toEqual(LEVELS.map(level => ({
            id: level.id,
            slug: level.svg.split("/").at(-1)!.replace(/\.svg$/, ""),
            country: level.country.name,
            gridSize: level.gridSize,
            bots: level.bots
        })));
        expect(new Set(index.map((entry: { slug: string }) => entry.slug)).size).toBe(LEVELS.length);
    });

    test("every SVG is a simple counter-clockwise polygon inside its viewBox", () => {
        for (const level of LEVELS) {
            const outline = countryField(level.svg, level.country.name);
            const ring: [number, number][] = [];
            for (let i = 0; i < outline.length; i += 2) ring.push([outline[i], outline[i + 1]]);
            expect(ring.length).toBeGreaterThanOrEqual(3);
            expect(ring.length).toBeLessThanOrEqual(512);
            expect(outline.every(v => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
            expect(new Set(ring.map(p => p.join(","))).size).toBe(ring.length);
            let area = 0;
            const cross = (a: number[], b: number[], c: number[]) =>
                (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            const on = (a: number[], b: number[], p: number[]) =>
                cross(a, b, p) === 0 && p.every((v, k) => v >= Math.min(a[k], b[k]) && v <= Math.max(a[k], b[k]));
            for (let i = 0; i < ring.length; i++) {
                const a = ring[i], b = ring[(i + 1) % ring.length];
                area += a[0] * b[1] - b[0] * a[1];
                for (let j = i + 2; j < ring.length; j++) {
                    if (i === 0 && j === ring.length - 1) continue;
                    const c = ring[j], d = ring[(j + 1) % ring.length];
                    const crossing = cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
                    expect(crossing || on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)).toBe(false);
                }
            }
            expect(area).toBeGreaterThan(0);
        }
    });

    test("baking preserves hand edits, creates missing files, and force restores them", async () => {
        const directory = mkdtempSync(join(tmpdir(), "country-fields-"));
        const url = pathToFileURL(directory + "/");
        try {
            const countries = await Bun.file(new URL("../public/globe/countries.json", import.meta.url)).json();
            bakeFields(countries, url);
            const first = new URL(`${fieldIndex[0].slug}.svg`, url);
            const second = new URL(`${fieldIndex[1].slug}.svg`, url);
            const original = readFileSync(first, "utf8");
            const edited = original.replace(/M (-?[\d.]+)/, (_, x) => `M ${(Number(x) + 0.001).toFixed(4)}`);
            writeFileSync(first, edited);
            rmSync(second);
            writeFileSync(new URL("index.json", url), "[]");
            bakeFields(countries, url);
            expect(readFileSync(first, "utf8")).toBe(edited);
            expect(readFileSync(second, "utf8")).toContain(`id="${fieldIndex[1].country}"`);
            expect(JSON.parse(readFileSync(new URL("index.json", url), "utf8"))).toEqual(fieldIndex);
            bakeFields(countries, url, true);
            expect(readFileSync(first, "utf8")).toBe(original);
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
