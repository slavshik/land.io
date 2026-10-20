/** Player color palette (16 colors), index = (id - 1) % 16. The human's
 *  own colour is its choice (the shop); no bot wears it. */
export const PALETTE: readonly number[] = [
    0xe94560, // red-pink
    0x4ecdc4, // teal
    0xf7dc6f, // yellow
    0x8e44ad, // purple
    0x2ecc71, // green
    0xe67e22, // orange
    0x3498db, // blue
    0x1abc9c, // mint
    0xff6b9d, // hot pink
    0x00b894, // emerald
    0xfdcb6e, // gold
    0x6c5ce7, // indigo
    0x00cec9, // cyan
    0xd63031, // crimson
    0x74b9ff, // sky blue
    0xa29bfe // lavender
];

/** The human is always the first player the engine adds. */
export const HUMAN_ID = 1;

let humanColor = PALETTE[0];

/** The human's colour, in this thread; main.ts sends it to the worker too. */
export function setHumanColor(color: number) {
    humanColor = color;
}

/** Colours other humans chose, in an online room, by id; empty offline. */
const roomColors = new Map<number, number>();

/** An online room's human players' colours (ADR 129); an empty list clears them. */
export function setRoomColors(colors: readonly { id: number; color: number }[]) {
    roomColors.clear();
    for (const { id, color } of colors) if (id !== HUMAN_ID && color) roomColors.set(id, color);
}

/** Get the color for a player ID (1-based). Returns 0xRRGGBB. A bot keeps
 *  its palette slot unless that is the human's colour; then it takes the
 *  next one. Online, another human wears the colour it chose. */
export function playerColor(id: number): number {
    if (id <= 0) return 0x888888;
    if (id === HUMAN_ID) return humanColor;
    const chosen = roomColors.get(id);
    if (chosen !== undefined) return chosen;
    const color = PALETTE[(id - 1) % PALETTE.length];
    return color === humanColor ? PALETTE[id % PALETTE.length] : color;
}
