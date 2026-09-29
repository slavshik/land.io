/**
 * Per-player depth bias, in units of the smallest resolvable depth difference.
 *
 * Everything a player owns is drawn at one fixed height shared with every other
 * player: zone tops at `ZONE_HEIGHT`, trails at `TRAIL_HEIGHT`. So wherever two
 * players' surfaces cover the same ground they are exactly coplanar, and the
 * depth test has nothing to separate them. Which one survives then falls out of
 * how each mesh happened to be triangulated, and that answer can change as the
 * camera moves — the flicker players see as z-fighting.
 *
 * Biasing by player id makes the tie resolve the same way from every camera
 * position. The step is deliberately larger than one unit so the ordering
 * survives drivers that treat the unit generously. Ids share the palette's
 * 16-slot wrap, so two players that collide here already share a colour and
 * their tie is invisible either way.
 *
 * Using one function for zones and trails also keeps a player consistently
 * above or below another across both, rather than winning one and losing the
 * other.
 *
 * See docs/RENDER-ZFIGHT.md.
 */
const DEPTH_BIAS_STEP = 4;

/** Largest value playerDepthBias can return (slot 15). */
export const MAX_BIAS = 1 + 15 * DEPTH_BIAS_STEP;

export function playerDepthBias(playerId: number): number {
    const slot = (((playerId - 1) % 16) + 16) % 16;
    return 1 + slot * DEPTH_BIAS_STEP;
}
