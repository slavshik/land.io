import { test } from "@playwright/test";
import { expectCanvasScreenshot } from "../helpers/canvas-screenshot";

test("blank field renders", async ({ page }) => {
    await page.goto("/?play&preserveBuffer&bots=0");
    await page.waitForTimeout(3000);

    await expectCanvasScreenshot(page, "blank-field.png", {
        maxDiffPixelRatio: 0.01
    });
});
