import { signal } from "@preact/signals";

/** Bot names, dealt out at random once per page load. */
const BOT_NAMES: readonly string[] = [
    "Lord Theus", "Tart Voodoo", "Legacy", "Bit Sentinel", "Storm Master",
    "Captain Crunch", "Pixel Pirate", "Sir Loin", "Mango Tango", "Night Owl",
    "Doctor Doodle", "Baron Bagel", "Turbo Snail", "Lady Lava", "Glitch",
    "Waffle Knight", "Neon Ninja", "Count Cookie", "Frosty", "Rogue Radish",
    "Pancake Pete", "Space Cadet", "Cosmic Kiwi", "Duke Nuke", "Mr. Wiggles",
    "Queen Bean", "Zigzag", "Paper Tiger", "Salty Sailor", "Jelly Jam",
    "Blue Barracuda", "Sneaky Pete", "Captain Chaos", "Marble", "Hot Sauce",
    "Iron Muffin", "Shadow Fox", "Wobble", "King Kale", "Nacho Libre",
    "Velvet Viper", "Lucky Clover", "Professor Pickle", "Dizzy", "Echo",
    "Rocket Raccoon", "Sugar Rush", "Thunder Toast", "Moonpie", "Big Cheese"
];

/** Player id → bot name, shuffled at start so every game deals new names. */
const dealt: string[] = shuffle([...BOT_NAMES]);

function shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

/** A bot's name. Ids are 1-based; the human is id 1, so bots start at 2. */
export function botName(id: number): string {
    const i = id - 2;
    if (i < 0) return "Bot";
    const name = dealt[i % dealt.length];
    // More bots than names: number the second lap rather than repeat exactly.
    const lap = Math.floor(i / dealt.length);
    return lap === 0 ? name : `${name} ${lap + 1}`;
}

export const MAX_NAME_LENGTH = 16;
const DEFAULT_NAME = "Player";
const STORAGE_KEY = "paper-io:name";

function loadName(): string {
    try {
        return localStorage.getItem(STORAGE_KEY) ?? "";
    } catch {
        return "";
    }
}

/** What the human typed in the lobby; remembered for next time. */
export const playerName = signal<string>(loadName());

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
