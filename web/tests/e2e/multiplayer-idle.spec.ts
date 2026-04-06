import { test, expect, type Page } from "@playwright/test";

/**
 * Test: manual player stays idle until they provide input.
 * Client A = bot mode (auto-moving).
 * Client B = manual mode (no input given).
 * Client B's player should NOT move on either client.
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

async function getPlayerPositions(page: Page) {
    return page.evaluate(() => (window as any).__mp?.getPlayerPositions() ?? []);
}

test.describe("Multiplayer Idle Player", () => {
    test.skip(
        () => !process.env.NAKAMA,
        "Skipped: set NAKAMA=1 to run (requires Nakama server)"
    );

    test("manual player stays idle until first input", async ({ browser }) => {
        const errors: string[] = [];

        // Client A: bot mode
        const ctx1 = await browser.newContext();
        const page1 = await ctx1.newPage();
        await page1.goto("/?mp&bot");
        await waitForMp(page1);
        const matchId = await getMatchId(page1);

        // Client B: manual mode (no bot, no input)
        const ctx2 = await browser.newContext();
        const page2 = await ctx2.newPage();
        page2.on("pageerror", (err) => errors.push(err.message));
        await page2.goto(`/?mp&matchId=${matchId}`);
        await waitForMp(page2);

        // Wait for both to see 2 players
        await page1.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );

        // Record Client B's player position on Client A (the remote player)
        await page1.waitForTimeout(500); // let a few frames render
        const myIdOnA = await page1.evaluate(() => (window as any).__mp?.myId ?? 0);
        const positions1Before = await getPlayerPositions(page1);
        const clientBOnA_before = positions1Before.find((p: any) => p.id !== myIdOnA);

        // Wait 2 seconds WITHOUT giving any input to Client B
        await page2.waitForTimeout(2000);

        // Check position again
        const positions1After = await getPlayerPositions(page1);
        const clientBOnA_after = positions1After.find((p: any) => p.id !== myIdOnA);

        console.log(`[TEST] Client B on A before:`, JSON.stringify(clientBOnA_before));
        console.log(`[TEST] Client B on A after:`, JSON.stringify(clientBOnA_after));

        // Client B's player should NOT have moved (x,y unchanged)
        expect(clientBOnA_before).toBeTruthy();
        expect(clientBOnA_after).toBeTruthy();
        expect(clientBOnA_after.x).toBeCloseTo(clientBOnA_before.x, 1);
        expect(clientBOnA_after.y).toBeCloseTo(clientBOnA_before.y, 1);

        expect(errors).toEqual([]);

        await ctx1.close();
        await ctx2.close();
    });
});
