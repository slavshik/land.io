/**
 * What a level's ground is made of: the floor's checker, the plain round the
 * pit and the pit's sides. Each level names one (`LevelDef.ground`); for now
 * every level is the same meadow.
 */

/** A painted surface: two tiles in a checker (the same twice for none),
 *  marks scattered over them, and an optional line between tiles. */
export interface Surface {
    tiles: [string, string];
    /** Lighter and darker marks; `blade` strokes for grass, `speck` dots for earth. */
    marks: { colours: [string, string]; shape: "blade" | "speck"; count: number };
    grout?: string;
}

export interface GroundTheme {
    /** The field's floor, one tile per grid cell. */
    floor: Surface;
    /** The plain the field is sunk into. */
    plain: Surface;
    /** The pit's sides, `0xRRGGBB`. */
    wall: number;
}

export type GroundName = "meadow";

export const GROUNDS: Record<GroundName, GroundTheme> = {
    // A field of tilled earth sunk in a grass meadow.
    meadow: {
        floor: {
            tiles: ["#8d6440", "#7d5636"],
            marks: { colours: ["rgba(190, 150, 105, 0.6)", "rgba(60, 38, 22, 0.55)"], shape: "speck", count: 90 },
            grout: "rgba(50, 32, 18, 0.35)"
        },
        plain: {
            tiles: ["#55a036", "#55a036"],
            marks: { colours: ["rgba(170, 220, 110, 0.55)", "rgba(40, 90, 25, 0.5)"], shape: "blade", count: 170 }
        },
        wall: 0x4e3320
    }
};

export const DEFAULT_GROUND: GroundName = "meadow";

/** Canvas pixels per tile edge; a texture holds a 2×2 checker. */
const TILE_PX = 128;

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

/** Paint `surface` as a 2×2 checker on `canvas` (resized to fit). Marks stay
 *  inside their tile, so the texture repeats without seams. */
export function paintSurface(canvas: HTMLCanvasElement, surface: Surface) {
    canvas.width = canvas.height = TILE_PX * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const t = TILE_PX;
    const rand = seeded(7);
    const { colours, shape, count } = surface.marks;
    ctx.lineCap = "round";
    for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 2; col++) {
            const x = col * t;
            const y = row * t;
            ctx.fillStyle = surface.tiles[(row + col) % 2];
            ctx.fillRect(x, y, t, t);
            ctx.lineWidth = 2;
            for (let i = 0; i < count; i++) {
                const mx = x + 8 + rand() * (t - 16);
                const my = y + 10 + rand() * (t - 18);
                const colour = colours[rand() < 0.5 ? 0 : 1];
                if (shape === "blade") {
                    // A short stroke, leaning a little.
                    const len = 4 + rand() * 6;
                    ctx.strokeStyle = colour;
                    ctx.beginPath();
                    ctx.moveTo(mx, my);
                    ctx.lineTo(mx + (rand() - 0.5) * 4, my - len);
                    ctx.stroke();
                } else {
                    // A clod or pebble: a small round dot.
                    ctx.fillStyle = colour;
                    ctx.beginPath();
                    ctx.arc(mx, my, 1 + rand() * 2.2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            if (surface.grout) {
                // Half on each tile, so neighbours share one line.
                ctx.strokeStyle = surface.grout;
                ctx.lineWidth = 2;
                ctx.strokeRect(x + 1, y + 1, t - 2, t - 2);
            }
        }
    }
}
