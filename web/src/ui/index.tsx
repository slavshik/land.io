import {render} from "preact";
import {App} from "./App";

export function mountUI() {
    const root = document.getElementById("ui");
    if (!root) throw new Error("No #ui element found");
    render(<App />, root);
}
