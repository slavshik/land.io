import { describe, expect, test } from "bun:test";
import { bank, parseWallet, spend, wallet } from "../src/features/shop/wallet";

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
