# 120. Start screen without the globe

Date: 2026-10-07

## Status

Accepted

Amends [98. Start on the globe, and dive into the field](0098-start-on-the-globe-and-dive-into-the-field.md)

Amends [109. Draw heavy previews off the page](0109-draw-heavy-previews-off-the-page.md)

## Context

The frame rate dropped while the player stepped through looks on the start
screen. Two WebGL contexts were at work there: the turning globe, drawn
every frame on the page, and the look picker's render worker drawing 36
turntable frames per new look on an `OffscreenCanvas`. They share one GPU,
which on phones stalls the page's frames.

## Decision

- The start screen shows only the globe screen's sky; the globe is not
  mounted or drawn until Play opens it. Its idle spin is gone.
- On the start screen the globe is built in the background (countries,
  meshes, its WebGL context) but not drawn, so Play opens it with no
  build stall, zooming from the whole globe to the focus level as before.

## Consequences

- While the start screen is up, the preview worker is the only WebGL
  context drawing.
- The start screen loses the turning globe behind it.
