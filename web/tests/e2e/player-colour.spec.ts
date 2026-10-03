import { test, expect } from "@playwright/test";
import { P, PLAYER_HEADER } from "../../src/core/engine/frame-layout";

/** The human wears the colour its profile equips, and no bot shares it. */
test("the equipped colour is the human's, and only the human's", async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(
        ({ id, color, stride }) => {
            localStorage.setItem("paperio.profile", '{"v":1,"owned":["c-mint"],"equipped":{"colour":"c-mint"}}');
            const seen = ((window as unknown as { __colours: number[][] }).__colours = []);
            const Original = window.Worker;
            window.Worker = class extends Original {
                constructor(...args: ConstructorParameters<typeof Worker>) {
                    super(...args);
                    this.addEventListener("message", (event: MessageEvent) => {
                        const msg = event.data;
                        if (msg.type !== "frame" || !msg.headers) return;
                        const row: number[] = [];
                        for (let i = 0; i < msg.pCount; i++) {
                            row.push(msg.headers[i * stride + id], msg.headers[i * stride + color]);
                        }
                        seen.push(row);
                    });
                }
            };
        },
        { id: P.id, color: P.color, stride: PLAYER_HEADER }
    );
    await page.goto("/?level=6&ads=none");
    await expect
        .poll(() => page.evaluate(() => (window as unknown as { __colours: number[][] }).__colours.length), { timeout: 20_000 })
        .toBeGreaterThan(30);
    const frames = await page.evaluate(() => (window as unknown as { __colours: number[][] }).__colours.slice(-30));
    const MINT = 0x1abc9c;
    for (const row of frames) {
        expect(row.length / 2, "players").toBeGreaterThan(2);
        for (let i = 0; i < row.length; i += 2) {
            if (i === 0) expect(row[1], "human").toBe(MINT);
            else expect(row[i + 1], `bot ${row[i]}`).not.toBe(MINT);
        }
    }
});
