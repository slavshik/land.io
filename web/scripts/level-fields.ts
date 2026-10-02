/** Bake missing playable country SVGs; --force replaces hand edits too. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { decodeCountries, type BakedCountries } from "../src/core/geo/countries";
import { fieldOutline } from "../src/features/levels/level-fields";
import { LEVELS } from "../src/features/levels/level-table";

const source = new URL("../public/globe/countries.json", import.meta.url);
const target = new URL("../public/levels/countries/", import.meta.url);

/** The index is metadata only; the SVG is the editable source of geometry. */
export const fieldIndex = LEVELS.map(level => ({
    id: level.id,
    slug: level.svg
        .split("/")
        .at(-1)!
        .replace(/\.svg$/, ""),
    country: level.country.name,
    gridSize: level.gridSize,
    bots: level.bots
}));

export function bakeFields(baked: BakedCountries, directory = target, force = false) {
    const countries = decodeCountries(baked);
    mkdirSync(directory, { recursive: true });
    for (const level of fieldIndex) {
        const country = countries.find(c => c.id === LEVELS[level.id - 1].country.id);
        if (!country) throw new Error(`level ${level.id}: no country ${level.country}`);
        const outline = fieldOutline(country, level.gridSize);
        const path = [];
        for (let i = 0; i < outline.length; i += 2) {
            path.push(
                `${i === 0 ? "M" : "L"} ${outline[i].toFixed(4)} ${(-outline[i + 1]).toFixed(4)}`
            );
        }
        const id = level.country
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/</g, "&lt;");
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 2 2">\n  <path id="${id}" d="${path.join(" ")} Z"/>\n</svg>\n`;
        try {
            writeFileSync(new URL(`${level.slug}.svg`, directory), svg, {
                flag: force ? "w" : "wx"
            });
        } catch (error) {
            if (!force && (error as NodeJS.ErrnoException).code === "EEXIST") continue;
            throw error;
        }
    }
    writeFileSync(new URL("index.json", directory), JSON.stringify(fieldIndex, null, 2) + "\n");
}

if (import.meta.main) {
    bakeFields(JSON.parse(readFileSync(source, "utf8")), target, process.argv.includes("--force"));
}
