/**
 * What a level's ground is made of: the floor's checker, the plain round the
 * pit and the pit's sides. Each level names one (`LevelDef.ground`); for now
 * every level is grass.
 */
export interface GroundTheme {
    /** The checker's two tiles, CSS colours. */
    tiles: [string, string];
    /** Short strokes scattered over each tile: its texture, lighter and darker. */
    blades: [string, string];
    /** The faint line between cells, so the grid still reads. */
    grout: string;
    /** The plain the field is sunk into, `0xRRGGBB`. */
    plain: number;
    /** The pit's sides. */
    wall: number;
}

export type GroundName = "grass";

export const GROUNDS: Record<GroundName, GroundTheme> = {
    // A mown lawn in two shades, in a meadow, in a pit of earth.
    grass: {
        tiles: ["#5fae3e", "#4f9a33"],
        blades: ["rgba(170, 220, 110, 0.55)", "rgba(40, 90, 25, 0.5)"],
        grout: "rgba(30, 70, 20, 0.28)",
        plain: 0x3f7f2c,
        wall: 0x6b4a2e
    }
};

export const DEFAULT_GROUND: GroundName = "grass";

/** Canvas pixels per tile edge; the texture holds a 2×2 checker. */
const TILE_PX = 128;
const BLADES_PER_TILE = 160;

/** Small seeded generator, so every paint (and every screenshot) matches. */
function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Paint `theme`'s 2×2 checker on `canvas` (resized to fit). */
export function paintGround(canvas: HTMLCanvasElement | OffscreenCanvas, theme: GroundTheme) {
    canvas.width = canvas.height = TILE_PX * 2;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) return;
    const t = TILE_PX;
    const rand = seeded(7);
    ctx.lineCap = "round";
    for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 2; col++) {
            const x = col * t;
            const y = row * t;
            ctx.fillStyle = theme.tiles[(row + col) % 2];
            ctx.fillRect(x, y, t, t);
            // Blades: short strokes, leaning a little, kept inside the tile
            // so the texture repeats without seams.
            ctx.lineWidth = 2;
            for (let i = 0; i < BLADES_PER_TILE; i++) {
                const bx = x + 6 + rand() * (t - 12);
                const by = y + 10 + rand() * (t - 16);
                const len = 4 + rand() * 6;
                const lean = (rand() - 0.5) * 4;
                ctx.strokeStyle = theme.blades[rand() < 0.5 ? 0 : 1];
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.lineTo(bx + lean, by - len);
                ctx.stroke();
            }
            // Grout, half on each tile so neighbours share one line.
            ctx.strokeStyle = theme.grout;
            ctx.lineWidth = 2;
            ctx.strokeRect(x + 1, y + 1, t - 2, t - 2);
        }
    }
}
