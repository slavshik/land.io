import { defineQuery } from "bitecs";
import { Position, Steering, PlayerData } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";
import type * as THREE from "three";
import { spawnDeathBurst } from "./death-effects";
import { beginDeathFade } from "./death-fade";

const playerQuery = defineQuery([Position, PlayerData]);

/**
 * Liveness on the previous simulation frame, per entity. Seeded from the first
 * frame an entity is seen in: the human starts parked in the lobby, dead
 * without ever having died, and must not burst on arrival.
 */
const prevAlive = new Map<number, boolean>();

/**
 * Fire the death effects on the frame a player actually dies. The skull is
 * not one of them: the engine drops a real one (`collectible.rs`).
 *
 * The trigger is the alive -> dead edge, not the dying grace period. A clipped
 * player has `DYING_DURATION` (0.3s) to get back inside its own zone and
 * survive, and about one in six does. Firing on `dyingProgress > 0` — which is
 * what this used to do — raised the skull 0.3s early, at the spot where the
 * trail was cut rather than where the player fell, and raised one for every
 * escape as well.
 */
export function deathDetectionSystem(world: GameWorld, scene: THREE.Scene) {
    const entities = playerQuery(world.ecs);

    for (const eid of entities) {
        const alive = PlayerData.alive[eid] > 0;
        const was = prevAlive.get(eid) ?? alive;
        prevAlive.set(eid, alive);

        if (alive || !was) continue;

        // The engine leaves a dead player's transform where it fell, so this
        // is the death position, not wherever the corpse would have drifted.
        const x = Position.x[eid];
        const y = Position.y[eid];
        const color = PlayerData.color[eid];

        spawnDeathBurst(scene, x, y, Steering.angle[eid], color);
        beginDeathFade(eid);
    }
}
