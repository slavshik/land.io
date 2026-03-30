import { defineQuery } from "bitecs";
import { CameraTarget, Position, PlayerData } from "../components";
import type { GameWorld } from "../world";

const cameraQuery = defineQuery([CameraTarget, Position]);

/**
 * Returns world position of camera target entity (player 1 when alive).
 */
export function getCameraTargetPosition(world: GameWorld): { x: number; y: number } | null {
    const entities = cameraQuery(world.ecs);
    if (entities.length === 0) return null;

    const eid = entities[0];
    if (PlayerData.alive[eid] === 0) return null;

    return { x: Position.x[eid], y: Position.y[eid] };
}
