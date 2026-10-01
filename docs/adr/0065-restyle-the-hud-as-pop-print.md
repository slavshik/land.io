# 65. Restyle the HUD as Pop Print

Date: 2026-09-28

## Status

Accepted

Amends [64. Restyle the HUD as the Candy design](0064-restyle-the-hud-as-the-candy-design.md)

Amended by [81. Bring back the capture share popup](0081-bring-back-the-capture-share-popup.md)

## Context

A second design handoff, "Pop Print" (option 2b of the HUD redesign),
replaces the Candy look with comic-print pop art: cream cards, 3px ink
borders, diagonal hard shadows, halftone dots, misregistered text shadows,
tilted stickers and starbursts. It covers the same screens and the same state
and events, so only the presentation changes.

## Decision

- Everything in ADR 64 that is not about looks stands: the Canvas 2D
  minimap, the top-five board plus the human's row, kill and combo detection,
  the `over` phase and `killed_by`.
- No capture popup: the `+X.X%` text and its star flash are removed at the
  player's request. The capture share is still read from the frame header and
  drives the 3D cube burst; the leaderboard shows the running total. This
  retires the popup ADR 46 introduced.
- The leaderboard stays top-right and the minimap bottom-right on phones too,
  unlike the mock's top-left/top-right. The phone kill banner rises to 160 px
  from the bottom, above the minimap.
- Fonts are Anton (display) and Space Grotesk 700 (body), still self-hosted
  through `@fontsource`. Lilita One and Nunito are removed. Neither new font
  has Cyrillic, so Cyrillic names fall back to Impact or the system font.
- Tokens live in `web/src/ui/pop.css`, which also carries the design's
  `prefers-reduced-motion` rule. Starbursts are one `<Star>` component: clip-path
  layers for shadow, ink outline, fill and label. The leader's "1" star on name
  tags is built from the same classes in plain DOM.
- The game over title is SPLAT. or OOPS., with the killer's name highlighted
  in their colour. The title's `slam` entrance plays once; the mock loops it.
- Deviations: on phones the start and game over blur is 6 px, not 12 px, for
  the per-frame cost; the "(you)" suffix on the human's leaderboard row is
  hidden on phones, where it would truncate the name.

## Consequences

- The web bundle ships Anton and Space Grotesk subsets in place of Lilita One
  and Nunito.
- Browser specs match the new copy (LEADERBOARD, N PLAYERS, OOPS.).
