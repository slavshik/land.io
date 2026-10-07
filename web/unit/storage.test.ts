import { afterEach, describe, expect, test } from "bun:test";
import {
    chooseStorage,
    initStorage,
    onStorageChange,
    resetStorage,
    storageGet,
    storageSet,
    type StorageKey,
    type StorageProvider,
    type StoredValues
} from "../src/core/platform/storage";
import { seedValues, storedValues } from "../src/core/platform/storage/seed";

function fake(values: StoredValues, delayMs = 0) {
    const saved: [StorageKey, string][] = [];
    let push: ((key: StorageKey, raw: string) => void) | undefined;
    const provider: StorageProvider = {
        name: "fake",
        load: () => new Promise(resolve => setTimeout(() => resolve({ ...values }), delayMs)),
        save: (key, raw) => saved.push([key, raw]),
        subscribe: fn => (push = fn)
    };
    return { provider, saved, push: (key: StorageKey, raw: string) => push?.(key, raw) };
}

afterEach(resetStorage);

describe("storage", () => {
    test("reads what the provider loaded and saves through it", async () => {
        const f = fake({ wallet: '{"v":1,"coins":3,"skulls":0}' });
        await initStorage(f.provider);
        expect(storageGet("wallet")).toBe('{"v":1,"coins":3,"skulls":0}');
        expect(storageGet("name")).toBeNull();
        storageSet("name", "Ann");
        expect(storageGet("name")).toBe("Ann");
        expect(f.saved).toEqual([["name", "Ann"]]);
    });

    test("tells listeners about changes made elsewhere, once", async () => {
        const f = fake({ name: "Ann" });
        await initStorage(f.provider);
        const seen: string[] = [];
        onStorageChange("name", raw => seen.push(raw));
        f.push("name", "Ann");
        f.push("name", "Bob");
        expect(seen).toEqual(["Bob"]);
        expect(storageGet("name")).toBe("Bob");
    });

    test("a slow provider does not hold boot; its values arrive as changes", async () => {
        const f = fake({ name: "Late" }, 50);
        await initStorage(f.provider, 5);
        expect(storageGet("name")).toBeNull();
        const seen: string[] = [];
        onStorageChange("name", raw => seen.push(raw));
        await new Promise(resolve => setTimeout(resolve, 80));
        expect(seen).toEqual(["Late"]);
    });

    test("a failing provider starts empty", async () => {
        const provider: StorageProvider = { name: "broken", load: () => Promise.reject(new Error("x")), save: () => {} };
        await initStorage(provider);
        expect(storageGet("progress")).toBeNull();
    });

    test("picks Firebase only when built with it and not under test", () => {
        expect(chooseStorage(undefined, false, true)).toBe("firebase");
        expect(chooseStorage(undefined, true, true)).toBe("local");
        expect(chooseStorage(undefined, false, false)).toBe("local");
        expect(chooseStorage("firebase", true, true)).toBe("firebase");
        expect(chooseStorage("firebase", false, false)).toBe("local");
        expect(chooseStorage("local", false, true)).toBe("local");
    });

    test("a new cloud player brings this browser's data; a known one keeps the cloud's", () => {
        const local = { name: "Ann", wallet: "w" };
        expect(seedValues(null, local)).toEqual({ values: local, upload: local });
        expect(seedValues(null, {})).toEqual({ values: {}, upload: null });
        expect(seedValues({ name: "Bob", updatedAt: 1, junk: 2, wallet: 5 }, local)).toEqual({
            values: { name: "Bob" },
            upload: null
        });
        expect(storedValues(undefined)).toEqual({});
    });
});
