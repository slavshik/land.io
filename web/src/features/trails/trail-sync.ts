import { Trail } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";
import { P, PLAYER_HEADER } from "../../core/engine/frame-layout";

/**
 * Sync trail data from worker frame buffers into ECS stores.
 */
export function trailSyncSystem(
    world: GameWorld,
    headers: Float32Array,
    pCount: number,
    eidByIndex: number[],
    trails: Float32Array | null,
    grooves: Float32Array | null
) {
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const eid = eidByIndex[i];
        const trailLen = headers[h + P.trailLen];
        const trailOffset = headers[h + P.trailOffset];
        const grooveOffset = headers[h + P.grooveOffset];
        const grooveLen = headers[h + P.grooveLen];

        if (trailLen > 0 && trails) {
            world.trailData.set(eid, trails.subarray(trailOffset, trailOffset + trailLen));
            Trail.pointCount[eid] = trailLen / 2;
        } else {
            world.trailData.delete(eid);
            Trail.pointCount[eid] = 0;
        }

        if (grooveLen > 0 && grooves) {
            world.grooveData.set(eid, grooves.subarray(grooveOffset, grooveOffset + grooveLen));
        } else {
            world.grooveData.delete(eid);
        }
    }
}
