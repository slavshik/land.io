import type { Curtain } from "../../../shared/ui/cloud-curtain";
import { pause, resume } from "../../engine/pause";
import { InterstitialCap } from "./cap";
import { NOT_SHOWN, type AdKind, type AdPlacement, type AdProvider, type AdResult } from "./types";

/** An ad that has not settled by now is given up on, so the game resumes. */
const SHOW_TIMEOUT_MS = 120_000;
/** A provider still starting by now (a script that never loads) shows nothing. */
const INIT_WAIT_MS = 3000;
/** After an ad of a kind came back empty, that kind is not asked for again
 *  for this long: a network with nothing to show must not hold every
 *  transition (nor offer a revive it cannot give). */
const MISS_BACKOFF_MS = 60_000;

export interface AdServiceOptions {
    /** Whether the player has won a level yet: no interstitial before. */
    hasWon: () => boolean;
    now?: () => number;
    timeoutMs?: number;
    initWaitMs?: number;
    /** The game's pause, replaced in tests. */
    hold?: { pause(): void; resume(): void };
    /** Darkens the screen before an ad and clears it after. */
    curtain?: Curtain;
}

/**
 * The one way the game shows ads: pauses for the ad, applies our cap, and
 * always resumes, whether the provider resolves, throws or never answers.
 */
export class AdService {
    private readonly cap = new InterstitialCap();
    private readonly now: () => number;
    private readonly timeoutMs: number;
    private readonly hold: { pause(): void; resume(): void };
    private showing = false;
    private readonly missedAt: Record<AdKind, number> = { interstitial: -Infinity, rewarded: -Infinity };
    private ready: Promise<void>;

    constructor(
        readonly provider: AdProvider,
        private readonly options: AdServiceOptions
    ) {
        this.now = options.now ?? (() => performance.now());
        this.timeoutMs = options.timeoutMs ?? SHOW_TIMEOUT_MS;
        this.hold = options.hold ?? { pause: () => pause("ad"), resume: () => resume("ad") };
        this.ready = provider.init().catch(error => console.warn(`Ads (${provider.name}) failed to start`, error));
    }

    /** An interstitial at `placement` if the cap allows one; settles once it
     *  closes. `stayCovered` leaves the curtain closed after it, for a caller
     *  that changes the scene behind it and opens the curtain itself. */
    interstitial(placement: AdPlacement, { stayCovered = false } = {}): Promise<AdResult> {
        if (!this.cap.allows(this.now(), this.options.hasWon())) return Promise.resolve(NOT_SHOWN);
        return this.show("interstitial", placement, stayCovered);
    }

    /** Whether a rewarded ad can be offered now. */
    rewardedReady(): boolean {
        return !this.showing && this.safeReady("rewarded");
    }

    /** A rewarded ad the player asked for. Not capped. */
    rewarded(placement: AdPlacement): Promise<AdResult> {
        return this.show("rewarded", placement);
    }

    gameplayStart() {
        this.call(() => this.provider.gameplayStart?.());
    }

    gameplayStop() {
        this.call(() => this.provider.gameplayStop?.());
    }

    loadingFinished() {
        this.call(() => this.provider.loadingFinished?.());
    }

    private async show(kind: AdKind, placement: AdPlacement, stayCovered = false): Promise<AdResult> {
        if (this.showing) return NOT_SHOWN;
        // Reserve the request before waiting for init: another caller can
        // arrive while the provider's script is still loading.
        this.showing = true;
        let wait: ReturnType<typeof setTimeout> | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let paused = false;
        let covered = false;
        try {
            await Promise.race([
                this.ready,
                new Promise<void>(go => (wait = setTimeout(go, this.options.initWaitMs ?? INIT_WAIT_MS)))
            ]);
            clearTimeout(wait);
            if (!this.safeReady(kind)) return NOT_SHOWN;
            this.hold.pause();
            paused = true;
            if (this.options.curtain) {
                covered = true;
                await this.options.curtain.close().catch(() => {});
            }
            const timeout = new Promise<AdResult>(settle => {
                timer = setTimeout(() => settle(NOT_SHOWN), this.timeoutMs);
            });
            const result = await Promise.race([this.provider.show(kind, placement), timeout]);
            if (result.shown) this.cap.note(this.now());
            else this.missedAt[kind] = this.now();
            return { shown: result.shown, rewarded: kind === "rewarded" && result.shown && result.rewarded };
        } catch (error) {
            console.warn(`Ad (${this.provider.name}) failed`, error);
            this.missedAt[kind] = this.now();
            return NOT_SHOWN;
        } finally {
            clearTimeout(wait);
            clearTimeout(timer);
            this.showing = false;
            if (paused) this.hold.resume();
            // Not awaited: what comes next is revealed as the clouds clear.
            if (covered && !stayCovered) void this.options.curtain?.open().catch(() => {});
        }
    }

    private safeReady(kind: AdKind): boolean {
        if (this.now() - this.missedAt[kind] < MISS_BACKOFF_MS) return false;
        try {
            return this.provider.isReady(kind);
        } catch {
            return false;
        }
    }

    private call(hook: () => void) {
        try {
            hook();
        } catch (error) {
            console.warn(`Ads (${this.provider.name}) hook failed`, error);
        }
    }
}
