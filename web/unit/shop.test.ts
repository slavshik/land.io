import { describe, expect, test } from "bun:test";
import { HUMAN_ID, PALETTE, playerColor, setHumanColor } from "../src/core/identity/colors";
import { CATALOGUE, DEFAULT_LOOK, skinById } from "../src/features/shop/catalogue";
import { buy, equip, owns, parseProfile, profile } from "../src/features/shop/profile";
import { wallet } from "../src/features/shop/wallet";

describe("player colours", () => {
    test("by default bots keep the colours they always had", () => {
        setHumanColor(PALETTE[0]);
        expect(playerColor(HUMAN_ID)).toBe(PALETTE[0]);
        for (let id = 2; id <= PALETTE.length; id++) expect(playerColor(id)).toBe(PALETTE[(id - 1) % PALETTE.length]);
    });

    test("no bot ever wears the human's colour", () => {
        for (const colour of [PALETTE[6], 0x26232e]) {
            setHumanColor(colour);
            expect(playerColor(HUMAN_ID)).toBe(colour);
            for (let id = 2; id < 60; id++) expect(playerColor(id)).not.toBe(colour);
        }
        setHumanColor(PALETTE[0]);
    });
});

describe("catalogue", () => {
    test("ids are unique and every price is a whole number", () => {
        expect(new Set(CATALOGUE.map(s => s.id)).size).toBe(CATALOGUE.length);
        for (const s of CATALOGUE) expect(Number.isInteger(s.price) && s.price >= 0).toBe(true);
    });

    test("the default look is free", () => {
        for (const id of Object.values(DEFAULT_LOOK)) expect(skinById(id)?.price).toBe(0);
    });
});

describe("profile", () => {
    test("unknown, unowned or wrong-slot skins are dropped", () => {
        const p = parseProfile('{"v":1,"owned":["c-mint","nope"],"equipped":{"colour":"c-purple"}}');
        expect(p.owned).toEqual(["c-mint"]);
        expect(p.equipped.colour).toBe(DEFAULT_LOOK.colour);
        expect(parseProfile('{"v":1,"owned":["c-mint"],"equipped":{"colour":"c-mint"}}').equipped.colour).toBe("c-mint");
        expect(parseProfile("{").equipped).toEqual(DEFAULT_LOOK);
    });

    test("buying pays once, and only an owned skin can be worn", () => {
        profile.value = parseProfile(null);
        wallet.value = { v: 1, coins: 200, skulls: 0 };
        const mint = skinById("c-mint")!;
        const ink = skinById("c-ink")!;
        expect(equip(mint)).toBe(false);
        expect(buy(ink)).toBe(false);
        expect(buy(mint)).toBe(true);
        expect(buy(mint)).toBe(true);
        expect(wallet.value.coins).toBe(200 - mint.price);
        expect(owns(mint) && equip(mint)).toBe(true);
        expect(profile.value.equipped.colour).toBe("c-mint");
    });
});
