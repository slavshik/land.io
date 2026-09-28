/**
 * What the minimap draws, kept apart from the ECS so it can redraw on its own
 * slow clock: each player's latest zone polygon (game-space `x, y` pairs) and
 * colour. Filled by the worker bridge as zones arrive.
 */
export interface MinimapZone {
    poly: Float32Array;
    color: number;
}

export const minimapZones = new Map<number, MinimapZone>();

export function setMinimapZone(id: number, poly: Float32Array, color: number) {
    minimapZones.set(id, { poly, color });
}

export function clearMinimapZone(id: number) {
    minimapZones.delete(id);
}
