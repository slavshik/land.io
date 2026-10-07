import { test, expect } from "@playwright/test";

/**
 * The game opens on a start screen over the globe's sky, with no game and
 * no globe drawing behind it. Play starts the first level; dying shows its fill
 * screen, whose Menu returns to the start screen.
 */
test("play starts a level and death leads back to the lobby", async ({ page }) => {
    test.setTimeout(90_000);
    // Watch the worker's frames from the test side only.
    await page.addInitScript(() => {
        const Orig = window.Worker;
        (window as any).Worker = class extends Orig {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    if (e.data?.type === "frame") {
                        (window as any).__alive = e.data.alive;
                        (window as any).__frames = ((window as any).__frames ?? 0) + 1;
                    }
                });
            }
        };
    });

    await page.goto("/?bots=3&gridSize=30&ads=none");
    const lobby = page.getByTestId("lobby");
    await expect(lobby).toBeVisible();
    await expect(page.getByTestId("joystick")).toHaveCount(0);
    // Only the sky behind it: no globe, and no game ticking.
    await expect(page.getByTestId("globe-sky")).toBeVisible();
    await expect(page.getByTestId("globe")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).__frames ?? 0), "frames on the start screen").toBe(0);

    // Typing a name must not steer or trigger shortcuts.
    await page.getByTestId("lobby-name").fill("wasd");
    await page.getByTestId("lobby-name").press("Enter");
    // Play opens the globe on level 1; its Play starts it.
    await page.getByTestId("globe-play").click();
    await expect(page.getByTestId("globe")).toHaveCount(0, { timeout: 5000 });
    await expect(lobby).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__alive)).toBe(true);
    await expect(page.getByTestId("joystick")).toHaveCount(1);

    // Spin until the human dies: crossing its own trail, or cut by a bot.
    // Bounded by time, not turns, since a slow runner turns less per press.
    const spin = ["KeyW", "KeyD", "KeyS", "KeyA"];
    let held = "KeyW";
    await page.keyboard.down(held);
    await page.waitForTimeout(900);
    let dead = false;
    const giveUp = Date.now() + 40_000;
    for (let i = 0; Date.now() < giveUp && !dead; i++) {
        await page.keyboard.up(held);
        held = spin[i % 4];
        await page.keyboard.down(held);
        await page.waitForTimeout(110);
        dead = await page.evaluate(() => (window as any).__alive === false);
    }
    await page.keyboard.up(held);
    expect(dead, "human never died").toBe(true);

    // The fill screen, naming the cause, and no automatic respawn. A bot can
    // cut the human before it crosses itself, so either title is right.
    const over = page.getByTestId("level-result");
    await expect(over).toBeVisible({ timeout: 4000 });
    await expect(over).toContainText(/OOPS\.|SPLAT\./);
    await expect(over).toContainText("LEVEL 1");
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).__alive)).toBe(false);

    // Menu returns to the start screen, name remembered.
    await page.getByTestId("menu").click();
    await expect(over).toHaveCount(0);
    await expect(lobby).toBeVisible();
    await expect(page.getByTestId("lobby-name")).toHaveValue("wasd");
});

test("play again from the game over card rejoins at once", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/?bots=0&gridSize=30&ads=none");
    await page.getByTestId("lobby-play").click();
    await page.getByTestId("globe-play").click();
    // Steer once the globe has dived in and the level is up.
    await expect(page.getByTestId("globe")).toHaveCount(0, { timeout: 5000 });
    await expect(page.getByTestId("level-hud")).toBeVisible({ timeout: 15_000 });

    const spin = ["KeyW", "KeyD", "KeyS", "KeyA"];
    let held = "KeyW";
    await page.keyboard.down(held);
    await page.waitForTimeout(900);
    const over = page.getByTestId("level-result");
    const giveUp = Date.now() + 40_000;
    for (let i = 0; Date.now() < giveUp && (await over.count()) === 0; i++) {
        await page.keyboard.up(held);
        held = spin[i % 4];
        await page.keyboard.down(held);
        await page.waitForTimeout(110);
    }
    await page.keyboard.up(held);
    await expect(over).toBeVisible({ timeout: 4000 });

    await page.getByTestId("play-again").click();
    await expect(over).toHaveCount(0);
    await expect(page.getByTestId("lobby")).toHaveCount(0);
    await expect(page.getByTestId("joystick")).toHaveCount(1, { timeout: 3000 });
});
