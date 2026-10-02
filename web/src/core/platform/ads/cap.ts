/** Seconds that must pass after any ad before an interstitial may show. */
export const INTERSTITIAL_GAP_S = 90;

/**
 * Our own interstitial limit, whatever the network allows: none before the
 * player's first win, and at most one per `INTERSTITIAL_GAP_S` after any ad.
 * Times in milliseconds.
 */
export class InterstitialCap {
    private lastAd = -Infinity;

    constructor(private readonly gapMs = INTERSTITIAL_GAP_S * 1000) {}

    allows(now: number, hasWon: boolean): boolean {
        return hasWon && now - this.lastAd >= this.gapMs;
    }

    /** An ad of either kind was shown. */
    note(now: number) {
        this.lastAd = now;
    }
}
