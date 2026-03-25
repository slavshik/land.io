import { test } from "@playwright/test";
import { expectCanvasScreenshot } from "../helpers/canvas-screenshot";

test.describe("visual regression", () => {
    test("initial state — no bots", async ({ page }) => {
        await page.goto("/?preserveBuffer&bots=0");
        await page.waitForTimeout(3000);

        await expectCanvasScreenshot(page, "initial-no-bots.png", {
            maxDiffPixelRatio: 0.01
        });
    });

    test("initial state — with bots", async ({ page }) => {
        await page.goto("/?preserveBuffer&bots=3");
        await page.waitForTimeout(2000);

        await expectCanvasScreenshot(page, "initial-with-bots.png", {
            maxDiffPixelRatio: 0.05
        });
    });

    test("after territory capture", async ({ page }) => {
        await page.goto("/?preserveBuffer&bots=0");
        await page.waitForTimeout(2000);

        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(800);
        await page.keyboard.press("ArrowDown");
        await page.waitForTimeout(800);
        await page.keyboard.press("ArrowLeft");
        await page.waitForTimeout(800);
        await page.keyboard.press("ArrowUp");
        await page.waitForTimeout(1500);

        await expectCanvasScreenshot(page, "after-capture.png", {
            maxDiffPixelRatio: 0.03
        });
    });

    test("minimap toggle", async ({ page }) => {
        await page.goto("/?preserveBuffer&bots=0");
        await page.waitForTimeout(3000);

        await expectCanvasScreenshot(page, "minimap-on.png", {
            maxDiffPixelRatio: 0.02
        });

        await page.keyboard.press("m");
        await page.waitForTimeout(500);

        await expectCanvasScreenshot(page, "minimap-off.png", {
            maxDiffPixelRatio: 0.02
        });
    });
});
