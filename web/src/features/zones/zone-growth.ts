import { PlayerData } from "../../core/ecs/components";
import type { GameWorld } from "../../core/ecs/world";

/** How long newly captured ground takes to rise into place, in seconds. */
export const CAPTURE_RISE = 0.28;

/**
 * Most points a capture piece may have and still be animated.
 *
 * The piece is the trail plus the stretch of old boundary it cut across, so it
 * is normally far smaller than a zone — but a long trail against a big zone can
 * run up. Rather than size every pooled mesh for the worst case, anything over
 * this is simply not animated: the capture lands the way it always did.
 */
export const MAX_PIECE_POINTS = 256;

interface Growth {
    /** The piece polygon as `[x0, y0, x1, y1, ...]`, owned by us. */
    points: Float32Array;
    /** Seconds since the capture. */
    t: number;
}

const growths = new Map<number, Growth>();

/**
 * Start raising newly captured ground into place.
 *
 * `piece` is a view into the worker's frame buffer, which is reused, so it is
 * copied. Returns false when the piece is too big to animate, in which case the
 * caller should let the capture land instantly.
 *
 * A second capture arriving mid-rise simply replaces the first. In practice
 * that cannot happen: a capture clears the trail, and the player has to leave
 * its zone and come back to close another loop, which takes far longer than
 * `CAPTURE_RISE`.
 */
export function beginZoneGrowth(eid: number, piece: Float32Array): boolean {
    if (piece.length < 6 || piece.length / 2 > MAX_PIECE_POINTS) return false;
    growths.set(eid, { points: piece.slice(), t: 0 });
    return true;
}

/** The piece still rising for an entity, with `t` in seconds, or null. */
export function zoneGrowth(eid: number): Growth | null {
    return growths.get(eid) ?? null;
}

/**
 * Advance every rise by `dt`, and drop the ones that are done.
 *
 * Runs once per frame after `zoneRenderSystem` has read it, so the piece is
 * drawn at zero height on the frame it was captured and the merged zone is not
 * drawn until the frame after the rise ends. Death cancels: the teardown
 * collapses the zone, and the new ground goes with it.
 */
export function zoneGrowthSystem(world: GameWorld, dt: number) {
    for (const [eid, growth] of growths) {
        if (PlayerData.alive[eid] === 0) {
            growths.delete(eid);
            continue;
        }
        growth.t += dt;
        if (growth.t >= CAPTURE_RISE) growths.delete(eid);
    }
}
