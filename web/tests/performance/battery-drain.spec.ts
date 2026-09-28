import { test, expect } from "@playwright/test";
import * as fs from "node:fs";
import { runBot } from "../helpers/bot-player";
import {
    startBatteryLogging,
    getBatteryLog,
    injectFpsCounter,
    getFpsLog
} from "../helpers/metrics-collector";

test("60-minute battery drain benchmark", async ({ page }) => {
    test.setTimeout(70 * 60 * 1000); // 70 min timeout

    await page.goto("/?play");

    await startBatteryLogging(page, 30_000); // every 30 sec
    await injectFpsCounter(page);

    // Bot plays for 60 minutes
    await runBot(page, 60 * 60 * 1000);

    const batteryLog = await getBatteryLog(page);
    const fpsLog = await getFpsLog(page);

    // Save report
    const report = { batteryLog, fpsLog, date: new Date().toISOString() };
    fs.writeFileSync("benchmark-report.json", JSON.stringify(report, null, 2));

    // Basic assertions
    if (fpsLog.length > 0) {
        const avgFps = fpsLog.reduce((s, f) => s + f.fps, 0) / fpsLog.length;
        console.log(`Average FPS: ${avgFps.toFixed(1)}`);
        expect(avgFps).toBeGreaterThan(30);
    }

    if (batteryLog.length >= 2) {
        const start = batteryLog[0];
        const end = batteryLog[batteryLog.length - 1];
        console.log(
            `Battery: ${(start.level * 100).toFixed(0)}% → ${(end.level * 100).toFixed(0)}%`
        );
    }
});
