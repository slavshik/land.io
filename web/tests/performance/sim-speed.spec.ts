import { test, expect } from "@playwright/test";
import { runBot } from "../helpers/bot-player";

/**
 * Reproduction harness for the intermittent slow-motion report.
 * See docs/PERF-DEBUG.md.
 *
 * The symptom is that the simulation advances slower than real time while the
 * FPS counter stays at 60. `simRatio` measures exactly that: simulated seconds
 * delivered to the engine per real second of alive time. 1.0 is correct speed.
 *
 *     npx playwright test tests/performance/sim-speed.spec.ts --project=chromium
 */
test("simulation keeps pace with real time under load", async ({ page }) => {
    test.setTimeout(4 * 60 * 1000);

    const perfLines: string[] = [];
    page.on("console", m => {
        const t = m.text();
        if (t.includes("simRatio")) perfLines.push(t);
    });

    await page.goto("/?play&bots=30");
    await page.waitForTimeout(3000);

    // Short by default so it can live in CI; raise locally when hunting a stall.
    await runBot(page, 90 * 1000);

    const perf: string[] = await page.evaluate(() => (window as any).__perf ?? []);
    console.log(`\ncollected ${perf.length} perf samples\n`);
    for (const line of perf) console.log(line);

    const ratios = perf
        .map(l => l.match(/simRatio=([\d.]+)/)?.[1])
        .filter((v): v is string => !!v)
        .map(Number);

    expect(ratios.length, "instrumentation produced no samples").toBeGreaterThan(5);

    const worst = Math.min(...ratios);
    const final = ratios[ratios.length - 1];
    console.log(`\nsimRatio: worst=${worst.toFixed(3)} final=${final.toFixed(3)}`);

    // Cumulative ratio, so a sustained stall drags it down and stays down.
    expect(worst, "simulation fell behind real time — slow motion reproduced").toBeGreaterThan(
        0.9
    );
});
