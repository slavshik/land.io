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
 * A won level holds still behind its card, keeps the win, and Next builds
 * the next level's game in place: its grid, its bots, no new shaders.
 * Autoplay makes the capture; a target just above the starting circle's
 * share (about 9% on level 1) makes one capture enough.
 */
test("winning a level opens the next one", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1&winShare=0.12&autoplay");
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1", { timeout: 15_000 });
    await expect(page.getByTestId("lobby")).toHaveCount(0);

    const won = page.getByTestId("level-won");
    await expect(won).toBeVisible({ timeout: 60_000 });
    await expect(won).toContainText("LEVEL 1");

    // Paused: no more ticks while the card is up.
    const held = (await probe(page)).frames;
    await page.waitForTimeout(600);
    expect((await probe(page)).frames - held, "frames after the win").toBeLessThanOrEqual(2);

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("paperio.progress") ?? "null"));
    expect(stored?.unlocked).toBe(2);

    const programs = (await probe(page)).programs;
    await page.getByTestId("level-next").click();
    await expect(won).toHaveCount(0);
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

/** Dying fails the level; Play again builds the same level afresh. */
test("dying fails the level and play again retries it", async ({ page }) => {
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

    const over = page.getByTestId("game-over");
    await expect(over).toBeVisible({ timeout: 5000 });
    const builds = (await probe(page)).ready.length;
    await page.getByTestId("play-again").click();
    await expect(over).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).ready.length).toBe(builds + 1);
    expect((await probe(page)).ready.at(-1)?.gridSize).toBe(LEVELS[0].gridSize);
    await expect(page.getByTestId("level-hud")).toContainText("LEVEL 1");
    await expect.poll(async () => (await probe(page)).alive).toBe(true);
});

/** Menu from the win card returns to the lobby; Play goes on to the next
 *  level, the furthest one open. (Autoplay's player is never parked.) */
test("menu after a win returns to the lobby and play continues", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1&winShare=0.12&autoplay");
    await expect(page.getByTestId("level-won")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("level-menu").click();
    await expect(page.getByTestId("lobby")).toBeVisible();
    await expect(page.getByTestId("level-hud")).toHaveCount(0);

    await page.getByTestId("lobby-play").click();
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
