import { test, expect } from "@playwright/test";
import { dieBySpinning, installProbe, probe, steerLoops } from "../helpers/level-probe";
import { LEVELS } from "../../src/features/levels/level-table";

test.beforeEach(({ page }) => installProbe(page));

/**
 * A won level holds still behind its card, keeps the win, and Next goes by
 * the globe to the next level's game, built in place: its grid, its bots,
 * no new shaders.
 * Autoplay makes the capture; a 3% target (beyond the starting circle)
 * makes one capture enough.
 */
test("winning a level opens the next one", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?level=1&bots=0&winShare=0.03&autoplay&ads=none");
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
    await page.goto("/?level=2&bots=0&ads=none");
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
    await page.goto("/?level=2&bots=0&ads=none");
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
