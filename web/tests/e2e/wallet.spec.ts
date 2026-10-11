import { test, expect } from "@playwright/test";
import { dieBySpinning, installProbe, probe } from "../helpers/level-probe";
import { P } from "../../src/core/engine/frame-layout";

/** Coins and skulls a run picks up are kept in the wallet, shown on the
 *  start screen. */

test.beforeEach(({ page }) => installProbe(page));

test("the start screen shows the stored wallet", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("paperio.wallet", '{"v":1,"coins":120,"skulls":3}'));
    await page.goto("/?ads=none");
    await expect(page.getByTestId("wallet-coins")).toHaveText("120");
    await expect(page.getByTestId("wallet-skulls")).toHaveText("3");
});

test("a run's pickups are banked once when it ends", async ({ page }) => {
    test.setTimeout(120_000);
    // The human's life tally reads 7 coins and 2 skulls in every frame.
    await page.addInitScript(
        ({ coins, skulls }) => {
            localStorage.setItem("paperio.wallet", '{"v":1,"coins":100,"skulls":1}');
            const Original = window.Worker;
            window.Worker = class extends Original {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    this.addEventListener("message", (event: MessageEvent) => {
                        const msg = event.data;
                        if (msg.type !== "frame" || !msg.headers || msg.pCount < 1) return;
                        msg.headers[coins] = 7;
                        msg.headers[skulls] = 2;
                    });
                }
            };
        },
        { coins: P.coins, skulls: P.skulls }
    );
    await page.goto("/?level=2&bots=0&ads=none");
    await expect.poll(async () => (await probe(page)).alive, { timeout: 15_000 }).toBe(true);
    await expect(page.getByTestId("coins")).toHaveText("7", { timeout: 5000 });
    expect(await dieBySpinning(page)).toBe("dead");
    await expect(page.getByTestId("level-result")).toBeVisible({ timeout: 5000 });

    // The collecting step: the run's haul flies into the wallet panel.
    await expect(page.getByTestId("haul-coins")).toHaveText("7");
    await expect(page.getByTestId("haul-skulls")).toHaveText("2");
    await expect(page.getByTestId("haul-wallet-coins")).toHaveText("100");
    await expect(page.getByTestId("haul-wallet-coins")).toHaveText("107", { timeout: 10_000 });
    await expect(page.getByTestId("haul-wallet-skulls")).toHaveText("3");
    await expect(page.getByTestId("haul-coins")).toHaveText("0");

    // Back on the start screen, banked once, though the screen sat a while.
    await page.getByTestId("menu").click();
    await expect(page.getByTestId("wallet-coins")).toHaveText("107", { timeout: 10_000 });
    await expect(page.getByTestId("wallet-skulls")).toHaveText("3");
    const stored = await page.evaluate(() => localStorage.getItem("paperio.wallet"));
    expect(JSON.parse(stored!)).toEqual({ v: 1, coins: 107, skulls: 3 });
});
