# 86. Celebrate a win on the field before its card

Date: 2026-10-02

## Status

Accepted

Amends [84. Play campaign levels, built in place](0084-play-campaign-levels-built-in-place.md)

## Context

The win card cut straight from the field to a full-screen cyan print: too
abrupt. The player asked for an effect on the field first, then the popup,
without the hard contrast.

## Decision

- **1.5 s on the field first.** The game still pauses on the win, but the
  frame-time effects play on. A capture burst goes off at the player, then
  eight more round its land, 0.13 s apart, pulled 35% in from the edge. The
  camera eases back to 1.7× its follow distance (`FollowCamera.setZoom`).
- **Then the card fades in.** The backdrop's opacity and blur rise over
  0.6 s, the title slams 0.25 s in, the summary and buttons rise in after it.
  Its buttons do not exist before the card shows, so nothing can be tapped
  early.
- Starting a level or leaving for the menu puts the camera back.

## Consequences

- A win takes about 2.3 s from the capture to a usable card.
- The bursts reuse the capture burst's pooled meshes and fade materials, so
  no shader compiles (ADR 76).
