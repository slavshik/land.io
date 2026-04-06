import { test, expect, type Page } from "@playwright/test";

/**
 * Multiplayer input sync E2E test.
 *
 * Two bot-mode clients join the same match and verify that inputs
 * flow correctly between them via the Nakama server.
 */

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

async function getMpState(page: Page) {
    return page.evaluate(() => {
        const mp = (window as any).__mp;
        return {
            myId: mp?.myId ?? 0,
            networkId: mp?.networkId ?? 0,
            playerCount: mp?.playerCount() ?? 0,
            connected: mp?.connected ?? false,
        };
    });
}

function collectLogs(page: Page, prefix: string): string[] {
    const logs: string[] = [];
    page.on("console", (msg) => {
        const text = msg.text();
        if (text.includes(prefix)) logs.push(text);
    });
    return logs;
}

test.describe("Multiplayer Input Sync", () => {
    test.skip(
        () => !process.env.NAKAMA,
        "Skipped: set NAKAMA=1 to run (requires Nakama server)"
    );

    test("two bot clients exchange inputs via server", async ({ browser }) => {
        const errors1: string[] = [];
        const errors2: string[] = [];

        // --- Player 1: create match in bot mode ---
        const ctx1 = await browser.newContext();
        const page1 = await ctx1.newPage();
        const logs1 = collectLogs(page1, "[MP]");
        page1.on("pageerror", (err) => errors1.push(err.message));

        await page1.goto("/?mp&bot");
        await waitForMp(page1);

        const matchId = await getMatchId(page1);
        expect(matchId).toBeTruthy();

        // --- Player 2: join same match in bot mode ---
        const ctx2 = await browser.newContext();
        const page2 = await ctx2.newPage();
        const logs2 = collectLogs(page2, "[MP]");
        page2.on("pageerror", (err) => errors2.push(err.message));

        await page2.goto(`/?mp&bot&matchId=${matchId}`);
        await waitForMp(page2);

        // Network IDs should differ
        const state1 = await getMpState(page1);
        const state2 = await getMpState(page2);
        expect(state1.networkId).toBeGreaterThan(0);
        expect(state2.networkId).toBeGreaterThan(0);
        expect(state1.networkId).not.toEqual(state2.networkId);

        // Both should see 2 players
        await page1.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );
        await page2.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );

        // Let bots run so inputs flow through the server
        await page1.waitForTimeout(3000);

        // Both should have sent input batches to the server
        const sends1 = logs1.filter((l) => l.includes("sendMatchData") && l.includes("OP_INPUT_BATCH"));
        const sends2 = logs2.filter((l) => l.includes("sendMatchData") && l.includes("OP_INPUT_BATCH"));
        expect(sends1.length).toBeGreaterThan(0);
        expect(sends2.length).toBeGreaterThan(0);

        // Each client should follow its own player (different engine IDs)
        // Wait for snapshot restore to complete (updates botPlayerId on late-joiner)
        await page2.waitForTimeout(1000);
        const myId1 = await page1.evaluate(() => (window as any).__mp?.myId ?? 0);
        const myId2 = await page2.evaluate(() => (window as any).__mp?.myId ?? 0);
        expect(myId1).toBeGreaterThan(0);
        expect(myId2).toBeGreaterThan(0);
        expect(myId1).not.toEqual(myId2);

        // No page errors
        expect(errors1).toEqual([]);
        expect(errors2).toEqual([]);

        await ctx1.close();
        await ctx2.close();
    });
});
