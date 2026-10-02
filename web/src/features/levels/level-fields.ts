import { countryOutline, type GlobeCountry } from "../../core/geo/countries";
import { roundShape } from "./field-smoothing";

/**
 * A level's field: its country's outline in the grid's normalised square
 * ([-1, 1] on each axis, y north), its longer side filling the grid. Its
 * corners are rounded and its narrow bays and spikes smoothed away (see
 * `roundShape`), so a player can slide along every wall; the result is then
 * simplified (Douglas–Peucker) to a quarter of a cell. A small grid gives a
 * simple shape and a big one keeps more of the coast.
 * Baked into `public/levels/fields.json` by `scripts/level-fields.ts`; the
 * engine is the judge of the result (see the Rust test over that file).
 */

/** How much of the grid the longer side spans, leaving the wall a margin. */
export const FIELD_SPAN = 0.97;
/** Corners are rounded to this radius, in cells; bays and spikes narrower
 *  than about twice it go. */
const ROUND_CELLS = 1.25;
/** The rounded outline is simplified to this, in cells. */
const DETAIL_CELLS = 0.25;

type Point = [number, number];

function sqSegDist(p: Point, a: Point, b: Point): number {
    let [x, y] = a;
    let dx = b[0] - x;
    let dy = b[1] - y;
    if (dx !== 0 || dy !== 0) {
        const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
        if (t > 1) [x, y] = b;
        else if (t > 0) [x, y] = [x + dx * t, y + dy * t];
    }
    dx = p[0] - x;
    dy = p[1] - y;
    return dx * dx + dy * dy;
}

/** Douglas–Peucker on an open polyline, ends kept. */
function simplifyLine(pts: Point[], tol2: number): Point[] {
    if (pts.length < 3) return pts;
    let worst = 0;
    let at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
        const d = sqSegDist(pts[i], pts[0], pts[pts.length - 1]);
        if (d > worst) {
            worst = d;
            at = i;
        }
    }
    if (worst <= tol2) return [pts[0], pts[pts.length - 1]];
    const left = simplifyLine(pts.slice(0, at + 1), tol2);
    return [...left.slice(0, -1), ...simplifyLine(pts.slice(at), tol2)];
}

/** A closed ring simplified: split at the point farthest from the first,
 *  each half simplified as a line. */
function simplifyRing(ring: Point[], tol: number): Point[] {
    let far = 0;
    for (let i = 1; i < ring.length; i++) {
        if (sqSegDist(ring[i], ring[0], ring[0]) > sqSegDist(ring[far], ring[0], ring[0])) far = i;
    }
    const a = simplifyLine(ring.slice(0, far + 1), tol * tol);
    const b = simplifyLine([...ring.slice(far), ring[0]], tol * tol);
    return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function cross(o: Point, a: Point, b: Point): number {
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** Do edges that share no corner cross? */
export function selfIntersects(ring: Point[]): boolean {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
        const [a, b] = [ring[i], ring[(i + 1) % n]];
        for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            const [c, d] = [ring[j], ring[(j + 1) % n]];
            if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
        }
    }
    return false;
}

function signedArea(ring: Point[]): number {
    let s = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    return -s / 2;
}

/** The field outline for `country` on a `gridSize` grid, flat x, y pairs,
 *  counter-clockwise, rounded to 1e-4. */
export function fieldOutline(country: GlobeCountry, gridSize: number): number[] {
    const flat = countryOutline(country);
    const raw: Point[] = [];
    for (let i = 0; i < flat.length; i += 2) raw.push([flat[i] * 2 * FIELD_SPAN, flat[i + 1] * 2 * FIELD_SPAN]);
    const ring = roundShape(raw, gridSize, ROUND_CELLS);
    // Halve the simplifying until the simplified ring is still simple.
    let tol = (DETAIL_CELLS * 2) / gridSize;
    let out = simplifyRing(ring, tol);
    while ((out.length < 3 || selfIntersects(out)) && tol > 1e-4) {
        tol /= 2;
        out = simplifyRing(ring, tol);
    }
    if (signedArea(out) < 0) out.reverse();
    return out.flatMap(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
}

/** The baked file's shape. */
interface BakedFields {
    levels: { id: number; outline: number[] }[];
}

let loading: Promise<Map<number, number[]>> | null = null;

/** Every level's baked outline by id, fetched once. */
function loadFields(): Promise<Map<number, number[]>> {
    loading ??= fetch("./levels/fields.json")
        .then(res => {
            if (!res.ok) throw new Error(`level fields: ${res.status}`);
            return res.json() as Promise<BakedFields>;
        })
        .then(baked => new Map(baked.levels.map(l => [l.id, l.outline])))
        .catch(error => {
            loading = null;
            throw error;
        });
    return loading;
}

/** Level `id`'s field outline (normalised, see `fieldOutline`), or null if
 *  the baked file will not load or lacks it. */
export async function levelFieldOutline(id: number): Promise<number[] | null> {
    try {
        return (await loadFields()).get(id) ?? null;
    } catch (error) {
        console.error(error);
        return null;
    }
}
