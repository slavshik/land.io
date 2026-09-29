import { test, expect, type Page } from "@playwright/test";
import { C, COLLECTIBLE_STRIDE, P } from "../../src/core/engine/frame-layout";

/**
 * Three skulls and a row of coins lying in front of the human, in the
 * engine's buffer layout, and tallies of 3 skulls and 45 coins in its header.
 * Real drops and pickups are covered by the engine's tests; this checks what
 * the browser does with them.
 */
async function injectCollectibles(page: Page) {
    await page.addInitScript(
        ({ stride, c, px, py, skulls, coins }) => {
            const Original = window.Worker;
            window.Worker = class extends Original {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    this.addEventListener("message", (event: MessageEvent) => {
                        const msg = event.data;
                        if (msg.type !== "frame" || !msg.headers || msg.pCount < 1) return;
                        const x = msg.headers[px];
                        const y = msg.headers[py];
                        const items: [number, number, number][] = [
                            [0, x - 2.5, y + 2],
                            [0, x, y + 3],
                            [0, x + 2.5, y + 2]
                        ];
                        for (let i = 0; i < 5; i++) items.push([1, x - 4 + i * 2, y + 6]);
                        const data = new Float32Array(items.length * stride);
                        items.forEach(([kind, ix, iy], i) => {
                            const o = i * stride;
                            data[o + c.id] = i;
                            data[o + c.kind] = kind;
                            data[o + c.x] = ix;
                            data[o + c.y] = iy;
                            data[o + c.ttl] = 20;
                        });
                        msg.collectibles = data;
                        msg.headers[skulls] = 3;
                        msg.headers[coins] = 45;
                    });
                }
            };
        },
        {
            stride: COLLECTIBLE_STRIDE,
            c: { id: C.id, kind: C.kind, x: C.x, y: C.y, ttl: C.ttl },
            px: P.x,
            py: P.y,
            skulls: P.skulls,
            coins: P.coins
        }
    );
}

/** Canvas pixels matching `kind`: the skull's white or the coin's gold. */
function countPixels(kind: "skull" | "coin"): number {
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
        const hit = kind === "skull" ? r > 225 && g > 225 && b > 225 : r > 210 && g > 140 && g < 230 && b < 90;
        if (hit) n++;
    }
    return n;
}

test("skulls and coins stand on the field and their tallies show in the HUD", async ({ page }) => {
    await injectCollectibles(page);
    await page.goto("/?play&bots=0&preserveBuffer");
    await expect(page.getByTestId("skulls")).toHaveText("3", { timeout: 10_000 });
    await expect(page.getByTestId("coins")).toHaveText("45");
    // They spin, and edge on a model is thin: poll for a frame that shows them.
    await expect.poll(() => page.evaluate(countPixels, "skull"), { timeout: 10_000 }).toBeGreaterThan(800);
    await expect.poll(() => page.evaluate(countPixels, "coin"), { timeout: 10_000 }).toBeGreaterThan(300);
});

test("an empty field has no skull or coin pixels", async ({ page }) => {
    await page.goto("/?play&bots=0&preserveBuffer");
    await expect(page.getByTestId("skulls")).toHaveText("0", { timeout: 10_000 });
    await page.waitForTimeout(1000);
    expect(await page.evaluate(countPixels, "skull")).toBeLessThan(50);
    expect(await page.evaluate(countPixels, "coin")).toBeLessThan(50);
});

test("a coin the human takes flies to the coin counter, counts as it lands and pops the icon", async ({ page }) => {
    await page.addInitScript(
        ({ px, py, pid, coins }) => {
            const Original = window.Worker;
            let sent = false;
            (window as unknown as { __sentAt: number }).__sentAt = 0;
            window.Worker = class extends Original {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    this.addEventListener("message", (event: MessageEvent) => {
                        const msg = event.data;
                        if (msg.type !== "frame" || !msg.headers || msg.pCount < 1) return;
                        if (performance.now() < 2500) return;
                        // One pickup by the human, then its tally from then on.
                        if (!sent) {
                            sent = true;
                            (window as unknown as { __sentAt: number }).__sentAt = performance.now();
                            msg.collects = new Float32Array([msg.headers[pid], 1, msg.headers[px] + 2, msg.headers[py] + 3, 1, 999]);
                        }
                        msg.headers[coins] = 1;
                    });
                }
            };
        },
        { px: P.x, py: P.y, pid: P.id, coins: P.coins }
    );
    await page.goto("/?play&bots=0&preserveBuffer");
    await page.waitForFunction(() => (window as unknown as { __sentAt: number }).__sentAt > 0, null, { timeout: 10_000 });
    // In the air: the tally has gone up but the counter waits for the coin.
    expect(await page.getByTestId("coins").textContent()).toBe("0");
    const popped = page.evaluate(
        () =>
            new Promise<boolean>(resolve => {
                const icon = document.querySelector("[data-testid=coins] > span");
                const check = () => {
                    if (icon && icon.getAnimations().length > 0) resolve(true);
                    else requestAnimationFrame(check);
                };
                check();
                setTimeout(() => resolve(false), 2000);
            })
    );
    await expect(page.getByTestId("coins")).toHaveText("1", { timeout: 2000 });
    expect(await popped, "the counter icon pops when the coin lands").toBe(true);
});
