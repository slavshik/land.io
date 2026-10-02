import { test, expect } from "@playwright/test";
import { P } from "../../src/core/engine/frame-layout";

declare global {
    interface Window {
        autoplayProbe: {
            headers: number[];
            firstPosition: number[] | null;
            inputs: number;
            respawns: number;
            forceDead: boolean;
            deadFrames: number;
            gained: boolean;
        };
    }
}

test.beforeEach(async ({ page }) => {
    // Observe the real production worker without adding a debug API to the game.
    await page.addInitScript(({ x, y, captureShare }) => {
        const probe = window.autoplayProbe = {
            headers: [] as number[], firstPosition: null as number[] | null,
            inputs: 0, respawns: 0, forceDead: false, deadFrames: 0, gained: false
        };
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (event: MessageEvent) => {
                    const msg = event.data;
                    if (msg.type !== "frame" || !msg.headers) return;
                    probe.headers = Array.from(msg.headers);
                    probe.firstPosition ??= [msg.headers[x], msg.headers[y]];
                    probe.gained ||= msg.headers[captureShare] > 0;
                    // Simulate a death notification to isolate the UI's respawn
                    // scheduling. Real death/respawn is covered by engine tests.
                    if (probe.forceDead) {
                        msg.alive = false;
                        probe.deadFrames++;
                    }
                });
            }
            postMessage(message: { type: string }, options?: StructuredSerializeOptions): void {
                if (message.type === "input") probe.inputs++;
                if (message.type === "respawn") probe.respawns++;
                super.postMessage(message, options);
            }
        };
    }, { x: P.x, y: P.y, captureShare: P.captureShare });
});

for (const field of ["", "&field=square"]) {
    test(`autoplay moves and captures as player 1${field}`, async ({ page }) => {
        await page.goto(`/?autoplay&bots=0${field}`);
        await expect.poll(() => page.evaluate(() => window.autoplayProbe.headers.length)).toBeGreaterThan(0);
        await expect(page.getByTestId("joystick")).toHaveCount(0);
        await page.keyboard.down("KeyW");
        await expect.poll(() => page.evaluate(({ x, y }) => {
            const p = window.autoplayProbe;
            return Math.hypot(p.headers[x] - p.firstPosition![0], p.headers[y] - p.firstPosition![1]);
        }, { x: P.x, y: P.y })).toBeGreaterThan(2);
        await expect.poll(() => page.evaluate(() => window.autoplayProbe.gained), { timeout: 20_000 }).toBe(true);
        await page.keyboard.up("KeyW");
        const probe = await page.evaluate(() => window.autoplayProbe);
        expect(probe.headers[P.id]).toBe(1);
        expect(probe.inputs).toBe(0);
    });
}

test("autoplay leaves respawn scheduling to the engine", async ({ page }) => {
    await page.goto("/?autoplay&bots=0");
    await expect.poll(() => page.evaluate(() => window.autoplayProbe.headers.length)).toBeGreaterThan(0);
    await page.evaluate(() => { window.autoplayProbe.forceDead = true; });
    // The ordinary human respawn timer would send a request after one second
    // of frame time, and frame time is capped at 50 ms: on a slow runner that
    // second needs more than 20 frames, not just 1.8 s of wall clock.
    await page.waitForTimeout(1800);
    await expect.poll(() => page.evaluate(() => window.autoplayProbe.deadFrames), { timeout: 30_000 }).toBeGreaterThan(20);
    expect(await page.evaluate(() => window.autoplayProbe.respawns)).toBe(0);
});

test("without autoplay the main player waits for manual input", async ({ page }) => {
    await page.goto("/?play&bots=0");
    await expect.poll(() => page.evaluate(() => window.autoplayProbe.headers.length)).toBeGreaterThan(0);
    await expect(page.getByTestId("joystick")).toHaveCount(1);
    await page.waitForTimeout(300);
    const still = await page.evaluate(() => window.autoplayProbe);
    expect([still.headers[P.x], still.headers[P.y]]).toEqual(still.firstPosition);
    await page.keyboard.down("KeyW");
    await expect.poll(() => page.evaluate(({ x, y }) => {
        const p = window.autoplayProbe;
        return Math.hypot(p.headers[x] - p.firstPosition![0], p.headers[y] - p.firstPosition![1]);
    }, { x: P.x, y: P.y })).toBeGreaterThan(1);
    await page.keyboard.up("KeyW");
});
