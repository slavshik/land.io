/**
 * Where the trail meets the player's cube.
 *
 * Two artifacts live at this seam, and they pull in opposite directions.
 *
 * The ribbon's head point is the player's position, which is also the cube's
 * centre. At full width that put a cube-wide ribbon half a cube deep inside the
 * cube, at `TRAIL_HEIGHT` just above its floor — coincident with the cube's
 * side faces and a hair off its bottom — and a patch of trail showed through
 * the cube's bottom edge.
 *
 * Stopping the ribbon at the cube's trailing face fixed that and broke the
 * other end: the end cap is square to the *ribbon* while the trailing face is
 * square to the *facing*, so during a turn a wedge of background opens between
 * them, plainly visible by 30 degrees of mismatch.
 *
 * What satisfies both is a tapered head: the centre-line reaches the player's
 * position — the one point inside the cube at every rotation, so no gap can
 * open — but arrives at zero width and widens to full width by the trailing
 * face, so the part inside the cube is far narrower than the cube and stays
 * hidden.
 *
 * Checked on the geometry, not on pixels, having tried it the other way round:
 * cube and trail always share an antialiased seam, both the good and the bad
 * version hug the silhouette's bottom edge and reach only two or three pixels
 * in, and the pixel counts that do separate them do so by a factor that depends
 * on the rasterizer and the camera distance.
 */
import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, "../fixtures");

const CUBE_SIZE = 1.0;
const HALF = CUBE_SIZE / 2;
const EPS = 1e-3;

const scenes = [
    ["straight", "snapshot-cube-seam-straight.json"],
    ["diagonal", "snapshot-cube-seam-diagonal.json"],
    ["corner", "snapshot-cube-seam-corner.json"],
    ["mid-turn", "snapshot-cube-seam-turn.json"]
] as const;

interface Probe {
    points: number;
    /** Distance from the player to where the ribbon's centre-line ends. */
    headToPlayer: number;
    /**
     * Worst amount by which the ribbon is wider, inside the cube, than the
     * wedge it is supposed to be: `halfWidth - distanceFromPlayer`, over the
     * points nearer the player than the trailing face. Zero for a clean taper,
     * half a cube for a ribbon that runs to the player at full width.
     */
    widthExcessInsideCube: number;
    /** Distance back from the player at which the ribbon first reaches full width. */
    fullWidthAt: number;
}

for (const [name, fixture] of scenes) {
    test(`the trail meets the cube without a gap or a sliver — ${name}`, async ({ page }) => {
        const snapshot = JSON.parse(fs.readFileSync(path.join(fixturesDir, fixture), "utf8"));

        await page.goto("/?preserveBuffer&snapshot");
        await page.waitForFunction(() => (window as any).__snapshotReady === true, null, {
            timeout: 10_000
        });
        await page.evaluate(s => (window as any).__loadSnapshot(s), snapshot);

        const probe: Probe = await page.evaluate(
            ([half]) => {
                const world = (window as any).__world;
                const eid = [...world.cubes.keys()][0];
                const cube = world.cubes.get(eid);
                const vis = world.trails.get(eid);

                const pos = vis.trailPositions.array as Float32Array;
                const indexCount = vis.trailMesh.geometry.drawRange.count;
                const points = indexCount > 0 ? indexCount / 6 + 1 : 0;

                // Each ribbon point wrote two rail vertices; the centre-line runs
                // through their midpoints and the half-width is half their spacing.
                const at = (i: number) => {
                    const a = i * 6;
                    const b = a + 3;
                    return {
                        x: (pos[a] + pos[b]) / 2,
                        z: (pos[a + 2] + pos[b + 2]) / 2,
                        halfWidth: Math.hypot(pos[a] - pos[b], pos[a + 2] - pos[b + 2]) / 2
                    };
                };
                const dist = (p: { x: number; z: number }) =>
                    Math.hypot(p.x - cube.position.x, p.z - cube.position.z);

                const head = at(points - 1);
                let widthExcessInsideCube = 0;
                for (let i = 0; i < points; i++) {
                    const p = at(i);
                    const d = dist(p);
                    if (d >= half) continue;
                    widthExcessInsideCube = Math.max(widthExcessInsideCube, p.halfWidth - d);
                }
                let fullWidthAt = Infinity;
                for (let i = points - 1; i >= 0; i--) {
                    const p = at(i);
                    if (p.halfWidth >= half - 1e-4) {
                        fullWidthAt = dist(p);
                        break;
                    }
                }

                return {
                    points,
                    headToPlayer: dist(head),
                    widthExcessInsideCube,
                    fullWidthAt
                };
            },
            [HALF]
        );

        console.log(`[cube seam ${name}]`, JSON.stringify(probe));

        expect(probe.points).toBeGreaterThan(2);

        // Reaches the player: the only point inside the cube whichever way the
        // cube is turned, so a turn cannot open a gap at the seam.
        expect(probe.headToPlayer).toBeLessThanOrEqual(EPS);

        // And stays inside the wedge on the way in, so nothing under the cube
        // is wider than the cube. A ribbon running to the player at full width
        // scores half a cube here — that is the sliver through the bottom edge.
        expect(probe.widthExcessInsideCube).toBeLessThanOrEqual(EPS);

        // Full width by the trailing face at the latest, so the wedge inside
        // the cube stays narrower than the cube.
        expect(probe.fullWidthAt).toBeLessThanOrEqual(HALF + EPS);
    });
}
