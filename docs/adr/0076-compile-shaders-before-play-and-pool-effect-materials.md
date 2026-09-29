# 76. Compile shaders before play and pool effect materials

Date: 2026-09-29

## Status

Accepted

## Context

The player saw a slight lag right after a zone cut, and suggested spreading
the work that follows a cut over several animation frames.

We measured before changing anything. A Playwright harness ran 40 s of
autoplay with 20 bots. It timed every animation-frame callback and message
handler, logged every worker frame, and took a CPU profile against an
unminified build.

- The frame after each of the human's captures took 4–7 ms, against a
  1.1 ms median. The worker tick (under 1 ms) and message handling (about
  0 ms) were not the cause.
- Of those 4–7 ms, 2.3–4.4 ms was one shader program being compiled:
  `setProgram` → `acquireProgram` → `new WebGLProgram` → a synchronous
  `getProgramInfoLog` wait on the driver.
- The capture burst and the death shatter each made a new see-through
  `MeshLambertMaterial` per effect and disposed it at the end. Nothing else
  in the scene is see-through Lambert, so disposing the last one made
  three.js free the program, and the next capture or death compiled it again.
  That happened 17 times in 40 s: 8 after human captures, 9 after deaths.
- The first deaths and kills of a session also compiled the skull, coin,
  shadow and kill-tail programs once. Those instanced meshes are built empty
  and only compile when they first have something to draw.

Once the compiles were gone, the rest of a capture frame was many small
pieces of 0.2–0.4 ms each: zone rebuild, burst spawn, death detection,
collectibles update, minimap. That is within normal frame variance (p99
2.1 ms). Spreading them over animation frames would show zones and bursts a
frame late and gain nothing measurable.

## Decision

- **Pool effect materials.** Effects that fade take their material from
  `core/scene/fade-materials.ts` and hand it back when done. Pooled
  materials are never disposed, so their program lives for the session.
  Neither burst creates materials any more.
- **Warm up on the first frame.** `app/warm-up.ts` calls
  `renderer.compile()` once, after the first real frame's systems have run.
  - By then every lazily built mesh exists, and `compile()` compiles the
    empty instanced ones too, since it ignores the instance count.
  - A stand-in mesh in a pooled fade material covers the short-lived
    effects. It is in the scene only while `compile()` runs.
  - This happens under the lobby, before the player joins.
- **Do not defer work across frames.** The remaining work is small and
  spread out, so a frame-budget scheduler is not worth the one-frame latency
  it would add.
- **Regression test.** `tests/e2e/shader-warmup.spec.ts` counts
  `createProgram` calls during 16 s of autoplay, after a 4 s start-up. It
  requires the window to include captures, deaths and collectible drops, and
  requires zero new programs. With the old dispose-at-end behaviour it fails
  (6 programs).

## Consequences

- In the same scenario, capture frames now take 0.7–2.9 ms, and the worst
  frame of the run fell from 6.7–7.2 ms to 3.8 ms. Frames that compile
  dropped from 17 to 2, and those two spend only 0.2 ms on first-use uniform
  setup.
- On a phone, several times slower than the desktop measured here, the
  compile spikes were the difference between a smooth capture and a dropped
  frame.
- A new effect with its own material kind must either use the pool (or a
  pool like it) or add a stand-in mesh to the warm-up. The spec fails if it
  does neither.
