import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2, Vector3 } from "three";
import type { GlobeCountry } from "../../core/geo/countries";

/**
 * Countries as geometry on a unit sphere, so their edges stay sharp at any
 * zoom. Each polygon is triangulated flat in longitude and latitude, then
 * every edge longer than `MAX_EDGE` is halved, again and again, and the
 * result lifted onto the sphere. Whether and where an edge is cut depends on
 * that edge alone, so the two triangles sharing it always cut it the same
 * way and no crack opens between them as the sphere bends them.
 * Every country's vertices are one contiguous run, so recolouring a
 * country touches only its run, and a ray hit's face maps back to it.
 */

/** Ocean sphere radius; land sits just above it to read as raised terrain. */
export const OCEAN_RADIUS = 1;
/** A subtle 1.2% lift gives each continent a little relief over the ocean. */
export const LAND_RADIUS = OCEAN_RADIUS + 0.012;
/** Let the side walls sink below the faceted water mesh to hide tiny gaps. */
const LAND_BASE_RADIUS = OCEAN_RADIUS - 0.004;
/** Lift fine boundary strokes above the curved triangle faces. */
const BORDER_RADIUS = LAND_RADIUS + 0.002;
/** Longest triangle edge, in degrees, before it is halved. */
const MAX_EDGE = 3;

const DEG = Math.PI / 180;

/** A point on the sphere: longitude 0, latitude 0 faces +Z, north is +Y. */
export function toXYZ(lon: number, lat: number, r: number, out = new Vector3()): Vector3 {
    const cl = Math.cos(lat * DEG);
    return out.set(r * cl * Math.sin(lon * DEG), r * Math.sin(lat * DEG), r * cl * Math.cos(lon * DEG));
}

/** Longitudes made continuous (no jump across ±180°), as Vector2(lon, lat).
 *  A ring that goes round a pole gets the pole added, so it fills. */
function unwrap(ring: number[], near?: number): Vector2[] {
    const pts: Vector2[] = [];
    let prev = near ?? ring[0];
    for (let i = 0; i < ring.length; i += 2) {
        let lon = ring[i];
        while (lon - prev > 180) lon -= 360;
        while (lon - prev < -180) lon += 360;
        pts.push(new Vector2(lon, ring[i + 1]));
        prev = lon;
    }
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.abs(last.x - first.x) > 180) {
        const pole = pts.reduce((s, p) => s + p.y, 0) < 0 ? -90 : 90;
        pts.push(new Vector2(last.x, pole), new Vector2(first.x, pole));
    }
    return pts;
}

/** Shoelace area in degree², for picking a country's main polygon. */
function planarArea(pts: Vector2[]): number {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
    return Math.abs(a) / 2;
}

export interface CountryMesh {
    /** Land, every country one run of vertices. */
    land: BufferGeometry;
    /** Coast walls only, grouped by country; shared country borders are absent. */
    sides: BufferGeometry;
    /** Country boundaries and shorelines as fine line segments. */
    borders: BufferGeometry;
    /** Per country: first vertex and vertex count in `land`. */
    runs: [number, number][];
    /** Per country: first side vertex and vertex count in `sides`. */
    sideRuns: [number, number][];
    /** Per country: first face index; a face belongs to the last country
     *  whose first face is not after it. */
    firstFace: number[];
    /** Per country: the middle of its largest polygon, lon/lat degrees, and
     *  that polygon's longer side in degrees of arc, for focusing and the dive. */
    centres: { lon: number; lat: number; span: number }[];
}

