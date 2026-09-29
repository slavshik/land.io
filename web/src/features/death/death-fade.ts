import { PlayerData } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";

/**
 * How long a dead player's leftovers take to clear away, in seconds.
 *
 * One number for the trail and the zone both. They used to clear on their own
 * schedules — the zone popped out the instant the engine cleared it while the
 * trail faded — which left a ribbon lying across bare ground with nothing
 * under it. Whatever the two animations do, they have to finish together.
 */
export const DEATH_FADE = 0.5;

/** Entity -> seconds since it died, for entities still clearing away. */
const fades = new Map<number, number>();

/**
 * Start clearing a dead player's trail and zone away.
 *
 * Called from `deathDetectionSystem`, which owns the alive -> dead edge.
 */
export function beginDeathFade(eid: number) {
    fades.set(eid, 0);
}

/**
 * How far through the teardown an entity is, 0 to 1, or `null` when it is not
 * tearing down. Read by the trail and zone renderers; neither advances it.
 */
export function deathFadeProgress(eid: number): number | null {
    const elapsed = fades.get(eid);
    return elapsed === undefined ? null : elapsed / DEATH_FADE;
}

/**
 * Advance every teardown by `dt`, and drop the ones that are done.
 *
 * Runs once per frame *after* the renderers have read it, so the first frame
 * of a death draws at full strength and there is no frame where a finished
 * fade is still being drawn. A respawn cancels: the entity is reused for the
 * new life, whose trail and zone must be drawn whole from the first frame.
 */
export function deathFadeSystem(world: GameWorld, dt: number) {
    for (const [eid, elapsed] of fades) {
        if (PlayerData.alive[eid] > 0) {
            fades.delete(eid);
            continue;
        }
        const next = elapsed + dt;
        if (next >= DEATH_FADE) fades.delete(eid);
        else fades.set(eid, next);
    }
}
