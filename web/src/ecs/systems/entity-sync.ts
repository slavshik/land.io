import type * as THREE from "three";
import type { GameWorld } from "../world";
import { playerColor } from "../../colors";
import { P, PLAYER_HEADER } from "../../frame-layout";
import { disposeCube } from "./cube-render";
import { disposeTrail } from "./trail-render";
import { disposeZone } from "./zone-render";

/** Player IDs seen in the previous frame — used to detect removals. */
let prevPlayerIds = new Set<number>();

/**
 * Ensure ECS entities exist for all WASM players.
 * Removes entities for players that disappeared (disconnect/death removal).
 * Returns eidByIndex array for use by subsequent systems.
 */
export function entitySyncSystem(
    world: GameWorld,
    headers: Float32Array,
    pCount: number,
    localPlayerId: number = 1,
    scene?: THREE.Scene,
): number[] {
    const currentIds = new Set<number>();
    const eidByIndex: number[] = [];

    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const id = headers[h + P.id];
        const color = playerColor(id);
        const eid = world.ensurePlayer(id, color);
        eidByIndex.push(eid);
        currentIds.add(id);

        if (id === localPlayerId) {
            world.setCameraTarget(eid);
        }
    }

    // Remove players that were in the previous frame but not this one
    for (const id of prevPlayerIds) {
        if (!currentIds.has(id)) {
            const eid = world.getPlayerEid(id);
            if (eid !== undefined && scene) {
                disposeCube(world, eid, scene);
                disposeTrail(world, eid, scene);
                disposeZone(world, eid, scene);
            }
            world.removePlayer(id);
        }
    }

    prevPlayerIds = currentIds;
    return eidByIndex;
}
