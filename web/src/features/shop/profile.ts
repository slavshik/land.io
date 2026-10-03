import { computed, signal } from "@preact/signals";
import { CATALOGUE, DEFAULT_LOOK, skinById, type Skin, type Slot } from "./catalogue";
import { spend } from "./wallet";

/**
 * The skins the player has bought and the ones it wears. Free skins are
 * owned without being listed. Kept in `localStorage`, like the wallet.
 */
export interface Profile {
    v: 1;
    owned: string[];
    equipped: Record<Slot, string>;
}

const KEY = "paperio.profile";

function fresh(): Profile {
    return { v: 1, owned: [], equipped: { ...DEFAULT_LOOK } };
}

/** A stored value, or a fresh profile; unknown or unowned skins are dropped. */
export function parseProfile(raw: string | null): Profile {
    try {
        const p = raw ? JSON.parse(raw) : null;
        if (!p || p.v !== 1) return fresh();
        const owned = Array.isArray(p.owned) ? p.owned.filter((id: unknown) => typeof id === "string" && skinById(id)) : [];
        const equipped = { ...DEFAULT_LOOK };
        for (const slot of Object.keys(equipped) as Slot[]) {
            const s = typeof p.equipped?.[slot] === "string" ? skinById(p.equipped[slot]) : undefined;
            if (s && s.slot === slot && (s.price === 0 || owned.includes(s.id))) equipped[slot] = s.id;
        }
        return { v: 1, owned, equipped };
    } catch {
        return fresh();
    }
}

function load(): Profile {
    try {
        return parseProfile(localStorage.getItem(KEY));
    } catch {
        return fresh();
    }
}

export const profile = signal<Profile>(load());

function save(p: Profile) {
    profile.value = p;
    try {
        localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
        // Session-only profile.
    }
}

export function owns(skin: Skin): boolean {
    return skin.price === 0 || profile.peek().owned.includes(skin.id);
}

/** Pay for `skin` and own it; false if the wallet can't cover it. */
export function buy(skin: Skin): boolean {
    if (owns(skin)) return true;
    if (!spend(skin.currency, skin.price)) return false;
    const p = profile.peek();
    save({ ...p, owned: [...p.owned, skin.id] });
    return true;
}

/** Wear an owned skin; false if it isn't owned. */
export function equip(skin: Skin): boolean {
    if (!owns(skin)) return false;
    const p = profile.peek();
    save({ ...p, equipped: { ...p.equipped, [skin.slot]: skin.id } });
    return true;
}

/** The human's colour, `0xRRGGBB`. */
export const humanLookColour = computed(
    () => (skinById(profile.value.equipped.colour) ?? CATALOGUE[0]).colour
);
