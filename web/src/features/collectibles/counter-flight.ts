import { landFlight } from "./collect-events";

/**
 * Where the camera-followed player's pickups land: each HUD counter's icon.
 * The 3D item itself flies there (`collectible-render.ts`); on arrival the
 * counter takes over, popping its icon and counting the pickup.
 */

/** Each counter's icon, by kind; set by the counter while it is on screen. */
const targets = new Map<number, HTMLElement>();

/** The arrival pop: up past full size, back under, settled. */
const POP: Keyframe[] = [
    { transform: "scale(1)" },
    { transform: "scale(1.6) rotate(-8deg)", offset: 0.35 },
    { transform: "scale(0.9) rotate(4deg)", offset: 0.7 },
    { transform: "scale(1)" }
];
const POP_MS = 360;

/** Register (or, with null, forget) the counter icon `kind` flies into. */
export function setCounterTarget(kind: number, el: HTMLElement | null) {
    if (el) targets.set(kind, el);
    else targets.delete(kind);
}

/** Where `kind`'s counter icon is on screen, CSS px; null when not shown. */
export function counterIcon(kind: number): DOMRect | null {
    return targets.get(kind)?.getBoundingClientRect() ?? null;
}

/**
 * A pickup reached its counter: count it and pop the icon. A pop already
 * running restarts, so a stream of coins keeps the icon bouncing.
 */
export function arriveAtCounter(kind: number) {
    landFlight(kind);
    const icon = targets.get(kind);
    if (!icon) return;
    for (const a of icon.getAnimations()) a.cancel();
    icon.animate(POP, { duration: POP_MS, easing: "ease-out" });
}
