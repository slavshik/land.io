import { test, expect, type Page } from "@playwright/test";
import { C, COLLECTIBLE_STRIDE, P } from "../../src/core/engine/frame-layout";

/**
 * Three skulls lying in front of the human, in the engine's buffer layout,
 * and a score of 30 in its header. Real drops, physics and pickups are
 * covered by the engine's tests; this checks what the browser does with them.
 */
async function injectSkulls(page: Page) {
    await page.addInitScript(
        ({ stride, c, px, py, score }) => {
            const Original = window.Worker;
            window.Worker = class extends Original {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    this.addEventListener("message", (event: MessageEvent) => {
                        const msg = event.data;
                        if (msg.type !== "frame" || !msg.headers || msg.pCount < 1) return;
                        const x = msg.headers[px];
                        const y = msg.headers[py];
                        const skulls = [
                            [x - 2, y + 2, 0.3],
                            [x, y + 3, 2.0],
                            [x + 2, y + 2, -1.2]
                        ];
                        const data = new Float32Array(skulls.length * stride);
                        skulls.forEach(([sx, sy, angle], i) => {
                            const o = i * stride;
                            data[o + c.id] = i;
                            data[o + c.x] = sx;
                            data[o + c.y] = sy;
                            data[o + c.angle] = angle;
                            data[o + c.ttl] = 20;
                        });
                        msg.collectibles = data;
                        msg.headers[score] = 30;
                    });
                }
            };
        },
        {
            stride: COLLECTIBLE_STRIDE,
            c: { id: C.id, x: C.x, y: C.y, angle: C.angle, ttl: C.ttl },
            px: P.x,
            py: P.y,
            score: P.score
        }
    );
}

/** Canvas pixels the colour of bone: bright, warm, not the zone's pink. */
function countBonePixels(): number {
    const src = document.getElementById("game") as HTMLCanvasElement;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(src, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) {
        const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
        if (r > 190 && g > 180 && b > 140 && r - b < 80 && r - g < 30) n++;
    }
    return n;
}

test("skulls on the field are drawn in 3D and the score shows in the HUD", async ({ page }) => {
    await injectSkulls(page);
    await page.goto("/?play&bots=0&preserveBuffer");
    await expect(page.getByTestId("score")).toHaveText("30", { timeout: 10_000 });
    await expect.poll(() => page.evaluate(countBonePixels), { timeout: 10_000 }).toBeGreaterThan(300);
});

test("an empty field has no skull pixels", async ({ page }) => {
    await page.goto("/?play&bots=0&preserveBuffer");
    await expect(page.getByTestId("score")).toHaveText("0", { timeout: 10_000 });
    await page.waitForTimeout(1000);
    expect(await page.evaluate(countBonePixels)).toBeLessThan(50);
});
