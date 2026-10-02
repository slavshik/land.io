import { test, expect } from "@playwright/test";
import { P, PLAYER_HEADER } from "../../src/core/engine/frame-layout";

/** What the page records for the test. */
interface Probe {
    __programs: number;
    __events: { captures: number; deaths: number; drops: number };
}

/**
 * Compiling a shader program mid-game stalls that frame: 2–4 ms on a desktop,
 * far more on a phone. It used to happen on every capture and death, because
 * their effects disposed the only material of their kind and three.js threw
 * the program away with it (docs/adr/0076). Every program must now exist
 * before play gets going, so none is created while it runs.
 */
test("captures, deaths and pickups compile no shader programs during play", async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(
        ({ stride, alive, captureShare, items }) => {
            const w = window as unknown as Probe;
            w.__programs = 0;
            w.__events = { captures: 0, deaths: 0, drops: 0 };
            for (const Ctx of [WebGLRenderingContext, WebGL2RenderingContext]) {
                const create = Ctx.prototype.createProgram;
                Ctx.prototype.createProgram = function (this: WebGLRenderingContext) {
                    w.__programs++;
                    return create.call(this);
                };
            }
            const lastAlive: number[] = [];
            const Original = window.Worker;
            window.Worker = class extends Original {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    this.addEventListener("message", (e: MessageEvent) => {
                        const m = e.data;
                        if (m.type !== "frame" || !m.headers) return;
                        for (let i = 0; i < m.pCount; i++) {
                            const h = i * stride;
                            if (m.headers[h + captureShare] > 0) w.__events.captures++;
                            if (lastAlive[i] === 1 && m.headers[h + alive] === 0) w.__events.deaths++;
                            lastAlive[i] = m.headers[h + alive];
                        }
                        if (m.collectibles && m.collectibles.length > items) w.__events.drops++;
                    });
                }
            };
        },
        { stride: PLAYER_HEADER, alive: P.alive, captureShare: P.captureShare, items: 0 }
    );
    // A small field keeps 20 bots crowded, so deaths come quickly.
    await page.goto("/?autoplay&bots=20&gridSize=60");
    await page.waitForTimeout(4000);
    const before = await page.evaluate(() => (window as unknown as Probe).__programs);
    await page.evaluate(() => ((window as unknown as Probe).__events = { captures: 0, deaths: 0, drops: 0 }));
    // Wait for every kind of event rather than a fixed window: a software-GL
    // CI runner draws a few frames a second and can go 16 s without a death.
    // Then give the last one's effects time to start.
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const e = (window as unknown as Probe).__events;
                    return Math.min(e.captures, e.deaths, e.drops);
                }),
            { timeout: 90_000, intervals: [500] }
        )
        .toBeGreaterThan(0);
    await page.waitForTimeout(2000);
    const { programs, events } = await page.evaluate(() => {
        const w = window as unknown as Probe;
        return { programs: w.__programs, events: w.__events };
    });
    expect(before, "programs exist by the time play is under way").toBeGreaterThan(0);
    expect(events.captures, "the window must include captures").toBeGreaterThan(0);
    expect(events.deaths, "and deaths").toBeGreaterThan(0);
    expect(events.drops, "and collectible drops").toBeGreaterThan(0);
    expect(programs - before, `shader programs created during play (${JSON.stringify(events)})`).toBe(0);
});
