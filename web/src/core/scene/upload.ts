import type * as THREE from "three";

/**
 * Send only the first `count` array elements of `attr` to the GPU on the
 * next render. three.js otherwise re-sends the whole buffer, and the dynamic
 * buffers here are sized for the worst case: a trail's 4096 vertices or
 * thousands of coins, almost all of it unused on any given frame (ADR 115).
 * Nothing is sent when `count` is 0; the draw range or instance count stops
 * the stale data from being drawn.
 */
export function uploadPrefix(attr: THREE.BufferAttribute, count: number) {
    if (count <= 0) return;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, Math.min(count, attr.array.length));
    attr.needsUpdate = true;
}
