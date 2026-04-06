import { test, expect, type Page } from "@playwright/test";

/**
 * Multiplayer E2E tests.
 *
 * Prerequisites:
 *   - Nakama server running: cd server && docker-compose up -d
 *   - Vite dev/preview server running (handled by playwright.config webServer)
 */

// Helpers

async function waitForMp(page: Page, timeout = 15_000) {
    await page.waitForFunction(
        () => {
            const mp = (window as any).__mp;
            return mp && mp.connected === true && mp.myId > 0;
        },
        { timeout }
    );
}

async function getMatchId(page: Page): Promise<string> {
    return page.evaluate(() => (window as any).__mp?.matchId ?? "");
}

async function getPlayerCount(page: Page): Promise<number> {
    return page.evaluate(() => (window as any).__mp?.playerCount() ?? 0);
}

async function getMyId(page: Page): Promise<number> {
    return page.evaluate(() => (window as any).__mp?.myId ?? 0);
}

// Tests

test.describe("Multiplayer", () => {
    test.skip(
        () => !process.env.NAKAMA,
        "Skipped: set NAKAMA=1 to run multiplayer tests (requires running Nakama server)"
    );

    test("single player connects and renders", async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (err) => errors.push(err.message));

        await page.goto("/?mp");
        await waitForMp(page);

        // Should have a canvas
        const canvas = page.locator("canvas#game");
        await expect(canvas).toBeVisible();

        // Should be connected with a player ID
        const myId = await getMyId(page);
        expect(myId).toBeGreaterThan(0);

        // Player count should be at least 1
        const pCount = await getPlayerCount(page);
        expect(pCount).toBeGreaterThanOrEqual(1);

        // No page errors
        expect(errors).toEqual([]);
    });

    test("two players see each other", async ({ browser }) => {
        // Player 1 creates a match
        const ctx1 = await browser.newContext();
        const page1 = await ctx1.newPage();
        await page1.goto("/?mp");
        await waitForMp(page1);

        const matchId = await getMatchId(page1);
        expect(matchId).toBeTruthy();

        // Player 2 joins the same match
        const ctx2 = await browser.newContext();
        const page2 = await ctx2.newPage();
        await page2.goto(`/?mp&matchId=${matchId}`);
        await waitForMp(page2);

        // Wait for both pages to see 2 players (frames need to arrive from worker)
        await page1.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );
        await page2.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );

        // They should have different network IDs
        const nid1 = await page1.evaluate(() => (window as any).__mp?.networkId ?? 0);
        const nid2 = await page2.evaluate(() => (window as any).__mp?.networkId ?? 0);
        expect(nid1).toBeGreaterThan(0);
        expect(nid2).toBeGreaterThan(0);
        expect(nid1).not.toEqual(nid2);

        await ctx1.close();
        await ctx2.close();
    });

    test("player disconnect is handled", async ({ browser }) => {
        // Player 1 creates a match
        const ctx1 = await browser.newContext();
        const page1 = await ctx1.newPage();
        await page1.goto("/?mp&bot");
        await waitForMp(page1);

        const matchId = await getMatchId(page1);

        // Player 2 joins
        const ctx2 = await browser.newContext();
        const page2 = await ctx2.newPage();
        await page2.goto(`/?mp&matchId=${matchId}`);
        await waitForMp(page2);
        // Wait for both players visible
        await page1.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );

        // Collect errors on page1
        const errors: string[] = [];
        page1.on("pageerror", (err) => errors.push(err.message));

        // Player 2 disconnects
        await ctx2.close();

        // Player count should drop back to 1
        await page1.waitForFunction(
            () => (window as any).__mp?.playerCount() === 1,
            { timeout: 10_000 }
        );

        // Player 1 should still be running with no page errors
        expect(errors).toEqual([]);

        const canvas = page1.locator("canvas#game");
        await expect(canvas).toBeVisible();

        await ctx1.close();
    });
});
