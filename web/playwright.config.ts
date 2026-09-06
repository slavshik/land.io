import { defineConfig } from "@playwright/test";

const isCI = !!process.env.CI;

// macOS uses Metal, Linux CI uses SwiftShader
const glArgs =
    process.platform === "darwin"
        ? ["--use-gl=angle", "--use-angle=metal"]
        : ["--use-gl=angle", "--use-angle=swiftshader"];

export default defineConfig({
    testDir: "./tests",
    timeout: 120_000,
    retries: isCI ? 2 : 0,
    workers: isCI ? 1 : undefined,
    reporter: isCI ? [["html", { open: "never" }], ["github"]] : "list",
    webServer: {
        command: "bun run preview -- --port 4173 --strictPort",
        port: 4173,
        reuseExistingServer: false
    },
    snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
    expect: {
        toHaveScreenshot: {
            maxDiffPixelRatio: 0.02
        }
    },
    use: {
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        baseURL: "http://localhost:4173",
        viewport: { width: 390, height: 844 }, // iPhone 14 Pro
        launchOptions: {
            args: [
                "--enable-precise-memory-info",
                ...glArgs,
                "--enable-gpu-rasterization",
                "--ignore-gpu-blocklist"
            ]
        }
    },
    projects: [
        { name: "chromium", use: { browserName: "chromium" } },
        // { name: "mobile-chrome", use: { ...devices["Pixel 7"] } } // disabled for now
    ]
});
