import { signal } from "@preact/signals";

export interface DeathEvent {
    id: number;        // unique animation id
    worldX: number;    // game world X
    worldY: number;    // game world Y (mapped to Z in 3D)
    color: string;     // hex color string e.g. "#e94560"
    timestamp: number; // performance.now()
}

/** Active death animations. Preact reads this signal reactively. */
export const deathEvents = signal<DeathEvent[]>([]);

let nextId = 0;

export function emitDeath(worldX: number, worldY: number, colorU32: number) {
    const hex = "#" + (colorU32 & 0xFFFFFF).toString(16).padStart(6, "0");
    const evt: DeathEvent = {
        id: nextId++,
        worldX,
        worldY,
        color: hex,
        timestamp: performance.now(),
    };
    deathEvents.value = [...deathEvents.value, evt];
}

export function removeDeath(id: number) {
    deathEvents.value = deathEvents.value.filter(e => e.id !== id);
}
