# 96. Pause by reason, and an ad layer with AdSense

Date: 2026-10-03

## Status

Accepted

Amended by [103. Smoke curtain around ads, and a quick give-up on empty ads](0103-smoke-curtain-and-quick-give-up-on-empty-ads.md)

## Context

Phase 2 of the [levels plan](../LEVELS-PLAN.md) needs ads that hold the game.
The one pause flag (`shared/lib/game-pause.ts`) let any closer unpause what
another holder still held. The plain web build needs real ads, under
publisher `pub-9297579852890442`; later builds for other platforms will use
their own ad SDKs, so the game must not depend on any one network.

## Decision

- `core/engine/pause.ts`: `pause(reason)` / `resume(reason)` over a set of
  reasons (`ad`, `revive`, `result`, `modal`, `hidden`); `gamePaused` is true
  while any holds. A hidden tab pauses with `hidden`.
- `core/platform/ads/`: `AdService` over an `AdProvider` interface. Every ad
  pauses with `ad` and always resumes: on close, throw, or after 120 s. A
  provider still starting after 3 s shows nothing. Rewards count only for a
  rewarded ad watched to the end.
- Our cap: no interstitial before the first conquered country, and at most
  one per 90 s after any ad. Rewarded ads are not capped. Last-ad time is
  per session.
- Interstitials: on Next after a win (`level-complete`) and on Play again
  after a death (`level-retry`). The flow waits for the ad to close.
- Providers, picked at build time with `ADS` (`__ADS__`) and overridden by
  `?ads=` in any build:
  - `adsense` (default): the H5 Games Ads API (`adBreak`/`adConfig`).
    Interstitials are `type: "next"`. Rewarded ads are `type: "reward"`,
    calling `showAdFn` at once since the player already chose the game's own
    revive offer; the reward is earned on `adViewed`. The script loads at
    start-up; debug builds request test ads only (`data-adbreak-test`). A
    blocked script means no ads; an ad not started within 3 s counts as not
    shown. Automated browsers (`navigator.webdriver`) get `none`, so the test
    suite never requests real ads.
  - `placeholder` (full-screen card, 5 s countdown, close at any time),
    `instant` (tests), `none`.
- Nothing outside `core/platform/ads/` knows the network. A platform build
  sets its own `ADS` value, plus a provider file when it needs one.
- `public/ads.txt` holds the seller line for a build served at a domain root.

## Consequences

- The deployed game is served under `slavshik.me/games/theiogame/`, so
  AdSense reads `ads.txt` at `slavshik.me/ads.txt`, in the site's own repo.
- H5 Games ads must be enabled for the AdSense account and the site approved;
  until then breaks end unfilled and the game goes on.
- The API can't report a rewarded fill in advance, so the revive offer can
  appear and then have no ad; that counts as declining.
- `COI=1` (COEP `require-corp`) blocks the AdSense script.
- Production honours `?ads=instant`; restrict it once real rewards matter.
