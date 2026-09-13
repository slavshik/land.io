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

/**
 * Index list for one run, after the points swallowed by an end cap have been
 * dropped. Module scope so a hot path that runs per trail per frame does not
 * allocate; sized to the renderer's own ribbon-point ceiling.
 */
const runIndices = new Int32Array(2048);

/**
 * How far the cap at point `capJ` has to slide along the trail to land on the
 * zone edge, measured toward point `otherJ`. Zero when `capJ` carries no cap.
 *
 * Independent of which way round the two points are given: flipping the
 * direction flips both the ribbon normal and the edge dot product, and the
 * ratio is unchanged. That is what lets the same helper serve a run's opening
 * cap (which looks forward) and its closing one (which looks back).
 */
function miterReach(
    d: Float32Array,
    base: number,
    capJ: number,
    otherJ: number,
    halfWidth: number
): number {
    const c = base + capJ * GROOVE_STRIDE;
    const cnx = d[c + 2];
    const cny = d[c + 3];
    if (cnx === 0 && cny === 0) return 0;

    const o = base + otherJ * GROOVE_STRIDE;
    const sx = d[o] - d[c];
    const sy = d[o + 1] - d[c + 1];
    const len = Math.sqrt(sx * sx + sy * sy);
    if (len < 1e-4) return 0;

    const dx = sx / len;
    const dy = sy / len;
    const dn = dx * cnx + dy * cny;
    if (Math.abs(dn) < 1e-3) return 0;

    const k = (halfWidth * (-dy * cnx + dx * cny)) / dn;
    return Math.min(Math.abs(k), halfWidth * MITER_LIMIT);
}

/** Distance between two points of a run. */
function runPointDistance(d: Float32Array, base: number, aJ: number, bJ: number): number {
    const a = base + aJ * GROOVE_STRIDE;
    const b = base + bJ * GROOVE_STRIDE;
    const sx = d[b] - d[a];
    const sy = d[b + 1] - d[a + 1];
    return Math.sqrt(sx * sx + sy * sy);
}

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

        // Truncate rather than drop a run longer than the scratch list: a
        // shortened groove is a far smaller lie than a missing one.
        const runPts = Math.min((runEnd - i) / GROOVE_STRIDE, runIndices.length);
        if (runPts >= 2) {
            // Drop the waypoints an end cap swallows.
            //
            // The cap slides along the trail to reach the zone edge, by up to
            // MITER_LIMIT half-widths at a glancing crossing. A waypoint nearer
            // than that slide is behind the cap's own corner, and emitting it
            // turns the first quad inside out — a bow tie, which draws as a
            // second layer of shadow over itself. The engine offers such
            // waypoints routinely: a crossing lands anywhere inside a trail
            // segment, so the first waypoint past a boundary can be a hair
            // beyond it.
            //
            // Skipping loses nothing. Any waypoint inside the cap's reach is
            // within one cube of the boundary, and the cap already covers that
            // ground.
            let firstNb = 1;
            while (
                firstNb < runPts - 1 &&
                runPointDistance(grooveData, i, 0, firstNb) <=
                    miterReach(grooveData, i, 0, firstNb, halfWidth)
            ) {
                firstNb++;
            }
            let lastNb = runPts - 2;
            while (
                lastNb > firstNb &&
                runPointDistance(grooveData, i, runPts - 1, lastNb) <=
                    miterReach(grooveData, i, runPts - 1, lastNb, halfWidth)
            ) {
                lastNb--;
            }

            let runCount = 0;
            runIndices[runCount++] = 0;
            for (let j = firstNb; j <= lastNb; j++) runIndices[runCount++] = j;
            runIndices[runCount++] = runPts - 1;

            // Carried forward so a zero-length step reuses the last real
            // direction instead of collapsing the ribbon to nothing.
            let dx = 0;
            let dy = 0;

            for (let j = 0; j < runCount && verts < maxPoints; j++) {
                const fi = i + runIndices[j] * GROOVE_STRIDE;
                const px = grooveData[fi];
                const py = grooveData[fi + 1];
                const cnx = grooveData[fi + 2];
                const cny = grooveData[fi + 3];

                const ni = i + runIndices[j < runCount - 1 ? j + 1 : j] * GROOVE_STRIDE;
                const pi = i + runIndices[j < runCount - 1 ? j : j - 1] * GROOVE_STRIDE;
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
                        // `len` as a second limit: the skip above normally
                        // leaves the neighbour beyond the cap's reach, but a run
                        // whose every point sat inside it has nothing left to
                        // skip to. Stopping the corner at the neighbour costs
                        // some flushness and cannot invert the quad.
                        const lim = Math.min(halfWidth * MITER_LIMIT, len);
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
