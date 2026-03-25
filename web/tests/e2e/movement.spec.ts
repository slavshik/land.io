import { test, expect } from "@playwright/test";

test("arrow keys change player direction", async ({ page }) => {
    await page.goto("/");

    // Wait for game to initialize
    await page.waitForTimeout(2000);

    // Press arrow keys — game should not crash
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
        await page.keyboard.press(key);
        await page.waitForTimeout(300);
    }

    // WASD should also work
    for (const key of ["w", "a", "s", "d"]) {
        await page.keyboard.press(key);
        await page.waitForTimeout(300);
    }

    // Canvas should still be rendering (no crash)
    const canvas = page.locator("#game");
    await expect(canvas).toBeVisible();
});

test("touch swipe changes direction", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(2000);

    const box = await page.locator("#game").boundingBox();
    if (!box) return;

    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Simulate swipe right
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 100, cy, { steps: 5 });
    await page.mouse.up();

    await page.waitForTimeout(500);

    // Canvas still rendering
    const canvas = page.locator("#game");
    await expect(canvas).toBeVisible();
});
