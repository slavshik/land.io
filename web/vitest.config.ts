import { defineConfig, mergeConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";

import gameConfig from "./vite.config.ts";

export default defineConfig(env => ({
    test: {
        projects: [
            mergeConfig(gameConfig(env), {
                plugins: [storybookTest({ configDir: import.meta.dirname + "/.storybook" })],
                test: {
                    name: "storybook",
                    testTimeout: 20000,
                    maxWorkers: 1,
                    browser: {
                        enabled: true,
                        headless: true,
                        viewport: { width: 390, height: 844 },
                        provider: playwright({
                            launchOptions: {
                                args:
                                    process.platform === "darwin"
                                        ? ["--use-gl=angle", "--use-angle=metal"]
                                        : [
                                              "--use-gl=angle",
                                              "--use-angle=swiftshader",
                                              "--ignore-gpu-blocklist"
                                          ]
                            }
                        }),
                        instances: [{ browser: "chromium" }]
                    }
                }
            })
        ]
    }
}));
