import { STORAGE_KEYS, type StorageKey, type StorageProvider, type StoredValues } from "./types";

/** The `localStorage` keys the game has always used. */
export const LOCAL_KEYS: Record<StorageKey, string> = {
    name: "paper-io:name",
    wallet: "paperio.wallet",
    profile: "paperio.profile",
    progress: "paperio.progress"
};

/** One value from `localStorage`; null when missing or storage is blocked. */
export function readLocal(key: StorageKey): string | null {
    try {
        return localStorage.getItem(LOCAL_KEYS[key]);
    } catch {
        return null;
    }
}

export function writeLocal(key: StorageKey, raw: string) {
    try {
        localStorage.setItem(LOCAL_KEYS[key], raw);
    } catch {
        // Private mode or blocked storage: the value lasts the session.
    }
}

export function readAllLocal(): StoredValues {
    const values: StoredValues = {};
    for (const key of STORAGE_KEYS) {
        const raw = readLocal(key);
        if (raw !== null) values[key] = raw;
    }
    return values;
}

/** This browser only; other tabs see changes through the `storage` event. */
export const localProvider: StorageProvider = {
    name: "local",
    load: async () => readAllLocal(),
    save: writeLocal,
    subscribe(onChange) {
        if (typeof window === "undefined") return;
        window.addEventListener("storage", e => {
            const key = STORAGE_KEYS.find(k => LOCAL_KEYS[k] === e.key);
            if (key && e.newValue !== null) onChange(key, e.newValue);
        });
    }
};
