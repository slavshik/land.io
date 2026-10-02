import { signal } from "@preact/signals";

/** A capture by the human, waiting for its cube burst. */
export interface CaptureBurst {
    worldX: number;
    worldY: number;
    /** Fraction of the field this capture added, 0..1. */
    gain: number;
    color: number;
}

/** A capture by the human, for its "+X.X%" popup. */
export interface CaptureEvent {
    id: number;
    worldX: number;
    worldY: number;
    /** Fraction of the field this capture added, 0..1. */
    gain: number;
}

/** Filled by the worker bridge, emptied by `main.ts` each render frame. */
export const pendingCaptureBursts: CaptureBurst[] = [];

/** Popups on screen. Preact reads this signal reactively. */
export const captureEvents = signal<CaptureEvent[]>([]);

let nextId = 0;

export function emitCapture(worldX: number, worldY: number, gain: number, color: number) {
    pendingCaptureBursts.push({ worldX, worldY, gain, color });
    captureEvents.value = [...captureEvents.value, { id: nextId++, worldX, worldY, gain }];
}

/** Drop every popup and pending burst: a new level starts clean. */
export function clearCaptures() {
    captureEvents.value = [];
    pendingCaptureBursts.length = 0;
}

export function removeCapture(id: number) {
    captureEvents.value = captureEvents.value.filter(e => e.id !== id);
}

/** "3.1%": one decimal, and "<0.1%" rather than a misleading "0.0%". */
export function formatShare(fraction: number): string {
    const pct = fraction * 100;
    if (pct > 0 && pct < 0.1) return "<0.1%";
    return `${pct.toFixed(1)}%`;
}
