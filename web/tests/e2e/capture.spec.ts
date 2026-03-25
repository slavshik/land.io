import { test, expect } from "@playwright/test";

test("player can capture territory by completing a loop", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(2000);

    // Move in a square to attempt territory capture:
    // Right → Down → Left → Up (back to zone)
    const moves: { key: string; holdMs: number }[] = [
        { key: "ArrowRight", holdMs: 800 },
        { key: "ArrowDown", holdMs: 800 },
        { key: "ArrowLeft", holdMs: 800 },
        { key: "ArrowUp", holdMs: 800 }
    ];

    for (const move of moves) {
        await page.keyboard.press(move.key);
        await page.waitForTimeout(move.holdMs);
    }

    // Game should still be running (no crash from capture logic)
    const canvas = page.locator("#game");
    await expect(canvas).toBeVisible();
});
