import { Zone } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";
import { P, PLAYER_HEADER } from "../../core/engine/frame-layout";
import { beginZoneGrowth } from "./zone-growth";

/**
 * Sync zone data from accumulated pending zones into ECS stores.
 */
export function zoneSyncSystem(
    world: GameWorld,
    eidByIndex: number[],
    pendingZones: Map<number, { data: Float32Array; offset: number; len: number; color: number }>,
    headers: Float32Array,
    pCount: number,
    pendingCaptures?: Map<number, Float32Array>
) {
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const id = headers[h + P.id];
        const eid = eidByIndex[i];

        // Ground a capture just won, handed over on its own so the renderer can
        // raise it into place. The merged polygon below arrives on the same
        // frame; `zoneRenderSystem` holds it back until the rise is over.
        const piece = pendingCaptures?.get(id);
        if (piece) {
            pendingCaptures!.delete(id);
            beginZoneGrowth(eid, piece);
        }

        const pz = pendingZones.get(id);
        if (pz) {
            // The engine re-offers each player's zone on a rotation, so most of
            // what arrives here is the polygon already being drawn. Rebuilding
            // means triangulating it again, so compare first: the compare is a
            // few hundred floats, the rebuild is earcut plus a contour of
            // `Vector2`s. Only a real difference raises the dirty flag — which
            // is also what repairs a zone whose update went missing earlier.
            if (pz.len >= 6) {
                const zData = pz.data.subarray(pz.offset, pz.offset + pz.len);
                if (!sameFloats(world.zoneData.get(eid), zData)) {
                    Zone.dirty[eid] = 1;
                }
                // Stored either way, so the older frame buffer it was viewing
                // can be collected.
                world.zoneData.set(eid, zData);
                Zone.pointCount[eid] = pz.len / 2;
            } else if (world.zoneData.has(eid) || Zone.pointCount[eid] !== 0) {
                world.zoneData.delete(eid);
                Zone.pointCount[eid] = 0;
                Zone.dirty[eid] = 1;
            }
            pendingZones.delete(id);
        }
    }
}

/** Element-wise equality. A missing `a` counts as different. */
function sameFloats(a: Float32Array | undefined, b: Float32Array): boolean {
    if (!a || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}
