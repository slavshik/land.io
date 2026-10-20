import { test, expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { PLAYER_HEADER } from "../../src/core/engine/frame-layout";

/**
 * Two browsers in one room on a real game server (ADR 129). The server is the
 * debug binary `cargo build -p paper-io-server` makes; CI builds it first.
 * Frames and roster messages are read by wrapping `Worker`, so the game
 * needs no test hook.
 */

const BIN = process.env.MP_SERVER_BIN ?? resolve(import.meta.dirname, "../../../target/debug/paper-io-server");
const PORT = Number(process.env.MP_PORT ?? 18787);
const SERVER = `ws://127.0.0.1:${PORT}/play`;
const X = 1;
const ID = 0;

let server: ChildProcess | null = null;

test.beforeAll(async () => {
    if (!existsSync(BIN)) {
        // CI must run this; locally it needs the server built.
        if (process.env.CI) throw new Error(`no game server at ${BIN}`);
        test.skip(true, "build the server first: cargo build -p paper-io-server");
        return;
    }
    // Guests: no Firebase project, so anyone may join.
    server = spawn(BIN, [], { env: { ...process.env, PORT: String(PORT), FIREBASE_PROJECT_ID: "" }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) {
        try {
            if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) return;
        } catch {
            // not up yet
        }
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error("game server did not start");
});

test.afterAll(() => {
    server?.kill();
});

async function join(page: Page, name: string) {
    await page.addInitScript(n => {
        localStorage.setItem("paper-io:name", n);
        const Orig = window.Worker;
        (window as any).Worker = class extends Orig {
            constructor(...args: ConstructorParameters<typeof Worker>) {
                super(...args);
                this.addEventListener("message", (e: MessageEvent) => {
                    const m = e.data;
                    if (m?.type === "frame" && m.headers) (window as any).__hdr = Array.from(m.headers as Float32Array);
                    if (m?.type === "roster") (window as any).__roster = m.players;
                    if (m?.type === "net") (window as any).__net = m.status;
                });
            }
        };
    }, name);
    await page.goto(`/?online&server=${encodeURIComponent(SERVER)}&storage=local&ads=none`);
    await expect(page.getByTestId("online-hud")).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__net), { timeout: 10_000 }).toBe("live");
}

/** Where page `page` draws the player named `name`: its x. */
function xOf(page: Page, name: string) {
    return page.evaluate(
        ({ name, STRIDE, X, ID }) => {
            const roster: { id: number; name: string }[] = (window as any).__roster ?? [];
            const id = roster.find(p => p.name === name)?.id;
            const h: number[] = (window as any).__hdr ?? [];
            for (let i = 0; i * STRIDE < h.length; i++) if (h[i * STRIDE + ID] === id) return h[i * STRIDE + X];
            return null;
        },
        { name, STRIDE: PLAYER_HEADER, X, ID }
    );
}

test("two players share a room and see each other move", async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await (await browser.newContext()).newPage();
    const b = await (await browser.newContext()).newPage();
    await join(a, "ann");
    await join(b, "bob");

    const health = await (await fetch(`http://127.0.0.1:${PORT}/healthz`)).json();
    expect(health.players).toBe(2);
    expect(health.rooms).toBe(1);

    // Each sees the other by name, and itself first, as id 1.
    await expect.poll(() => b.evaluate(() => ((window as any).__roster ?? []).map((p: any) => p.name))).toContain("ann");
    expect(await b.evaluate(() => (window as any).__hdr[0])).toBe(1);

    // Ann steers; Bob's screen shows her moving, where her own shows her.
    const before = await xOf(b, "ann");
    expect(before).not.toBeNull();
    await a.keyboard.down("KeyD");
    await a.waitForTimeout(1200);
    await a.keyboard.up("KeyD");
    await expect
        .poll(async () => Math.abs(((await xOf(b, "ann")) ?? 1e9) - (before ?? 0)), { timeout: 5000 })
        .toBeGreaterThan(3);
    const seenByBob = (await xOf(b, "ann")) ?? 0;
    const own = await a.evaluate(() => (window as any).__hdr[1] as number);
    expect(Math.abs(seenByBob - own), "both draw her in the same place, give or take a tick").toBeLessThan(1.5);

    await expect(a.getByTestId("online-grade")).toContainText("LV 1");
});
