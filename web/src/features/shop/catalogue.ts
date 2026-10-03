import { PALETTE } from "../../core/identity/colors";
import type { Currency } from "./wallet";

/** What a skin dresses: the cube's colour (which its zone and trail share),
 *  and later the cube's pattern and the trail's. */
export type Slot = "colour";

export interface Skin {
    id: string;
    slot: Slot;
    name: string;
    /** 0 is free: owned from the start. */
    price: number;
    currency: Currency;
    /** `0xRRGGBB`, for a colour. */
    colour: number;
}

const NAMES = [
    "Red",
    "Teal",
    "Yellow",
    "Purple",
    "Green",
    "Orange",
    "Blue",
    "Mint",
    "Hot pink",
    "Emerald",
    "Gold",
    "Indigo",
    "Cyan",
    "Crimson",
    "Sky",
    "Lavender"
];
/** Palette colours owned from the start; the rest cost coins. */
const FREE = new Set([0, 1, 2, 4, 5, 6]);
const PALETTE_PRICE = 150;
/** Rare colours no bot wears, paid in skulls. */
const RARE: readonly [string, string, number][] = [
    ["c-ink", "Ink", 0x26232e],
    ["c-snow", "Snow", 0xf2efe6],
    ["c-bullion", "Bullion", 0xd4a017]
];
const RARE_PRICE = 10;

export const CATALOGUE: readonly Skin[] = [
    ...PALETTE.map(
        (colour, i): Skin => ({
            id: `c-${NAMES[i].toLowerCase().replace(" ", "-")}`,
            slot: "colour",
            name: NAMES[i],
            price: FREE.has(i) ? 0 : PALETTE_PRICE,
            currency: "coins",
            colour
        })
    ),
    ...RARE.map(([id, name, colour]): Skin => ({ id, slot: "colour", name, price: RARE_PRICE, currency: "skulls", colour }))
];

/** What a new player wears in each slot. */
export const DEFAULT_LOOK: Record<Slot, string> = { colour: "c-red" };

export function skinById(id: string): Skin | undefined {
    return CATALOGUE.find(s => s.id === id);
}
