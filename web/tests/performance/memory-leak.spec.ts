import { test, expect } from "@playwright/test";
import { runBot } from "../helpers/bot-player";
import { getMemoryUsage } from "../helpers/metrics-collector";
import { takeHeapSnapshot, diffHeapSnapshots, formatHeapReport } from "../helpers/heap-profile";

test("no significant memory leak during gameplay", async ({ page }) => {
    test.setTimeout(5 * 60 * 1000);

    await page.goto("/?play&bots=30");
    // Let game settle before measuring
    await page.waitForTimeout(3000);

    const before = await getMemoryUsage(page);
    if (!before) {
        test.skip(true, "performance.memory not available (Chromium-only)");
        return;
    }

    const heapBefore = await takeHeapSnapshot(page, "heap-before");

    // Bot plays for 2 minutes
    await runBot(page, 2 * 60 * 1000);

    const heapAfter = await takeHeapSnapshot(page, "heap-after");

    const after = await getMemoryUsage(page);
    if (!after) return;

    const heapGrowthMB = (after.usedJSHeapSize - before.usedJSHeapSize) / (1024 * 1024);
    console.log(`Heap before: ${(before.usedJSHeapSize / 1024 / 1024).toFixed(1)} MB`);
    console.log(`Heap after:  ${(after.usedJSHeapSize / 1024 / 1024).toFixed(1)} MB`);
    console.log(`Growth: ${heapGrowthMB.toFixed(1)} MB`);

    // Diff heap snapshots and produce report
    const diff = diffHeapSnapshots(heapBefore, heapAfter);
    const report = formatHeapReport(diff);
    console.log(report);

    // Allow up to 50MB growth over 2 minutes
    expect(heapGrowthMB).toBeLessThan(50);
});
