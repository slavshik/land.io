# 100. Cancel interrupted campaign transitions

Date: 2026-10-03

## Status

Accepted

## Context

Review of the campaign against `main` found three gaps in the flows from
[ADR 90](0090-pause-a-level-and-exit-to-the-menu.md),
[ADR 96](0096-pause-by-reason-and-an-ad-layer-with-adsense.md) and
[ADR 98](0098-start-on-the-globe-and-dive-into-the-field.md).
Menu could interrupt a globe dive without settling its promise or restoring
Play. Escape could silently pause endless play or open a pause menu under a
revive offer. Concurrent ad requests could both pass the busy check before
provider initialization finished.

## Decision

- Returning to the menu or disposing the globe cancels its pending dive.
  The promise reports cancellation, so its caller does not start a level.
  Returning to idle resets the camera and Play state, including after a
  rejected level load. Menu remains usable during the dive.
- Bind Escape's pause action only when a campaign level exists and no
  modal, ad, revive or visibility pause holds the game.
- Reserve the ad service before awaiting initialization, rejecting overlapping
  requests. Release that reservation on every outcome; resume only a pause
  that this request acquired.

## Consequences

Interrupted starts can be retried without reloading the page. Campaign pause
and ad behavior retain their existing rules. Regressions cover cancellation,
failed field loading, Escape during endless play and revival, and overlapping
ad requests without contacting a real ad network.
