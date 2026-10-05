# 114. Clouds instead of smoke for the curtain

Date: 2026-10-06

## Status

Accepted

Amends [103. Smoke curtain around ads, and a quick give-up on empty ads](0103-smoke-curtain-and-quick-give-up-on-empty-ads.md)

## Context

The dark smoke puffs started inside the screen, already visible, and
read as hard-edged circles popping in. The transition should feel like
flying through clouds.

## Decision

- `shared/ui/smoke-curtain.ts` becomes `cloud-curtain.ts`
  (`CloudCurtain`, test id `cloud-curtain`); the `Curtain` contract is
  unchanged.
- 27 puffs (was 14), every third a small one. Each has a white crown and
  white-to-sky-blue lobes over a grey/blue/slate underside, for depth; the
  cover layer is a white-to-pale-blue gradient instead of near black.
- Close 1.5 s, open 1.65 s (were 1.1 s and 1.25 s).
- Each puff starts 60–74 vmax out at opacity 0 and fades up to 0.85 over
  the first quarter of its path; on the way out it fades to 0 again.
- Every lobe gradient fades to transparent inside the puff's box, so no
  circular edge shows; the `border-radius` clip is gone.

## Consequences

- Still only `transform`/`opacity` on the compositor, with about twice the
  layers.
- Every covered switch and ad break takes 0.4 s longer
  ([ADR 104](0104-smoke-over-the-globe-to-level-seam.md)'s 1.1 s close).
- The screen goes pale, not dark, behind an ad and between scenes.
