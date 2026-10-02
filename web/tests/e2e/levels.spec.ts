import { test, expect, type Page } from "@playwright/test";
import { LEVELS } from "../../src/features/levels/level-table";

/** What the page records for the tests, from the worker's own messages. */
interface Probe {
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
}

const probe = (page: Page) =>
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
async function steerLoops(page: Page, done?: () => Promise<boolean>) {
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
 * distance covered, as in `steerLoops`.
 */
async function dieBySpinning(page: Page) {
    const probeNow = () =>
        page.evaluate(() => {
            const w = window as unknown as Probe;
            return { alive: w.__alive, trail: w.__trail, pos: w.__pos };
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
    expect((await probeNow()).alive, "the human never died").toBe(false);
}

test.beforeEach(async ({ page }) => {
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
});

/**
 * A won level holds still behind its card, keeps the win, and Next goes by
 * the globe to the next level's game, built in place: its grid, its bots,
 * no new shaders.
 * Autoplay makes the capture; a 3% target (beyond the starting circle)
 * makes one capture enough.
 */
test("winning a level opens the next one", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1&bots=0&winShare=0.03&autoplay");
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1", { timeout: 15_000 });
    await expect(page.getByTestId("lobby")).toHaveCount(0);

    const won = page.getByTestId("level-result");
    await expect(won).toBeVisible({ timeout: 60_000 });
    await expect(won).toHaveAttribute("data-outcome", "conquered");
    await expect(won).toContainText("LEVEL 1");
    await expect(page.getByTestId("level-fill")).toHaveText("100%", { timeout: 5000 });

    // Paused: no more ticks while the card is up.
    const held = (await probe(page)).frames;
    await page.waitForTimeout(600);
    expect((await probe(page)).frames - held, "frames after the win").toBeLessThanOrEqual(2);

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("paperio.progress") ?? "null"));
    expect(stored).toMatchObject({ v: 2, unlocked: 2, fill: { 1: 1 } });

    // Next opens the globe on level 2. The globe's own canvas compiles its
    // own shaders; the game's must compile none for the switch.
    await page.getByTestId("level-next").click();
    await expect(won).toHaveCount(0);
    await expect(page.locator('[data-testid="globe"] [data-ready="true"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("globe-level")).toContainText("LEVEL 2");
    await page.waitForTimeout(300);
    const programs = (await probe(page)).programs;
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 2", { timeout: 15_000 });

    // Level 2's grid; `bots=0` holds for every level of the session.
    const two = LEVELS[1];
    await expect.poll(async () => (await probe(page)).ready.at(-1)).toEqual({ gridSize: two.gridSize, playerCount: 1 });
    await expect.poll(async () => (await probe(page)).pCount).toBe(1);
    await expect.poll(async () => (await probe(page)).alive).toBe(true);
    const frames = (await probe(page)).frames;
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(frames + 30);
    expect((await probe(page)).programs - programs, "shader programs created by the level switch").toBe(0);
});

/** Dying ends the run on the fill screen; Play again builds the same level
 *  afresh. Level 2: roomier than the tutorial's, for steering into a trail. */
test("dying ends the run and play again retries the level", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/?level=2&bots=0");
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 2", { timeout: 15_000 });
    await expect.poll(async () => (await probe(page)).alive).toBe(true);

    await dieBySpinning(page);

    const over = page.getByTestId("level-result");
    await expect(over).toBeVisible({ timeout: 5000 });
    await expect(over).toHaveAttribute("data-outcome", "run");
    const builds = (await probe(page)).ready.length;
    await page.getByTestId("play-again").click();
    await expect(over).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).ready.length).toBe(builds + 1);
    expect((await probe(page)).ready.at(-1)?.gridSize).toBe(LEVELS[1].gridSize);
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 2");
    await expect.poll(async () => (await probe(page)).alive).toBe(true);
});

/** Menu from the win card returns to the lobby; Play opens the globe on the
 *  next level, the furthest one open. (Autoplay's player is never parked.) */
