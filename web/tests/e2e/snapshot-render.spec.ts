import { test } from "@playwright/test";
import { expectCanvasScreenshot } from "../helpers/canvas-screenshot";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, "../fixtures");

function snapshotTest(fixtureName: string, screenshotName: string) {
    return async ({ page }: { page: any }) => {
        const snapshot = JSON.parse(fs.readFileSync(path.join(fixturesDir, fixtureName), "utf8"));

        await page.goto("/?preserveBuffer&snapshot");
        await page.waitForFunction(() => (window as any).__snapshotReady === true, null, {
            timeout: 10_000
        });

        await page.evaluate((snap: any) => {
            return (window as any).__loadSnapshot(snap);
        }, snapshot);

        await page.waitForTimeout(500);

        await expectCanvasScreenshot(page, screenshotName, {
            maxDiffPixelRatio: 0.01
        });
    };
}

// These four compare the whole frame, which makes them a coarse "nothing fell
// over" check and nothing more. In particular the three named after the groove
// do NOT cover the groove: it is about 1% of the frame, and all three pass with
// it rendered completely invisible (verified by setting its opacity to zero).
// The tolerance cannot be tightened either — `snapshotPathTemplate` carries no
// platform token, so one baseline has to satisfy macOS/Metal locally and
// Linux/SwiftShader in CI. The groove is gated by tests/e2e/groove-ribbon.spec.ts
// instead. See docs/RENDER-GROOVE.md.
test("renders game state from snapshot", snapshotTest("snapshot.json", "snapshot-render.png"));
test("groove rendering", snapshotTest("snapshot-1774481642626.json", "groove-rendering.png"));
test("groove tip", snapshotTest("snapshot-groove-tip.json", "groove-tip.png"));
test("groove tip 2", snapshotTest("snapshot-groove-tip2.json", "groove-tip2.png"));
