# 117. Frame budget on phones

Date: 2026-10-05

## Status

Accepted

## Context

Profiling the Android WebView build (ADR 116) over CDP, with WebGL and
`requestAnimationFrame` instrumented, during `?autoplay` with ten bots:

- The simulation froze for good within seconds of starting on a slow CPU,
  every time, in any browser. The render loop's first call passed
  timestamp 0 to a `THREE.Timer` counting from `performance.now()`, so the
  first step was minus the page's age, uncapped by the 0.05 s upper clamp.
  The engine never returned from a negative step. Fast machines usually
  happened to discard that step; a phone does not.
- The main thread spent ~8–14 ms of script per frame on a desktop-class CPU.
- About 2.4 MB went to the GPU through `bufferSubData` every frame. three.js
  re-sends a whole buffer on `needsUpdate`, and the dynamic buffers are
  sized for the worst case: 4096 vertices per trail and groove, 4608 coins
  and their shadows, the kill tail. All of it was sent, every frame, for
  every player, used or not and changed or not.
- Each name tag projected itself by reading `innerWidth`/`innerHeight`
  right after the previous tag's transform was written, forcing a layout
  per tag per frame; the collectibles and minimap did the same. It was
  the largest JavaScript cost in the profile.
- three.js draws a `transparent` `DoubleSide` material in two passes, back
  faces then front, setting `needsUpdate` before each. Every trail and
  groove therefore cost two draw calls and two program look-ups
  (`getParameters`, `getProgramCacheKey`) a frame.
- A phone's canvas was 2× its CSS size, multisampled: about 1.5 M pixels
  shaded per frame on budget GPUs.

## Decision

- `GameEngine::tick` treats a step that is not finite and non-negative as
  a step of zero, and the render loop starts from `requestAnimationFrame`
  with its frame delta clamped at zero.
- Dynamic buffers upload only what is used: `uploadPrefix` in
  `core/scene/upload.ts` sets an update range over the used prefix.
  Trails rebuild only when their inputs change, which they do not between
  ticks.
- Per-frame code reads the window size from `core/scene/viewport.ts`,
  updated on resize, and sizes canvases with a `ResizeObserver`; it never
  reads layout in the render loop.
- See-through double-sided ribbons set `forceSinglePass`: a flat ribbon has
  no faces to sort.
- Dynamic resolution: the renderer starts at a pixel ratio of
  `min(devicePixelRatio, 2)` and drops it by 0.25, down to 1, after each
  two-second window of play averaging below 50 fps. It never raises it
  again, so it cannot oscillate. It is off under test automation and with
  `?preserveBuffer`, so screenshots stay comparable.

## Consequences

On the emulator, the same scene went from 9–14 ms to ~3 ms of script per
frame, 2.4 MB to ~7 KB of uploads per frame, 32 to 12 program switches,
and from a 33 ms to a 16.7 ms median frame. The emulator's own GPU
translation still caps it near 40 fps, so the gain on a phone has yet to be
measured on hardware. A phone that steps its resolution down stays there
for the session, even if the slowdown was brief. New dynamic geometry
should use `uploadPrefix`, and new screen-space overlays `viewport`.
