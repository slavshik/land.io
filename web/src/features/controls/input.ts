import {signal} from "@preact/signals";
import {isTyping} from "./typing";

export type Vec2 = [x: number, y: number];

export const keyboardDirection = signal<Vec2>([0, 0]);

const keys = new Set<string>();

function update() {
    let x = 0;
    let y = 0;

    if (keys.has("KeyW") || keys.has("ArrowUp")) y -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) y += 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) x -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) x += 1;

    if (x !== 0 || y !== 0) {
        const len = Math.sqrt(x * x + y * y);
        keyboardDirection.value = [x / len, y / len];
    } else {
        keyboardDirection.value = [0, 0];
    }
}

document.addEventListener("keydown", e => {
    if (isTyping(e)) return;
    keys.add(e.code);
    update();
});
document.addEventListener("keyup", e => {
    keys.delete(e.code);
    update();
});
