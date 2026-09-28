import {render} from "preact";
import "@fontsource/anton/400.css";
import "@fontsource/space-grotesk/700.css";
import "./pop.css";
import {App} from "./App";

export function mountUI(autoplay = false) {
    const root = document.getElementById("ui");
    if (!root) throw new Error("No #ui element found");
    render(<App autoplay={autoplay} />, root);
}

export function showStartupError() {
    const root = document.getElementById("ui");
    if (!root) return;
    render(
        <div role="alert" style="padding: 24px; color: #fff4dc; background: #1a1a2e; pointer-events: auto">
            This level could not be loaded. Please reload to try again.
        </div>,
        root
    );
}
