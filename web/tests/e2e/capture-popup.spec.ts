import { test, expect } from "@playwright/test";

/**
 * Closing a loop on your own zone pops "+gain% → total%" over the human.
 * No bots, so nothing can cut the loop short.
 */
test("a capture shows the share popup", async ({ page }) => {
    test.setTimeout(30_000);
    await page.goto("/?bots=0&gridSize=30");
    await page.waitForTimeout(1500);

    // Out of the spawn circle, round, and back in. The popup lives ~1.2s, so
    // look for it in short steps rather than after each whole leg.
    const seen = () => page.evaluate(() => {
        const el = document.querySelector('[data-testid="capture-popup"]');
        return el ? el.textContent : null;
    });
    let text: string | null = null;
    for (const [key, ms] of [["KeyD", 1100], ["KeyW", 700], ["KeyA", 1100], ["KeyS", 2500]] as const) {
        await page.keyboard.down(key);
        for (let t = 0; t < ms && !text; t += 100) {
            await page.waitForTimeout(100);
            text = await seen();
        }
        await page.keyboard.up(key);
        if (text) break;
    }

    expect(text, "no popup after closing the loop").not.toBeNull();
    expect(text).toMatch(/^\+(<)?\d+\.\d%→\d+\.\d%$/);
    // One-shot: gone once the animation has run.
    await expect(page.getByTestId("capture-popup")).toHaveCount(0, { timeout: 3000 });
});
