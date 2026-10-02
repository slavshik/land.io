import { test, expect } from "@playwright/test";
import { NAME_POOL } from "../../src/core/identity/name-pool";
import { LEVELS } from "../../src/features/levels/level-table";

/**
 * A first visit finds a name from the pool already in the lobby's field, and
 * every living player carries a name bubble; the human's appears on Play.
 */
test("names come from the pool and ride above the players", async ({ page }) => {
    await page.goto("/?bots=4");
    const field = page.getByTestId("lobby-name");
    await expect(field).toBeVisible();
    const name = await field.inputValue();
    expect(NAME_POOL).toContain(name);

    const tags = page.locator('[data-testid="name-tag"]:visible');
    // No game behind the start screen, so no one to name.
    await expect(tags).toHaveCount(0);

    await page.getByTestId("lobby-play").click();
    await page.getByTestId("globe-play").click();
    // Level 1's bots and the human. A bot behind the camera keeps its pooled
    // tag, but only projected tags are visible.
    await expect(page.getByTestId("name-tag")).toHaveCount(LEVELS[0].bots + 1, { timeout: 5000 });
    await expect(tags.filter({ hasText: name })).toHaveCount(1, { timeout: 5000 });
    for (const text of await tags.allTextContents()) {
        expect(text === name || NAME_POOL.includes(text)).toBe(true);
    }
});
