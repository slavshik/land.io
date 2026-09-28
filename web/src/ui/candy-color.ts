/** `0xRRGGBB` → `#rrggbb`. */
export function hex(color: number): string {
    return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** The darker shade a candy surface uses for its inset: each channel × `k`. */
export function darken(color: number, k = 0.78): number {
    const r = Math.round(((color >> 16) & 0xff) * k);
    const g = Math.round(((color >> 8) & 0xff) * k);
    const b = Math.round((color & 0xff) * k);
    return (r << 16) | (g << 8) | b;
}
