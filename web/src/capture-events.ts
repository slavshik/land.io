import { signal } from "@preact/signals";

/** A capture by the human, for the share popup. */
export interface CaptureEvent {
    id: number;
    worldX: number;
    worldY: number;
    /** Fraction of the field this capture added, 0..1. */
    gain: number;
    /** Fraction of the field the human holds after it, 0..1. */
    total: number;
}

/** Popups on screen. Preact reads this signal reactively. */
export const captureEvents = signal<CaptureEvent[]>([]);

let nextId = 0;

export function emitCapture(worldX: number, worldY: number, gain: number, total: number) {
    const evt: CaptureEvent = { id: nextId++, worldX, worldY, gain, total };
    captureEvents.value = [...captureEvents.value, evt];
}

export function removeCapture(id: number) {
    captureEvents.value = captureEvents.value.filter(e => e.id !== id);
}

/** "3.1%" — one decimal, and "<0.1%" rather than a misleading "0.0%". */
export function formatShare(fraction: number): string {
    const pct = fraction * 100;
    if (pct > 0 && pct < 0.1) return "<0.1%";
    return `${pct.toFixed(1)}%`;
}
