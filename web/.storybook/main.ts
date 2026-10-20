import type { StorybookConfig } from "@storybook/preact-vite";

const config: StorybookConfig = {
    stories: ["../stories/**/*.stories.tsx"],
    framework: "@storybook/preact-vite",
    addons: ["@storybook/addon-docs", "@storybook/addon-a11y", "@storybook/addon-vitest"],
    staticDirs: ["../public"],
    core: { disableTelemetry: true },
    async viteFinal(config) {
        // Keep the game's Lightning CSS, JSX and worker configuration.
        // Never contact an ad provider from the component workshop.
        config.define = { ...config.define, __DEBUG__: "true", __ADS__: JSON.stringify("none"), __FIREBASE__: "null", __GAME_SERVERS__: "[]" };
        config.oxc = { ...config.oxc, jsx: { runtime: "automatic", importSource: "preact" } };
        config.optimizeDeps = {
            ...config.optimizeDeps,
            include: [...(config.optimizeDeps?.include ?? []), "preact/test-utils"]
        };
        return config;
    }
};
export default config;
