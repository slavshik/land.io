import type { GameWorld } from "./world";
import { playerColor } from "../identity/colors";
import { P, PLAYER_HEADER } from "../engine/frame-layout";

/**
 * Ensure ECS entities exist for all WASM players.
 * Returns eidByIndex array for use by subsequent systems.
 */
export function entitySyncSystem(
    world: GameWorld,
    headers: Float32Array,
    pCount: number
): number[] {
    const eidByIndex: number[] = [];
    for (let i = 0; i < pCount; i++) {
        const h = i * PLAYER_HEADER;
        const id = headers[h + P.id];
        const color = playerColor(id);
        const eid = world.ensurePlayer(id, color);
        eidByIndex.push(eid);

        if (id === 1) {
            world.setCameraTarget(eid);
        }
    }
    return eidByIndex;
}
