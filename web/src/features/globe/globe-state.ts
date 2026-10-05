import { signal } from "@preact/signals";
import type { LevelDef } from "../levels";

/** The level the globe opens on. */
export const globeFocus = signal(1);

/** Play was pressed on the globe: it stays up, dived in, until the level's
 *  game is ready to take over the picture. */
export const globeDived = signal(false);

/** The globe is on screen and has drawn a frame: clouds over a switch to it
 *  may clear. */
export const globeDrawn = signal(false);

let onPlay: ((level: LevelDef) => void) | null = null;

/** main.ts supplies what Play on the globe does (start the level). */
export function setGlobePlayHandler(handler: (level: LevelDef) => void) {
    onPlay = handler;
}

export function playFromGlobe(level: LevelDef) {
    globeDived.value = true;
    onPlay?.(level);
}
