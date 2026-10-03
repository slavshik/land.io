import { NOT_SHOWN, type AdKind, type AdPlacement, type AdProvider, type AdResult } from "./types";

/**
 * Google AdSense through its H5 Games Ads API (`adBreak`/`adConfig`), the
 * AdSense format for ads inside games. The plain web build's provider
 * (ADR 96); other platforms get their own provider and `ADS` value.
 */

/** The publisher this build's ads are for; also in the site's `ads.txt`. */
export const ADSENSE_CLIENT = "ca-pub-9297579852890442";
const SCRIPT = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
/** An ad that has not started by now is not coming: the game goes on.
 *  Preloaded breaks start at once; an unfilled one may never answer. */
const START_TIMEOUT_MS = 1500;

interface PlacementInfo {
    breakStatus: string;
}

interface AdBreak {
    type: "next" | "reward";
    name: string;
    beforeAd?: () => void;
    afterAd?: () => void;
    beforeReward?: (showAdFn: () => void) => void;
    adDismissed?: () => void;
    adViewed?: () => void;
    adBreakDone?: (info: PlacementInfo) => void;
}

type AdsQueue = { push(o: object): void };

function queue(): AdsQueue {
    const w = window as unknown as { adsbygoogle?: AdsQueue };
    w.adsbygoogle = w.adsbygoogle || ([] as unknown as AdsQueue);
    return w.adsbygoogle;
}

let loaded = false;

export const adsenseProvider: AdProvider = {
    name: "adsense",

    init: () =>
        new Promise<void>((resolve, reject) => {
            const script = document.createElement("script");
            script.async = true;
            script.src = SCRIPT;
            script.crossOrigin = "anonymous";
            script.dataset.adClient = ADSENSE_CLIENT;
            // Development and debug builds ask for test ads only, so playing
            // them never counts as traffic.
            if (__DEBUG__) script.dataset.adbreakTest = "on";
            script.onload = () => {
                loaded = true;
                // The game says when to preload; it has no sound to hand over.
                queue().push({ preloadAdBreaks: "on", sound: "off" });
                resolve();
            };
            // Blocked (an ad blocker, offline): no ads, the game unaffected.
            script.onerror = () => reject(new Error("AdSense script did not load"));
            document.head.append(script);
        }),

    // The API cannot say in advance whether an ad is waiting; a break with
    // none ends at once with `adBreakDone`, and counts as not shown.
    isReady: () => loaded,

    show: (kind: AdKind, placement: AdPlacement) =>
        new Promise<AdResult>(settle => {
            let started = false;
            let viewed = false;
            let done = false;
            const finish = (result: AdResult) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                settle(result);
            };
            const timer = setTimeout(() => {
                if (!started) finish(NOT_SHOWN);
            }, START_TIMEOUT_MS);
            const brk: AdBreak = {
                type: kind === "rewarded" ? "reward" : "next",
                name: placement,
                beforeAd: () => (started = true),
                // Comes after the reward's verdict (adViewed / adDismissed),
                // so the game need not wait on adBreakDone as well.
                afterAd: () => finish({ shown: true, rewarded: kind === "rewarded" && viewed }),
                adBreakDone: info => {
                    const shown = started || info.breakStatus === "viewed" || info.breakStatus === "dismissed";
                    finish({ shown, rewarded: kind === "rewarded" && viewed });
                }
            };
            if (kind === "rewarded") {
                // The player already chose the reward in the game's own offer.
                brk.beforeReward = showAdFn => showAdFn();
                brk.adViewed = () => (viewed = true);
                brk.adDismissed = () => (viewed = false);
            }
            queue().push(brk);
        })
};
