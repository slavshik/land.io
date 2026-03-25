import { defineQuery } from "bitecs";
import { Position, PlayerData } from "../components";
import type { GameWorld } from "../world";
import { emitDeath } from "../../death-events";

const playerQuery = defineQuery([Position, PlayerData]);

/** Track previous dying state per entity to detect transitions */
const prevDying = new Map<number, boolean>();

/**
 * Detect death transitions and emit skull animation events.
 */
export function deathDetectionSystem(world: GameWorld) {
    const entities = playerQuery(world.ecs);

    for (const eid of entities) {
        const alive = PlayerData.alive[eid] > 0;
        const dyingProgress = PlayerData.dyingProgress[eid];
        const isDying = dyingProgress > 0 || !alive;
        const wasDying = prevDying.get(eid) ?? false;

        if (!wasDying && isDying) {
            const x = Position.x[eid];
            const y = Position.y[eid];
            const color = PlayerData.color[eid];
            emitDeath(x, y, color);
        }

        prevDying.set(eid, isDying);
    }
}
