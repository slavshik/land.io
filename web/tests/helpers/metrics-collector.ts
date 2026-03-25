import { Page } from "@playwright/test";

export async function injectFpsCounter(page: Page) {
    await page.evaluate(() => {
        let frames = 0;
        let lastTime = performance.now();
        const fpsLog: { t: number; fps: number }[] = [];

        (window as any).__fpsLog = fpsLog;

        function tick() {
            frames++;
            const now = performance.now();
            if (now - lastTime >= 1000) {
                fpsLog.push({ t: Date.now(), fps: frames });
                frames = 0;
                lastTime = now;
            }
            requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
    });
}

export async function getFpsLog(page: Page): Promise<{ t: number; fps: number }[]> {
    return page.evaluate(() => (window as any).__fpsLog ?? []);
}

export async function startBatteryLogging(page: Page, intervalMs = 30_000) {
    await page.evaluate((interval: number) => {
        const log: { t: number; level: number; charging: boolean }[] = [];
        (window as any).__batteryLog = log;

        (navigator as any).getBattery?.().then((battery: any) => {
            const record = () =>
                log.push({
                    t: Date.now(),
                    level: battery.level,
                    charging: battery.charging
                });
            record();
            setInterval(record, interval);
        });
    }, intervalMs);
}

export async function getBatteryLog(
    page: Page
): Promise<{ t: number; level: number; charging: boolean }[]> {
    return page.evaluate(() => (window as any).__batteryLog ?? []);
}

export async function getMemoryUsage(page: Page) {
    return page.evaluate(() => {
        const mem = (performance as any).memory;
        return mem
            ? {
                  usedJSHeapSize: mem.usedJSHeapSize as number,
                  totalJSHeapSize: mem.totalJSHeapSize as number,
                  jsHeapSizeLimit: mem.jsHeapSizeLimit as number
              }
            : null;
    });
}
