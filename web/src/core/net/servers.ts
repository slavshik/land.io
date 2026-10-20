/**
 * Which game server to play on. A build lists its regions' servers in
 * `__GAME_SERVERS__` (the `GAME_SERVER_URL` build variable, comma-separated
 * WebSocket URLs, ADR 129); the page pings each one's `/healthz` and takes
 * the quickest. `?server=` names one outright.
 */

/** The WebSocket URL's `/healthz` over HTTP(S). */
export function healthUrl(ws: string): string {
    const u = new URL(ws);
    u.protocol = u.protocol === "wss:" ? "https:" : "http:";
    u.pathname = "/healthz";
    u.search = "";
    return u.toString();
}

/** The listed servers, or a local one on the page's host for development. */
export function listedServers(param: string | undefined, built: readonly string[], host: string): string[] {
    if (param) return [param];
    if (built.length > 0) return [...built];
    return [`ws://${host || "localhost"}:8787/play`];
}

/** Round trip to one server's `/healthz`, in ms; Infinity if it fails. */
export async function ping(ws: string, timeoutMs = 2000): Promise<number> {
    const started = performance.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(healthUrl(ws), { signal: ctl.signal, cache: "no-store" });
        if (!res.ok) return Infinity;
        await res.json();
        return performance.now() - started;
    } catch {
        return Infinity;
    } finally {
        clearTimeout(timer);
    }
}

/** The quickest of `servers`; the first when only one is listed or none answers. */
export async function pickServer(servers: readonly string[], pingFn: (ws: string) => Promise<number> = ping): Promise<string> {
    if (servers.length <= 1) return servers[0] ?? "";
    const times = await Promise.all(servers.map(s => pingFn(s)));
    let best = 0;
    for (let i = 1; i < times.length; i++) if (times[i] < times[best]) best = i;
    return servers[best];
}
