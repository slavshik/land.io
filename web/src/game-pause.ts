import { signal } from "@preact/signals";

/** When true, the game loop skips simulation ticks. */
export const gamePaused = signal(false);
