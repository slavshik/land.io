/**
 * Bakes the globe's countries from Natural Earth (via the `world-atlas`
 * package, 1:110m) into `public/globe/countries.json`, loaded only when the
 * globe opens. Run with `bun run globe:data`; the output is committed.
 *
 * Format: `{ countries: [{ id, name, polygons }] }`, `id` the ISO 3166-1
 * numeric code world-atlas uses. Each polygon is rings (outer first, then
 * holes) of longitude, latitude pairs in hundredths of a degree, the first
 * pair absolute and the rest deltas from the one before, flattened.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Feature, MultiPolygon, Polygon, Position } from "geojson";

const SCALE = 100;
const source = new URL("../node_modules/world-atlas/countries-110m.json", import.meta.url);
const target = new URL("../public/globe/countries.json", import.meta.url);

const topo = JSON.parse(readFileSync(source, "utf8")) as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const collection = feature(topo, topo.objects.countries);

function encodeRing(ring: Position[]): number[] {
    const out: number[] = [];
    let px = 0;
    let py = 0;
    // GeoJSON repeats the first point at the end; the globe closes rings itself.
    const points = ring.slice(0, -1);
    points.forEach(([lon, lat], i) => {
        const x = Math.round(lon * SCALE);
        const y = Math.round(lat * SCALE);
        out.push(i === 0 ? x : x - px, i === 0 ? y : y - py);
        px = x;
        py = y;
    });
    return out;
}

const countries = collection.features
    .filter((f): f is Feature<Polygon | MultiPolygon, { name: string }> => !!f.geometry)
    .map(f => {
        const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
        return {
            id: String(f.id),
            name: f.properties.name,
            polygons: polys.map(rings => rings.map(encodeRing))
        };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

const json = JSON.stringify({ source: "Natural Earth 1:110m via world-atlas 2", countries });
writeFileSync(target, json + "\n");
console.log(`${countries.length} countries, ${(json.length / 1024).toFixed(0)} KB -> ${target.pathname}`);
