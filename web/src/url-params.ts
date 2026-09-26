export interface GameParams {
    bots: number;
    gridSize: number | undefined;
    cellSize: number | undefined;
    preserveBuffer?: boolean;
    /** Let bot AI steer and respawn the camera-followed main player. */
    autoplay?: boolean;
    /** Snapshot mode: skip worker, wait for __loadSnapshot() call */
    snapshotMode?: boolean;
    /** Weave overlapping trails into a two-colour checker instead of letting one win. */
    weave?: boolean;
    /** Debug: mark every grid cell the grid says is owned. Shows grid/polygon divergence. */
    cells?: boolean;
    /** Field shape. Absent = the square world; "circle" = a disc filling it. */
    field?: "circle";
}

const DEFAULTS: GameParams = {
    bots: 10,
    gridSize: undefined,
    cellSize: undefined
};

export function parseGameParams(): GameParams {
    const search = new URLSearchParams(window.location.search);
    return {
        bots: clampInt(search.get("bots"), 0, 50, DEFAULTS.bots),
        gridSize: optionalClampInt(search.get("gridSize"), 10, 200),
        cellSize: optionalClampFloat(search.get("cellSize"), 1, 20),
        preserveBuffer: search.has("preserveBuffer"),
        autoplay: search.has("autoplay"),
        snapshotMode: search.has("snapshot"),
        weave: search.has("weave"),
        cells: search.has("cells"),
        field: search.get("field") === "circle" ? "circle" : undefined
    };
}

function clampInt(value: string | null, min: number, max: number, fallback: number): number {
    if (value === null) return fallback;
    const n = parseInt(value, 10);
    if (isNaN(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function optionalClampInt(value: string | null, min: number, max: number): number | undefined {
    if (value === null) return undefined;
    const n = parseInt(value, 10);
    if (isNaN(n)) return undefined;
    return Math.max(min, Math.min(max, n));
}

function optionalClampFloat(value: string | null, min: number, max: number): number | undefined {
    if (value === null) return undefined;
    const n = parseFloat(value);
    if (isNaN(n)) return undefined;
    return Math.max(min, Math.min(max, n));
}
