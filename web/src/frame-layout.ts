/**
 * Layout of the per-player header the worker packs each frame.
 *
 * One definition, because this is a binary layout with a producer
 * (`game-worker.ts`) and three readers (`worker-bridge.ts`, `entity-sync.ts`,
 * `wasm-sync.ts`). It used to be a bare `13` copied into all four, which is
 * fine until a field is added to one of them.
 *
 * Every value is an f32, so the whole header is one `Float32Array` of
 * `pCount * PLAYER_HEADER`. Lengths and offsets are counts of floats into the
 * side buffers (`trails`, `zones`, `captures`, `grooves`, `kills`), not point
 * counts.
 */
export const enum P {
    id = 0,
    x = 1,
    y = 2,
    angle = 3,
    alive = 4,
    dyingProgress = 5,
    color = 6,
    /** Floats of trail data at `trailOffset`, or 0 when there is no trail. */
    trailLen = 7,
    /** >0 = polygon at `zoneOffset` (implicit, packed in id order), -1 = zone
     *  cleared, 0 = unchanged since the last frame that carried one. */
    zoneLen = 8,
    trailOffset = 9,
    grooveOffset = 10,
    grooveLen = 11,
    hunting = 12,
    captureOffset = 13,
    /** Floats of capture-piece polygon: the ground a capture just won, sent on
     *  the one frame it happened and 0 otherwise. See `RenderBuffer`. */
    captureLen = 14,
    /** Fraction (0..1) of the field this player's zone covers. */
    zoneShare = 15,
    /** Fraction of the field the capture on this frame added; 0 otherwise. */
    captureShare = 16,
    /** Offset into the `kills` side buffer (a `Uint8Array` of player ids). */
    killsOffset = 17,
    /** Ids of the players this life has killed, oldest first; 0 for none. */
    killsLen = 18
}

/** Floats per player in the header buffer. */
export const PLAYER_HEADER = 19;
