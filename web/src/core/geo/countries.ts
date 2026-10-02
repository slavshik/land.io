/**
 * The world's countries, from `public/globe/countries.json` (baked by
 * `scripts/globe-data.ts`): for the globe and for country outlines. Fetched
 * on first use, then kept.
 */
export interface GlobeCountry {
    id: string;
    name: string;
    /** Polygons of rings (outer first, then holes) of lon, lat degree pairs. */
    polygons: number[][][];
}

/** The baked file's shape. */
export interface BakedCountries {
    countries: { id: string; name: string; polygons: number[][][] }[];
}

const URL = "./globe/countries.json";

/** Undo the bake's delta encoding in hundredths of a degree. */
function decodeRing(ring: number[]): number[] {
    const out = new Array<number>(ring.length);
    let x = 0;
    let y = 0;
    for (let i = 0; i < ring.length; i += 2) {
        x = i === 0 ? ring[i] : x + ring[i];
        y = i === 0 ? ring[i + 1] : y + ring[i + 1];
        out[i] = x / 100;
        out[i + 1] = y / 100;
    }
    return out;
}

/** The baked file, decoded to degrees. */
export function decodeCountries(baked: BakedCountries): GlobeCountry[] {
    return baked.countries.map(c => ({ id: c.id, name: c.name, polygons: c.polygons.map(p => p.map(decodeRing)) }));
}

let loading: Promise<GlobeCountry[]> | null = null;

export function loadCountries(): Promise<GlobeCountry[]> {
    loading ??= fetch(URL)
        .then(res => {
            if (!res.ok) throw new Error(`globe data: ${res.status}`);
            return res.json() as Promise<BakedCountries>;
        })
        .then(decodeCountries)
        .catch(error => {
            loading = null;
            throw error;
        });
    return loading;
}

/**
 * A country's largest polygon as a flat outline, x east and y north, in units
 * of its longer side (so it spans 1 that way), centred on the origin.
 * Longitude is scaled by the cosine of the middle latitude, which keeps the
 * shape true for a country-sized area.
 */
export function countryOutline(country: GlobeCountry): number[] {
    let best: number[] = [];
    let bestArea = -1;
    for (const rings of country.polygons) {
        const ring = rings[0];
        let a = 0;
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
            a += (ring[j] + ring[i]) * (ring[j + 1] - ring[i + 1]);
        }
        if (Math.abs(a) > bestArea) {
            bestArea = Math.abs(a);
            best = ring;
        }
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < best.length; i += 2) {
        minY = Math.min(minY, best[i + 1]);
        maxY = Math.max(maxY, best[i + 1]);
    }
    const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
    const flat = best.map((v, i) => (i % 2 === 0 ? v * k : v));
    for (let i = 0; i < flat.length; i += 2) {
        minX = Math.min(minX, flat[i]);
        maxX = Math.max(maxX, flat[i]);
    }
    const size = Math.max(maxX - minX, maxY - minY) || 1;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return flat.map((v, i) => (i % 2 === 0 ? (v - cx) / size : (v - cy) / size));
}
