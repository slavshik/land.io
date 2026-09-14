/**
 * Cross-origin isolation must stay off unless someone asks for it.
 *
 * `Cross-Origin-Embedder-Policy: require-corp` blocks every cross-origin
 * subresource that does not opt in with CORP, which is the shape of the
 * platform SDKs this game is headed for (Yandex Games, FB Instant). Nothing in
 * the bundle trips it today, so it is easy to switch on and not notice; this
 * pins the default so it cannot drift on by accident.
 *
 * Run the suite with `COI=1` and this steps aside — that combination is a
 * deliberate check of the other state, not a regression.
 */
import { test, expect } from "@playwright/test";
import { coiEnabled } from "../../scripts/coi.mjs";

test("the served document is not cross-origin isolated by default", async ({ page, baseURL }) => {
    test.skip(coiEnabled(process.env.COI), "COI=1 — isolation is on deliberately");

    const response = await page.goto(baseURL!);
    expect(response).not.toBeNull();

    const headers = response!.headers();
    expect(headers["cross-origin-opener-policy"]).toBeUndefined();
    expect(headers["cross-origin-embedder-policy"]).toBeUndefined();

    await expect.poll(() => page.evaluate(() => self.crossOriginIsolated)).toBe(false);
});

test("the COI flag reads the off spellings as off", () => {
    // The branch worth pinning. A server test can only ever exercise two
    // values — whatever the suite was launched with — so the parsing itself
    // goes untested unless it is tested here. It has already been wrong once:
    // a debugging edit left `return true` in this function, and every check
    // that ran still passed, because unset takes an earlier return and `COI=1`
    // is true either way.
    for (const off of [undefined, null, "", " ", "0", "false", "FALSE", "off", "no"]) {
        expect(coiEnabled(off), `${JSON.stringify(off)} must read as off`).toBe(false);
    }
    for (const on of ["1", "true", "yes", "on", " 1 "]) {
        expect(coiEnabled(on), `${JSON.stringify(on)} must read as on`).toBe(true);
    }
});
