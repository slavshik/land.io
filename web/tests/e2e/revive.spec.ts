import { test, expect, type Page } from "@playwright/test";
import { dieBySpinning, installProbe, probe } from "../helpers/level-probe";

/** One ad-paid revive per run (ADR 97). Level 2: roomy enough to steer
 *  into the human's own trail, and no bots to cut it first. */

test.beforeEach(({ page }) => installProbe(page));

async function downed(page: Page, ads: string) {
    await page.goto(`/?level=2&bots=0&ads=${ads}`);
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    expect(await dieBySpinning(page)).toBe("down");
    await expect(page.getByTestId("revive-offer")).toBeVisible();
}

test("watching the ad revives the human and keeps its land", async ({ page }) => {
    test.setTimeout(120_000);
    await downed(page, "instant");
    const share = await page.getByTestId("level-share").textContent();

    // Escape belongs to the level's pause menu, not the revive modal.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pause-menu")).toHaveCount(0);

    // The game holds under the offer.
    const held = (await probe(page)).frames;
    await page.waitForTimeout(800);
    expect((await probe(page)).frames - held, "frames under the offer").toBeLessThanOrEqual(2);

    await page.getByTestId("revive-watch").click();
    await expect(page.getByTestId("revive-offer")).toHaveCount(0);
    const frames = (await probe(page)).frames;
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(frames + 30);
    expect((await probe(page)).alive).toBe(true);
    await expect(page.getByTestId("level-result")).toHaveCount(0);
    await expect(page.getByTestId("level-share")).toHaveText(share!);

    // The revive is spent: the next cut ends the run.
    expect(await dieBySpinning(page)).toBe("dead");
    await expect(page.getByTestId("level-result")).toHaveAttribute("data-outcome", "run", { timeout: 5000 });
});

test("declining ends the run", async ({ page }) => {
    test.setTimeout(120_000);
    await downed(page, "instant");
    await page.getByTestId("revive-decline").click();
    await expect(page.getByTestId("level-result")).toHaveAttribute("data-outcome", "run", { timeout: 5000 });
    expect((await probe(page)).alive).toBe(false);
});

test("the offer runs out and ends the run", async ({ page }) => {
    test.setTimeout(120_000);
    await downed(page, "instant");
    await expect(page.getByTestId("revive-offer")).toHaveCount(0, { timeout: 7000 });
    await expect(page.getByTestId("level-result")).toHaveAttribute("data-outcome", "run", { timeout: 5000 });
});

test("an ad closed early earns no revive", async ({ page }) => {
    test.setTimeout(120_000);
    await downed(page, "placeholder");
    await page.getByTestId("revive-watch").click();
    const ad = page.getByTestId("ad-placeholder");
    await expect(ad).toHaveAttribute("data-kind", "rewarded");
    await page.getByTestId("ad-close").click();
    await expect(page.getByTestId("level-result")).toHaveAttribute("data-outcome", "run", { timeout: 5000 });
});

test("with no ads there is no offer", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/?level=2&bots=0&ads=none");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    expect(await dieBySpinning(page)).toBe("dead");
    await expect(page.getByTestId("level-result")).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("revive-offer")).toHaveCount(0);
});

test("a death in a later run still ends it", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?level=2&bots=0&ads=none");
    for (let run = 1; run <= 2; run++) {
        await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
        // A first run longer than the second's way to its death: frame
        // numbers start over each run, and a stale decision once hid it.
        if (run === 1) await page.waitForTimeout(8000);
        expect(await dieBySpinning(page), `run ${run}`).toBe("dead");
        const result = page.getByTestId("level-result");
        await expect(result, `run ${run}: no fill screen`).toBeVisible({ timeout: 5000 });
        await page.getByTestId("play-again").click();
        await expect(result).toHaveCount(0);
    }
    // With no ad to offer, a downed human dies at once; it is never held.
    const held = await page.evaluate(() => (window as unknown as { __longestDown: number }).__longestDown);
    expect(held, "ms the human stayed downed").toBeLessThan(1500);
});
