import { describe, expect, test } from "bun:test";
import { AdService, InterstitialCap, INTERSTITIAL_GAP_S, type AdProvider } from "../src/core/platform/ads";

const GAP = INTERSTITIAL_GAP_S * 1000;

describe("interstitial cap", () => {
    test("none before the first win", () => {
        expect(new InterstitialCap().allows(1e9, false)).toBe(false);
        expect(new InterstitialCap().allows(1e9, true)).toBe(true);
    });

    test("at most one per gap after any ad", () => {
        const cap = new InterstitialCap();
        cap.note(1000);
        expect(cap.allows(1000 + GAP - 1, true)).toBe(false);
        expect(cap.allows(1000 + GAP, true)).toBe(true);
    });
});

/** A service over `provider` that records the game's pause and resume. */
function service(provider: Partial<AdProvider>, opts: { hasWon?: boolean; now?: () => number; timeoutMs?: number } = {}) {
    const log: string[] = [];
    const full: AdProvider = { name: "test", init: async () => {}, isReady: () => true, show: async () => ({ shown: true, rewarded: true }), ...provider };
    const ads = new AdService(full, {
        hasWon: () => opts.hasWon ?? true,
        now: opts.now,
        timeoutMs: opts.timeoutMs,
        hold: { pause: () => log.push("pause"), resume: () => log.push("resume") }
    });
    return { ads, log };
}

describe("ad service", () => {
    test("overlapping requests show only one ad and keep its pause", async () => {
        let finish!: (result: { shown: boolean; rewarded: boolean }) => void;
        let started!: () => void;
        const showing = new Promise<void>(resolve => (started = resolve));
        let shows = 0;
        const { ads, log } = service({
            show: () => {
                shows++;
                started();
                return new Promise(resolve => (finish = resolve));
            }
        });
        const first = ads.rewarded("revive");
        const second = ads.interstitial("level-retry");
        await showing;
        expect(shows).toBe(1);
        expect(await second).toEqual({ shown: false, rewarded: false });
        expect(log).toEqual(["pause"]);
        finish({ shown: true, rewarded: true });
        expect(await first).toEqual({ shown: true, rewarded: true });
        expect(log).toEqual(["pause", "resume"]);
    });

    test("pauses for the ad and resumes after", async () => {
        const seen: string[] = [];
        const { ads, log } = service({
            show: async () => {
                seen.push(log.join());
                return { shown: true, rewarded: true };
            }
        });
        expect(await ads.rewarded("revive")).toEqual({ shown: true, rewarded: true });
        expect(seen).toEqual(["pause"]);
        expect(log).toEqual(["pause", "resume"]);
    });

    test("a throwing provider still resumes, unrewarded", async () => {
        const { ads, log } = service({ show: () => Promise.reject(new Error("boom")) });
        expect(await ads.rewarded("revive")).toEqual({ shown: false, rewarded: false });
        expect(log).toEqual(["pause", "resume"]);
    });

    test("a hanging provider resumes on the timeout, unrewarded", async () => {
        const { ads, log } = service({ show: () => new Promise(() => {}) }, { timeoutMs: 20 });
        expect(await ads.rewarded("revive")).toEqual({ shown: false, rewarded: false });
        expect(log).toEqual(["pause", "resume"]);
    });

    test("a provider that never finishes starting shows nothing", async () => {
        const log: string[] = [];
        const ads = new AdService(
            { name: "stuck", init: () => new Promise(() => {}), isReady: () => false, show: async () => ({ shown: true, rewarded: true }) },
            { hasWon: () => true, initWaitMs: 20, hold: { pause: () => log.push("pause"), resume: () => log.push("resume") } }
        );
        expect(await ads.rewarded("revive")).toEqual({ shown: false, rewarded: false });
        expect(log).toEqual([]);
    });

    test("a provider that is not ready shows nothing and never pauses", async () => {
        let ready = false;
        const { ads, log } = service({ isReady: () => ready });
        expect(await ads.rewarded("revive")).toEqual({ shown: false, rewarded: false });
        expect(log).toEqual([]);
        ready = true;
        expect(await ads.rewarded("revive")).toEqual({ shown: true, rewarded: true });
        expect(log).toEqual(["pause", "resume"]);
    });

    test("an interstitial is never a reward", async () => {
        const { ads } = service({});
        expect(await ads.interstitial("level-complete")).toEqual({ shown: true, rewarded: false });
    });

    test("interstitials follow the cap; rewarded ads do not", async () => {
        let now = 0;
        const { ads, log } = service({}, { now: () => now });
        expect((await ads.interstitial("level-complete")).shown).toBe(true);
        now = GAP - 1;
        expect((await ads.interstitial("level-retry")).shown).toBe(false);
        expect((await ads.rewarded("revive")).shown).toBe(true);
        now += GAP;
        expect((await ads.interstitial("level-retry")).shown).toBe(true);
        expect(log.filter(l => l === "pause")).toHaveLength(3);
    });

    test("an empty ad holds that kind back for a while", async () => {
        let now = 0;
        let shows = 0;
        const { ads } = service(
            {
                show: async () => {
                    shows++;
                    return { shown: false, rewarded: false };
                }
            },
            { now: () => now }
        );
        expect((await ads.rewarded("revive")).shown).toBe(false);
        expect(ads.rewardedReady()).toBe(false);
        expect((await ads.rewarded("revive")).shown).toBe(false);
        expect(shows).toBe(1);
        expect((await ads.interstitial("level-retry")).shown).toBe(false);
        expect(shows).toBe(2);
        now = 60_000;
        expect(ads.rewardedReady()).toBe(true);
    });

    test("the curtain closes before the ad and opens after it", async () => {
        const log: string[] = [];
        const ads = new AdService(
            {
                name: "test",
                init: async () => {},
                isReady: () => true,
                show: async () => {
                    log.push("ad");
                    return { shown: true, rewarded: true };
                }
            },
            {
                hasWon: () => true,
                hold: { pause: () => log.push("pause"), resume: () => log.push("resume") },
                curtain: {
                    close: async () => void log.push("close"),
                    open: async () => void log.push("open")
                }
            }
        );
        await ads.rewarded("revive");
        expect(log).toEqual(["pause", "close", "ad", "resume", "open"]);
    });

    test("no interstitial before the first win", async () => {
        const { ads, log } = service({}, { hasWon: false });
        expect((await ads.interstitial("level-retry")).shown).toBe(false);
        expect(log).toEqual([]);
    });
});
