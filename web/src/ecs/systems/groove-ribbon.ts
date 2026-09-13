/**
 * Turns a groove buffer into a ribbon.
 *
 * Its own module because the rule in here is the whole of the "groove flickers"
 * bug and it is worth testing without a WebGL context. See
 * `tests/e2e/groove-ribbon.spec.ts`.
 *
 * The buffer is four floats per point — `x, y, cap_nx, cap_ny` — with a NaN
 * quad between runs; see `RenderBuffer::groove_buffers` in
 * `crates/engine/src/render_buffer.rs`. `cap_n` is the zone edge's inward
 * normal at a point that lies on a zone boundary, and (0, 0) at an ordinary
 * interior point.
 *
 * Two rules matter:
 *
 * 1. **Every point gets the same width.** The version this replaced tapered to
 *    zero at a run's first and last point, to fake an end cap aligned with the
 *    zone boundary. But a run that is still growing ends at the player's head,
 *    not at a boundary — and the head is dropped from the trail buffer whenever
 *    it coincides with the last committed waypoint, which at 8 units/s and a
 *    0.3-unit sample distance happens every second or third frame. On those
 *    frames the taper jumped from the head back to the previous point and the
 *    whole crossing became one long wedge. Measured on a straight crossing: the
 *    ribbon's area swung by up to 13.66 units² per frame, repeatedly to zero,
 *    against a legitimate growth budget of 0.16.
 *
 * 2. **A boundary cap is cut along the zone edge**, by sliding the two rail
 *    vertices along the trail until they land on the edge line. Square across
 *    the trail would leave an oblique crossing either hanging off the zone into
 *    thin air or stopping short of it, which is what made entries and exits
 *    look torn.
 */

/** Floats per groove point: x, y, cap_nx, cap_ny. */
export const GROOVE_STRIDE = 4;

/**
 * Longest the end cap may be dragged along the trail when mitering it onto a
 * zone edge, as a multiple of the half-width. Without it a trail entering
 * almost parallel to an edge produces an unbounded spike.
 */
const MITER_LIMIT = 2.0;

export interface GrooveRibbonTarget {
    /** xyz per vertex, two vertices per point. */
    positions: Float32Array;
    /** Signed position across the ribbon: +1 on one rail, -1 on the other. */
    edges: Float32Array;
    indices: Uint16Array;
    /** Max number of ribbon points (each writes two vertices). */
    maxPoints: number;
}

/**
 * Write the ribbon for `grooveData` into `target` at height `y`.
 * Returns the number of indices to draw.
 */
export function buildGrooveRibbon(
    grooveData: Float32Array | null,
    target: GrooveRibbonTarget,
    halfWidth: number,
    y: number
): number {
    const { positions, edges, indices, maxPoints } = target;
    let verts = 0;
    let indexCount = 0;

    if (!grooveData || grooveData.length < GROOVE_STRIDE * 2) return 0;

    const floatCount = grooveData.length;
    let i = 0;
    while (i < floatCount) {
        let runEnd = i;
        while (runEnd < floatCount && !isNaN(grooveData[runEnd])) {
            runEnd += GROOVE_STRIDE;
        }

        const runPts = (runEnd - i) / GROOVE_STRIDE;
        if (runPts >= 2) {
            // Carried forward so a zero-length step reuses the last real
            // direction instead of collapsing the ribbon to nothing.
            let dx = 0;
            let dy = 0;

            for (let j = 0; j < runPts && verts < maxPoints; j++) {
                const fi = i + j * GROOVE_STRIDE;
                const px = grooveData[fi];
                const py = grooveData[fi + 1];
                const cnx = grooveData[fi + 2];
                const cny = grooveData[fi + 3];

                const ni = j < runPts - 1 ? fi + GROOVE_STRIDE : fi;
                const pi = j < runPts - 1 ? fi : fi - GROOVE_STRIDE;
                const sx = grooveData[ni] - grooveData[pi];
                const sy = grooveData[ni + 1] - grooveData[pi + 1];
                const len = Math.sqrt(sx * sx + sy * sy);
                if (len > 1e-4) {
                    dx = sx / len;
                    dy = sy / len;
                }

                // Ribbon normal: perpendicular to the trail.
                const pnx = -dy;
                const pnz = dx;

                // Slide the cap along the trail until it sits on the zone edge.
                let mx = 0;
                let my = 0;
                if (cnx !== 0 || cny !== 0) {
                    const dn = dx * cnx + dy * cny;
                    if (Math.abs(dn) > 1e-3) {
                        let k = (halfWidth * (pnx * cnx + pnz * cny)) / dn;
                        const lim = halfWidth * MITER_LIMIT;
                        if (k > lim) k = lim;
                        else if (k < -lim) k = -lim;
                        mx = -dx * k;
                        my = -dy * k;
                    }
                }

                const vi = verts * 2 * 3;
                positions[vi] = px + pnx * halfWidth + mx;
                positions[vi + 1] = y;
                positions[vi + 2] = py + pnz * halfWidth + my;
                positions[vi + 3] = px - pnx * halfWidth - mx;
                positions[vi + 4] = y;
                positions[vi + 5] = py - pnz * halfWidth - my;

                const ei = verts * 2;
                edges[ei] = 1;
                edges[ei + 1] = -1;

                if (j > 0) {
                    const v = verts * 2;
                    indices[indexCount] = v - 2;
                    indices[indexCount + 1] = v - 1;
                    indices[indexCount + 2] = v;
                    indices[indexCount + 3] = v - 1;
                    indices[indexCount + 4] = v + 1;
                    indices[indexCount + 5] = v;
                    indexCount += 6;
                }
                verts++;
            }
        }

        i = runEnd + GROOVE_STRIDE;
    }

    return indexCount;
}
