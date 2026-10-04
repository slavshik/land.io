import { describe, expect, test } from "bun:test";
import { OffscreenRenderer } from "../src/core/offscreen/client";

// The build defines it; read only when called.
(globalThis as { __DEBUG__?: boolean }).__DEBUG__ = false;

/** A stand-in render worker: answers each request with one fake bitmap. */
class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    requests: { id: number; job: string; params: unknown }[] = [];
    closed: unknown[] = [];
    postMessage(msg: { id: number; job: string; params: unknown }) {
        this.requests.push(msg);
        const frame = { close: () => this.closed.push(msg.params) };
        queueMicrotask(() => this.onmessage?.({ data: { id: msg.id, frames: [frame] } }));
    }
    terminate() {}
}

describe("offscreen renderer", () => {
    test("draws once per key and drops the oldest beyond its keep", async () => {
        const w = new FakeWorker();
        let started = 0;
        const r = new OffscreenRenderer(
            () => (started++, w as unknown as Worker),
            () => Promise.reject(new Error("no fallback")),
            2
        );
        await r.run("a", 1);
        await r.run("a", 1);
        expect(w.requests.length).toBe(1);
        await r.run("a", 2);
        await r.run("a", 3);
        await Promise.resolve();
        expect(w.closed).toEqual([1]);
        await r.run("a", 1);
        expect(w.requests.length).toBe(4);
        expect(started).toBe(1);
        r.clear();
        await Promise.resolve();
        expect(w.closed.sort()).toEqual([1, 1, 2, 3]);
    });

    test("an unsupported worker hands its waiting jobs to the page", async () => {
        const w = new FakeWorker();
        w.postMessage = function () {
            queueMicrotask(() => this.onmessage?.({ data: { unsupported: true, reason: "no webgl" } }));
        };
        const r = new OffscreenRenderer(
            () => w as unknown as Worker,
            () => Promise.reject(new Error("page can't draw either"))
        );
        await expect(r.run("a", 1)).rejects.toThrow("page can't draw either");
        expect(r.onPage).toBe(true);
    });
});
