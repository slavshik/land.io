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
            (window as any).__loadSnapshot(snap);
        }, snapshot);

        await page.waitForTimeout(500);

        await expectCanvasScreenshot(page, screenshotName, {
            maxDiffPixelRatio: 0.01
        });
    };
}

test("renders game state from snapshot", snapshotTest("snapshot.json", "snapshot-render.png"));
test("groove rendering", snapshotTest("snapshot-1774481642626.json", "groove-rendering.png"));
test("groove tip", snapshotTest("snapshot-groove-tip.json", "groove-tip.png"));
test("groove tip 2", snapshotTest("snapshot-groove-tip2.json", "groove-tip2.png"));
