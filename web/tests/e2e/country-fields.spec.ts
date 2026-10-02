import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { LEVELS } from "../../src/features/levels/level-table";
import { countryField } from "../helpers/country-field";
import { toGameOutline } from "../../src/core/engine/level-field";

type Ready = { gridSize: number; field: number[] };
type Probe = { __fields: Ready[] };

async function ready(page: Page, id: number) {
    await page.goto(`/?level=${id}&bots=0`);
    await expect.poll(() => page.evaluate(() => (window as unknown as Probe).__fields.length)).toBe(2);
    await expect(page.getByRole("alert").filter({ hasText: "could not be loaded" })).toHaveCount(0);
    return page.evaluate(() => (window as unknown as Probe).__fields.at(-1)!);
}

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        const w = window as unknown as Probe;
        w.__fields = [];
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    if (e.data.type === "ready") w.__fields.push({ gridSize: e.data.gridSize, field: Array.from(e.data.field) });
                });
            }
        };
    });
});

for (const level of LEVELS) {
    test(`level ${level.id} loads ${level.country.name}'s SVG`, async ({ page }) => {
        const loaded = await ready(page, level.id);
        const outline = toGameOutline(countryField(level.svg, level.country.name));
        expect(loaded.gridSize).toBe(level.gridSize);
        expect(loaded.field.length).toBe(outline.length);
        // Cell size is two, so normalized coordinates scale by gridSize.
        loaded.field.forEach((v, i) => expect(v).toBeCloseTo(outline[i] * level.gridSize, 4));
    });
}

test("moving an SVG vertex changes the field accepted by the worker", async ({ page }) => {
    const level = LEVELS[0];
    const svg = readFileSync(new URL(`../../public/${level.svg}`, import.meta.url), "utf8");
    const outline = countryField(level.svg, level.country.name);
    const x = outline[0] + 0.001;
    await page.route(`**/levels/countries/*.svg`, route => route.fulfill({
        contentType: "image/svg+xml",
        body: svg.replace(/M (-?[\d.]+)/, `M ${x.toFixed(4)}`)
    }));
    const loaded = await ready(page, level.id);
    // The SVG's first point is the game's last, mirrored (`toGameOutline`).
    const last = loaded.field.length - 2;
    expect(loaded.field[last]).toBeCloseTo(-x * level.gridSize, 4);
    expect(loaded.field[last]).not.toBeCloseTo(-outline[0] * level.gridSize, 4);
});

for (const level of LEVELS.slice(0, 2)) {
    test(`level ${level.id} falls back to ${level.field} on a bad SVG`, async ({ page }) => {
        await page.route("**/levels/countries/*.svg", route => route.fulfill({ status: 200, body: "not an SVG" }));
        const loaded = await ready(page, level.id);
        expect(loaded.field.length / 2).toBe(level.field === "square" ? 4 : 64);
    });
}
