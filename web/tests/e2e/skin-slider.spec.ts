import { test, expect, type Page } from "@playwright/test";

/** The start screen's look picker: browse, buy, wear (ADR 109). */

async function open(page: Page, wallet: string) {
    await page.addInitScript(w => {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("paperio.wallet", w);
    }, wallet);
    await page.goto("/?ads=none");
    await expect(page.getByTestId("skin-preview")).toHaveAttribute("data-frames", "36", { timeout: 10_000 });
}

/** Step right until the slider shows `id`. */
async function browseTo(page: Page, id: string) {
    for (let i = 0; i < 20; i++) {
        if ((await page.getByTestId("skin-slider").getAttribute("data-skin")) === id) return;
        await page.getByTestId("skin-next").click();
    }
    throw new Error(`no look ${id}`);
}

test("an owned look is worn as soon as it is shown", async ({ page }) => {
    await open(page, '{"v":1,"coins":0,"skulls":0}');
    await expect(page.getByTestId("skin-slider")).toHaveAttribute("data-skin", "c-red");
    await page.getByTestId("skin-next").click();
    await expect(page.getByTestId("skin-slider")).toHaveAttribute("data-skin", "c-teal");
    await expect(page.getByTestId("skin-wearing")).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("paperio.profile") ?? "null")?.equipped.colour))
        .toBe("c-teal");
});

test("buying pays from the wallet and wears the look, across a reload", async ({ page }) => {
    await open(page, '{"v":1,"coins":200,"skulls":3}');
    await browseTo(page, "c-mint");
    await page.getByTestId("skin-buy").click();
    await expect(page.getByTestId("skin-wearing")).toBeVisible();
    await expect(page.getByTestId("wallet-coins")).toHaveText("50");

    // Short of skulls: the rare look can't be bought.
    await browseTo(page, "c-ink");
    await expect(page.getByTestId("skin-buy")).toBeDisabled();
    await expect(page.getByTestId("skin-buy")).toContainText("NEED 7");

    await page.reload();
    await expect(page.getByTestId("skin-slider")).toHaveAttribute("data-skin", "c-mint");
    await expect(page.getByTestId("wallet-coins")).toHaveText("50");
});

test("a swipe across the preview steps through looks", async ({ page }) => {
    await open(page, '{"v":1,"coins":0,"skulls":0}');
    const box = (await page.getByTestId("skin-preview").boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.8, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, y, { steps: 4 });
    await page.mouse.up();
    await expect(page.getByTestId("skin-slider")).toHaveAttribute("data-skin", "c-teal");
});

test("without a render worker the page draws the previews itself", async ({ page }) => {
    await page.addInitScript(() => {
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(url: string | URL, options?: WorkerOptions) {
                if (String(url).includes("preview-worker")) throw new Error("no workers here");
                super(url, options);
            }
        };
    });
    await open(page, '{"v":1,"coins":0,"skulls":0}');
    await page.getByTestId("skin-next").click();
    await expect(page.getByTestId("skin-slider")).toHaveAttribute("data-skin", "c-teal");
    await expect(page.getByTestId("skin-preview")).toHaveAttribute("data-frames", "36");
});
