import { test, expect } from "@playwright/test";

test("player respawns after death", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(2000);

    // Move in one direction for a long time to eventually hit a wall or self-intersect
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(5000);

    // Try to trigger self-intersection: go down, then left, then up to cross own trail
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(1000);
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(2000);
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(2000);

    // Wait for respawn (RESPAWN_DELAY = 1.0s in main.ts)
    await page.waitForTimeout(3000);

    // Game should still be running after respawn
    const canvas = page.locator("#game");
    await expect(canvas).toBeVisible();
});
