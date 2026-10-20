import { describe, expect, test } from "bun:test";
import { leagueFor, levelForXp, levelProgress, seasonAt, seasonReset, xpForLevel } from "../src/features/online/grades";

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

// The same as `meta::tests::seasons_are_four_weeks_and_reset_halfway`.
test("seasons are four weeks and reset halfway", () => {
    const epoch = 1_767_571_200;
    const len = 28 * 24 * 3600;
    expect([seasonAt(epoch), seasonAt(epoch + len - 1), seasonAt(epoch + len)]).toEqual([1, 1, 2]);
    expect([seasonReset(1600), seasonReset(800)]).toEqual([1300, 900]);
});
