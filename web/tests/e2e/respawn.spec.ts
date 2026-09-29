import { test, expect } from "@playwright/test";
import { PLAYER_HEADER } from "../../src/core/engine/frame-layout";

/**
 * The worker used to skip `game.tick()` entirely while the human was dead, so
 * every bot stood still for the whole respawn delay. The frames are read by
 * wrapping `Worker` from the test side, so the game needs no hook for this.
 */

const STRIDE = PLAYER_HEADER;
const X = 1, Y = 2;

test("bots keep moving while the human is dead", async ({ page }) => {
    test.setTimeout(60_000);
    // Observe the worker's frames from the test side only.
    await page.addInitScript(() => {
        const Orig = window.Worker;
        (window as any).Worker = class extends Orig {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    const m = e.data;
                    if (m?.type !== "frame" || !m.headers) return;
                    (window as any).__alive = m.alive;
                    (window as any).__hdr = Array.from(m.headers as Float32Array);
                });
            }
        };
    });

    await page.goto("/?play&bots=10&gridSize=30");
    await page.waitForTimeout(2500);

    const spin = ["KeyW", "KeyD", "KeyS", "KeyA"];
    let held = "KeyW";
    await page.keyboard.down(held);
    await page.waitForTimeout(900);
    let dead = false;
    for (let i = 0; i < 200 && !dead; i++) {
        await page.keyboard.up(held);
        held = spin[i % 4];
        await page.keyboard.down(held);
        await page.waitForTimeout(110);
        dead = await page.evaluate(() => (window as any).__alive === false);
    }
    await page.keyboard.up(held);
    expect(dead, "human never died").toBe(true);

    const bots = () => page.evaluate(({ STRIDE, X, Y }) => {
        const h: number[] = (window as any).__hdr;
        const out: number[] = [];
        for (let i = 1; i * STRIDE < h.length; i++) out.push(h[i * STRIDE + X], h[i * STRIDE + Y]);
        return out;
    }, { STRIDE, X, Y });

    const a = await bots();
    await page.waitForTimeout(500);
    const stillDead = await page.evaluate(() => (window as any).__alive === false);
    const b = await bots();
    const moved = a.some((v, i) => v !== b[i]);
    expect(stillDead, "respawned before the second sample; window too short").toBe(true);
    expect(moved, "bots froze while the human was dead").toBe(true);

    // And the respawn itself still happens.
    await expect.poll(() => page.evaluate(() => (window as any).__alive), { timeout: 3000 }).toBe(true);
});
