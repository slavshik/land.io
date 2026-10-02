import { test, expect, type Page } from "@playwright/test";
import { dieBySpinning, installProbe, probe } from "../helpers/level-probe";

/** Ads pause the game and always hand it back (ADR 96). Pause on a throwing
 *  or hanging provider, and the cap, are unit-tested in `unit/ads.test.ts`. */

test.beforeEach(({ page }) => installProbe(page));

/** Level 1 won by autoplay, the win card up. */
async function winLevelOne(page: Page, ads: string) {
    await page.goto(`/?level=1&bots=0&winShare=0.03&autoplay&ads=${ads}`);
    await expect(page.getByTestId("level-result")).toHaveAttribute("data-outcome", "conquered", { timeout: 60_000 });
}

test("an interstitial after a win holds the game until closed", async ({ page }) => {
    test.setTimeout(90_000);
    await winLevelOne(page, "placeholder");
    await page.getByTestId("level-next").click();

    const ad = page.getByTestId("ad-placeholder");
    await expect(ad).toBeVisible();
    await expect(ad).toHaveAttribute("data-kind", "interstitial");
    // Nothing behind it: no ticks, and the globe waits.
    const held = (await probe(page)).frames;
    await page.waitForTimeout(800);
    expect((await probe(page)).frames - held, "frames during the ad").toBeLessThanOrEqual(2);
    await expect(page.getByTestId("globe")).toHaveCount(0);

    // Closing it early (an interstitial earns nothing anyway) carries on.
    await page.getByTestId("ad-close").click();
    await expect(ad).toHaveCount(0);
    await expect(page.getByTestId("globe-level")).toContainText("LEVEL 2", { timeout: 15_000 });

    // The game runs again once a level starts.
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 2", { timeout: 15_000 });
    const frames = (await probe(page)).frames;
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(frames + 30);
});

test("instant and none providers never block the flow", async ({ page }) => {
    test.setTimeout(90_000);
    for (const ads of ["instant", "none"]) {
        await page.evaluate(() => localStorage.clear()).catch(() => {});
        await winLevelOne(page, ads);
        await page.getByTestId("level-next").click();
        await expect(page.getByTestId("globe-level")).toContainText("LEVEL 2", { timeout: 15_000 });
        await expect(page.getByTestId("ad-placeholder")).toHaveCount(0);
    }
});

test("retry shows no interstitial before the first win", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/?level=2&bots=0&ads=placeholder");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    // Downed with a revive on offer (a rewarded ad, never capped): decline.
    expect(await dieBySpinning(page)).toBe("down");
    await page.getByTestId("revive-decline").click();
    await page.getByTestId("play-again").click({ timeout: 5000 });
    await expect(page.getByTestId("ad-placeholder")).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
});

test("retry after a win shows an interstitial, then rebuilds the level", async ({ page }) => {
    test.setTimeout(150_000);
    // A country already conquered, in an earlier session.
    await page.addInitScript(() =>
        localStorage.setItem("paperio.progress", JSON.stringify({ v: 2, unlocked: 2, fill: { 1: 1 } }))
    );
    await page.goto("/?level=2&bots=0&ads=placeholder");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    // Downed with a revive on offer (a rewarded ad, never capped): decline.
    expect(await dieBySpinning(page)).toBe("down");
    await page.getByTestId("revive-decline").click();
    const builds = (await probe(page)).ready.length;
    await page.getByTestId("play-again").click({ timeout: 5000 });

    const ad = page.getByTestId("ad-placeholder");
    await expect(ad).toBeVisible();
    await page.waitForTimeout(500);
    expect((await probe(page)).ready.length, "the level waits for the ad").toBe(builds);
    await page.getByTestId("ad-close").click();
    await expect(ad).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).ready.length).toBe(builds + 1);
    await expect.poll(async () => (await probe(page)).alive).toBe(true);
});
