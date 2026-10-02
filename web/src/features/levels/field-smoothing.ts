/**
 * Rounding a country's outline so a player can slide along all of it.
 *
 * A morphological closing then opening with a disc of radius `r`: bays and
 * notches narrower than about 2r fill in, spikes and necks thinner than that
 * go, and every corner left, in or out, is an arc of radius at least r. Done
 * on a raster (a distance transform makes each pass linear), then traced back
 * into a ring with marching squares. Bake time only; deterministic.
 */

type Point = [number, number];

/** Pixels per grid cell on the raster. */
const PIXELS_PER_CELL = 6;

/** Squared distance to the nearest pixel set in `seed`, per pixel
 *  (Felzenszwalb–Huttenlocher, separable). */
function distanceSq(seed: Uint8Array, w: number, h: number): Float64Array {
    const INF = 1e20;
    const out = new Float64Array(w * h);
    for (let i = 0; i < w * h; i++) out[i] = seed[i] ? 0 : INF;
    const n = Math.max(w, h);
    const f = new Float64Array(n);
    const d = new Float64Array(n);
    const v = new Int32Array(n);
    const z = new Float64Array(n + 1);
    const pass = (len: number) => {
        let k = 0;
        v[0] = 0;
        z[0] = -INF;
        z[1] = INF;
        for (let q = 1; q < len; q++) {
            let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
            while (s <= z[k]) {
                k--;
                s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
            }
            k++;
            v[k] = q;
            z[k] = s;
            z[k + 1] = INF;
        }
        k = 0;
        for (let q = 0; q < len; q++) {
            while (z[k + 1] < q) k++;
            d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
        }
    };
    for (let x = 0; x < w; x++) {
        for (let y = 0; y < h; y++) f[y] = out[y * w + x];
        pass(h);
        for (let y = 0; y < h; y++) out[y * w + x] = d[y];
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) f[x] = out[y * w + x];
        pass(w);
        for (let x = 0; x < w; x++) out[y * w + x] = d[x];
    }
    return out;
}

function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
    const dist = distanceSq(mask, w, h);
    return Uint8Array.from(dist, d => (d <= r * r ? 1 : 0));
}

function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
    const dist = distanceSq(Uint8Array.from(mask, m => 1 - m), w, h);
    return Uint8Array.from(dist, d => (d > r * r ? 1 : 0));
}

/** The largest 4-connected set of pixels, with any holes in it filled. */
function largestSolid(mask: Uint8Array, w: number, h: number): Uint8Array {
    const label = new Int32Array(w * h);
    const stack: number[] = [];
    let best = 0;
    let bestSize = 0;
    let next = 0;
    for (let start = 0; start < w * h; start++) {
        if (!mask[start] || label[start]) continue;
        next++;
        let size = 0;
        label[start] = next;
        stack.push(start);
        while (stack.length) {
            const i = stack.pop()!;
            size++;
            const x = i % w;
            for (const j of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) {
                if (j >= 0 && j < w * h && mask[j] && !label[j]) {
                    label[j] = next;
                    stack.push(j);
                }
            }
        }
        if (size > bestSize) {
            bestSize = size;
            best = next;
        }
    }
    // Background reachable from the border stays out; anything else is a hole.
    const outside = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
        const i = stack.pop()!;
        if (outside[i] || label[i] === best) continue;
        outside[i] = 1;
        const x = i % w;
        for (const j of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) {
            if (j >= 0 && j < w * h && !outside[j] && label[j] !== best) stack.push(j);
        }
    }
    return Uint8Array.from(outside, o => 1 - o);
}

/** The boundary of a solid pixel set as one ring, through edge midpoints
 *  between pixel centres (marching squares). */
function trace(mask: Uint8Array, w: number, h: number): Point[] {
    const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0);
    // Segments keyed by start point, each running with the solid on its left.
    const next = new Map<string, Point>();
    const key = (p: Point) => `${p[0]},${p[1]}`;
    const add = (a: Point, b: Point) => next.set(key(a), b);
    for (let y = -1; y < h; y++) {
        for (let x = -1; x < w; x++) {
            // Corners of the cell between pixel centres (x, y)..(x+1, y+1).
            const bl = at(x, y), br = at(x + 1, y), tr = at(x + 1, y + 1), tl = at(x, y + 1);
            const c = bl | (br << 1) | (tr << 2) | (tl << 3);
            const S: Point = [x + 0.5, y], E: Point = [x + 1, y + 0.5], N: Point = [x + 0.5, y + 1], W: Point = [x, y + 0.5];
            switch (c) {
                case 1: add(W, S); break;
                case 2: add(S, E); break;
                case 3: add(W, E); break;
                case 4: add(E, N); break;
                case 5: add(W, N); add(E, S); break;
                case 6: add(S, N); break;
                case 7: add(W, N); break;
                case 8: add(N, W); break;
                case 9: add(N, S); break;
                case 10: add(N, E); add(S, W); break;
                case 11: add(N, E); break;
                case 12: add(E, W); break;
                case 13: add(E, S); break;
                case 14: add(S, W); break;
            }
        }
    }
    // Follow the longest loop.
    let best: Point[] = [];
    const seen = new Set<string>();
    for (const [startKey, first] of next) {
        if (seen.has(startKey)) continue;
        const loop: Point[] = [];
        let k = startKey;
        let p = first;
        while (!seen.has(k)) {
            seen.add(k);
            const [x, y] = k.split(",").map(Number);
            loop.push([x, y]);
            k = key(p);
            p = next.get(k) ?? p;
        }
        if (loop.length > best.length) best = loop;
    }
    return best;
}

/**
 * `ring` (normalised grid units, a cell being `2 / gridSize`) with every
 * feature narrower than about 2 × `radiusCells` cells closed or opened away
 * and its corners rounded to that radius. Returns a ring at raster
 * resolution, to be simplified.
 */
export function roundShape(ring: Point[], gridSize: number, radiusCells: number): Point[] {
    const px = 2 / gridSize / PIXELS_PER_CELL;
    const r = radiusCells * PIXELS_PER_CELL;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    }
    const pad = Math.ceil(r) + 2;
    const x0 = minX - pad * px;
    const y0 = minY - pad * px;
    const w = Math.ceil((maxX - minX) / px) + 2 * pad;
    const h = Math.ceil((maxY - minY) / px) + 2 * pad;

    // Fill: each row's crossings at pixel-centre height, even-odd.
    let mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        const cy = y0 + (y + 0.5) * px;
        const xs: number[] = [];
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [ax, ay] = ring[i];
            const [bx, by] = ring[j];
            if (ay > cy !== by > cy) xs.push(ax + ((cy - ay) * (bx - ax)) / (by - ay));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const from = Math.max(0, Math.ceil((xs[k] - x0) / px - 0.5));
            const to = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / px - 0.5));
            for (let x = from; x <= to; x++) mask[y * w + x] = 1;
        }
    }

    mask = erode(dilate(mask, w, h, r), w, h, r); // close: bays and notches fill
    mask = dilate(erode(mask, w, h, r), w, h, r); // open: spikes and necks go
    mask = largestSolid(mask, w, h);
    return trace(mask, w, h).map(([x, y]) => [x0 + (x + 0.5) * px, y0 + (y + 0.5) * px]);
}
