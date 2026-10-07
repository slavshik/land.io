# 109. Draw heavy previews off the page

Date: 2026-10-03

## Status

Accepted

Amended by [120. Start screen without the globe](0120-start-screen-without-the-globe.md)

## Context

The start screen gets a look picker ([SHOP-PLAN](../SHOP-PLAN.md) phase 3) that shows the player's cube in 3D. A second live WebGL canvas next to the globe breaks the one-canvas rule (ADR 106) and costs main-thread frames. The player also asked that heavy drawing be able to run in an `OffscreenCanvas` in general, not only for the shop.

## Decision

- `core/offscreen/` is a general layer for drawings made off the page's canvas. A **job** takes data and returns `ImageBitmap`s, touching no DOM and no game state.
- `OffscreenRenderer` (the page side) sends jobs to a render worker that owns one Three.js renderer on an `OffscreenCanvas` (`serveJobs`). If the worker can't get WebGL or can't start (older Safari), the same jobs run on the page's thread on an `OffscreenCanvas` or a detached canvas. Callers can't tell which path ran.
- Results are cached per key. The oldest are dropped beyond a limit and their bitmaps closed; `clear()` frees them all.
- A feature owns its jobs and its worker entry, for example `features/shop/preview-worker.ts`. That keeps `core` free of feature imports.
- The page paints the bitmaps on a 2D canvas, so only the globe or the game holds a WebGL canvas on screen.
- The shop's `turntable` job draws a look (cube on its zone slab, trail running off) as 36 frames of at most 256² px that loop with a gentle swing; the slider plays them at 18 fps. It prefetches the looks either side, keeps three, and frees them when the start screen goes.
- The page-side fallback imports the job statically, not with `import()`. The job is 1.7 kB, three.js is already in the main chunk, and a dynamic import made the top-level-await plugin leave the main chunk unminified (+450 kB).
- The slider: arrows or a swipe step through the colours. A colour the player owns is worn as soon as it is shown; any other colour shows its price and Buy (or "NEED n").

## Consequences

- The render worker is its own chunk, ~140 kB gzipped (mostly three.js). It loads after the start screen mounts and is outside the main bundle budget. The main chunk grew by ~2.5 kB gzipped.
- Up to ~28 MB of bitmaps are held while the start screen is up, and none during play.
- Later candidates for jobs: country thumbnails, fill-screen stills, share images. Moving the game canvas itself into a worker stays open, but name tags, HUD flights and input read the camera on the page.
