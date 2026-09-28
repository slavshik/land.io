import { test, expect } from "@playwright/test";

/**
 * The game opens on a start screen over a match the bots are already
 * playing. Play joins it; dying returns to the start screen.
 */
test("play joins the running game and death returns to the lobby", async ({ page }) => {
    test.setTimeout(60_000);
    // Watch the worker's frames from the test side only.
    await page.addInitScript(() => {
        const Orig = window.Worker;
        (window as any).Worker = class extends Orig {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    if (e.data?.type === "frame") (window as any).__alive = e.data.alive;
                });
            }
        };
    });

    await page.goto("/?bots=3&gridSize=30");
    const lobby = page.getByTestId("lobby");
    await expect(lobby).toBeVisible();
    await expect(page.getByTestId("joystick")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__alive)).toBe(false);

    // Typing a name must not steer or trigger shortcuts.
    await page.getByTestId("lobby-name").fill("wasd");
    await page.getByTestId("lobby-name").press("Enter");
    await expect(lobby).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__alive)).toBe(true);
    await expect(page.getByTestId("joystick")).toHaveCount(1);

    // Spin until the human crosses its own trail.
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

    // Back in the lobby, with the name remembered, and no automatic respawn.
    await expect(lobby).toBeVisible({ timeout: 4000 });
    await expect(page.getByTestId("lobby-name")).toHaveValue("wasd");
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).__alive)).toBe(false);
});
