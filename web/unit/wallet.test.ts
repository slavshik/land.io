import { describe, expect, test } from "bun:test";
import { bank, lastHaul, parseWallet, spend, wallet } from "../src/features/shop/wallet";
import { flightShares, MAX_FLIGHTS } from "../src/features/shop/haul";

describe("wallet", () => {
    test("a missing, foreign or broken value is an empty wallet", () => {
        for (const raw of [null, "", "{", '{"v":2,"coins":5}', "[]"]) {
            expect(parseWallet(raw)).toEqual({ v: 1, coins: 0, skulls: 0 });
        }
    });

    test("bad counts read as nothing", () => {
        expect(parseWallet('{"v":1,"coins":-3,"skulls":"7"}')).toEqual({ v: 1, coins: 0, skulls: 0 });
        expect(parseWallet('{"v":1,"coins":12.9,"skulls":4}')).toEqual({ v: 1, coins: 12, skulls: 4 });
    });

    test("banks runs and spends only what it holds", () => {
        wallet.value = { v: 1, coins: 0, skulls: 0 };
        bank(30, 2);
        bank(15, 0);
        expect(wallet.value).toEqual({ v: 1, coins: 45, skulls: 2 });
        expect(spend("coins", 50)).toBe(false);
        expect(spend("skulls", 2)).toBe(true);
        expect(spend("coins", 45)).toBe(true);
        expect(wallet.value).toEqual({ v: 1, coins: 0, skulls: 0 });
    });
});

describe("haul flights", () => {
    test("one icon per pickup up to the cap, then even shares that add up", () => {
        expect(flightShares(0)).toEqual([]);
        expect(flightShares(3)).toEqual([1, 1, 1]);
        for (const amount of [1, 13, 14, 15, 100, 1001]) {
            const shares = flightShares(amount);
            expect(shares.length).toBe(Math.min(amount, MAX_FLIGHTS));
            expect(shares.reduce((a, b) => a + b, 0)).toBe(amount);
            expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
        }
    });

    test("banking remembers what the run added", () => {
        wallet.value = { v: 1, coins: 5, skulls: 0 };
        bank(7, 2);
        expect(lastHaul.value).toEqual({ coins: 7, skulls: 2 });
        bank(0, 0);
        expect(lastHaul.value).toEqual({ coins: 0, skulls: 0 });
    });
});
