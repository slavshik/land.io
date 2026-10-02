import { adsenseProvider } from "./adsense";
import { NOT_SHOWN, type AdKind, type AdProvider, type AdResult } from "./types";

export type AdProviderName = "adsense" | "placeholder" | "instant" | "none";

/** No ads: nothing shows and nothing is rewarded. */
export const noneProvider: AdProvider = {
    name: "none",
    init: async () => {},
    isReady: () => false,
    show: async () => NOT_SHOWN
};

/** Every ad shows and finishes at once. For tests. */
export const instantProvider: AdProvider = {
    name: "instant",
    init: async () => {},
    isReady: () => true,
    show: async kind => ({ shown: true, rewarded: kind === "rewarded" })
};

/** Seconds a placeholder ad runs before it counts as watched. */
const PLACEHOLDER_S = 5;

/**
 * A stand-in for a real network: a full-screen "AD" card counting down, with
 * a close button. Plain DOM over everything, as a network's own overlay
 * would be. Closing before the countdown ends earns no reward.
 */
export const placeholderProvider: AdProvider = {
    name: "placeholder",
    init: async () => {},
    isReady: () => true,
    show: kind => showPlaceholder(kind)
};

function showPlaceholder(kind: AdKind): Promise<AdResult> {
    return new Promise(settle => {
        const card = document.createElement("div");
        card.dataset.testid = "ad-placeholder";
        card.dataset.kind = kind;
        card.style.cssText =
            "position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;" +
            "justify-content:center;gap:16px;background:#111;color:#fff;font:700 20px system-ui,sans-serif;" +
            "touch-action:none;user-select:none";
        const title = document.createElement("div");
        title.textContent = "AD";
        title.style.cssText = "font-size:64px;letter-spacing:8px;opacity:.85";
        const count = document.createElement("div");
        count.dataset.testid = "ad-countdown";
        count.style.opacity = "0.7";
        const close = document.createElement("button");
        close.dataset.testid = "ad-close";
        close.textContent = "✕";
        close.setAttribute("aria-label", "Close ad");
        close.style.cssText =
            "position:absolute;top:max(16px,env(safe-area-inset-top));right:16px;width:44px;height:44px;" +
            "border:0;border-radius:22px;background:#fff3;color:#fff;font-size:20px;cursor:pointer";
        card.append(title, count, close);
        document.body.append(card);

        let left = PLACEHOLDER_S;
        const label = () =>
            (count.textContent = left > 0 ? `${kind === "rewarded" ? "Reward" : "Skip"} in ${left}` : "Done");
        label();
        const tick = setInterval(() => {
            left--;
            label();
            if (left <= 0) clearInterval(tick);
        }, 1000);
        // Swallow input so nothing reaches the game under the card.
        const stop = (e: Event) => e.stopPropagation();
        for (const type of ["pointerdown", "touchstart"]) card.addEventListener(type, stop);
        close.addEventListener("click", () => {
            clearInterval(tick);
            card.remove();
            settle({ shown: true, rewarded: kind === "rewarded" && left <= 0 });
        });
    });
}

export function providerByName(name: AdProviderName): AdProvider {
    if (name === "adsense") return adsenseProvider;
    if (name === "instant") return instantProvider;
    if (name === "none") return noneProvider;
    return placeholderProvider;
}
