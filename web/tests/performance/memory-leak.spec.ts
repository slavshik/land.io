import { test, expect } from "@playwright/test";
import { runBot } from "../helpers/bot-player";
import { getMemoryUsage } from "../helpers/metrics-collector";

test("no significant memory leak during gameplay", async ({ page }) => {
    test.setTimeout(5 * 60 * 1000);

    await page.goto("/");

    const before = await getMemoryUsage(page);
    if (!before) {
        test.skip(true, "performance.memory not available (Chromium-only)");
        return;
    }

    // Bot plays for 2 minutes
    await runBot(page, 2 * 60 * 1000);

    const after = await getMemoryUsage(page);
    if (!after) return;

    const heapGrowthMB = (after.usedJSHeapSize - before.usedJSHeapSize) / (1024 * 1024);
    console.log(`Heap before: ${(before.usedJSHeapSize / 1024 / 1024).toFixed(1)} MB`);
    console.log(`Heap after:  ${(after.usedJSHeapSize / 1024 / 1024).toFixed(1)} MB`);
    console.log(`Growth: ${heapGrowthMB.toFixed(1)} MB`);

    // Allow up to 50MB growth over 2 minutes
    expect(heapGrowthMB).toBeLessThan(50);
});
