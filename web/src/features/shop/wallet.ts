import { signal } from "@preact/signals";

/**
 * Coins and skulls kept between runs, to spend in the shop. A run banks what
 * its life picked up. Kept in `localStorage`; without it (private mode,
 * blocked storage) the wallet lasts the session.
 */
export interface Wallet {
    v: 1;
    coins: number;
    skulls: number;
}

const KEY = "paperio.wallet";

function count(n: unknown): number {
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** A stored value, or an empty wallet if it is missing or not ours. */
export function parseWallet(raw: string | null): Wallet {
    try {
        const w = raw ? JSON.parse(raw) : null;
        if (!w || w.v !== 1) return { v: 1, coins: 0, skulls: 0 };
        return { v: 1, coins: count(w.coins), skulls: count(w.skulls) };
    } catch {
        return { v: 1, coins: 0, skulls: 0 };
    }
}

function load(): Wallet {
    try {
        return parseWallet(localStorage.getItem(KEY));
    } catch {
        return parseWallet(null);
    }
}

export const wallet = signal<Wallet>(load());

function save(w: Wallet) {
    wallet.value = w;
    try {
        localStorage.setItem(KEY, JSON.stringify(w));
    } catch {
        // Session-only wallet.
    }
}

/** Add what a run picked up. */
export function bank(coins: number, skulls: number) {
    const w = wallet.peek();
    const add = { coins: count(coins), skulls: count(skulls) };
    if (!add.coins && !add.skulls) return;
    save({ v: 1, coins: w.coins + add.coins, skulls: w.skulls + add.skulls });
}

export type Currency = "coins" | "skulls";

/** Pay `price` if the wallet holds it; false (and nothing paid) if not. */
export function spend(currency: Currency, price: number): boolean {
    const w = wallet.peek();
    if (price < 0 || w[currency] < price) return false;
    save({ ...w, [currency]: w[currency] - price });
    return true;
}
