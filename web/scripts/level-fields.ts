/**
 * Bakes each level's field outline (`fieldOutline`) into
 * `public/levels/fields.json`, from the globe's countries. Run with
 * `bun run level:fields` after changing the level table or the countries;
 * the output is committed, and a unit test fails if it is stale.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { decodeCountries, type BakedCountries } from "../src/core/geo/countries";
import { fieldOutline } from "../src/features/levels/level-fields";
import { LEVELS } from "../src/features/levels/level-table";

const source = new URL("../public/globe/countries.json", import.meta.url);
const target = new URL("../public/levels/fields.json", import.meta.url);

export function bakeFields(baked: BakedCountries) {
    const countries = decodeCountries(baked);
    return {
        levels: LEVELS.map(level => {
            const country = countries.find(c => c.id === level.country.id);
            if (!country) throw new Error(`level ${level.id}: no country ${level.country.id}`);
            return {
                id: level.id,
                country: level.country.name,
                gridSize: level.gridSize,
                bots: level.bots,
                outline: fieldOutline(country, level.gridSize)
            };
        })
    };
}

if (import.meta.main) {
    const fields = bakeFields(JSON.parse(readFileSync(source, "utf8")));
    writeFileSync(target, JSON.stringify(fields) + "\n");
    for (const l of fields.levels) console.log(`${l.id} ${l.country}: ${l.outline.length / 2} points`);
}
