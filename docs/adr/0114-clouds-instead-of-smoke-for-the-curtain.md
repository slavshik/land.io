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
- Puffs are white to soft sky blue, with a white crown; the cover layer is
  a white-to-pale-blue gradient instead of near black.
- Each puff starts 80–95 vmax out, past the screen's corners, at opacity 0,
  and fades up to 0.85 over the first fifth of its path; on the way out it
  fades to 0 again.
- Every lobe gradient fades to transparent inside the puff's box, so no
  circular edge shows; the `border-radius` clip is gone.

## Consequences

- Same cost: still only `transform`/`opacity` on the compositor.
- The screen goes pale, not dark, behind an ad and between scenes.
