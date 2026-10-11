import { signal } from "@preact/signals";
import { onStorageChange, storageGet, storageSet } from "../../core/platform/storage";

/**
 * Coins and skulls kept between runs, to spend in the shop. A run banks what
 * its life picked up. Kept by the storage provider (ADR 122).
 */
export interface Wallet {
    v: 1;
    coins: number;
    skulls: number;
}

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

export const wallet = signal<Wallet>(parseWallet(storageGet("wallet")));
onStorageChange("wallet", raw => (wallet.value = parseWallet(raw)));

function save(w: Wallet) {
    wallet.value = w;
    storageSet("wallet", JSON.stringify(w));
}

/** What the last banked run added, for the end of run screen to collect. */
export const lastHaul = signal<{ coins: number; skulls: number } | null>(null);

/** Add what a run picked up. */
export function bank(coins: number, skulls: number) {
    const w = wallet.peek();
    const add = { coins: count(coins), skulls: count(skulls) };
    lastHaul.value = add;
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
