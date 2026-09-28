import { test, expect } from "@playwright/test";

/**
 * The field edge is a wall (docs/adr/0047): driving straight into it for
 * longer than it takes to reach it from anywhere leaves the human alive and
 * still moving, along the wall.
 */
for (const field of ["", "circle", "square"]) {
    test(`driving into the ${field || "default circular"} edge does not kill`, async ({ page }) => {
        test.setTimeout(40_000);
        await page.addInitScript(() => {
            const Orig = window.Worker;
            (window as any).Worker = class extends Orig {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    (window as any).__everDead = false;
                    this.addEventListener("message", (e: MessageEvent) => {
                        const m = e.data;
                        if (m?.type === "ready") (window as any).__field = m.field;
                        if (m?.type !== "frame" || !m.headers) return;
                        if (m.alive === false) (window as any).__everDead = true;
                        (window as any).__hdr = Array.from(m.headers as Float32Array);
                    });
                }
            };
        });
        // Pinned to a 150-unit world so 12s of driving presses the wall.
        await page.goto(`/?play&bots=0&gridSize=30&cellSize=5${field ? `&field=${field}` : ""}`);
        await page.waitForTimeout(1500);

        const outline: number[] = await page.evaluate(() => (window as any).__field);
        if (field !== "square") {
            // The default must actually be round, not just keep this one drive
            // within the square's bounds. Its corners must be inaccessible.
            expect(outline.length).toBeGreaterThan(16);
            for (let i = 0; i < outline.length; i += 2) {
                expect(Math.hypot(outline[i], outline[i + 1])).toBeCloseTo(75, 3);
            }
        } else {
            expect(outline.length).toBe(8);
        }

        const pos = () => page.evaluate(() => {
            const h: number[] = (window as any).__hdr;
            return [h[1], h[2]];
        });

        // Away from the centre along the spawn's dominant axis, for 12s at
        // speed 8: 96 units, more than this world's half-width (75),
        // so it spends seconds pressed against the wall. Sampled throughout:
        // it must never be outside.
        const HALF = 75;
        // main.ts steers to atan2(-dy, -dx) of the key vector, so each key
        // heads the opposite way along its game axis: A is +x, W is +y.
        const [sx, sy] = await pos();
        const key = Math.abs(sx) >= Math.abs(sy)
            ? (sx >= 0 ? "KeyA" : "KeyD")
            : (sy >= 0 ? "KeyW" : "KeyS");
        let worst = 0;
        await page.keyboard.down(key);
        for (let t = 0; t < 12_000; t += 250) {
            await page.waitForTimeout(250);
            const [x, y] = await pos();
            const out = field !== "square" ? Math.hypot(x, y) : Math.max(Math.abs(x), Math.abs(y));
            worst = Math.max(worst, out);
        }
        await page.keyboard.up(key);
        console.log(`[${field || "default circle"}] furthest from centre: ${worst.toFixed(2)} of ${HALF}`);

        expect(await page.evaluate(() => (window as any).__everDead), "died at the edge").toBe(false);
        expect(worst, "reached the wall").toBeGreaterThan(HALF - 2);
        expect(worst, "went through the wall").toBeLessThanOrEqual(HALF);
    });
}
