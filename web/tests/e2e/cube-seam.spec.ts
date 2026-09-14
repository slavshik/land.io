/**
 * Where the trail meets the player's cube.
 *
 * The trail's head point is the player's position, which is also the cube's
 * centre — so the ribbon used to run half a cube deep into the cube's own
 * volume, one cube-width wide (exactly the cube's width) at `TRAIL_HEIGHT`, a
 * hair above the cube's floor. Three coincidences, each a depth comparison too
 * close to call, and the visible result was a patch of trail drawn over the
 * cube's bottom edge.
 *
 * This is checked on the geometry rather than on pixels, after trying it the
 * other way round. A rendered check cannot separate the two states cleanly:
 * cube and trail always share an antialiased seam, the broken version's
 * intrusion also hugs the silhouette's bottom edge, and both therefore reach
 * only two or three pixels in. Pixel counts do separate them — 49 against 21 —
 * but only by a factor that depends on the rasterizer and the camera distance,
 * which is not a threshold worth trusting in CI.
 *
 * The geometric statement has neither problem, and is what was actually meant:
 * no part of the ribbon may be inside the cube, and the ribbon must still reach
 * the cube rather than stopping short of it.
 */
import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, "../fixtures");

const CUBE_SIZE = 1.0;
const HALF = CUBE_SIZE / 2;
/** Touching the cube's face is the goal; this is float slack, not tolerance. */
const EPS = 1e-3;

const scenes = [
    ["straight", "snapshot-cube-seam-straight.json"],
    ["diagonal", "snapshot-cube-seam-diagonal.json"],
    ["corner", "snapshot-cube-seam-corner.json"]
] as const;

interface Probe {
    vertices: number;
    /** How far the ribbon's centre-line ends up inside the cube's footprint, world units. */
    headInsideCube: number;
    /** Distance from the player to the centre of the ribbon's end cap, world units. */
    endCapToPlayer: number;
}

for (const [name, fixture] of scenes) {
    test(`the trail stops at the cube instead of running through it — ${name}`, async ({
        page
    }) => {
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

                const cx = cube.position.x;
                const cz = cube.position.z;
                // Undo the cube's Y rotation to test against an axis-aligned box.
                const a = -cube.rotation.y;
                const cos = Math.cos(a);
                const sin = Math.sin(a);

                const pos = vis.trailPositions.array as Float32Array;
                const indexCount = vis.trailMesh.geometry.drawRange.count;
                const vertices = indexCount > 0 ? (indexCount / 6 + 1) * 2 : 0;

                // Measure the centre-line, not the vertices. A vertex test
                // looks clean while being blind to exactly this bug: the
                // ribbon running to the player's own position has its end-cap
                // corners at (0, +/-half), sitting *on* the box boundary with
                // nothing strictly inside it, while the quad's face sweeps
                // straight through the cube.
                const a0 = (vertices - 2) * 3;
                const b0 = (vertices - 1) * 3;
                const mx = (pos[a0] + pos[b0]) / 2 - cx;
                const mz = (pos[a0 + 2] + pos[b0 + 2]) / 2 - cz;
                // Rotate into the cube's frame. Three.js Y-rotation sends
                // local (x, z) to (x cos + z sin, -x sin + z cos).
                const lx = mx * cos + mz * sin;
                const lz = -mx * sin + mz * cos;
                // Penetration along whichever axis is shallowest — the
                // separating axis. Zero once the end sits on a face.
                const inside = Math.min(half - Math.abs(lx), half - Math.abs(lz));
                return {
                    vertices,
                    headInsideCube: Math.max(0, inside),
                    endCapToPlayer: Math.hypot(mx, mz)
                };
            },
            [HALF]
        );

        console.log(`[cube seam ${name}]`, JSON.stringify(probe));

        expect(probe.vertices).toBeGreaterThan(4);

        // Nothing inside the cube. Before the fix the ribbon ran to the player's
        // own position, which is the cube's centre — a full half-cube in.
        expect(probe.headInsideCube).toBeLessThanOrEqual(EPS);

        // And it must still reach the cube: trimming too far would leave a gap
        // between the ribbon's end and the cube's trailing face. The end cap's
        // midpoint lands on that face, half a cube behind the player. (Its two
        // corners are further out, at half a cube diagonally — which is why
        // this measures the midpoint and not the nearest vertex.)
        expect(probe.endCapToPlayer).toBeCloseTo(HALF, 3);
    });
}
