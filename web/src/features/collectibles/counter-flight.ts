import { landFlight } from "./collect-events";

/**
 * A pickup's flight across the screen into its HUD counter: a copy of the
 * counter's own icon, launched where the item was on screen, arcing up and
 * spinning into the counter, which counts it when it lands.
 *
 * DOM and Web Animations, transform only, so it stays on the compositor.
 */

/** Seconds of one flight, and between flights launched on one frame. */
const DURATION_MS = 650;
const STAGGER_MS = 35;
/** Past this many in the air, a pickup counts at once instead: a capture can
 *  take hundreds. */
const MAX_FLIGHTS = 40;
/** How far above the straight line the arc rises, CSS px. */
const ARC_PX = 80;

/** Each counter's icon, by kind; set by the counter while it is on screen. */
const targets = new Map<number, HTMLElement>();
let active = 0;
let batchAt = -Infinity;
let batchIndex = 0;

/** Register (or, with null, forget) the counter icon `kind` flies into. */
export function setCounterTarget(kind: number, el: HTMLElement | null) {
    if (el) targets.set(kind, el);
    else targets.delete(kind);
}

/** Fly a `kind` pickup from screen point `(sx, sy)` into its counter. */
export function flyToCounter(kind: number, sx: number, sy: number) {
    const target = targets.get(kind);
    const icon = target?.firstElementChild;
    if (!target || !icon || active >= MAX_FLIGHTS) {
        landFlight(kind);
        return;
    }
    const r = target.getBoundingClientRect();
    const w = r.width;
    const h = r.height;
    const tx = r.left + w / 2;
    const ty = r.top + h / 2;
    const mx = sx + (tx - sx) * 0.35;
    const my = sy + (ty - sy) * 0.35 - ARC_PX;
    const at = (x: number, y: number) => `perspective(400px) translate3d(${x - w / 2}px, ${y - h / 2}px, 0)`;

    const now = performance.now();
    if (now - batchAt > 16) {
        batchAt = now;
        batchIndex = 0;
    }
    const delay = batchIndex++ * STAGGER_MS;

    const el = icon.cloneNode(true) as HTMLElement;
    el.style.cssText = `position:fixed;left:0;top:0;margin:0;width:${w}px;height:${h}px;z-index:35;pointer-events:none;will-change:transform`;
    document.body.appendChild(el);
    active++;
    const flight = el.animate(
        [
            { transform: `${at(sx, sy)} scale(1.3) rotateY(0deg)` },
            { transform: `${at(mx, my)} scale(1.5) rotateY(360deg)`, offset: 0.45 },
            { transform: `${at(tx, ty)} scale(1) rotateY(720deg)` }
        ],
        { duration: DURATION_MS, delay, easing: "cubic-bezier(0.45, 0, 0.85, 0.55)", fill: "backwards" }
    );
    const land = () => {
        el.remove();
        active--;
        landFlight(kind);
    };
    flight.onfinish = land;
    flight.oncancel = land;
}
