import { h, render } from "preact";
import { act } from "preact/test-utils";
import type { Preview } from "@storybook/preact-vite";
import { sb } from "storybook/test";
import { resetFixtures } from "../stories/fixtures";
import { Workshop } from "../stories/workshop";
import "@fontsource/anton/400.css";
import "@fontsource/space-grotesk/700.css";
import "../src/app/ui/pop.css";
import "./preview.css";

sb.mock(import("../src/features/bug-report/bug-report.ts"));
// Screen-space fixtures for overlays normally positioned by the game camera.
sb.mock(import("../src/core/scene/world-to-screen.ts"));

const preview: Preview = {
    // Storybook 10.6's Preact renderer neither flushes effects nor returns an
    // unmount callback. Portable tests otherwise leave live signal subscribers
    // behind (two shop sliders can keep equipping against each other).
    async renderToCanvas({ storyFn, showMain, forceRemount }, canvas) {
        showMain();
        await act(() => {
            if (forceRemount) render(null, canvas);
            render(h(storyFn, {}), canvas);
        });
        return () => act(() => render(null, canvas));
    },
    parameters: {
        layout: "fullscreen",
        // These components share module-level game state; mount only one at a time.
        docs: { story: { inline: false, height: 844 } },
        a11y: { test: "todo" },
        viewport: {
            options: {
                phone: { name: "Phone", styles: { width: "390px", height: "844px" } },
                smallPhone: { name: "Small phone", styles: { width: "320px", height: "568px" } },
                desktop: { name: "Desktop", styles: { width: "1280px", height: "800px" } }
            }
        },
        options: {
            storySort: {
                order: [
                    "Workshop",
                    "Design",
                    "Lobby",
                    "Shop",
                    "Levels",
                    "HUD",
                    "Controls",
                    "Globe",
                    "Debug"
                ]
            }
        }
    },
    globalTypes: {
        locale: {
            description: "Locale integration target (UI translations are not implemented yet)",
            toolbar: { icon: "globe", items: ["en", "pl", "de", "ar"], dynamicTitle: true }
        },
        motion: {
            description: "Preview motion speed",
            toolbar: { icon: "play", items: ["normal", "slow", "paused"], dynamicTitle: true }
        },
        sound: {
            description: "Workshop audio probe; future game audio adapter",
            toolbar: { icon: "speaker", items: ["muted", "enabled"], dynamicTitle: true }
        }
    },
    initialGlobals: { locale: "en", motion: "normal", sound: "muted" },
    beforeEach: resetFixtures,
    decorators: [
        (Story, context) => (
            <Workshop
                locale={context.globals.locale}
                motion={context.globals.motion}
                sound={context.globals.sound}
            >
                <Story />
            </Workshop>
        )
    ]
};
export default preview;
