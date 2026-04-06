import { test, expect, type Page } from "@playwright/test";

/**
 * Test: bot player position matches between authority and observer.
 * Client A = bot mode (the bot runs here).
 * Client B = manual mode (observes, stays idle).
 * After a few seconds, the bot's position on both clients should be close.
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

test.describe("Multiplayer Bot Sync", () => {
    test.skip(
        () => !process.env.NAKAMA,
        "Skipped: set NAKAMA=1 to run (requires Nakama server)"
    );

    test("bot position matches between authority and observer", async ({ browser }) => {
        // Client A: bot mode
        const ctx1 = await browser.newContext();
        const page1 = await ctx1.newPage();
        await page1.goto("/?mp&bot");
        await waitForMp(page1);
        const matchId = await getMatchId(page1);

        // Client B: manual mode, stays idle
        const ctx2 = await browser.newContext();
        const page2 = await ctx2.newPage();
        await page2.goto(`/?mp&matchId=${matchId}`);
        await waitForMp(page2);

        // Wait for both to see 2 players
        await page1.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );
        await page2.waitForFunction(
            () => (window as any).__mp?.playerCount() >= 2,
            { timeout: 10_000 }
        );

        // Let the bot run for a few seconds
        await page1.waitForTimeout(4000);

        // Check camera targets
        const myIdOnA = await page1.evaluate(() => (window as any).__mp?.myId ?? 0);
        const myIdOnB = await page2.evaluate(() => (window as any).__mp?.myId ?? 0);
        console.log(`[TEST] Camera targets: A follows engine ${myIdOnA}, B follows engine ${myIdOnB}`);
        // They should follow different players
        expect(myIdOnA).not.toEqual(myIdOnB);

        // Sample positions multiple times for stability
        const samples: { a: { x: number; y: number }; b: { x: number; y: number } }[] = [];
        for (let i = 0; i < 5; i++) {
            await page1.waitForTimeout(200);
            const posA = await getPlayerPositions(page1);
            const posB = await getPlayerPositions(page2);
            const botOnA = posA.find((p: any) => p.id === myIdOnA);
            const botOnB = posB.find((p: any) => p.id === myIdOnA);
            if (botOnA && botOnB) {
                samples.push({
                    a: { x: botOnA.x, y: botOnA.y },
                    b: { x: botOnB.x, y: botOnB.y },
                });
            }
        }

        console.log(`[TEST] Collected ${samples.length} position samples`);
        for (const s of samples) {
            const dx = Math.abs(s.a.x - s.b.x);
            const dy = Math.abs(s.a.y - s.b.y);
            console.log(`[TEST] Bot pos A=(${s.a.x.toFixed(1)},${s.a.y.toFixed(1)}) B=(${s.b.x.toFixed(1)},${s.b.y.toFixed(1)}) delta=(${dx.toFixed(1)},${dy.toFixed(1)})`);
        }

        // The last sample should be reasonably close (within ~5 units)
        // Some drift is expected due to prediction vs confirmed tick lag
        const last = samples[samples.length - 1];
        expect(last).toBeTruthy();
        const dist = Math.sqrt((last.a.x - last.b.x) ** 2 + (last.a.y - last.b.y) ** 2);
        console.log(`[TEST] Final distance: ${dist.toFixed(2)}`);
        expect(dist).toBeLessThan(10);

        await ctx1.close();
        await ctx2.close();
    });
});
