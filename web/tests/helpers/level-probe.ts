import { expect, type Page } from "@playwright/test";

/** What the page records for the tests, from the worker's own messages. */
export interface Probe {
    __ready: { gridSize: number; playerCount: number }[];
    __frames: number;
    __pCount: number;
    __alive: boolean;
    __programs: number;
    /** The main player's position in the latest frame. */
    __pos: [number, number];
    /** Frames in which the main player captured. */
    __captures: number;
    /** The main player has a trail out, outside its land. */
    __trail: boolean;
    /** When frames began saying the human is downed (0: they do not), and
     *  the longest it has stayed downed, ms. */
    __downSince: number;
    __longestDown: number;
}

export const probe = (page: Page) =>
    page.evaluate(() => {
        const w = window as unknown as Probe;
        return { ready: w.__ready, frames: w.__frames, pCount: w.__pCount, alive: w.__alive, programs: w.__programs };
    });

/**
 * Steer square loops out of the human's land and back until `done`, by
 * default the next capture (a small one can leave the HUD's whole percent
 * unchanged). Each leg lasts until the human has covered its distance, not a
 * fixed time, so a slow runner closes the loop too (ADR 83).
 */
export async function steerLoops(page: Page, done?: () => Promise<boolean>) {
    const captures = () => page.evaluate(() => (window as unknown as Probe).__captures);
    const before = await captures();
    const finished = done ?? (async () => (await captures()) > before);
    const pos = () => page.evaluate(() => (window as unknown as Probe).__pos);
    const legs = [["KeyD", 7], ["KeyW", 5], ["KeyA", 7], ["KeyS", 10]] as const;
    const giveUp = Date.now() + 90_000;
    for (let i = 0; Date.now() < giveUp && !(await finished()); i++) {
        const [key, distance] = legs[i % legs.length];
        const [x0, y0] = await pos();
        await page.keyboard.down(key);
        while (Date.now() < giveUp && !(await finished())) {
            await page.waitForTimeout(50);
            const [x, y] = await pos();
            if (Math.hypot(x - x0, y - y0) >= distance) break;
        }
        await page.keyboard.up(key);
    }
    const alive = await page.evaluate(() => (window as unknown as Probe).__alive);
    expect(await finished(), `the loops never got there (human ${alive ? "alive" : "dead"})`).toBe(true);
}

/**
 * Run the human into its own trail: out of its land (a trail only exists
 * outside it), on, then up, back and down across its own way out. Legs by
 * distance covered, as in `steerLoops`. Stops once it dies, or is downed
 * with a revive on offer; returns which.
 */
export async function dieBySpinning(page: Page): Promise<"dead" | "down"> {
    // Downed with a revive on offer counts as the end of the spin, too.
    const probeNow = () =>
        page.evaluate(() => {
            const w = window as unknown as Probe;
            const down = !!document.querySelector('[data-testid="revive-offer"]');
            return { alive: w.__alive && !down, down, trail: w.__trail, pos: w.__pos };
        });
    const giveUp = Date.now() + 60_000;
    await page.keyboard.down("KeyD");
    while (Date.now() < giveUp && (await probeNow()).trail === false) await page.waitForTimeout(50);
    await page.keyboard.up("KeyD");
    const legs = [["KeyD", 6], ["KeyW", 5], ["KeyA", 4], ["KeyS", 12]] as const;
    for (let i = 0; Date.now() < giveUp && (await probeNow()).alive; i++) {
        const [key, distance] = legs[i % legs.length];
        const [x0, y0] = (await probeNow()).pos;
        await page.keyboard.down(key);
        for (;;) {
            await page.waitForTimeout(50);
            const now = await probeNow();
            if (!now.alive || Date.now() > giveUp || Math.hypot(now.pos[0] - x0, now.pos[1] - y0) >= distance) break;
        }
        await page.keyboard.up(key);
    }
    const end = await probeNow();
    expect(end.alive, "the human never died").toBe(false);
    return end.down ? "down" : "dead";
}

/** Record the worker's messages and shader compiles on `window` for the
 *  probes above. Call before the page loads. */
export async function installProbe(page: Page) {
    await page.addInitScript(() => {
        const w = window as unknown as Probe;
        w.__ready = [];
        w.__frames = 0;
        w.__pCount = 0;
        w.__alive = false;
        w.__programs = 0;
        w.__pos = [0, 0];
        w.__captures = 0;
        w.__trail = false;
        w.__downSince = 0;
        w.__longestDown = 0;
        for (const Ctx of [WebGLRenderingContext, WebGL2RenderingContext]) {
            const create = Ctx.prototype.createProgram;
            Ctx.prototype.createProgram = function (this: WebGLRenderingContext) {
                w.__programs++;
                return create.call(this);
            };
        }
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    const m = e.data;
                    if (m.type === "ready") w.__ready.push({ gridSize: m.gridSize, playerCount: m.playerCount });
                    if (m.type === "frame") {
                        w.__frames++;
                        w.__pCount = m.pCount;
                        w.__alive = m.alive;
                        // LevelState.Down; anything else ends a downed spell.
                        if (m.levelState === 3) {
                            w.__downSince ||= performance.now();
                            w.__longestDown = Math.max(w.__longestDown, performance.now() - w.__downSince);
                        } else w.__downSince = 0;
                        if (m.headers) {
                            w.__pos = [m.headers[1], m.headers[2]];
                            if (m.headers[16] > 0) w.__captures++;
                            w.__trail = m.headers[7] > 0;
                        }
                    }
                });
            }
        };
    });
}
