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
}

/** Filled by the worker bridge, emptied by the collectible renderer. */
export const pendingCollects: CollectEvent[] = [];

/** Skulls and coins the camera-followed player has picked up this life. Each
 *  changes only on a pickup or a death, so the HUD rerenders on those and
 *  nothing else. */
export const humanSkulls = signal(0);
export const humanCoins = signal(0);