export function buildCountryMesh(countries: GlobeCountry[]): CountryMesh {
    // Unwrap each ring once. A shared edge has the same key in either
    // direction, so only coastlines and island shores get a vertical wall.
    const outlines = countries.map(country => country.polygons.map(rings => {
        const outer = unwrap(rings[0]);
        return [outer, ...rings.slice(1).map(ring => unwrap(ring, outer[0].x))];
    }));
    const edgeUse = new Map<string, number>();
    for (const polygons of outlines) {
        for (const rings of polygons) {
            for (const ring of rings) {
                for (let i = 0; i < ring.length; i++) {
                    const a = ring[i];
                    const b = ring[(i + 1) % ring.length];
                    if (Math.abs(a.y) === 90 && Math.abs(b.y) === 90) continue;
                    const key = edgeKey(a, b);
                    edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
                }
            }
        }
    }

    const positions: number[] = [];
    const sidePositions: number[] = [];
    const borderPositions: number[] = [];
    const runs: [number, number][] = [];
    const sideRuns: [number, number][] = [];
    const firstFace: number[] = [];
    const centres: CountryMesh["centres"] = [];
    const v = new Vector3();
    const push = (lon: number, lat: number) => {
        toXYZ(lon, lat, LAND_RADIUS, v);
        positions.push(v.x, v.y, v.z);
    };

    for (let countryIndex = 0; countryIndex < countries.length; countryIndex++) {
        const country = countries[countryIndex];
        const polygons = outlines[countryIndex];
        const start = positions.length / 3;
        firstFace.push(start / 3);
        let best = { area: -1, lon: 0, lat: 0, span: 0 };
        for (const rings of polygons) {
            const [outer, ...holes] = rings;
            const all = [...outer, ...holes.flat()];
            for (const [a, b, c] of ShapeUtils.triangulateShape(outer, holes)) {
                refine(all[a], all[b], all[c], push);
            }
            for (const ring of rings) {
                for (let i = 0; i < ring.length; i++) {
                    const a = ring[i];
                    const b = ring[(i + 1) % ring.length];
                    if (Math.abs(a.y) === 90 && Math.abs(b.y) === 90) continue;
                    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / MAX_EDGE));
                    for (let k = 0; k < steps; k++) {
                        const from = toXYZ(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps, BORDER_RADIUS);
                        const to = toXYZ(a.x + ((b.x - a.x) * (k + 1)) / steps, a.y + ((b.y - a.y) * (k + 1)) / steps, BORDER_RADIUS);
                        borderPositions.push(from.x, from.y, from.z, to.x, to.y, to.z);
                    }
                }
            }
            const area = planarArea(outer);
            if (area > best.area) {
                let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
                for (const p of outer) {
                    minX = Math.min(minX, p.x);
                    maxX = Math.max(maxX, p.x);
                    minY = Math.min(minY, p.y);
                    maxY = Math.max(maxY, p.y);
                }
                // East–west degrees shrink toward the poles: the span is the
                // longer side as seen on the globe, in degrees of arc.
                const lat = (minY + maxY) / 2;
                const across = (maxX - minX) * Math.cos((lat * Math.PI) / 180);
                best = { area, lon: (minX + maxX) / 2, lat, span: Math.max(across, maxY - minY) };
            }
        }
        runs.push([start, positions.length / 3 - start]);
        centres.push({ lon: best.lon, lat: best.lat, span: best.span });

        const sideStart = sidePositions.length / 3;
        for (const rings of polygons) {
            for (const ring of rings) {
                for (let i = 0; i < ring.length; i++) {
                    const a = ring[i];
                    const b = ring[(i + 1) % ring.length];
                    if ((Math.abs(a.y) === 90 && Math.abs(b.y) === 90) || edgeUse.get(edgeKey(a, b)) !== 1) continue;
                    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / MAX_EDGE));
                    for (let k = 0; k < steps; k++) {
                        const from = new Vector2(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps);
                        const to = new Vector2(a.x + ((b.x - a.x) * (k + 1)) / steps, a.y + ((b.y - a.y) * (k + 1)) / steps);
                        pushSideQuad(sidePositions, from, to);
                    }
                }
            }
        }
        sideRuns.push([sideStart, sidePositions.length / 3 - sideStart]);
    }

    const land = new BufferGeometry();
    land.setAttribute("position", new Float32BufferAttribute(positions, 3));
    land.setAttribute("color", new Float32BufferAttribute(new Float32Array(positions.length), 3));
    // Normals point outward from the centre, as on a sphere.
    land.setAttribute("normal", new Float32BufferAttribute(positions.map(p => p / LAND_RADIUS), 3));
    const sides = new BufferGeometry();
    sides.setAttribute("position", new Float32BufferAttribute(sidePositions, 3));
    sides.setAttribute("color", new Float32BufferAttribute(new Float32Array(sidePositions.length), 3));
    sides.computeVertexNormals();
    const borders = new BufferGeometry();
    borders.setAttribute("position", new Float32BufferAttribute(borderPositions, 3));
    return { land, sides, borders, runs, sideRuns, firstFace, centres };
}

/** Stable key for a hundredth-degree point, with longitude wrapped. */
function pointKey(p: Vector2): string {
    const lon = ((Math.round(p.x * 100) + 18000) % 36000 + 36000) % 36000 - 18000;
    return `${lon},${Math.round(p.y * 100)}`;
}

function edgeKey(a: Vector2, b: Vector2): string {
    const ka = pointKey(a);
    const kb = pointKey(b);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/** A vertical wall quad between adjacent points on the shore. */
function pushSideQuad(out: number[], a: Vector2, b: Vector2) {
    const bottomA = toXYZ(a.x, a.y, LAND_BASE_RADIUS);
    const bottomB = toXYZ(b.x, b.y, LAND_BASE_RADIUS);
    const topA = toXYZ(a.x, a.y, LAND_RADIUS);
    const topB = toXYZ(b.x, b.y, LAND_RADIUS);
    for (const p of [bottomA, bottomB, topB, bottomA, topB, topA]) out.push(p.x, p.y, p.z);
}

/** Halfway along an edge: the same point from either end, so neighbours
 *  agree on it exactly. */
function mid(a: Vector2, b: Vector2): Vector2 {
    return new Vector2((a.x + b.x) / 2, (a.y + b.y) / 2);
}

/**
 * Triangle `abc` (lon/lat), its edges longer than `MAX_EDGE` halved until
 * none is, pushed three vertices per triangle. Three long edges make four
 * triangles; two make three; one makes two.
 */
function refine(a: Vector2, b: Vector2, c: Vector2, push: (lon: number, lat: number) => void) {
    const ab = a.distanceTo(b) > MAX_EDGE;
    const bc = b.distanceTo(c) > MAX_EDGE;
    const ca = c.distanceTo(a) > MAX_EDGE;
    if (ab && bc && ca) {
        const [x, y, z] = [mid(a, b), mid(b, c), mid(c, a)];
        refine(a, x, z, push);
        refine(x, b, y, push);
        refine(z, y, c, push);
        refine(x, y, z, push);
    } else if (ab && bc) {
        const [x, y] = [mid(a, b), mid(b, c)];
        refine(x, b, y, push);
        refine(a, x, y, push);
        refine(a, y, c, push);
    } else if (bc && ca) {
        refine(b, c, a, push);
    } else if (ca && ab) {
        refine(c, a, b, push);
    } else if (ab) {
        const x = mid(a, b);
        refine(a, x, c, push);
        refine(x, b, c, push);
    } else if (bc) {
        refine(b, c, a, push);
    } else if (ca) {
        refine(c, a, b, push);
    } else {
        push(a.x, a.y);
        push(b.x, b.y);
        push(c.x, c.y);
    }
}

/** The country a land face belongs to. */
export function countryOfFace(firstFace: number[], face: number): number {
    let lo = 0;
    let hi = firstFace.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (firstFace[mid] <= face) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}
