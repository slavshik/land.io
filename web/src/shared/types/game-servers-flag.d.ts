/**
 * The game servers this build plays online on, one WebSocket URL per region,
 * baked in by Vite's `define` from the comma-separated `GAME_SERVER_URL`
 * build variable (ADR 129). Empty: a local server on the page's host.
 */
declare const __GAME_SERVERS__: readonly string[];
