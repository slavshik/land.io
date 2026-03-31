export interface GameParams {
    bots: number;
    gridSize: number | undefined;
    cellSize: number | undefined;
    preserveBuffer?: boolean;
    /** Snapshot mode: skip worker, wait for __loadSnapshot() call */
    snapshotMode?: boolean;
    /** Weave overlapping trails into a two-colour checker instead of letting one win. */
    weave?: boolean;
    /** Debug: mark every grid cell the grid says is owned. Shows grid/polygon divergence. */
    cells?: boolean;
    /** Field shape. Absent = the square world; "circle" = a disc filling it. */
    field?: "circle";
    /** Multiplayer mode: connect to Nakama server instead of local worker. */
    multiplayer?: boolean;
    /** Nakama server host (default: localhost). */
    serverHost?: string;
    /** Nakama server port (default: 7350). */
    serverPort?: number;
    /** Match ID to join (if omitted, creates a new match). */
    matchId?: string;
    /** Bot mode: local player is controlled by bot AI (debug). */
    botMode?: boolean;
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
        snapshotMode: search.has("snapshot"),
        weave: search.has("weave"),
        cells: search.has("cells"),
        field: search.get("field") === "circle" ? "circle" : undefined,
        multiplayer: search.has("mp") || search.has("multiplayer"),
        serverHost: search.get("serverHost") ?? undefined,
        serverPort: optionalClampInt(search.get("serverPort"), 1, 65535),
        matchId: search.get("matchId") ?? undefined,
        botMode: search.has("bot"),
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
