import { test, expect } from "@playwright/test";

/**
 * The top-right standings list the leaders by field share and always end with
 * the human's own row.
 */
test("the leaderboard ends with the human's row", async ({ page }) => {
    await page.goto("/?bots=8");
    const board = page.getByTestId("leaderboard");
    await expect(board).toBeVisible({ timeout: 10_000 });

    const rows = board.locator("li");
    const count = await rows.count();
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(4);
    await expect(rows.last()).toHaveAttribute("data-testid", "leaderboard-you");
    await expect(page.getByTestId("leaderboard-you")).toHaveCount(1);
    await expect(rows.first()).toHaveText(/^1<?\d+\.\d%(Bot \d+|You)$/);
});
