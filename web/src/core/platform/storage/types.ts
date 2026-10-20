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
    /** Signing in, for providers with accounts (ADR 131). */
    account?: AccountApi;
    /** The player's own grades, as the game server last wrote them. */
    grades?(): Promise<StoredGrades | null>;
    /** A season's best players by rating, best first. */
    standings?(season: number, top: number): Promise<Standing[]>;
}

export type SignInMethod = "google" | "apple";

export interface Account {
    uid: string;
    /** Signed in with nothing but this browser: lost with its site data. */
    anonymous: boolean;
    /** What the sign-in provider calls the player, if anything. */
    name: string | null;
    /** Linked sign-in methods, e.g. `google.com`. */
    providers: string[];
}

export interface AccountApi {
    current(): Account | null;
    /** Returns the unsubscribe. */
    onChange(fn: (account: Account | null) => void): () => void;
    /**
     * Keep this player's data with a sign-in. `linked`: this browser's
     * player now has it. `switched`: the sign-in already had a player, who
     * is now signed in instead (the page must reload to load their data).
     */
    link(method: SignInMethod): Promise<"linked" | "switched">;
    /** Back to a fresh anonymous player in this browser. */
    signOut(): Promise<void>;
}

export interface StoredGrades {
    xp: number;
    mmr: number;
    season: number;
}

export interface Standing {
    uid: string;
    name: string;
    mmr: number;
    league: string;
    xp: number;
}
