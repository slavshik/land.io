/**
 * Layout of the per-player header the worker packs each frame.
 *
 * One definition, because this is a binary layout with a producer
 * (`game-worker.ts`) and many readers (`worker-bridge.ts`, the ECS sync
 * systems, `app/frame-events.ts`, several features). It used to be a bare
 * `13` copied into each, which is fine until a field is added to one of them.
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
    killsLen = 18,
    /** Points from collectibles this life. */
    score = 19,
    /** Skulls, and coins, picked up this life. */
    skulls = 20,
    coins = 21,
    /** Arc length along the drawn trail where the cut that started the dying
     *  grace period landed; -1 when not dying. */
    cutAt = 22
}

/** Floats per player in the header buffer. */
export const PLAYER_HEADER = 23;

/**
 * One collectible in the frame's `collectibles` buffer, straight from the
 * engine (`Collectibles::write_render`). The engine's `collectible_stride()`
 * must equal `COLLECTIBLE_STRIDE`; the worker checks at start-up. The buffer
 * is the whole set, sent only on frames where it changed.
 */
export const enum C {
    id = 0,
    /** 0 = skull, 1 = coin. */
    kind = 1,
    x = 2,
    y = 3,
    /** Seconds before it is gone, as of the frame that carried it. */
    ttl = 4
}

export const COLLECTIBLE_STRIDE = 5;

/** One pickup in the frame's `collects` buffer (`Collectibles::write_events`). */
export const enum E {
    player = 0,
    kind = 1,
    x = 2,
    y = 3,
    value = 4,
    /** The collectible's `C.id`. */
    id = 5
}

export const COLLECT_EVENT_STRIDE = 6;
