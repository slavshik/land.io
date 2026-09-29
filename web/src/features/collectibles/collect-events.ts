import { signal } from "@preact/signals";

/** A pickup reported by the engine, waiting for its fly-in effect. */
export interface CollectEvent {
    /** The collectible's id, as in the frame's `collectibles` buffer. */
    id: number;
    /** Id of the player who picked it up. */
    player: number;
    kind: number;
    x: number;
    y: number;
    value: number;
    /** Taken by the camera-followed player: it flies to its HUD counter. */
    toHud: boolean;
}

/** Filled by the worker bridge, emptied by the collectible renderer. */
export const pendingCollects: CollectEvent[] = [];

/** Skulls and coins the camera-followed player has picked up this life. Each
 *  changes only on a pickup or a death, so the HUD rerenders on those and
 *  nothing else. */
export const humanSkulls = signal(0);
export const humanCoins = signal(0);

/**
 * The camera-followed player's pickups still flying to their counter, per
 * kind (`Kind` order: skulls, coins). A counter shows its count less these,
 * so each pickup counts the moment it lands.
 */
export const inFlight = [signal(0), signal(0)];

/** A pickup by the camera-followed player took off towards its counter. */
export function launchFlight(kind: number) {
    const s = inFlight[kind];
    if (s) s.value = s.peek() + 1;
}

/** A flight reached its counter, or never left. */
export function landFlight(kind: number) {
    const s = inFlight[kind];
    if (s) s.value = Math.max(0, s.peek() - 1);
}

/** A new life: nothing still in the air counts any more. */
export function clearFlights() {
    for (const s of inFlight) s.value = 0;
}
