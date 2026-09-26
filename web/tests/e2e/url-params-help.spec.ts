import { test, expect } from "@playwright/test";

test("? toggles the URL parameter help and marks the ones in use", async ({ page }) => {
    await page.goto("/?bots=0&weave");
    const dialog = page.getByRole("dialog", { name: "URL parameters" });
    await expect(dialog).toHaveCount(0);

    await page.keyboard.press("?");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("?bots=N");
    await expect(dialog).toContainText("?autoplay");
    // `cells` is debug-only, so a production build neither honours nor lists it.
    await expect(dialog).not.toContainText("?cells");

    await page.keyboard.press("?");
    await expect(dialog).toHaveCount(0);

    await page.keyboard.press("?");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
});
