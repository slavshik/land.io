# 106. One canvas on screen; switch scenes behind smoke

Date: 2026-10-03

## Status

Accepted

Amends [104. Smoke over the globe-to-level seam](0104-smoke-over-the-globe-to-level-seam.md)

## Context

The globe drew over a hidden-but-drawn game canvas, so both WebGL
canvases were on screen around every switch. Opening the smoke also
flashed: the dark layer's delayed fade-out, with `fill: forwards`, sat at
opacity 0 for its 120 ms delay, showing what was underneath.

## Decision

- Only one of the game and globe canvases is on screen. While the globe
  is up (start screen, level select, or a dive not yet hidden), the game's
  canvas is `visibility: hidden` and not drawn.
- Every switch between them happens while the screen is fully dark:
  - Globe → level: the dive, smoke closes, the globe goes (canvas
    detached, scene suspended, ADR 105), the level comes in and draws, the
    smoke opens with the intro.
  - Level → globe (Next after a win; Menu from a result or pause): smoke
    closes (or stays closed after an interstitial, `stayCovered`), the
    scene switches, the smoke opens once the globe has drawn a frame
    (`globeDrawn`, at most 3 s).
- The globe screen no longer fades in or out; the smoke hides the switch.
- `SmokeCurtain` animations use `fill: both`; `close()` on a closing or
  closed curtain returns the same promise rather than starting over.
- `setSceneCover` (lobby) lets `main.ts` run Menu's switch behind smoke.

## Consequences

- Menu and Next now take about 1.1 s of smoke before the globe appears,
  and about 0.5 s more until it is clear.
- Lobby to globe and globe to lobby stay instant: the same globe.
