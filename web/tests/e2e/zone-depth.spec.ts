import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { analyzeZoneSpeckle, measureDepthFlicker } from "../helpers/zone-speckle";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, "../fixtures");

/**
 * Guards the zone depth ordering (see docs/RENDER-ZFIGHT.md).
 *
 * Two symptoms, and the fixtures have to provoke both.
 *
 * **Flicker.** Two coplanar zones swap which one wins as the camera moves, so a
 * single screenshot shows one arbitrary winner and looks fine. Caught by
 * nudging the camera a fraction of a pixel and counting pixels that change
 * which zone they belong to.
 *
 * **Static shredding.** Where the two polygons triangulate incompatibly over
 * the shared ground, the winner also varies *within* one frame, and the
 * boundary comes out as blocks and triangles instead of one edge. Caught by
 * counting connected components and cross-zone adjacencies.
 *
 * `snapshot-zones-overlap.json` (rectangles) only shows the first: axis-aligned
 * boxes triangulate compatibly enough that a still frame looks clean.
 * `snapshot-zones-discs.json` shows both, and is the one that matches what
 * players actually see. Baselines before the per-player depth bias:
 *
 * | fixture | flicker | components | cross-zone edges |
 * |---|---|---|---|
 * | rectangles | 51.03% | 5 | 1045 |
 * | discs | 60.16% | 22 | 1938 |
 * | live capture | 5.65% | 31 | 821 |
 * | live spawn | 0.24% | 8 | 651 |
 *
 * After: 0.21%/3/374, 0.00%/2/64, 0.01%/4/349, 0.09%/3/280.
 *
 * The live pair were lifted out of a running 50-bot game, so they answer the
 * objection that hand-made fixtures prove nothing about real play. Note the
 * live capture flickers at only 5.65% yet shreds into 31 pieces: the visible
 * damage there is the static shredding, and a flicker-only assertion would
 * have called it fixed.
 */
const FLIP_BUDGET_PCT = 5;
/** Two zones meeting cleanly are two regions, not a shredded field of them. */
const COMPONENT_BUDGET = 6;

function load(fixture: string) {
    return JSON.parse(fs.readFileSync(path.join(fixturesDir, fixture), "utf8"));
}

async function open(page: any, snapshot: unknown) {
    await page.goto("/?preserveBuffer&snapshot");
    await page.waitForFunction(() => (window as any).__snapshotReady === true, null, {
        timeout: 10_000
    });
    await page.evaluate((snap: any) => (window as any).__loadSnapshot(snap), snapshot);
    await page.waitForTimeout(300);
}

for (const [name, fixture] of [
    ["overlapping zones", "snapshot-zones-overlap.json"],
    ["overlapping irregular discs", "snapshot-zones-discs.json"],
    // Captured out of a live 50-bot game, so the geometry is the real thing
    // rather than something shaped to make the point. `-capture` is a grown
    // 102-point zone over a 24-point one and is the worst case seen;
    // `-spawn` is two 16-point spawn zones on top of each other, whose palette
    // slots are adjacent and therefore the smallest depth gap the fix creates.
    ["live capture overlap", "snapshot-zones-live-capture.json"],
    ["live spawn overlap", "snapshot-zones-live-spawn.json"],
    ["abutting zones", "snapshot-zones-abut.json"]
] as const) {
    test(`${name} keep a stable depth order as the camera moves`, async ({ page }) => {
        const snapshot = load(fixture);
        await open(page, snapshot);

        const speckle = await analyzeZoneSpeckle(page);
        const flicker = await measureDepthFlicker(page, snapshot);

        console.log(
            `[${name}] static A=${speckle.aPixels}px B=${speckle.bPixels}px ` +
                `components A=${speckle.aComponents} B=${speckle.bComponents} ` +
                `speckle=${speckle.speckleIndex.toFixed(2)} | sweep flipped=${flicker.flipped}/` +
                `${flicker.stablyClassified} (${flicker.flipRatio.toFixed(2)}%) ` +
                `worst frame=${flicker.worstFrameFlips}`
        );

        // Both zones must actually be on screen, or the test proves nothing.
        expect(speckle.aPixels).toBeGreaterThan(1000);
        expect(speckle.bPixels).toBeGreaterThan(1000);

        expect(flicker.flipRatio).toBeLessThan(FLIP_BUDGET_PCT);
        expect(speckle.aComponents + speckle.bComponents).toBeLessThanOrEqual(COMPONENT_BUDGET);
    });
}
