import { test, expect, type Page } from "@playwright/test";
import { LEVELS } from "../../src/features/levels/level-table";

/** What the page records for the tests, from the worker's own messages. */
interface Probe {
    __ready: { gridSize: number; playerCount: number }[];
    __frames: number;
    __pCount: number;
    __alive: boolean;
    __programs: number;
}

const probe = (page: Page) =>
    page.evaluate(() => {
        const w = window as unknown as Probe;
        return { ready: w.__ready, frames: w.__frames, pCount: w.__pCount, alive: w.__alive, programs: w.__programs };
    });

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        const w = window as unknown as Probe;
        w.__ready = [];
        w.__frames = 0;
        w.__pCount = 0;
        w.__alive = false;
        w.__programs = 0;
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
    await page.goto("/?level=1&winShare=0.03&autoplay");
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

    const two = LEVELS[1];
    await expect.poll(async () => (await probe(page)).ready.at(-1)).toEqual({
        gridSize: two.gridSize,
        playerCount: two.bots + 1
    });
    await expect.poll(async () => (await probe(page)).pCount).toBe(two.bots + 1);
    await expect.poll(async () => (await probe(page)).alive).toBe(true);
    const frames = (await probe(page)).frames;
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(frames + 30);
    expect((await probe(page)).programs - programs, "shader programs created by the level switch").toBe(0);
});

/** Dying ends the run on the fill screen; Play again builds the same level
 *  afresh. */
test("dying ends the run and play again retries the level", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1");
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1", { timeout: 15_000 });
    await expect.poll(async () => (await probe(page)).alive).toBe(true);

    // Spin until the human dies: its own trail, or a bot's cut.
    const spin = ["KeyW", "KeyD", "KeyS", "KeyA"];
    let held = "KeyW";
    await page.keyboard.down(held);
    await page.waitForTimeout(900);
    const giveUp = Date.now() + 40_000;
    for (let i = 0; Date.now() < giveUp && (await probe(page)).alive; i++) {
        await page.keyboard.up(held);
        held = spin[i % 4];
        await page.keyboard.down(held);
        await page.waitForTimeout(110);
    }
    await page.keyboard.up(held);

    const over = page.getByTestId("level-result");
    await expect(over).toBeVisible({ timeout: 5000 });
    await expect(over).toHaveAttribute("data-outcome", "run");
    const builds = (await probe(page)).ready.length;
    await page.getByTestId("play-again").click();
    await expect(over).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).ready.length).toBe(builds + 1);
    expect((await probe(page)).ready.at(-1)?.gridSize).toBe(LEVELS[0].gridSize);
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1");
    await expect.poll(async () => (await probe(page)).alive).toBe(true);
});

/** Menu from the win card returns to the lobby; Play opens the globe on the
 *  next level, the furthest one open. (Autoplay's player is never parked.) */
test("menu after a win returns to the lobby and play continues", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1&winShare=0.03&autoplay");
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
    test.setTimeout(60_000);
    await page.goto("/?level=1");
    const hint = page.getByTestId("tutorial-hint");
    await expect(hint).toHaveAttribute("data-step", "steer", { timeout: 15_000 });

    // Out of the spawn circle, round, and back in, watching the hint go by.
    const steps = new Set<string>();
    for (const [key, ms] of [["KeyD", 1100], ["KeyW", 700], ["KeyA", 1100], ["KeyS", 2500]] as const) {
        await page.keyboard.down(key);
        for (let t = 0; t < ms && !steps.has("goal"); t += 100) {
            await page.waitForTimeout(100);
            const step = await hint.getAttribute("data-step").catch(() => null);
            if (step) steps.add(step);
        }
        await page.keyboard.up(key);
        if (steps.has("goal")) break;
    }
    expect([...steps]).toEqual(expect.arrayContaining(["return", "goal"]));
    expect(steps.has("steer"), "the steer hint went at the first key press").toBe(false);
    await expect(hint).toHaveCount(0, { timeout: 6000 });
});

/** What a run captured stays in the country: the fill screen adds it, and
 *  the next run's bar starts from it. */
test("a run's capture fills the country and the next run starts from it", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    const share = page.getByTestId("level-share");
    await expect(share).toHaveText("0%");

    // One loop out and back to capture something.
    for (const [key, ms] of [["KeyD", 1100], ["KeyW", 700], ["KeyA", 1100], ["KeyS", 2500]] as const) {
        await page.keyboard.down(key);
        await page.waitForTimeout(ms);
        await page.keyboard.up(key);
        if ((await share.textContent()) !== "0%") break;
    }
    await expect(share).not.toHaveText("0%", { timeout: 5000 });

    // Then spin until dead.
    const spin = ["KeyW", "KeyD", "KeyS", "KeyA"];
    let held = "KeyW";
    const giveUp = Date.now() + 40_000;
    for (let i = 0; Date.now() < giveUp && (await probe(page)).alive; i++) {
        await page.keyboard.up(held);
        held = spin[i % 4];
        await page.keyboard.down(held);
        await page.waitForTimeout(110);
    }
    await page.keyboard.up(held);

    const result = page.getByTestId("level-result");
    await expect(result).toHaveAttribute("data-outcome", "run", { timeout: 5000 });
    const gain = parseInt((await page.getByTestId("level-gain").textContent())!.slice(1), 10);
    expect(gain).toBeGreaterThan(0);
    await expect(page.getByTestId("level-fill")).toHaveText(`${gain}%`, { timeout: 5000 });

    await page.getByTestId("play-again").click();
    await expect(result).toHaveCount(0);
    await expect(share).toHaveText(`${gain}%`, { timeout: 15_000 });
});

/** The pause button holds the level; Resume carries on, Exit banks the run
 *  and goes back to the start screen. */
test("pause holds the level and exit banks the run", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    const share = page.getByTestId("level-share");
    for (const [key, ms] of [["KeyD", 1100], ["KeyW", 700], ["KeyA", 1100], ["KeyS", 2500]] as const) {
        await page.keyboard.down(key);
        await page.waitForTimeout(ms);
        await page.keyboard.up(key);
        if ((await share.textContent()) !== "0%") break;
    }
    await expect(share).not.toHaveText("0%", { timeout: 5000 });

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
