/**
 * The groove is the shadow a trail casts on a foreign zone it is crossing, and
 * the bug players reported was that it flickers: driving straight across
 * somebody else's territory, the shadow blinks in and out several times a
 * second.
 *
 * The three screenshot tests named "groove …" in `snapshot-render.spec.ts` do
 * not catch this, and cannot. Two reasons: a single frame cannot show a
 * temporal defect at all, and the groove is about 1% of the frame — with the
 * groove rendered fully invisible those tests still pass, verified by setting
 * its opacity to zero. So the gate for this lives here instead, on the rule
 * that actually had the bug, with no browser involved.
 *
 * The trail geometry below is what the engine really produces. `Trail::add_point`
 * merges a collinear step into the previous waypoint instead of appending, and
 * `Trail::write_to_buffer` then drops the live head when it coincides with that
 * waypoint — so while a player drives straight, the buffer alternates between
 * two and three points every couple of frames. That alternation is what the old
 * "taper the run's first and last point to zero width" rule turned into a
 * ribbon that swung between a full-width band and a hairline wedge.
 */
import { test, expect } from "@playwright/test";
import { buildGrooveRibbon, GROOVE_STRIDE } from "../../src/features/trails/groove-ribbon";
import { computeGroove } from "../../src/core/ecs/snapshot-loader";

const HALF_WIDTH = 0.5 / (1 - 0.3 * 0.5); // GROOVE_HALF_WIDTH in trail-render.ts
const SPEED = 8.0; // PLAYER_SPEED
const DT = 0.017;
const SAMPLE_DIST = 0.3; // TRAIL_SAMPLE_DIST

function target(maxPoints = 2048) {
    return {
        positions: new Float32Array(maxPoints * 6),
        edges: new Float32Array(maxPoints * 2),
        indices: new Uint16Array(maxPoints * 6),
        maxPoints
    };
}

/** Area of the ribbon the builder produced, by summing its triangles. */
function ribbonArea(t: ReturnType<typeof target>, indexCount: number): number {
    let area = 0;
    for (let i = 0; i < indexCount; i += 3) {
        const a = t.indices[i] * 3;
        const b = t.indices[i + 1] * 3;
        const c = t.indices[i + 2] * 3;
        // x/z — the ribbon is flat in y.
        const ax = t.positions[a];
        const az = t.positions[a + 2];
        const bx = t.positions[b];
        const bz = t.positions[b + 2];
        const cx = t.positions[c];
        const cz = t.positions[c + 2];
        area += Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) * 0.5;
    }
    return area;
}

/**
 * The trail buffer the engine would hand the renderer after the player has
 * travelled `distance` units due +x from `startX`, reproducing the collinear
 * merge and the dropped head.
 */
function straightTrail(startX: number, y: number, distance: number): Float32Array {
    const committed = Math.floor(distance / SAMPLE_DIST) * SAMPLE_DIST;
    const pts = [startX, y, startX + committed, y];
    if (distance - committed > 1e-4) pts.push(startX + distance, y);
    return new Float32Array(pts);
}

/** A square zone, counter-clockwise. */
function zone(x0: number, y0: number, x1: number, y1: number): [number, number][] {
    return [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1]
    ];
}

test("the groove keeps a steady area while the trail grows across a zone", () => {
    const zones = new Map<number, [number, number][]>([[2, zone(10, -6, 40, 6)]]);

    let prev = -1;
    let worstJump = 0;
    let overBudget = 0;
    let frames = 0;

    // One tick of travel is all a ribbon may legitimately gain.
    const budget = SPEED * DT * HALF_WIDTH * 2 * 1.05;

    for (let frame = 0; frame < 200; frame++) {
        const distance = SPEED * DT * frame;
        const trail = straightTrail(0, 0, distance);
        const groove = computeGroove(trail, trail.length / 2, 1, zones);
        const t = target();
        const area = ribbonArea(t, buildGrooveRibbon(groove, t, HALF_WIDTH, 0.755));

        // Only compare once the trail is inside the zone and still inside it.
        if (distance > 12 && distance < 38) {
            if (prev >= 0) {
                const jump = Math.abs(area - prev);
                worstJump = Math.max(worstJump, jump);
                if (jump > budget) overBudget++;
                frames++;
            }
            prev = area;
        }
    }

    expect(frames).toBeGreaterThan(100);
    // The rule this replaced scored 113 of 171 frames over budget with a worst
    // jump of 13.66 units² — it flushed the whole groove to zero area and back
    // every second or third frame.
    expect(overBudget).toBe(0);
    expect(worstJump).toBeLessThan(budget);
});

