import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NetGame, type NetEvents, type SocketLike } from "../src/core/net/net-game";
import { listedServers, pickServer, healthUrl } from "../src/core/net/servers";
import { onlineHref } from "../src/features/online/state";
import { P, PLAYER_HEADER } from "../src/core/engine/frame-layout";

(globalThis as Record<string, unknown>).__DEBUG__ = false;
(globalThis as Record<string, unknown>).__GAME_SERVERS__ = [];

class FakeSocket implements SocketLike {
    binaryType = "";
    readyState = 0;
    sent: unknown[] = [];
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    send(data: string) {
        this.sent.push(JSON.parse(data));
    }
    close() {
        this.readyState = 3;
        this.onclose?.({});
    }
    open() {
        this.readyState = 1;
        this.onopen?.({});
    }
    text(msg: unknown) {
        this.onmessage?.({ data: JSON.stringify(msg) });
    }
    binary(bytes: Uint8Array) {
        this.onmessage?.({ data: bytes.slice().buffer });
    }
}

function frames(): Uint8Array[] {
    const file = new Uint8Array(readFileSync(join(import.meta.dir, "fixtures/wire-frames.bin")));
    const view = new DataView(file.buffer);
    const out: Uint8Array[] = [];
    for (let at = 0; at < file.length; ) {
        const len = view.getUint32(at, true);
        out.push(file.subarray(at + 4, at + 4 + len));
        at += 4 + len;
    }
    return out;
}

function welcome(you: number) {
    return {
        t: "welcome",
        v: 1,
        you,
        room: 1,
        gridSize: 100,
        cellSize: 2,
        field: [0, 0, 1, 0, 1, 1],
        tickRate: 20,
        resume: { room: 1, seat: you, secret: 7 },
        grades: { xp: 0, level: 1, mmr: 1000, league: "silver", season: 1 }
    };
}

function setup(now = { t: 0 }) {
    const sockets: FakeSocket[] = [];
    const log: string[] = [];
    const events: NetEvents = {
        ready: () => log.push("ready"),
        failed: code => log.push(`failed:${code}`),
        status: s => log.push(`status:${s}`),
        roster: () => log.push("roster"),
        grades: () => log.push("grades")
    };
    const game = new NetGame(
        "ws://x/play",
        { name: "ann", color: 0xff0000, token: "tok" },
        events,
        () => {
            const s = new FakeSocket();
            sockets.push(s);
            return s;
        },
        () => now.t
    );
    return { game, sockets, log, now };
}

describe("online game", () => {
    test("says hello with the token, and is ready on the welcome", () => {
        const { sockets, log } = setup();
        sockets[0].open();
        expect(sockets[0].sent[0]).toEqual({ t: "hello", v: 1, name: "ann", color: 0xff0000, token: "tok" });
        sockets[0].text(welcome(3));
        expect(log).toContain("ready");
    });

    test("frames put this player first, as id 1, and swap the ids everywhere", () => {
        const { game, sockets } = setup();
        sockets[0].open();
        sockets[0].text(welcome(3));
        for (const f of frames()) sockets[0].binary(f);
        const { msg } = game.frame(0.016);
        const h = msg.headers as Float32Array;
        const n = msg.pCount as number;
        expect(h[P.id]).toBe(1);
        const ids = Array.from({ length: n }, (_, i) => h[i * PLAYER_HEADER + P.id]);
        expect(new Set(ids)).toEqual(new Set([1, 2, 3, 4]));
        // Server id 1 became 3 and 3 became 1, in the grid's owners too.
        const grid = msg.gridData as Uint8Array;
        const server = new Uint8Array(grid.length);
        const count = (g: Uint8Array, v: number) => g.reduce((a, c) => a + (c === v ? 1 : 0), 0);
        const raw = (game as unknown as { state: { grid: Uint8Array } }).state.grid;
        server.set(raw);
        expect(count(grid, 1)).toBe(count(server, 3));
        expect(count(grid, 3)).toBe(count(server, 1));
        expect(count(grid, 1)).toBeGreaterThan(0);
    });

    test("a zone is handed on once, not every frame", () => {
        const { game, sockets } = setup();
        sockets[0].open();
        sockets[0].text(welcome(1));
        sockets[0].binary(frames()[0]);
        const first = game.frame(0.016).msg;
        const second = game.frame(0.016).msg;
        const zoneLens = (m: Record<string, unknown>) => {
            const h = m.headers as Float32Array;
            return Array.from({ length: m.pCount as number }, (_, i) => h[i * PLAYER_HEADER + P.zoneLen]);
        };
        expect(zoneLens(first).some(z => z > 0)).toBe(true);
        expect(zoneLens(second).every(z => z === 0)).toBe(true);
        expect(second.gridData).toBeNull();
    });

    test("steering is sent at most every 33 ms and only when it changes", () => {
        const { game, sockets, now } = setup();
        sockets[0].open();
        sockets[0].text(welcome(1));
        sockets[0].readyState = 1;
        const steer = () => sockets[0].sent.filter(m => (m as { t: string }).t === "in").length;
        game.input(1);
        game.frame(0.016);
        game.input(1.5);
        now.t = 10;
        game.frame(0.016);
        expect(steer()).toBe(1);
        now.t = 40;
        game.frame(0.016);
        expect(steer()).toBe(2);
        game.input(1.5);
        now.t = 100;
        game.frame(0.016);
        expect(steer()).toBe(2);
    });

    test("a dropped connection resumes its seat", async () => {
        const { sockets, log } = setup();
        sockets[0].open();
        sockets[0].text(welcome(2));
        sockets[0].close();
        expect(log).toContain("status:reconnecting");
        await new Promise(r => setTimeout(r, 300));
        expect(sockets.length).toBe(2);
        sockets[1].open();
        expect((sockets[1].sent[0] as { resume: unknown }).resume).toEqual({ room: 1, seat: 2, secret: 7 });
    });

    test("a refusal before the welcome fails the start", () => {
        const { sockets, log } = setup();
        sockets[0].open();
        sockets[0].text({ t: "error", code: "auth" });
        expect(log).toContain("failed:auth");
    });
});

describe("servers", () => {
    test("the param wins, then the build's list, then a local server", () => {
        expect(listedServers("wss://a/play", ["wss://b/play"], "h")).toEqual(["wss://a/play"]);
        expect(listedServers(undefined, ["wss://b/play"], "h")).toEqual(["wss://b/play"]);
        expect(listedServers(undefined, [], "game.local")).toEqual(["ws://game.local:8787/play"]);
        expect(healthUrl("wss://fra.example/play")).toBe("https://fra.example/healthz");
    });

    test("the quickest server is picked", async () => {
        const times: Record<string, number> = { a: 80, b: 20, c: Infinity };
        expect(await pickServer(["a", "b", "c"], async s => times[s])).toBe("b");
    });

    test("online play starts on its own page", () => {
        expect(onlineHref(true, { pathname: "/g/", search: "?bots=3" })).toBe("/g/?bots=3&online");
        expect(onlineHref(false, { pathname: "/g/", search: "?online&server=wss%3A%2F%2Fx" })).toBe("/g/");
    });
});
