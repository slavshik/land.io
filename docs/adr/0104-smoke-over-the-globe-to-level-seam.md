# 104. Smoke over the globe-to-level seam

Date: 2026-10-03

## Status

Accepted

Amended by [106. One canvas on screen; switch scenes behind smoke](0106-one-canvas-on-screen-switch-scenes-behind-smoke.md)

Amends [98. Start on the globe and dive into the field](0098-start-on-the-globe-and-dive-into-the-field.md)

## Context

After the globe's dive, the globe faded over the level's opening view.
The seam showed, and the level loaded with the dived globe frozen on screen.

## Decision

- Play on the globe dives as before, then closes the ad smoke curtain
  ([ADR 103](0103-smoke-curtain-and-quick-give-up-on-empty-ads.md)) while
  the level loads in parallel. The scene is swapped (`enterWorld`) only
  once the screen is dark.
- When the level's game takes over, the camera intro starts and the smoke
  opens over it; the dived globe goes at once instead of fading.
- A level that fails to load opens the smoke back over the lobby.

## Consequences

- Loading costs no extra time unless it outlasts the 1.1 s close
  (measured: done within it). The smoke runs on the compositor, so
  main-thread loading work does not stall it.
- Input is swallowed while the smoke is up, so the dive cannot be
  interrupted from the level start.
