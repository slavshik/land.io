import { localProvider } from "./local";
import type { StorageProvider } from "./types";

export type StorageProviderName = "local" | "firebase";

/** True when the build carries a Firebase project or targets the emulator. */
export function firebaseConfigured(config: FirebaseConfig | null = __FIREBASE__): config is FirebaseConfig {
    return !!config && (config.emulator || !!(config.apiKey && config.projectId && config.appId));
}

/**
 * Which provider to use: `?storage=` first; browser tests stay on `local` so
 * they can seed `localStorage`; otherwise Firebase when the build has it.
 */
export function chooseStorage(
    param: StorageProviderName | undefined,
    webdriver: boolean,
    configured = firebaseConfigured()
): StorageProviderName {
    if (param === "firebase" && !configured) return "local";
    if (param) return param;
    return !webdriver && configured ? "firebase" : "local";
}

/** The provider by name; Firebase's SDK is fetched only here. */
export async function storageProvider(name: StorageProviderName): Promise<StorageProvider> {
    if (name !== "firebase" || !firebaseConfigured(__FIREBASE__)) return localProvider;
    try {
        const { createFirebaseProvider } = await import("./firebase");
        return createFirebaseProvider(__FIREBASE__);
    } catch (error) {
        console.warn("[storage] firebase unavailable", error);
        return localProvider;
    }
}
