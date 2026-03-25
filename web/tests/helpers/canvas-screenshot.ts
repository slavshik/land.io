import { Page, expect } from "@playwright/test";

/**
 * Capture WebGL canvas via toDataURL and compare using Playwright's
 * built-in snapshot matching. Requires ?preserveBuffer in the page URL.
 */
export async function expectCanvasScreenshot(
    page: Page,
    name: string,
    opts: { maxDiffPixelRatio?: number } = {}
) {
    const base64 = await page.evaluate(() => {
        const c = document.getElementById("game") as HTMLCanvasElement;
        return c.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
    });

    expect(Buffer.from(base64, "base64")).toMatchSnapshot(name, {
        maxDiffPixelRatio: opts.maxDiffPixelRatio ?? 0.02
    });
}
