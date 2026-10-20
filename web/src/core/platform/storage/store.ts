import { localProvider, readAllLocal, readLocal, writeLocal } from "./local";
import type { StorageKey, StorageProvider, StoredValues } from "./types";

/**
 * The values the game reads. Features read them synchronously at import,
 * before any provider has loaded: until `initStorage` runs (and in unit tests
 * and Storybook) reads and writes go straight to `localStorage`. Whatever the
 * provider then loads that differs arrives as a change. `localStorage` stays
 * a cache of the provider's values, so the next visit starts close to them.
 */
let provider: StorageProvider | null = null;
let snapshot: StoredValues | null = null;
const listeners = new Map<StorageKey, Set<(raw: string) => void>>();

export function storageGet(key: StorageKey): string | null {
    return snapshot ? (snapshot[key] ?? null) : readLocal(key);
}

export function storageSet(key: StorageKey, raw: string) {
    if (!provider || !snapshot) return writeLocal(key, raw);
    snapshot[key] = raw;
    provider.save(key, raw);
    if (provider !== localProvider) writeLocal(key, raw);
}

/** Call `fn` when `key` changes elsewhere; returns the unsubscribe. */
export function onStorageChange(key: StorageKey, fn: (raw: string) => void): () => void {
    let set = listeners.get(key);
    if (!set) listeners.set(key, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
}

function remoteChange(key: StorageKey, raw: string) {
    if (!snapshot || snapshot[key] === raw) return;
    snapshot[key] = raw;
    writeLocal(key, raw);
    for (const fn of listeners.get(key) ?? []) fn(raw);
}

/**
 * Load every value from `next`; those that differ from what features read at
 * import reach them as changes. A provider slower than `timeoutMs` (or
 * failing) does not hold the game up: it goes on from this browser's values,
 * and the provider's arrive later.
 */
export async function initStorage(next: StorageProvider, timeoutMs = 3000): Promise<void> {
    provider = next;
    const local = readAllLocal();
    snapshot = { ...local };
    const loading = next.load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>(resolve => (timer = setTimeout(() => resolve(null), timeoutMs)));
    let failed = false;
    const values = await Promise.race([loading, late]).catch(error => {
        console.warn(`[storage] ${next.name} failed to load; using this browser's data`, error);
        failed = true;
        return null;
    });
    clearTimeout(timer);
    if (values) {
        for (const [key, raw] of Object.entries(values)) remoteChange(key as StorageKey, raw);
    } else if (!failed) {
        console.warn(`[storage] ${next.name} is slow; starting from this browser's data`);
        loading.then(
            v => {
                for (const [key, raw] of Object.entries(v)) remoteChange(key as StorageKey, raw);
            },
            () => {}
        );
    }
    next.subscribe?.(remoteChange);
}

/** The provider's proof of who the player is, for the game server; null
 *  with no provider, one without accounts, or on any failure. */
export async function storageIdToken(): Promise<string | null> {
    try {
        return (await provider?.idToken?.()) ?? null;
    } catch (error) {
        console.warn("[storage] no id token", error);
        return null;
    }
}

/** Forget the provider and values; for tests. */
export function resetStorage() {
    provider = null;
    snapshot = null;
    listeners.clear();
}
