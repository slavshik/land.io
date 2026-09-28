import { test, type Page } from "@playwright/test";

/**
 * Drive the player by HOLDING a direction, not tapping it.
 *
 * `main.ts` only posts input while a key is held (`keyboardDirection` is
 * non-zero), and the engine refuses to move an entity whose `steering.moving`
 * is false — so a `keyboard.press()` (down+up within one tick) can leave the
 * player stationary forever. The shared `runBot` helper taps, which is why
 * earlier measurements recorded a player that never moved.
 */
async function driveBot(page: Page, durationMs: number, seed = 42) {
    const DIRS = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"] as const;
    let s = seed | 0;
    const rng = () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const start = Date.now();
    let held: string | null = null;
    while (Date.now() - start < durationMs) {
        const dir = DIRS[Math.floor(rng() * DIRS.length)];
        if (dir !== held) {
            if (held) await page.keyboard.up(held);
            await page.keyboard.down(dir);
            held = dir;
        }
        await page.waitForTimeout(400 + rng() * 1200);
    }
    if (held) await page.keyboard.up(held);
}

/**
 * Frame-jitter baseline — see docs/PERF-JITTER.md.
 *
 * Measures the DISTRIBUTION of frame intervals, not the total. The FPS counter
 * reads 60 whether frames are evenly spaced or not; this is what tells them
 * apart.
 *
 *     npx playwright test tests/performance/jitter.spec.ts --project=chromium
 */
test("frame pacing under load", async ({ page }) => {
    test.setTimeout(5 * 60 * 1000);

    await page.goto(process.env.JITTER_URL ?? "/?play&bots=25");
    await page.waitForTimeout(4000);

    // Discard startup (shader compile, mesh allocation) before measuring.
    await page.evaluate(() => (window as any).__jitter(true));

    await driveBot(page, 2 * 60 * 1000);

    const jitter = await page.evaluate(() => (window as any).__jitter());
    const perf: string[] = await page.evaluate(() => (window as any).__perf ?? []);

    const j = jitter as any;
    const row = (label: string, m: any) =>
        m
            ? `${label.padEnd(14)} cv=${String(m.cv).padEnd(6)} stalled=${String(m.stalledPct).padEnd(5)}% double=${String(m.doublePct).padEnd(5)}% meanStep=${m.meanStep} n=${m.n}`
            : `${label.padEnd(14)} (no samples)`;

    console.log("\n=== MOTION (same run, same frames, two render policies) ===");
    console.log(row("raw", j.motionRaw));

    console.log(
        `\nplayer moved: ${j.debug.distinctPositions} distinct positions (1 would mean a stuck harness)`
    );
    console.log(
        `rAF      p50=${j.rafGaps.p50} p99=${j.rafGaps.p99} max=${j.rafGaps.max} over20ms=${j.rafGaps.over20ms}`
    );
    console.log(
        `frameMsg p50=${j.frameMsgGaps.p50} p99=${j.frameMsgGaps.p99} max=${j.frameMsgGaps.max} over20ms=${j.frameMsgGaps.over20ms}`
    );
    console.log(`longTasks=${j.longTasks.count} heap=${JSON.stringify(j.heapMb)}`);
    console.log("\n=== WORKER (last 5) ===");
    for (const l of perf.slice(-5)) console.log(l);
});
