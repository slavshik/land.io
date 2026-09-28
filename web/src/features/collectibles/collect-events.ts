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

/** The camera-followed player's score this life. Changes only on a pickup
 *  or a death, so the HUD rerenders on those and nothing else. */
export const humanScore = signal(0);
