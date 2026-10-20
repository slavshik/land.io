/**
 * What is kept between visits. Each value is the raw string a feature
 * parses itself (`parseWallet`, `parseProgress`, …), so a provider stores
 * text and never knows the shapes.
 */
export type StorageKey = "name" | "wallet" | "profile" | "progress";

export const STORAGE_KEYS: readonly StorageKey[] = ["name", "wallet", "profile", "progress"];

export type StoredValues = Partial<Record<StorageKey, string>>;

/**
 * A place player data lives: the browser, Firebase, a platform's own cloud
 * save. Nothing outside `core/platform/storage/` knows which (ADR 122).
 */
export interface StorageProvider {
    name: string;
    /** Every stored value. Called once, before the game boots. */
    load(): Promise<StoredValues>;
    /** Keep one value; fire and forget. */
    save(key: StorageKey, raw: string): void;
    /** Values changed elsewhere (another tab or device) after `load`. */
    subscribe?(onChange: (key: StorageKey, raw: string) => void): void;
    /** A signed proof of who the player is, for the game server; providers
     *  without accounts have none. */
    idToken?(): Promise<string | null>;
}
