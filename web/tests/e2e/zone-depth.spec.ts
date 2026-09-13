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
 * A screenshot cannot catch this defect: with two zones coplanar, any single
 * frame shows one arbitrary winner and looks perfectly fine. The defect is that
 * the winner changes as the camera moves. So the assertion is on a camera
 * sweep, not on a picture.
 *
 * Baseline before the per-player depth bias: 51.03% of pixels flipped zone
 * ownership under a sub-pixel camera nudge, 68895 of them in a single step.
 * After: 0.21%, which is the same noise floor as zones that merely abut.
 */
const FLIP_BUDGET_PCT = 5;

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
    });
}
