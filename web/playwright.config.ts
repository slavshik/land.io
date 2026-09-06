import { defineConfig } from "@playwright/test";

const isCI = !!process.env.CI;

// Each run owns its preview server. A busy port must fail instead of testing
// another worktree. Choose a distinct PW_PORT for concurrent runs.
const PORT = Number(process.env.PW_PORT ?? 4173);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("PW_PORT must be an integer between 1 and 65535");
}
const baseURL = `http://127.0.0.1:${PORT}`;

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
        command: `npx --no-install vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
        url: baseURL,
        reuseExistingServer: false
    },
    snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
    expect: {
        toHaveScreenshot: {
            maxDiffPixelRatio: 0.02
        }
    },
    use: {
        baseURL,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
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
        // The performance specs are diagnostic harnesses that drive long game
        // sessions; they are meant to be read, not to gate a merge. Leaving
        // them in the default project is what pushed CI past its
        // `timeout-minutes: 15` — with `workers: 1` and `retries: 2` one slow
        // spec costs three runs. CI invokes `--project=chromium`, so scoping
        // them out here is enough; run them with `bun run test:perf`.
        {
            name: "chromium",
            testIgnore: ["**/performance/**"],
            use: { browserName: "chromium" }
        },
        { name: "perf", testMatch: ["**/performance/**"], use: { browserName: "chromium" } },
        // { name: "mobile-chrome", use: { ...devices["Pixel 7"] } } // disabled for now
    ]
});
