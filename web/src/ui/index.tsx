import {render} from "preact";
import "@fontsource/lilita-one/400.css";
import "@fontsource/nunito/800.css";
import "@fontsource/nunito/900.css";
import "./candy.css";
import {App} from "./App";

export function mountUI(autoplay = false) {
    const root = document.getElementById("ui");
    if (!root) throw new Error("No #ui element found");
    render(<App autoplay={autoplay} />, root);
}
