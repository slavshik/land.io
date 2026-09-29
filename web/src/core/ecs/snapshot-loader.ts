import { Position, Steering, PlayerData, Trail, Zone } from "./components";
import type { GameWorld } from "./world";
import { playerColor } from "../identity/colors";

/** Shape of the Rust GameSnapshot JSON */
export interface GameSnapshot {
    grid: {
        size: number;
        cell_size: number;
        cells: number[];
    };
    spawn_counter: number;
    players: PlayerSnapshot[];
    /** Absent in snapshots older than the field, which were all square. */
    field?: { points: [number, number][]; area: number } | null;
}

interface PlayerSnapshot {
    transform: { x: number; y: number; prev_x: number; prev_y: number; angle: number };
    steering: { target_angle: number; speed: number; moving: boolean };
    state: {
        id: number;
        alive: boolean;
        outside_zone: boolean;
        spawn_seed: number;
        dying_timer: number;
    };
    trail: {
        points: [number, number][];
        cumulative_length: number;
        anchor: [number, number] | null;
    };
    zone: { points: [number, number][]; area: number; owner: number; head: [number, number] };
    bot_ai: unknown | null;
    is_human: boolean;
}

/**
 * Load a snapshot directly into the ECS world, bypassing the worker/WASM.
 * Populates all ECS components and data stores so render systems can draw immediately.
 */
export function loadSnapshot(world: GameWorld, snapshot: GameSnapshot) {
    // Build zone polygon map for point-in-polygon groove computation
    const zonePolygons = new Map<number, [number, number][]>();
    for (const player of snapshot.players) {
        if (player.zone.points.length >= 3) {
            zonePolygons.set(player.state.id, player.zone.points);
        }
    }

    for (const player of snapshot.players) {
        const id = player.state.id;
        const color = playerColor(id);
        const eid = world.ensurePlayer(id, color);

        if (id === 1) {
            world.setCameraTarget(eid);
        }

        // Position
        Position.x[eid] = player.transform.x;
        Position.y[eid] = player.transform.y;

        // Steering
        Steering.angle[eid] = player.transform.angle;

        // PlayerData
        PlayerData.id[eid] = id;
        PlayerData.alive[eid] = player.state.alive ? 1 : 0;
        PlayerData.color[eid] = color;
        PlayerData.dyingProgress[eid] =
            player.state.dying_timer >= 0
                ? 1.0 - Math.max(0, Math.min(1, player.state.dying_timer / 0.3))
                : 0;
        // Snapshots draw trails whole: their buffer has no anchor stub, so
        // the engine's arc lengths would land a little off.
        PlayerData.cutAt[eid] = -1;

        // Trail data
        const trailPts = player.trail.points;
        if (trailPts.length > 0) {
            const flat = new Float32Array(trailPts.length * 2);
            for (let i = 0; i < trailPts.length; i++) {
                flat[i * 2] = trailPts[i][0];
                flat[i * 2 + 1] = trailPts[i][1];
            }
            world.trailData.set(eid, flat);
            Trail.pointCount[eid] = trailPts.length;

            // Compute groove: trail segments over foreign zones
            const groove = computeGroove(flat, trailPts.length, id, zonePolygons);
            if (groove) {
                world.grooveData.set(eid, groove);
            }
        } else {
            world.trailData.delete(eid);
            Trail.pointCount[eid] = 0;
        }

        // Zone data
        const zonePts = player.zone.points;
        if (zonePts.length >= 3) {
            const flat = new Float32Array(zonePts.length * 2);
            for (let i = 0; i < zonePts.length; i++) {
                flat[i * 2] = zonePts[i][0];
                flat[i * 2 + 1] = zonePts[i][1];
            }
            world.zoneData.set(eid, flat);
            Zone.pointCount[eid] = zonePts.length;
            Zone.dirty[eid] = 1;
        } else {
            world.zoneData.delete(eid);
            Zone.pointCount[eid] = 0;
            Zone.dirty[eid] = 1;
        }
    }
}

/**
 * Compute groove data by finding exact intersections between trail segments
 * and zone polygon edges. At each intersection, a helper point is inserted
 * slightly inside the zone along the edge inward normal, so the groove ribbon
 * cap aligns with the zone polygon edge.
 */
