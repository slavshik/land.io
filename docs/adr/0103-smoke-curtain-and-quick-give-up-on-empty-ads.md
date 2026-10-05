# 103. Smoke curtain around ads, and a quick give-up on empty ads

Date: 2026-10-03

## Status

Accepted

Amends [96. Pause by reason, and an ad layer with AdSense](0096-pause-by-reason-and-an-ad-layer-with-adsense.md)

Amended by [114. Clouds instead of smoke for the curtain](0114-clouds-instead-of-smoke-for-the-curtain.md)

## Context

In production AdSense has no fill yet. Each break waited 3 s for an ad
that never started, with the game paused and nothing on screen: a freeze
at every Next, Play again and revive. Ads also cut in and out abruptly.

## Decision

- An AdSense break not started within 1.5 s (was 3 s) counts as not shown.
- `AdService`: an ad of a kind that came back empty (or threw, or timed
  out) is not requested again for 60 s; `rewardedReady()` is false
  meanwhile, so no revive offer it cannot pay for.
- `AdService` takes an optional `Curtain`: after the pause and before the
  ad it awaits `close()`; after the ad it starts `open()` without waiting,
  so the next screen is revealed as it clears. No curtain when the cap or
  readiness rules the ad out.
- `shared/ui/smoke-curtain.ts`: 14 small soft gradient puffs scaled up,
  swirling in from every side on random paths, sizes, shapes and shades
  per show; a dark layer above them fades in last, and out first on the
  way back. Only `transform`/`opacity` via the Web Animations API: runs on
  the compositor, no shader or canvas (ADR 76 untouched), DOM built once at
  start-up. `prefers-reduced-motion` gets only the dark fade. It sits at
  `--z-curtain` (50), under ad overlays, and swallows input while shown.

## Consequences

- An empty break now costs about 1.1 s of smoke plus up to 1.5 s of dark,
  once per minute per kind, instead of a 3 s freeze every time.
- After an empty rewarded ad, death skips the revive offer for 60 s.
- Every ad, including `instant` and `placeholder`, plays the curtain.