test("the groove keeps the trail's width all the way across a zone", () => {
    const zones = new Map<number, [number, number][]>([[2, zone(10, -6, 40, 6)]]);
    const trail = straightTrail(0, 0, 25);
    const groove = computeGroove(trail, trail.length / 2, 1, zones);
    expect(groove).not.toBeNull();

    const t = target();
    const indexCount = buildGrooveRibbon(groove, t, HALF_WIDTH, 0.755);
    expect(indexCount).toBeGreaterThan(0);

    // Every ribbon point must be the full width apart. A taper anywhere — the
    // torn-looking entry and exit — shows up as a rail gap under full width.
    const points = indexCount / 6 + 1;
    for (let i = 0; i < points; i++) {
        const a = i * 6;
        const dx = t.positions[a] - t.positions[a + 3];
        const dz = t.positions[a + 2] - t.positions[a + 5];
        expect(Math.hypot(dx, dz)).toBeCloseTo(HALF_WIDTH * 2, 3);
    }
});

test("the groove is cut flush with the zone edge it crosses", () => {
    // A zone whose left edge is a 45° diagonal, so a square cap across the
    // trail would visibly overhang it.
    const diagonal: [number, number][] = [
        [10, -10],
        [30, 10],
        [40, 10],
        [40, -10]
    ];
    const zones = new Map<number, [number, number][]>([[2, diagonal]]);
    const trail = new Float32Array([0, 2, 35, 2]);
    const groove = computeGroove(trail, 2, 1, zones);
    expect(groove).not.toBeNull();

    // First point of the run carries the edge normal; both its rail vertices
    // must land on the edge line through (10,-10)-(30,10).
    expect(groove![2] === 0 && groove![3] === 0).toBe(false);

    const t = target();
    buildGrooveRibbon(groove, t, HALF_WIDTH, 0.755);

    // Signed distance from the edge line, whose normal is (-1, 1)/sqrt(2).
    const distToEdge = (x: number, z: number) => (-(x - 10) + (z - -10)) / Math.SQRT2;
    expect(distToEdge(t.positions[0], t.positions[2])).toBeCloseTo(0, 3);
    expect(distToEdge(t.positions[3], t.positions[5])).toBeCloseTo(0, 3);
});

test("a groove buffer with a NaN separator produces two disconnected runs", () => {
    // Two zones with a gap: the trail leaves one and enters the other.
    const zones = new Map<number, [number, number][]>([
        [2, zone(5, -6, 15, 6)],
        [3, zone(25, -6, 35, 6)]
    ]);
    const trail = new Float32Array([0, 0, 40, 0]);
    const groove = computeGroove(trail, 2, 1, zones)!;
    expect(groove).not.toBeNull();

    let separators = 0;
    for (let i = 0; i < groove.length; i += GROOVE_STRIDE) {
        if (isNaN(groove[i])) separators++;
    }
    expect(separators).toBe(1);

    // Four points, two runs, one quad each — no triangle bridging the gap.
    const t = target();
    expect(buildGrooveRibbon(groove, t, HALF_WIDTH, 0.755)).toBe(12);
});

test("a waypoint just inside the boundary does not fold the end cap", () => {
    // The cap slides along the trail until it reaches the zone edge. At an
    // oblique entry that slide is nearly a full half-width, so a trail waypoint
    // sitting closer than that gets overtaken by the cap's own corner and the
    // first quad turns inside out — a bow tie, drawn as a second layer of
    // shadow over itself.
    //
    // A waypoint collinear with the crossing changes nothing about the shape
    // the groove should have, so the ribbon's area must not move. The edge runs
    // at 45 degrees from (10,-10) to (30,10); a trail along y=2 crosses it at
    // x=22, and the cap has to slide a full half-width to meet it.
    const diagonal: [number, number][] = [
        [10, -10],
        [30, 10],
        [40, 10],
        [40, -10]
    ];
    const zones = new Map<number, [number, number][]>([[2, diagonal]]);

    const plain = new Float32Array([0, 2, 35, 2]);
    const t0 = target();
    const baseline = ribbonArea(
        t0,
        buildGrooveRibbon(computeGroove(plain, 2, 1, zones), t0, HALF_WIDTH, 0.755)
    );
    expect(baseline).toBeGreaterThan(0);

    for (const gap of [0.05, 0.1, 0.2, 0.4]) {
        const withWaypoint = new Float32Array([0, 2, 22 + gap, 2, 35, 2]);
        const t = target();
        const area = ribbonArea(
            t,
            buildGrooveRibbon(computeGroove(withWaypoint, 3, 1, zones), t, HALF_WIDTH, 0.755)
        );
        expect(area, `collinear waypoint ${gap} inside the zone`).toBeCloseTo(baseline, 3);
    }
});
