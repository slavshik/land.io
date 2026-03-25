import { test } from "@playwright/test";
import { expectCanvasScreenshot } from "../helpers/canvas-screenshot";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshotPath = path.resolve(__dirname, "../fixtures/snapshot.json");

test("renders game state from snapshot", async ({ page }) => {
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));

    await page.goto("/?preserveBuffer&snapshot");

    // Wait for snapshot mode to be ready
    await page.waitForFunction(() => (window as any).__snapshotReady === true, null, {
        timeout: 10_000
    });

    // Load the snapshot and render
    await page.evaluate((snap) => {
        (window as any).__loadSnapshot(snap);
    }, snapshot);

    // Give renderer a frame to draw
    await page.waitForTimeout(500);

    await expectCanvasScreenshot(page, "snapshot-render.png", {
        maxDiffPixelRatio: 0.01
    });
});
