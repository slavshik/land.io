import { GROOVE_STRIDE } from "./groove-ribbon";

/**
 * Eating a trail away from where it was cut, over its owner's dying grace
 * period: which stretch is gone, the runs either side of it, and their
 * thinned ends. Pure functions on flat arrays, so they can be tested without
 * WebGL; `trail-render.ts` shapes the result into the ribbon. See
 * docs/adr/0078.
 */

/** How far back from where the erasure has reached a trail thins to nothing. */
export const ERASE_TAPER = 0.6;
/** A run shorter than this is not drawn. */
export const ERASE_MIN = 0.05;

/**
 * The stretch of a trail `total` long that is gone at grace-period progress
 * `progress` (0..1), cut at arc length `cut`: `[a, b]`. It spreads from the
 * cut both ways at the grace period's pace, so it reaches the zone end (0)
 * and the player's end (`total`) together, as the grace period runs out.
 */
export function erasedSpan(total: number, cut: number, progress: number): [number, number] {
    const c = Math.min(Math.max(cut, 0), total);
    return [c * (1 - progress), c + (total - c) * progress];
}

/** Arc length at each of the first `count` points of `data`, into `out`;
 *  returns the total. */
export function arcLengths(data: Float32Array, count: number, out: Float32Array): number {
    out[0] = 0;
    for (let i = 1; i < count; i++) {
        const dx = data[i * 2] - data[i * 2 - 2];
        const dy = data[i * 2 + 1] - data[i * 2 - 1];
        out[i] = out[i - 1] + Math.sqrt(dx * dx + dy * dy);
    }
    return out[count - 1];
}

/** The stretch of `data` between arc lengths `from` and `to`, as (x, y)
 *  pairs into `out`, both ends cut exactly; returns how many points. */
export function sliceByArc(
    data: Float32Array,
    count: number,
    arcs: Float32Array,
    from: number,
    to: number,
    out: Float32Array
): number {
    let n = 0;
    const at = (s: number) => {
        let i = 1;
        while (i < count - 1 && arcs[i] < s) i++;
        const span = arcs[i] - arcs[i - 1];
        const t = span > 1e-6 ? Math.min(1, Math.max(0, (s - arcs[i - 1]) / span)) : 0;
        out[n * 2] = data[i * 2 - 2] + (data[i * 2] - data[i * 2 - 2]) * t;
        out[n * 2 + 1] = data[i * 2 - 1] + (data[i * 2 + 1] - data[i * 2 - 1]) * t;
        n++;
    };
    at(from);
    for (let i = 0; i < count; i++) {
        if (arcs[i] <= from || arcs[i] >= to) continue;
        out[n * 2] = data[i * 2];
        out[n * 2 + 1] = data[i * 2 + 1];
        n++;
    }
    at(to);
    return n;
}

/**
 * Thin a shaped run to a point at its start (`atStart`) or its end over the
 * last `length` units: where the erasure is eating it. Adds the point where
 * the thinning begins, so a long segment does not taper along all of it.
 * Triples in `buf`; returns the new count.
 */
export function taperEaten(buf: Float32Array, n: number, length: number, atStart: boolean): number {
    if (n < 2) return n;
    // Work from the eaten end: flip the run, taper its end, flip it back.
    const flip = () => {
        for (let a = 0, b = n - 1; a < b; a++, b--) {
            for (let k = 0; k < 3; k++) {
                const t = buf[a * 3 + k];
                buf[a * 3 + k] = buf[b * 3 + k];
                buf[b * 3 + k] = t;
            }
        }
    };
    if (atStart) flip();
    let walked = 0;
    let i = n - 1;
    while (i > 0) {
        const dx = buf[i * 3] - buf[(i - 1) * 3];
        const dy = buf[i * 3 + 1] - buf[(i - 1) * 3 + 1];
        const len = Math.sqrt(dx * dx + dy * dy);
        if (walked + len >= length) {
            // Insert the full-width point `length` from the end on this segment.
            const t = len > 1e-6 ? (length - walked) / len : 0;
            for (let k = n * 3 - 1; k >= i * 3; k--) buf[k + 3] = buf[k];
            buf[i * 3] = buf[(i + 1) * 3] - dx * t;
            buf[i * 3 + 1] = buf[(i + 1) * 3 + 1] - dy * t;
            n++;
            break;
        }
        walked += len;
        i--;
    }
    // Widths fall off linearly with distance to the eaten end.
    let toEnd = 0;
    for (let k = n - 1; k >= 0; k--) {
        if (k < n - 1) {
            const dx = buf[(k + 1) * 3] - buf[k * 3];
            const dy = buf[(k + 1) * 3 + 1] - buf[k * 3 + 1];
            toEnd += Math.sqrt(dx * dx + dy * dy);
        }
        if (toEnd >= length) break;
        buf[k * 3 + 2] *= toEnd / length;
    }
    if (atStart) flip();
    return n;
}

/**
 * The groove points the erasure has not reached: every point of `groove`
 * whose place along the trail falls between `a` and `b` (arc lengths, see
 * `updateTrailGeometry`) becomes a NaN break, which the ribbon builder reads
 * as the end of a run.
 */
export function eraseGroove(
    groove: Float32Array,
    data: Float32Array,
    count: number,
    arcs: Float32Array,
    a: number,
    b: number,
    out: Float32Array
): Float32Array {
    const dst = out.length >= groove.length ? out.subarray(0, groove.length) : new Float32Array(groove.length);
    dst.set(groove);
    for (let g = 0; g + GROOVE_STRIDE <= groove.length; g += GROOVE_STRIDE) {
        const px = groove[g];
        const py = groove[g + 1];
        if (isNaN(px)) continue;
        // Its place along the trail: the nearest point on the centre-line.
        let best = Infinity;
        let arc = 0;
        for (let i = 1; i < count; i++) {
            const ax = data[i * 2 - 2];
            const ay = data[i * 2 - 1];
            const dx = data[i * 2] - ax;
            const dy = data[i * 2 + 1] - ay;
            const len2 = dx * dx + dy * dy;
            const t = len2 > 1e-12 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
            const ex = ax + dx * t - px;
            const ey = ay + dy * t - py;
            const d2 = ex * ex + ey * ey;
            if (d2 < best) {
                best = d2;
                arc = arcs[i - 1] + Math.sqrt(len2) * t;
            }
        }
        if (arc > a && arc < b) dst.fill(NaN, g, g + GROOVE_STRIDE);
    }
    return dst;
}
