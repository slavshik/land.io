import { test, expect } from "@playwright/test";
import { runBot } from "../helpers/bot-player";
import { injectFpsCounter, getFpsLog } from "../helpers/metrics-collector";

test("FPS stays above 30 during gameplay", async ({ page }) => {
    test.setTimeout(5 * 60 * 1000); // 5 min

    await page.goto("/?play");
    await injectFpsCounter(page);

    // Bot plays for 2 minutes
    await runBot(page, 2 * 60 * 1000);

    const fpsLog = await getFpsLog(page);
    expect(fpsLog.length).toBeGreaterThan(0);

    const avgFps = fpsLog.reduce((s, f) => s + f.fps, 0) / fpsLog.length;
    console.log(`Average FPS: ${avgFps.toFixed(1)} over ${fpsLog.length} samples`);

    expect(avgFps).toBeGreaterThan(30);
});
