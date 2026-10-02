# 94. Stars round the globe, and turn before diving

Date: 2026-10-03

## Status

Accepted

Amends [88. Pick levels on a globe](0088-pick-levels-on-a-globe.md)

## Context

The player wanted to see stars when zooming out on the globe, and found
that Play dived straight in even after the globe had been spun away from the
chosen country.

## Decision

- **Stars.** The game's star sphere (`createStarSphere`, the same map) sits
  round the globe, radius 25 inside a far plane of 40, and turns with it, as
  if the camera flew round the Earth. Until the map loads, or if it fails,
  the screen's own background shows through the clear canvas. Its texture
  is disposed with the scene.
- **Farther out on narrow screens.** The farthest view is at least the old
  4.2, and far enough that the globe with 1.3 radii of room fits the
  narrower way (about 10 on a phone in portrait), so a phone sees the whole
  globe among the stars.
- **Turn, then dive.** Play turns the chosen country to the front first if
  it is more than about 3° off, in 0.2–0.55 s by how far, backing out to the
  opening view on a turn over about 35°, then dives in as before.

## Consequences

- From a spun globe, Play takes up to about 1.25 s before the level starts.
