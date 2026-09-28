import { signal } from "@preact/signals";
import { NAME_POOL } from "./name-pool";

export const MAX_NAME_LENGTH = 16;
const DEFAULT_NAME = "Player";
const STORAGE_KEY = "paper-io:name";

function shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

function loadName(): string | null {
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

/** The pool, shuffled once per page load so every game deals new names. */
const dealt: string[] = shuffle([...NAME_POOL]);

/**
 * The name the human last played under, or, on a first visit, one from the
 * pool, taken out of the deal so no bot shares it.
 */
const initialName: string = (() => {
    const stored = loadName();
    if (stored !== null) {
        const i = dealt.indexOf(stored);
        if (i >= 0) dealt.splice(i, 1);
        return stored;
    }
    return dealt.pop() ?? "";
})();

/** A bot's name. Ids are 1-based; the human is id 1, so bots start at 2. */
export function botName(id: number): string {
    const i = id - 2;
    if (i < 0 || dealt.length === 0) return "Bot";
    const name = dealt[i % dealt.length];
    // More bots than names: number the second lap rather than repeat exactly.
    const lap = Math.floor(i / dealt.length);
    return lap === 0 ? name : `${name} ${lap + 1}`;
}

/** What is in the lobby's name field; remembered once the player presses Play. */
export const playerName = signal<string>(initialName);

export function setPlayerName(raw: string) {
    const name = raw.trim().slice(0, MAX_NAME_LENGTH);
    playerName.value = name;
    try {
        localStorage.setItem(STORAGE_KEY, name);
    } catch {
        // Private mode or blocked storage: the name just is not remembered.
    }
}

/** The human's name as shown in game: what they typed, or a default. */
export function displayName(): string {
    return playerName.value || DEFAULT_NAME;
}
