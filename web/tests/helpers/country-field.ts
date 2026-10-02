import { readFileSync } from "node:fs";

/** Fixture reader for authored country fields; runtime uses SVGLoader. */
export function countryField(svgPath: string, country: string): number[] {
    const svg = readFileSync(new URL(`../../public/${svgPath}`, import.meta.url), "utf8");
    const paths = [...svg.matchAll(/<path\b([^>]*)>/g)];
    if (paths.length !== 1 || !/viewBox=["']-1 -1 2 2["']/.test(svg)) throw new Error(`Invalid country SVG: ${svgPath}`);
    const tag = paths[0][1];
    if (tag.match(/\bid=["']([^"']*)["']/)?.[1] !== country) throw new Error(`Missing country id: ${svgPath}`);
    const d = tag.match(/\bd=["']([^"']*)["']/)?.[1] ?? "";
    const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
    const token = new RegExp(`[MLZ]|${number.source}`, "g");
    if (d.replace(token, "").replace(/[\s,]/g, "")) throw new Error("flatten curves, absolute M/L/Z only");
    const tokens = d.match(token) ?? [];
    if (tokens.shift() !== "M" || tokens.pop() !== "Z") throw new Error("Expected one closed M/L/Z path");
    const points: number[] = [];
    while (tokens.length) {
        if (tokens[0] === "L") tokens.shift();
        const x = Number(tokens.shift());
        const y = Number(tokens.shift());
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Expected coordinate pair");
        points.push(x, -y);
    }
    return points;
}
