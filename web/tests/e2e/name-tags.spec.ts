import { test, expect } from "@playwright/test";
import { NAME_POOL } from "../../src/name-pool";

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

    const tags = page.getByTestId("name-tags").locator("div:visible");
    // In the lobby: the four bots, not the parked human.
    await expect(tags).toHaveCount(4, { timeout: 5000 });
    for (const text of await tags.allTextContents()) {
        expect(NAME_POOL).toContain(text);
        expect(text).not.toBe(name);
    }

    await page.getByTestId("lobby-play").click();
    await expect(tags).toHaveCount(5, { timeout: 5000 });
    await expect(tags.filter({ hasText: name })).toHaveCount(1);
});
