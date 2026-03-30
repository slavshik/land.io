import { Page } from "@playwright/test";

const DIRECTIONS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const;

/** Simple seeded PRNG (mulberry32) — returns 0..1 */
function createRng(seed: number) {
    let s = seed | 0;
    return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export async function runBot(page: Page, durationMs: number, seed: number = 42) {
    const rng = createRng(seed);
    const start = Date.now();

    while (Date.now() - start < durationMs) {
        const dir = DIRECTIONS[Math.floor(rng() * DIRECTIONS.length)];
        await page.keyboard.press(dir);
        await page.waitForTimeout(500 + rng() * 2500);
    }
}
