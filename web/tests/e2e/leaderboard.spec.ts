import { test, expect } from "@playwright/test";

/**
 * The standings panel lists the top five by field share, named, and adds the
 * human's own row once it is playing.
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

    const you = page.getByTestId("leaderboard-you");
    await expect(you).toHaveCount(1, { timeout: 5000 });
    await expect(you).toContainText("Tester");
    await expect(board).toContainText("9 PLAYERS");
    const rows = board.locator("li");
    expect(await rows.count()).toBeLessThanOrEqual(6);
    await expect(rows.first()).toHaveText(/^1\D.*\d+\.\d%$/);
});
