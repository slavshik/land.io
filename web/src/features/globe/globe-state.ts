import { signal } from "@preact/signals";
import type { LevelDef } from "../levels";

/** The level the globe opens on. */
export const globeFocus = signal(1);

let onPlay: ((level: LevelDef) => void) | null = null;

/** main.ts supplies what Play on the globe does (start the level). */
export function setGlobePlayHandler(handler: (level: LevelDef) => void) {
    onPlay = handler;
}

export function playFromGlobe(level: LevelDef) {
    onPlay?.(level);
}
