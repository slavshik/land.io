import { signal } from "@preact/signals";
import { localProvider, readAllLocal, readLocal, writeLocal } from "./local";
import type { AccountApi, Standing, StorageKey, StorageProvider, StoredGrades, StoredValues } from "./types";

/**
 * The values the game reads. Features read them synchronously at import,
 * before any provider has loaded: until `initStorage` runs (and in unit tests
 * and Storybook) reads and writes go straight to `localStorage`. Whatever the
 * provider then loads that differs arrives as a change. `localStorage` stays
 * a cache of the provider's values, so the next visit starts close to them.
 */
let provider: StorageProvider | null = null;

/** The provider in use has accounts (sign-in, grades, standings); set once
 *  it is chosen, so UI mounted before that can follow. */
export const accountsAvailable = signal(false);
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
    accountsAvailable.value = !!next.account;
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

/** Signing in, when the provider has accounts; null otherwise. */
export function storageAccount(): AccountApi | null {
    return provider?.account ?? null;
}

/** The player's grades as the game server keeps them; null if none or unknown. */
export async function storageGrades(): Promise<StoredGrades | null> {
    try {
        return (await provider?.grades?.()) ?? null;
    } catch (error) {
        console.warn("[storage] grades unavailable", error);
        return null;
    }
}

/** A season's top players; empty if the provider has none or fails. */
export async function storageStandings(season: number, top: number): Promise<Standing[]> {
    try {
        return (await provider?.standings?.(season, top)) ?? [];
    } catch (error) {
        console.warn("[storage] standings unavailable", error);
        return [];
    }
}

/** Forget the provider and values; for tests. */
export function resetStorage() {
    provider = null;
    accountsAvailable.value = false;
    snapshot = null;
    listeners.clear();
}
