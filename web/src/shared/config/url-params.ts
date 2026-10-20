export interface GameParams {
    bots: number;
    gridSize: number | undefined;
    cellSize: number | undefined;
    preserveBuffer?: boolean;
    /** Let bot AI steer and respawn the camera-followed main player. */
    autoplay?: boolean;
    /** Skip the lobby: play at once and respawn automatically on death. */
    play?: boolean;
    /** Snapshot mode: skip worker, wait for __loadSnapshot() call */
    snapshotMode?: boolean;
    /** Weave overlapping trails into a two-colour checker instead of letting one win. */
    weave?: boolean;
    /** Debug: mark every grid cell the grid says is owned. Shows grid/polygon divergence. */
    cells?: boolean;
    /** Debug: draw each bot's loop waypoints and steering target as cubes. */
    waypoints?: boolean;
    /** Field shape. Defaults to a disc filling the square grid. */
    field?: "circle" | "square";
    /** Start straight into this campaign level, skipping the start screen. */
    level?: number;
    /** With `level`, its bot count instead of the level's own (tests). */
    levelBots?: number;
    /** Override every level's winning share, 0..1. For tests. */
    winShare?: number;
    /** Override every level's coin share, 0..1. For balancing. */
    coinShare?: number;
    /** Ad provider instead of the build's own. */
    ads?: "adsense" | "placeholder" | "instant" | "none";
    /** Where player data is kept instead of the build's choice. */
    storage?: "local" | "firebase";
    /** Play online in a room on the game server (ADR 129). */
    online?: boolean;
    /** With `online`, this game server's WebSocket URL instead of the build's. */
    server?: string;
}

export interface UrlParamDoc {
    /** How to write it, e.g. `bots=N` or a bare flag. */
    usage: string;
    /** The query key, to tell whether the current URL sets it. */
    key: string;
    description: string;
}

/**
 * Every URL parameter `parseGameParams` understands, for the `?` help popup.
 * Keep in step with the parser below. Debug-only entries are listed only in
 * debug builds, because a production build ignores them.
 */
export const URL_PARAMS: readonly UrlParamDoc[] = [
    { usage: "bots=N", key: "bots", description: "Number of bots, 0–50. Default 10. With level=N, replaces that level's own count." },
    {
        usage: "gridSize=N",
        key: "gridSize",
        description: "World size in grid cells per side, 10–200. Default: the engine's."
    },
    {
        usage: "cellSize=N",
        key: "cellSize",
        description: "Grid cell size in world units, 1–20. Default: the engine's."
    },
    { usage: "field=circle|square", key: "field", description: "Field wall shape. Default: circle." },
    {
        usage: "weave",
        key: "weave",
        description: "Weave overlapping trails into a two-colour checker instead of letting one win."
    },
    {
        usage: "autoplay",
        key: "autoplay",
        description: "Bot AI steers and respawns your player; the joystick is hidden."
    },
    {
        usage: "play",
        key: "play",
        description: "Skip the start screen: play at once and respawn automatically after dying."
    },
    { usage: "level=N", key: "level", description: "Skip the start screen and play campaign level N." },
    {
        usage: "winShare=X",
        key: "winShare",
        description: "Win every level at this share of the field, 0.01–1, instead of its own target. For tests."
    },
    {
        usage: "coinShare=X",
        key: "coinShare",
        description: "Every level drops a coin on this share of a killed player's cells, 0–1, instead of its own. For balancing."
    },
    {
        usage: "ads=adsense|placeholder|instant|none",
        key: "ads",
        description: "Ad provider: Google AdSense, a stand-in card with a countdown, ads that finish at once (tests), or none. Default: the build's."
    },
    {
        usage: "storage=local|firebase",
        key: "storage",
        description: "Where your name, coins, skins and progress are kept: this browser or Firebase. Default: Firebase when the build has a project."
    },
    {
        usage: "online",
        key: "online",
        description: "Play online: a room on the game server with other players, bots filling the rest."
    },
    {
        usage: "server=URL",
        key: "server",
        description: "With online, this game server (ws:// or wss:// URL) instead of the quickest the build lists."
    },
    {
        usage: "snapshot",
        key: "snapshot",
        description: "Skip the simulation and wait for a snapshot passed to window.__loadSnapshot(). Used by render tests."
    },
    {
        usage: "preserveBuffer",
        key: "preserveBuffer",
        description: "Keep the WebGL drawing buffer so screenshots can read pixels. Used by tests."
    },
    ...(__DEBUG__
        ? [
              {
                  usage: "cells",
                  key: "cells",
                  description:
                      "Debug: shade every grid cell the grid says is owned, to show where it disagrees with the zone polygons."
              },
              {
                  usage: "waypoints",
                  key: "waypoints",
                  description:
                      "Debug: show each bot's two loop waypoints (faint cubes) and its home or hunt target (stronger cube); each vanishes once reached."
              }
          ]
        : [])
];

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
        play: search.has("play"),
        snapshotMode: search.has("snapshot"),
        weave: search.has("weave"),
        cells: __DEBUG__ && search.has("cells"),
        waypoints: __DEBUG__ && search.has("waypoints"),
        field: search.get("field") === "square" ? "square" : "circle",
        level: optionalClampInt(search.get("level"), 1, 999),
        levelBots: search.has("level") ? optionalClampInt(search.get("bots"), 0, 50) : undefined,
        winShare: optionalClampFloat(search.get("winShare"), 0.01, 1),
        coinShare: optionalClampFloat(search.get("coinShare"), 0, 1),
        ads: oneOf(search.get("ads"), ["adsense", "placeholder", "instant", "none"] as const),
        storage: oneOf(search.get("storage"), ["local", "firebase"] as const),
        online: search.has("online"),
        server: wsUrl(search.get("server"))
    };
}

/** A ws:// or wss:// URL, or nothing. */
function wsUrl(value: string | null): string | undefined {
    if (!value) return undefined;
    try {
        const u = new URL(value);
        return u.protocol === "ws:" || u.protocol === "wss:" ? u.toString() : undefined;
    } catch {
        return undefined;
    }
}

function oneOf<T extends string>(value: string | null, options: readonly T[]): T | undefined {
    return options.find(o => o === value);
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
