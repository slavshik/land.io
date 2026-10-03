import { test, expect } from "@playwright/test";
import { countryField } from "../helpers/country-field";
import { LEVELS } from "../../src/features/levels/level-table";

/**
 * The level select: Play on the start screen opens a globe on the furthest
 * level open. Pins, arrows and taps on the globe pick a level; a locked one
 * cannot be played; Play dives in and starts the chosen level.
 */
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        const w = window as unknown as { __ready: number[]; __fieldPoints: number[] };
        w.__ready = [];
        w.__fieldPoints = [];
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    if (e.data.type === "ready") {
                        w.__ready.push(e.data.gridSize);
                        w.__fieldPoints.push(e.data.field.length / 2);
                    }
                });
            }
        };
    });
    await page.goto("/");
    await page.getByTestId("lobby-play").click();
    await expect(page.locator('[data-testid="globe"] [data-ready="true"]')).toBeVisible({ timeout: 15_000 });
});

test("play opens the globe on level 1 and its play starts it", async ({ page }) => {
    const card = page.getByTestId("globe-level");
    await expect(card).toContainText("LEVEL 1");
    await expect(card).toContainText(LEVELS[0].name.toUpperCase());
    await expect(page.getByTestId("globe-pin-2")).toHaveAttribute("data-state", "locked");

    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("globe")).toHaveCount(0, { timeout: 5000 });
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1", { timeout: 15_000 });
    const { grids, points } = await page.evaluate(() => {
        const w = window as unknown as { __ready: number[]; __fieldPoints: number[] };
        return { grids: w.__ready, points: w.__fieldPoints };
    });
    expect(grids.at(-1)).toBe(LEVELS[0].gridSize);
    // The field is the country's outline, not a disc.
    expect(points.at(-1)).toBe(countryField(LEVELS[0].svg, LEVELS[0].country.name).length / 2);
});

test("arrows and pins pick levels, and a locked one cannot be played", async ({ page }) => {
    const card = page.getByTestId("globe-level");
    const play = page.getByTestId("globe-play");
    await page.getByTestId("globe-next").click();
    await expect(card).toContainText("LEVEL 2");
    await expect(play).toBeDisabled();
    await expect(play).toContainText("BEAT LEVEL 1");

    await page.getByTestId("globe-pin-1").click();
    await expect(card).toContainText("LEVEL 1");
    await expect(play).toBeEnabled();

    await page.getByTestId("globe-back").click();
    await expect(page.getByTestId("lobby")).toBeVisible();
});

test("menu cancels a dive and the next visit can play", async ({ page }) => {
    test.setTimeout(30_000);
    // Same browser task: leave before any animation frame finishes the dive.
    await page.evaluate(() => {
        document.querySelector<HTMLButtonElement>('[data-testid="globe-play"]')!.click();
        document.querySelector<HTMLButtonElement>('[data-testid="globe-back"]')!.click();
    });
    await expect(page.getByTestId("lobby")).toBeVisible();
    await page.getByTestId("lobby-play").click();
    await expect(page.getByTestId("globe-play")).toBeVisible();
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1", { timeout: 15_000 });
});

test("a rejected field returns to a menu that can start another attempt", async ({ page }) => {
    const asset = "**/levels/countries/luxembourg.svg";
    await page.route(asset, route => route.fulfill({
        contentType: "image/svg+xml",
        // Parses as an outline, but Rust correctly refuses its crossing edges.
        body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 2 2"><path d="M -.8 -.8 L .8 .8 L .8 -.8 L -.8 .8 Z"/></svg>'
    }));
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("lobby")).toBeVisible({ timeout: 15_000 });
    await page.unroute(asset);
    await page.getByTestId("lobby-play").click();
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1", { timeout: 15_000 });
});

test("tapping a country on the globe picks its level", async ({ page }) => {
    // France: tap just under its pin, whose tip marks the country's middle.
    const france = LEVELS.find(l => l.country.name === "France")!;
    const pin = page.getByTestId(`globe-pin-${france.id}`);
    await expect(pin).toBeVisible();
    await page.waitForTimeout(1000);
    const box = (await pin.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height + 22);
    await expect(page.getByTestId("globe-level")).toContainText(`LEVEL ${france.id}`);
});