test("menu after a win returns to the lobby and play continues", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1&bots=0&winShare=0.03&autoplay");
    await expect(page.getByTestId("level-result")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("level-menu").click();
    await expect(page.getByTestId("lobby")).toBeVisible();
    await expect(page.getByTestId("level-hud")).toHaveCount(0);

    await page.getByTestId("lobby-play").click();
    await expect(page.getByTestId("globe-level")).toContainText("LEVEL 2");
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 2", { timeout: 15_000 });
    await expect.poll(async () => (await probe(page)).ready.at(-1)?.gridSize).toBe(LEVELS[1].gridSize);
});

/** Level 1 teaches the controls: each hint gives way once it is done. */
test("level 1 hints at steering, then leaving and claiming land", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/?level=1&bots=0");
    // Every hint shown, in order: each step is a new element.
    await page.evaluate(() => {
        const w = window as unknown as { __steps: string[] };
        w.__steps = [];
        new MutationObserver(() => {
            const step = document.querySelector('[data-testid="tutorial-hint"]')?.getAttribute("data-step");
            if (step && w.__steps.at(-1) !== step) w.__steps.push(step);
        }).observe(document.body, { childList: true, subtree: true, attributes: true });
    });
    const hint = page.getByTestId("tutorial-hint");
    await expect(hint).toHaveAttribute("data-step", "steer", { timeout: 15_000 });

    // The loop's first key ends the steer hint; out of the land, the hint
    // calls the player back; the capture shows the goal, then it goes. (The
    // human waits for that first key, then never stops: start from rest.)
    await steerLoops(page);
    await expect(hint).toHaveAttribute("data-step", "goal");
    const steps = await page.evaluate(() => (window as unknown as { __steps: string[] }).__steps);
    expect(steps[0]).toBe("steer");
    expect(steps).toEqual(expect.arrayContaining(["return", "goal"]));
    expect(steps.indexOf("return")).toBeLessThan(steps.indexOf("goal"));
    await expect(hint).toHaveCount(0, { timeout: 6000 });
});

/** What a run captured stays in the country: the fill screen adds it, and
 *  the next run's bar starts from it. */
test("a run's capture fills the country and the next run starts from it", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/?level=2&bots=0");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    const share = page.getByTestId("level-share");
    await expect(share).toHaveText("0%");
    // Until the HUD shows at least a whole percent banked.
    await steerLoops(page, async () => (await share.textContent()) !== "0%");

    await dieBySpinning(page);

    const result = page.getByTestId("level-result");
    await expect(result).toHaveAttribute("data-outcome", "run", { timeout: 5000 });
    const gain = parseInt((await page.getByTestId("level-gain").textContent())!.slice(1), 10);
    expect(gain).toBeGreaterThan(0);
    await expect(page.getByTestId("level-fill")).toHaveText(`${gain}%`, { timeout: 5000 });

    // The new run's bar starts from what was banked (it can only add to it).
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("paperio.progress") ?? "null"));
    expect(Math.floor((stored?.fill?.[2] ?? 0) * 100 + 1e-6)).toBe(gain);
    await page.getByTestId("play-again").click();
    await expect(result).toHaveCount(0);
    await expect(page.getByTestId("level-hud")).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => parseInt((await share.textContent()) ?? "0", 10), { timeout: 15_000 }).toBeGreaterThanOrEqual(gain);
});

/** The pause button holds the level; Resume carries on, Exit banks the run
 *  and goes back to the start screen. */
test("pause holds the level and exit banks the run", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/?level=1&bots=0");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    await steerLoops(page);

    await page.getByTestId("pause").click();
    await expect(page.getByTestId("pause-menu")).toBeVisible();
    const held = (await probe(page)).frames;
    await page.waitForTimeout(600);
    expect((await probe(page)).frames - held, "frames while paused").toBeLessThanOrEqual(2);

    await page.getByTestId("resume").click();
    await expect(page.getByTestId("pause-menu")).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(held + 20);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pause-menu")).toBeVisible();
    await page.getByTestId("exit").click();
    await expect(page.getByTestId("lobby")).toBeVisible();
    await expect(page.getByTestId("level-hud")).toHaveCount(0);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("paperio.progress") ?? "null"));
    expect(stored?.fill?.[1] ?? 0, "the run's land is banked").toBeGreaterThan(0);
});
