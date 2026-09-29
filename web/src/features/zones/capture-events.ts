/** A capture by the human, waiting for its cube burst. */
export interface CaptureBurst {
    worldX: number;
    worldY: number;
    /** Fraction of the field this capture added, 0..1. */
    gain: number;
    color: number;
}

/** Filled by the worker bridge, emptied by `main.ts` each render frame. */
export const pendingCaptureBursts: CaptureBurst[] = [];

export function emitCapture(worldX: number, worldY: number, gain: number, color: number) {
    pendingCaptureBursts.push({ worldX, worldY, gain, color });
}
