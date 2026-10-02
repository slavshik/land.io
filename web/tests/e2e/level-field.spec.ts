import { test, expect } from "@playwright/test";

const svg = (outline: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 200 100">${outline}</svg>`;

test("a level SVG supplies the scaled field outline without changing the grid", async ({ page }) => {
    // An offset viewBox and transformed polygon exercise the asset pipeline,
    // independently of the default circle. Game +y is SVG up.
    await page.route("**/levels/circle.svg", route => route.fulfill({
        contentType: "image/svg+xml",
        body: svg('<g transform="translate(10 20)"><path d="M 0 100 L 100 0 L 200 100 Z" /></g>')
    }));
    await page.addInitScript(() => {
        const Original = window.Worker;
        window.Worker = class extends Original {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", event => {
                    if (event.data.type === "ready") {
                        document.documentElement.dataset.fieldReady = JSON.stringify(event.data);
                    }
                });
            }
        };
    });
    await page.goto("/?play&bots=0&gridSize=40&cellSize=2");
    await expect.poll(() => page.locator("html").getAttribute("data-field-ready")).not.toBeNull();
    const ready = JSON.parse((await page.locator("html").getAttribute("data-field-ready"))!);
    expect(ready.gridSize).toBe(40);
    expect(ready.cellSize).toBe(2);
    const points = [];
    for (let i = 0; i < ready.field.length; i += 2) points.push(ready.field.slice(i, i + 2));
    expect(points).toHaveLength(3);
    expect(points).toEqual(expect.arrayContaining([[-40, -20], [0, 20], [40, -20]]));
    await expect(page.getByTestId("minimap")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
});

for (const [label, outline] of [
    ["open path", '<path d="M 10 20 L 210 20 L 110 120" />'],
    ["multiple outlines", '<circle cx="60" cy="70" r="30"/><circle cx="160" cy="70" r="30"/>'],
    ["self-crossing outline", '<path d="M 10 20 L 210 120 L 210 20 L 10 120 Z" />']
]) {
    test(`rejects an unsupported SVG ${label} without starting a different arena`, async ({ page }) => {
        await page.route("**/levels/circle.svg", route => route.fulfill({
            contentType: "image/svg+xml", body: svg(outline)
        }));
        await page.goto("/?play&bots=0");
        await expect(page.getByRole("alert")).toContainText("This level could not be loaded");
        await expect(page.getByTestId("minimap")).toHaveCount(0);
    });
}

/** Countries are concave, so a concave outline is a field like any other. */
test("a concave SVG outline is accepted", async ({ page }) => {
    await page.route("**/levels/circle.svg", route => route.fulfill({
        contentType: "image/svg+xml",
        body: svg('<path d="M 10 20 L 210 20 L 210 120 L 110 70 L 10 120 Z" />')
    }));
    await page.goto("/?play&bots=0");
    await expect(page.getByTestId("minimap")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
});
