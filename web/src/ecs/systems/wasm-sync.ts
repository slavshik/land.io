import { Position, Steering, PlayerData, Trail, Zone } from "../components";
import type { GameWorld } from "../world";
import { P, PLAYER_HEADER } from "../../frame-layout";
import { beginZoneGrowth } from "./zone-growth";

/**
 * Sync WASM frame headers → ECS components.
 */
export function wasmSyncSystem(
    headers: Float32Array,
    pCount: number,
    eidByIndex: number[]
) {
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const eid = eidByIndex[i];

        Position.x[eid] = headers[h + P.x];
        Position.y[eid] = headers[h + P.y];
        Steering.angle[eid] = headers[h + P.angle];
        PlayerData.alive[eid] = headers[h + P.alive] > 0 ? 1 : 0;
        PlayerData.dyingProgress[eid] = headers[h + P.dyingProgress];
    }
}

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
            if (pz.len >= 6) {
                const zData = pz.data.subarray(pz.offset, pz.offset + pz.len);
                world.zoneData.set(eid, zData);
                Zone.pointCount[eid] = pz.len / 2;
            } else {
                world.zoneData.delete(eid);
                Zone.pointCount[eid] = 0;
            }
            Zone.dirty[eid] = 1;
            pendingZones.delete(id);
        }
    }
}
