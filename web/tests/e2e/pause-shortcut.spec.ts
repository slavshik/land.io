import { test, expect } from "@playwright/test";
import { installProbe, probe } from "../helpers/level-probe";

test("Escape does not hide controls and silently pause endless play", async ({ page }) => {
    await installProbe(page);
    await page.goto("/?play&bots=0");
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(5);
    await page.keyboard.press("Escape");
    const held = (await probe(page)).frames;
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(held + 5);
    await expect(page.getByTestId("pause-menu")).toHaveCount(0);
});
