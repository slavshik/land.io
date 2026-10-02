import { test, expect } from "@playwright/test";
import { LEVELS } from "../../src/features/levels/level-table";

/**
 * The standings panel lists the top five by field share, named, and adds the
 * human's own row once it is playing. Play starts level 1, a game of its own.
 */
test("the leaderboard shows the top five and the human's row", async ({ page }) => {
    await page.goto("/?bots=8");
    const board = page.getByTestId("leaderboard");
    await expect(board).toBeVisible({ timeout: 10_000 });
    await expect(board).toContainText("LEADERBOARD");
    // In the lobby the human is not on the field, so not on the board.
    await expect(page.getByTestId("leaderboard-you")).toHaveCount(0);
    await expect(board.locator("li")).toHaveCount(5);
    await expect(board).toContainText("8 PLAYERS");
    // Bots carry names from the pool, not numbers.
    await expect(board).not.toContainText("Bot ");

    await page.getByTestId("lobby-name").fill("Tester");
    await page.getByTestId("lobby-play").click();
    await page.getByTestId("globe-play").click();

    const you = page.getByTestId("leaderboard-you");
    await expect(you).toHaveCount(1, { timeout: 5000 });
    await expect(you).toContainText("Tester");
    await expect(board).toContainText(`${LEVELS[0].bots + 1} PLAYERS`);
    const rows = board.locator("li");
    expect(await rows.count()).toBeLessThanOrEqual(6);
    await expect(rows.first()).toHaveText(/^1\D.*\d+\.\d%$/);
});
