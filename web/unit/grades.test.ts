import { describe, expect, test } from "bun:test";
import { leagueFor, levelForXp, levelProgress, xpForLevel } from "../src/features/online/grades";

// The same numbers as `meta::tests::levels_and_leagues_match_the_client`.
describe("grades", () => {
    test("levels and leagues match the server", () => {
        expect([xpForLevel(1), xpForLevel(2), xpForLevel(3), xpForLevel(10)]).toEqual([0, 100, 282, 2700]);
        expect([levelForXp(0), levelForXp(99), levelForXp(100), levelForXp(2700)]).toEqual([1, 1, 2, 10]);
        expect([leagueFor(0), leagueFor(900), leagueFor(1099), leagueFor(1100), leagueFor(1700)]).toEqual([
            "bronze",
            "silver",
            "silver",
            "gold",
            "legend"
        ]);
    });

    test("progress runs from 0 at a level to just under 1", () => {
        expect(levelProgress(100)).toBe(0);
        expect(levelProgress(191)).toBeCloseTo(0.5, 1);
    });
});
