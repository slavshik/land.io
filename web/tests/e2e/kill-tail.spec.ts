import { test, expect } from "@playwright/test";
import { P } from "../../src/core/engine/frame-layout";

// Victims 2 (teal) and 5 (green): the only green things in a game with no
// bots, whose one zone is the human's red-pink.
const VICTIMS = [2, 5, 2];

test.beforeEach(async ({ page }) => {
    // Hand the human a kill list on every frame, as the engine would after
    // three kills. Real kill crediting is covered by the engine's tests.
    await page.addInitScript(({ victims, offset, len }) => {
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (event: MessageEvent) => {
                    const msg = event.data;
                    if (msg.type !== "frame" || !msg.headers || msg.pCount < 1) return;
                    msg.headers[offset] = 0;
                    msg.headers[len] = victims.length;
                    msg.kills = new Uint8Array(victims);
                });
            }
        };
    }, { victims: VICTIMS, offset: P.killsOffset, len: P.killsLen });
});

test("the kill tail stays visible over the player's own territory", async ({ page }) => {
    // The human stands still at spawn, in the middle of its own zone: the
    // tail lies entirely over opaque territory.
    await page.goto("/?play&bots=0&preserveBuffer");
    await expect
        .poll(() => page.evaluate(countGreenPixels), { timeout: 10_000 })
        .toBeGreaterThan(200);
});

/** Pixels in the game canvas that are clearly green: the tail cubes. */
function countGreenPixels(): number {
    const src = document.getElementById("game") as HTMLCanvasElement;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(src, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) {
        if (px[i + 1] > px[i] + 50) n++;
    }
    return n;
}
