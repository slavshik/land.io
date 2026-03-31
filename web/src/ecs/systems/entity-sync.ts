import type { GameWorld } from "../world";
import { playerColor } from "../../colors";
import { P, PLAYER_HEADER } from "../../frame-layout";

/**
 * Ensure ECS entities exist for all WASM players.
 * Returns eidByIndex array for use by subsequent systems.
 */
export function entitySyncSystem(
    world: GameWorld,
    headers: Float32Array,
    pCount: number,
    localPlayerId: number = 1
): number[] {
    const eidByIndex: number[] = [];
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const id = headers[h + P.id];
        const color = playerColor(id);
        const eid = world.ensurePlayer(id, color);
        eidByIndex.push(eid);

        if (id === localPlayerId) {
            world.setCameraTarget(eid);
        }
    }
    return eidByIndex;
}
