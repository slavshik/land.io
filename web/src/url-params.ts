export interface GameParams {
    bots: number;
}

const DEFAULTS: GameParams = {
    bots: 10,
};

export function parseGameParams(): GameParams {
    const search = new URLSearchParams(window.location.search);
    return {
        bots: clampInt(search.get("bots"), 0, 50, DEFAULTS.bots),
    };
}

function clampInt(value: string | null, min: number, max: number, fallback: number): number {
    if (value === null) return fallback;
    const n = parseInt(value, 10);
    if (isNaN(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}
