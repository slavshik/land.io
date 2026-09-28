import { test, expect } from "@playwright/test";

/**
 * The top-right standings list the leaders by field share, named, and end
 * with the human's own row once it is playing.
 */
test("the leaderboard ends with the human's named row", async ({ page }) => {
    await page.goto("/?bots=8");
    const board = page.getByTestId("leaderboard");
    await expect(board).toBeVisible({ timeout: 10_000 });
    // In the lobby the human is not on the field, so not on the board.
    await expect(page.getByTestId("leaderboard-you")).toHaveCount(0);
    await expect(board.locator("li")).toHaveCount(3);
    // Bots carry names from the list, not numbers.
    await expect(board).not.toContainText("Bot ");

    await page.getByTestId("lobby-name").fill("Tester");
    await page.getByTestId("lobby-play").click();

    const you = page.getByTestId("leaderboard-you");
    await expect(you).toHaveCount(1, { timeout: 5000 });
    await expect(you).toContainText("Tester");
    const rows = board.locator("li");
    expect(await rows.count()).toBeLessThanOrEqual(4);
    await expect(rows.last()).toHaveAttribute("data-testid", "leaderboard-you");
    await expect(rows.first()).toHaveText(/^1<?\d+\.\d%\S.*$/);
});