export function computeGroove(
    trailBuf: Float32Array,
    pointCount: number,
    playerId: number,
    zonePolygons: Map<number, [number, number][]>
): Float32Array | null {
    if (pointCount < 2) return null;

    const foreignPolys: { poly: [number, number][] }[] = [];
    for (const [owner, poly] of zonePolygons) {
        if (owner !== playerId) foreignPolys.push({ poly });
    }

    function isForeign(x: number, y: number): boolean {
        for (const { poly } of foreignPolys) {
            if (pointInPolygon(x, y, poly)) return true;
        }
        return false;
    }

    function edgeInwardNormal(poly: [number, number][], edgeIdx: number): [number, number] {
        const e0 = poly[edgeIdx];
        const e1 = poly[(edgeIdx + 1) % poly.length];
        const tx = e1[0] - e0[0],
            ty = e1[1] - e0[1];
        const len = Math.sqrt(tx * tx + ty * ty);
        if (len < 1e-8) return [0, 0];
        let nx = -ty / len,
            ny = tx / len;
        const mx = (e0[0] + e1[0]) * 0.5 + nx * 0.01;
        const my = (e0[1] + e1[1]) * 0.5 + ny * 0.01;
        if (!pointInPolygon(mx, my, poly)) {
            nx = -nx;
            ny = -ny;
        }
        return [nx, ny];
    }

    type PolyHit = [number, number, number]; // [t, polyIdx, edgeIdx]
    // Four floats per point — x, y, cap_nx, cap_ny — and a NaN quad between
    // runs. MUST match `update_render_buffer` (crates/engine/src/engine/render.rs) and
    // `RenderBuffer::groove_buffers`.
    //
    // This function is a reimplementation of the Rust groove pass that exists
    // only because snapshots are write-only — Rust can serialise a game but not
    // load one, so snapshot mode rebuilds the groove in JS. The two copies once
    // drifted (an edge epsilon of 0.17 here, 0.5 there), which meant the groove
    // screenshot baselines were generated from geometry the game never renders.
    // See docs/RENDER-ZFIGHT.md. Keep them in step.
    const SEP = [NaN, NaN, NaN, NaN];
    const out: number[] = [];
    let inRun = false;

    for (let seg = 0; seg < pointCount - 1; seg++) {
        const ax = trailBuf[seg * 2];
        const ay = trailBuf[seg * 2 + 1];
        const bx = trailBuf[(seg + 1) * 2];
        const by = trailBuf[(seg + 1) * 2 + 1];

        // Find all intersections with edge info
        const hits: PolyHit[] = [];
        for (let pi = 0; pi < foreignPolys.length; pi++) {
            const poly = foreignPolys[pi].poly;
            for (let ei = 0; ei < poly.length; ei++) {
                const ej = (ei + 1) % poly.length;
                const t = segSegT(
                    ax,
                    ay,
                    bx,
                    by,
                    poly[ei][0],
                    poly[ei][1],
                    poly[ej][0],
                    poly[ej][1]
                );
                if (t !== null) hits.push([t, pi, ei]);
            }
        }
        hits.sort((a, b) => a[0] - b[0]);

        let prevT = 0;
        let prevInside = isForeign(ax, ay);

        for (const [t, pi, ei] of hits) {
            if (t <= prevT + 1e-6 || t >= 1 - 1e-6) continue;
            const ix = ax + (bx - ax) * t;
            const iy = ay + (by - ay) * t;
            const [nx, ny] = edgeInwardNormal(foreignPolys[pi].poly, ei);

            if (prevInside) {
                // Leaving the zone: close the run on the boundary.
                if (!inRun) {
                    if (out.length > 0) out.push(...SEP);
                    const sx = ax + (bx - ax) * prevT;
                    const sy = ay + (by - ay) * prevT;
                    out.push(sx, sy, 0, 0);
                }
                out.push(ix, iy, nx, ny);
                inRun = false;
            } else {
                // Entering the zone: open the run on the boundary.
                if (out.length > 0) out.push(...SEP);
                out.push(ix, iy, nx, ny);
                inRun = true;
            }

            prevT = t;
            prevInside = !prevInside;
        }

        // Final sub-segment. A trail waypoint is never on a zone boundary, so
        // these points carry no cap.
        const endInside = isForeign(bx, by);
        if (prevInside) {
            if (!inRun) {
                if (out.length > 0) out.push(...SEP);
                inRun = true;
                const sx = ax + (bx - ax) * prevT;
                const sy = ay + (by - ay) * prevT;
                out.push(sx, sy, 0, 0);
            }
            out.push(bx, by, 0, 0);
            if (!endInside) inRun = false;
        } else if (endInside) {
            if (out.length > 0) out.push(...SEP);
            out.push(bx, by, 0, 0);
            inRun = true;
        }
    }

    return out.length > 0 ? new Float32Array(out) : null;
}

/**
 * Segment-segment intersection. Returns t along segment AB where it crosses CD,
 * or null if no intersection. Both t and u must be in (0, 1).
 */
function segSegT(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number
): number | null {
    const abx = bx - ax,
        aby = by - ay;
    const cdx = dx - cx,
        cdy = dy - cy;
    const denom = abx * cdy - aby * cdx;
    if (Math.abs(denom) < 1e-10) return null;
    const t = ((cx - ax) * cdy - (cy - ay) * cdx) / denom;
    const u = ((cx - ax) * aby - (cy - ay) * abx) / denom;
    if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) return t;
    return null;
}

/** Ray-casting point-in-polygon test */
function pointInPolygon(px: number, py: number, poly: [number, number][]): boolean {
    if (poly.length < 3) return false;
    let inside = false;
    let prev = poly[poly.length - 1];
    for (const next of poly) {
        if (next[1] > py !== prev[1] > py) {
            if (px - next[0] < ((py - next[1]) * (prev[0] - next[0])) / (prev[1] - next[1])) {
                inside = !inside;
            }
        }
        prev = next;
    }
    return inside;
}
