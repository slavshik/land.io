import * as THREE from "three";

/**
 * The collectibles' pictures, painted once onto canvases and used as sprite
 * textures. The skull is the game's original 2D death skull, drawn from the
 * same SVG path with the same look: white, holes cut out (evenodd), and the
 * CSS `drop-shadow(0 0 6px rgba(0, 0, 0, 0.5))` it had at 38 px.
 */

/** The skull silhouette, 263 × 245, eye and nose holes cut out (evenodd). */
export const SKULL_PATH =
    "M 48 17 L 32 28 L 18 43 L 8 61 L 3 75 L 0 90 L 0 123 L 5 141 L 11 154 L 26 175 L 38 186 L 66 204 L 66 221 L 68 230 L 72 239 L 77 243 L 84 244 L 90 241 L 98 226 L 103 238 L 112 244 L 123 239 L 129 226 L 133 236 L 140 243 L 151 242 L 155 238 L 161 226 L 164 235 L 170 242 L 177 244 L 181 243 L 185 240 L 190 231 L 193 205 L 217 191 L 240 170 L 248 159 L 258 138 L 262 121 L 262 91 L 258 70 L 248 47 L 234 30 L 216 17 L 199 9 L 165 1 L 98 1 L 74 6 Z M 130 130 L 133 130 L 137 134 L 150 154 L 151 159 L 146 166 L 139 165 L 130 158 L 123 164 L 118 166 L 113 165 L 110 161 L 111 151 L 115 145 Z M 179 74 L 188 72 L 204 77 L 216 87 L 225 101 L 230 115 L 231 132 L 227 142 L 217 151 L 206 155 L 191 154 L 183 149 L 176 142 L 166 125 L 162 111 L 163 93 L 167 84 Z M 84 72 L 94 77 L 103 90 L 105 99 L 105 109 L 103 118 L 93 138 L 81 150 L 72 154 L 59 154 L 47 149 L 39 141 L 36 134 L 36 117 L 42 99 L 50 87 L 63 76 L 73 72 Z";

const SKULL_VIEWBOX = { w: 263, h: 245 };
/** The original icon's box, CSS px, and its shadow's blur. */
const ICON_PX = 38;
const SHADOW_BLUR_PX = 6;
/** Room round the icon for the shadow (3σ of a 6 px CSS blur, and a bit). */
const PAD_PX = 10;
/** A sprite quad is the icon plus its shadow padding, this many icons wide. */
export const QUAD_PER_ICON = (ICON_PX + 2 * PAD_PX) / ICON_PX;
/** Texture edge, pixels: crisp on a 3× phone at the icon's size. */
const TEX = 256;

/** A square canvas with the shadow set up, and the scale from CSS px to it. */
function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D | null, number] {
    const c = document.createElement("canvas");
    c.width = c.height = TEX;
    const ctx = c.getContext("2d");
    const scale = TEX / (ICON_PX + 2 * PAD_PX);
    if (ctx) {
        ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
        // CSS blur radius is 2σ; canvas shadowBlur is 2σ too.
        ctx.shadowBlur = SHADOW_BLUR_PX * scale;
    }
    return [c, ctx, scale];
}

function texture(c: HTMLCanvasElement): THREE.Texture {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

/** The skull, as the SVG drew it: fitted into its 38 px box, centred. */
export function skullTexture(): THREE.Texture {
    const [c, ctx, scale] = canvas();
    if (ctx) {
        const fit = (ICON_PX * scale) / SKULL_VIEWBOX.w;
        const w = SKULL_VIEWBOX.w * fit;
        const h = SKULL_VIEWBOX.h * fit;
        ctx.translate((TEX - w) / 2, (TEX - h) / 2);
        ctx.scale(fit, fit);
        ctx.fillStyle = "#ffffff";
        ctx.fill(new Path2D(SKULL_PATH), "evenodd");
    }
    return texture(c);
}

/** Points of a five-pointed star round `(cx, cy)`, point up. */
function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.closePath();
}

/**
 * A gold coin in the skull's manner: flat, no outline, the same soft shadow.
 * A darker rim, the Pop Print yellow face, and a star stamped in it.
 */
export function coinTexture(): THREE.Texture {
    const [c, ctx, scale] = canvas();
    if (ctx) {
        const mid = TEX / 2;
        const r = (ICON_PX / 2) * scale;
        ctx.fillStyle = "#e39b00";
        ctx.beginPath();
        ctx.arc(mid, mid, r, 0, Math.PI * 2);
        ctx.fill();
        // The rest casts no shadow of its own onto the coin.
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "#ffd400";
        ctx.beginPath();
        ctx.arc(mid, mid, r * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 246, 196, 0.9)";
        ctx.lineWidth = r * 0.07;
        ctx.beginPath();
        ctx.arc(mid, mid, r * 0.9, Math.PI * 0.95, Math.PI * 1.55);
        ctx.stroke();
        ctx.fillStyle = "#e39b00";
        star(ctx, mid, mid + r * 0.03, r * 0.5, r * 0.21);
        ctx.fill();
    }
    return texture(c);
}
