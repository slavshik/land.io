# 83. Browser specs wait for events, not fixed windows

Date: 2026-10-02

## Status

Accepted

Amended by [92. Level specs steer by distance, without bots](0092-level-specs-steer-by-distance-without-bots.md)

## Context

CI renders with SwiftShader and gets a few frames a second (4–11 fps
measured from `autoplay.spec.ts`). Three specs assumed a fast machine and
failed on most CI runs since 2026-09-28:

- `autoplay.spec.ts` expected more than 20 frames in 1.8 s.
- `shader-warmup.spec.ts` expected a death within a fixed 16 s window.
- `lobby.spec.ts` capped the spin at 200 presses and expected the self-cut
  title "OOPS.", although a bot can cut the human first ("SPLAT.").

Software GL alone did not reproduce this on a Mac. Software GL plus CDP
`Emulation.setCPUThrottlingRate` at 40× reproduced the first two failures;
at 80× the game does not start within the default 5 s poll timeout.

## Decision

- A spec waits for the events it needs (`expect.poll`), with a time budget,
  and does not assume how many frames or deaths fit in a fixed window.
- Frame-time logic is checked in frames, since frame time is capped at 50 ms.
- A spec that cannot control who kills the human accepts every valid outcome.
- `shader-warmup.spec.ts` runs on `gridSize=60`, so 20 bots meet sooner.
- To reproduce a slow runner, run a spec under software GL with CDP CPU
  throttling at 40×.

## Consequences

- The three specs pass at 40× throttling and finish as soon as their events
  happen, which is faster than before on a fast machine.
- Specs that need the game to start at all still assume less than 5 s.
