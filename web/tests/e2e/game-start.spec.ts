import { test, expect } from "@playwright/test";

test("game loads and renders on canvas", async ({ page }) => {
    await page.goto("/");

    // Canvas exists
    const canvas = page.locator("#game");
    await expect(canvas).toBeVisible();

    // Wait for worker to initialize and first frame to render
    await page.waitForTimeout(3000);

    // Canvas should have non-zero dimensions
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);

    // Verify the game is actually rendering (canvas has non-empty pixels)
    const hasContent = await page.evaluate(() => {
        const c = document.getElementById("game") as HTMLCanvasElement;
        // For WebGL canvases, take a screenshot via toDataURL
        // A blank canvas produces a very short data URL
        const dataUrl = c.toDataURL();
        return dataUrl.length > 1000;
    });
    expect(hasContent).toBe(true);
});
