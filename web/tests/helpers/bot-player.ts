import { Page } from "@playwright/test";

const DIRECTIONS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const;

export async function runBot(page: Page, durationMs: number) {
    const start = Date.now();

    while (Date.now() - start < durationMs) {
        const dir = DIRECTIONS[Math.floor(Math.random() * DIRECTIONS.length)];
        await page.keyboard.press(dir);
        // Random direction change interval (0.5–3 sec)
        await page.waitForTimeout(500 + Math.random() * 2500);
    }
}
