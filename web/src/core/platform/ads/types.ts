export type AdKind = "interstitial" | "rewarded";
export type AdPlacement = "level-complete" | "level-retry" | "revive";

/** `rewarded` only when a rewarded ad was watched to the end. */
export interface AdResult {
    shown: boolean;
    rewarded: boolean;
}

/** What an ad network (or a stand-in) must do. The hooks are for networks
 *  that want to know when play runs or loading ends. */
export interface AdProvider {
    readonly name: string;
    init(): Promise<void>;
    isReady(kind: AdKind): boolean;
    show(kind: AdKind, placement: AdPlacement): Promise<AdResult>;
    gameplayStart?(): void;
    gameplayStop?(): void;
    loadingFinished?(): void;
}

export const NOT_SHOWN: AdResult = { shown: false, rewarded: false };
