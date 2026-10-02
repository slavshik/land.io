import { SVGLoader } from "three/addons/loaders/SVGLoader.js";

/** A level chooses an asset; neither the worker nor renderer chooses a shape. */
export interface LevelField {
    svg: string;
}

export const DEFAULT_FIELD: LevelField = { svg: "./levels/circle.svg" };
export const SQUARE_FIELD: LevelField = { svg: "./levels/square.svg" };

/**
 * Import one closed SVG outline into normalized game coordinates. Curve
 * sampling happens once at load time; Rust validates the resulting polygon.
 * The viewBox fits the square grid without stretching its aspect ratio.
 */
export async function loadFieldOutline(field: LevelField): Promise<number[]> {
    const response = await fetch(field.svg);
    if (!response.ok) throw new Error(`Cannot load field SVG: ${response.status}`);
    const text = await response.text();
    const xml = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    if (xml.nodeName !== "svg" || xml.querySelector("parsererror")) {
        throw new Error("Field asset must be valid SVG");
    }
    const box = (xml.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
    const [x, y, width, height] = box;
    if (box.length !== 4 || !box.every(Number.isFinite) || width <= 0 || height <= 0) {
        throw new Error("Field SVG needs a finite, positive viewBox");
    }
    const { paths } = new SVGLoader().parse(text);
    const outlines = paths.flatMap(path => path.subPaths);
    if (outlines.length !== 1) throw new Error("Field SVG needs exactly one closed outline, without holes");
    const points = outlines[0].getPoints(32);
    if (points.length < 4 || points[0].distanceTo(points[points.length - 1]) > 1e-6) {
        throw new Error("Field SVG outline must be closed");
    }
    points.pop(); // Rust and the fence mesh close the last edge themselves.
    if (points.length > 512) throw new Error("Field SVG outline exceeds 512 sampled vertices");
    if (points.some(p => p.x < x - 1e-6 || p.x > x + width + 1e-6 || p.y < y - 1e-6 || p.y > y + height + 1e-6)) {
        throw new Error("Field SVG outline must fit its viewBox");
    }
    const scale = 2 / Math.max(width, height);
    const flat = points.flatMap(p => [
        (p.x - x - width / 2) * scale,
        -(p.y - y - height / 2) * scale
    ]);
    if (!flat.every(n => Number.isFinite(n) && Math.abs(n) <= 1 + 1e-6)) {
        throw new Error("Field SVG outline must fit its viewBox");
    }
    return flat.map(n => Math.max(-1, Math.min(1, n)));
}

/**
 * An outline (east right, north up, as the SVG and the globe draw it) as the
 * game's field: x negated, because the follow camera and the minimap draw
 * game +x on the screen's left. Reversed, so it stays counter-clockwise.
 * Only the game's copy; the fill screen draws the outline as it is (ADR 99).
 */
export function toGameOutline(outline: readonly number[]): number[] {
    const out: number[] = [];
    for (let i = outline.length - 2; i >= 0; i -= 2) out.push(-outline[i], outline[i + 1]);
    return out;
}
