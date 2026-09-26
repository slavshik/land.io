import {render} from "preact";
import {App} from "./App";

export function mountUI(autoplay = false) {
    const root = document.getElementById("ui");
    if (!root) throw new Error("No #ui element found");
    render(<App autoplay={autoplay} />, root);
}
