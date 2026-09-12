# Frame jitter: 60 FPS but visibly stuttery

## Symptom, corrected (2026-09-10)
User reports the game **visibly stutters** while the FPS counter reads 60 — at only 25 bots.
This is a *different* symptom from the one chased in `PERF-DEBUG.md`, and the distinction is
the whole problem:

- **Slow motion** = the simulation advances less than real time. Measured by `simRatio`.
  **Ruled out:** `simRatio` was 0.997–1.000 across every run, including a 14-minute soak.
- **Jitter** = the right *number* of frames arrive, at the *wrong intervals*. The FPS counter
  (`fpsFrames++` per rAF, reported once a second) cannot see this at all: 60 unevenly spaced
  frames and 60 evenly spaced frames both read "60".

### Why the earlier investigation missed it
The data was already there and was misread. From the 4-minute run:

```
gap p50=16.70  p99=20–30  max=33–36
```

I recorded that as "occasional tail" and moved on. A p99 of 24–30 ms against a 16.7 ms
median **is** the stutter — every one of those frames is a visible hitch. Total time stayed
correct, so the metric I had chosen (`simRatio`) reported success while the thing the user
could see went unmeasured.

**Lesson for this round: measure the distribution, not the total.**

## What actually reaches the screen
`main.ts` renders every rAF, but player positions only change when a `frame` message arrives
from the worker, and there is **no interpolation**. So worker-message jitter maps directly to
visible motion jitter: a late frame draws the same position twice, then the next frame jumps
double the distance. At a steady 60 FPS.

## Allocation inventory (GC is the leading suspect — the user's own guess)
Per frame, at 26 players:

| Site | Allocation | Count/frame |
|---|---|---|
| `game-worker.ts:156` | `new Float32Array(pCount*13)` — **not in `transferables`, so structured-cloned** | 1 + clone |
| `game-worker.ts:173,181,192` | `new Float32Array(memory.buffer, …)` views, 3 per player | ~78 |
| `game-worker.ts:221–223` | `trailBuf/zoneBuf/grooveBuf.slice()` | 3 |
| `game-worker.ts:236` | `new Uint8Array(...).slice()` when `gridDirty` | 0–1 |
| `main.ts:189,231` | `new THREE.Vector3(...)` | 1 |

≈ **85 objects/frame ≈ 5 000/second.** The file's own comment says "Pre-allocated buffers to
avoid GC" — the intent is already documented, the implementation only got partway there.

## Separate bug found while counting: buffers are sized for 16 players
`MAX_PLAYERS = 16`, but `?bots=` accepts up to 50 (51 players). `trailBuf` is
`16 * 512` floats; the loop runs over *all* players and guards with
`trailOffset + tLen <= trailBuf.length`, so once the budget is exhausted later players'
trails are **silently dropped** rather than drawn. Correctness, not perf — but it is in the
same function and should be fixed while we are here.

## How to profile this properly
Worker-side timing was insufficient — it cannot see main-thread stalls or GC. Add, on the
**main thread**:

1. **rAF interval distribution** — p50/p95/p99/max plus counts over 20 ms and 33 ms. This is
   the symptom, measured directly.
2. **Long tasks** — `PerformanceObserver({type:'longtask'})` gives duration and attribution
   for anything blocking ≥50 ms.
3. **Heap sawtooth** — sample `performance.memory.usedJSHeapSize`; a steep repeating sawtooth
   is GC pressure, a rising floor is a genuine leak.
4. **Frame-arrival interval** — spacing of `frame` messages from the worker, which is what
   actually drives motion.

## Protocol
1. Instrument the main thread with the four metrics above; expose on `window.__jitter`.
2. Reproduce at ~25 bots and record the **distribution** before changing anything.
3. One change per iteration, re-measure, keep or revert on the numbers.
4. `cargo test -p paper-io-engine` stays green (233).
5. Log every iteration below, including refutations.

## Iteration 1 — the jitter is in message arrival, not rendering

```
rAF gaps:       p50 16.7  p95 16.8  p99 16.8  max 16.8   over20ms 0     over33ms 0
frameMsg gaps:  p50 16.7  p95 20.0  p99 22.8  max 35.8   over20ms 357   over33ms 7
longTasks:      0
heap:           23.6 MB flat, 0 drops
```

**The render loop is flawless** — 7 360 frames, not one over 20 ms. So this is not a
rendering problem, not a GPU problem, and not a long-task problem.

**The simulation updates arrive unevenly**: 4.9% of `frame` messages land more than 20 ms
apart, 7 of them over 33 ms. Because `main.ts` renders the *last received* positions with
**no interpolation**, each late message draws the previous position a second time and the
next one jumps double the distance. Perfectly even 60 FPS, visibly uneven motion — exactly
what was reported.

**GC is refuted as the cause here.** Zero long tasks and a completely flat heap across two
minutes. The per-frame allocations catalogued above are real, but they are not producing
pauses. Worth cleaning up on their own merits; not the culprit.

### Why the messages jitter
The sim is lockstepped: main sends `tick` on rAF, the worker replies with `frame`, and that
reply is handled **on the main thread, which is busy rendering (~4.5 ms/frame)**. The worker
itself is not slow — `tick` 1.5–2.5 ms, `build` 0.1 ms — so the variance is in *when the main
thread gets to the message*, not in producing it.

Two directions, one per iteration:
- **Attribute first.** The user says this is new, and the engine A/B has never been run
  against *this* metric. Rebuild WASM from `2241f04` (pre-geometry-fixes), keep the probe,
  compare `frameMsg` p99. If unchanged, the geometry changes are exonerated and `three`
  0.185 becomes the prime suspect.
- **Interpolate rendered positions**, so message jitter stops mapping 1:1 onto motion.
  Standard for a worker-driven sim, and fixes the symptom whatever the cause.

## Iteration 3 — measuring the symptom itself, and interpolating

`frameMsgGaps` measures *delivery*; it cannot show whether motion looks smooth. Added the
metric that does: **distance the drawn position moves per rendered frame**. Even motion means
near-constant steps; stutter means 0, 2x, 0, 2x. Headline is `cv` = std/mean.

### Baseline, interpolation disabled (`?nointerp`)

```
motion.cv        0.621
stalledFrames    1742 / 6297  = 27.7%     ← frames where the picture barely moved
doubleFrames     9
rAF              p99 16.8ms, over20ms 0   ← render loop still flawless
```

**27.7% of rendered frames do not advance.** Far worse than the 4.9% of late messages
implied, and the reason is beat frequency, not lateness: the render loop and the simulation
are two unsynchronised ~60 Hz clocks, so roughly one rAF in four finds no new state and
redraws the previous position. That is the stutter, and it is invisible to any FPS counter.

### The change
Render one simulation step behind and blend between the two most recent states:
- `PrevPosition` component holds the outgoing state; `wasmSyncSystem` carries it forward,
  and **snaps instead of blending on spawn/respawn** so a respawned cube does not slide in
  from where it died.
- `frame.seq` marks genuinely new simulation states. The ECS sync systems were running on
  *every* rAF, which would have overwritten `PrevPosition` with the current one and left
  nothing to interpolate. Gating on `seq` fixes that and removes the redundant work.
- `alpha = (now - seqAt) / seqInterval`, clamped to 1 — a late frame holds still rather than
  extrapolating players through walls. `seqInterval` is clamped to 4–50 ms so one
  pathological gap cannot stretch the window.
- Angles blend along the shortest arc; the camera uses the same `alpha` (otherwise the world
  shears against the player on every late frame).
- `?nointerp` pins `alpha = 1` for A/B without a rebuild.

Cost: ~16 ms of added input latency, the standard trade for a worker-driven simulation.

## Iteration 4 — the harness was measuring a stationary player

Every "motion" number in iterations 1–3 is void. `tick_entity` refuses to move an entity
whose `steering.moving` is false, and that flag is only set once input arrives. `main.ts`
posts input **only while a key is held**, but the shared `runBot` helper uses
`page.keyboard.press()` — down and up within one tick. If the release lands before the next
rAF the input is never posted and the player never moves at all.

Proof: `distinctPositions: 1` — the player sat on its spawn cell (`-42.5,-42.5`, the first
legal spawn) for a whole 20-second run while `alive: true`, `simRatio: 0.999` and the bots
moved normally.

The tell I ignored for three iterations: `meanStep` swung 0.0966 → 0.114 → 0.0404 between
runs that were supposed to be identical. That number describes the *player's speed*; it had
no business changing at all. I was comparing noise and drawing conclusions from it.

⚠️ **This also affects `battery-drain.spec.ts`**, which uses the same `runBot`: the
60-minute battery benchmark has been measuring an idle game, not gameplay.

Fixed by driving with `keyboard.down`/`up` and holding each direction.

## Iteration 5 — interpolation measurably hurts; reverted

With a genuinely moving player and both policies sampled from the **same frame stream**:

| policy | cv | stalled | double |
|---|---|---|---|
| raw (current) | **0.123** | 1.1% | 0.4% |
| interpolated | 0.300 | 0.8% | 0.2% |

Interpolation bought 0.3pp fewer stalls for **2.4x the step-length variance**. Reverted.

**Why raw is already smooth — the real conclusion.** Frame delivery genuinely jitters (947
arrivals over 20 ms in that run), but the `pendingDt` fix from `PERF-DEBUG.md` converts a
late frame into a *proportionally larger step* instead of a freeze. The simulation absorbs
delivery jitter on its own. Interpolating on top only blended in stale state and added error.
That fix is worth considerably more than its 0.1% showing on `simRatio` suggested.

### Final state of this branch

```
raw   cv=0.087  stalled=0.4%  double=0.4%  n=6727
rAF   p50=16.7  p99=16.8  max=16.8  over20ms=0
frameMsg p50=16.7 p99=22.8 max=37.9 over20ms=286
longTasks=0   heap 24.3MB flat, 0 collections
```

**Stop condition met** — rAF p99 is at the frame budget with zero long tasks.

### Kept
- `pendingDt` (from PERF-DEBUG.md) — absorbs delivery jitter.
- `frame.seq` gate — ECS sync no longer re-runs on repeat frames.
- Reused `THREE.Vector3` for the camera — one less allocation per frame.
- `maxPlayers` sized from the real player count — trails past player 16 were being silently
  dropped.

### Reverted
- Render-side interpolation (`PrevPosition`, alpha blending, render clock) — measurably worse.

### Still unresolved
The user's stutter did not reproduce here. This build measures smooth on this machine, in
headless Chrome, at 25 bots. What would settle it is `__jitter()` from a session where the
stutter is actually visible — the split between `rAF`, `frameMsg` and `motion` says
immediately which layer is at fault, and all three are instrumented.

## Log
| Date | Change / hypothesis | Jitter p99 | Long tasks | Verdict |
|---|---|---|---|---|
| 2026-09-10 | Baseline, 25 bots, 2min | rAF p99 **16.8** (perfect); frameMsg p99 **22.8**, max 35.8, 357/7350 over 20ms | 0 | Jitter is real, and it is in **message arrival**, not rendering. |
| 2026-09-10 | GC pressure (user's hypothesis) | heap flat 23.6MB, **0 collections** | 0 | **Refuted here.** Allocations exist but cause no pauses. |
| 2026-09-10 | Did the geometry fixes cause the jitter? | A/B, WASM rebuilt from `2241f04`: frameMsg p99 **24.7** vs **22.8**, over20ms **755** vs **357** | 0 | **Refuted — inverted.** Pre-fix engine is ~2x worse. The jitter predates the changes. |
| 2026-09-10 | Baseline of the real symptom (`?nointerp`) | motion **cv 0.621**, stalled **1742/6297 (27.7%)**, double 9 | 0 | Stutter quantified: one rendered frame in four does not advance. |
| 2026-09-10 | Interpolation, window = last measured gap | motion **cv 0.625**, stalled 917, double **731** | 0 | **Void** — measured a stationary player (see iteration 4). |
| 2026-09-10 | Harness validity | `distinctPositions: 1` — player never moved; `runBot` taps keys, engine needs them held | 0 | **Harness bug.** Invalidates all iteration 1–3 motion numbers. Also affects `battery-drain.spec.ts`. |
| 2026-09-10 | Interpolation, controlled A/B, moving player | raw **cv 0.123** vs interpolated **0.300** | 0 | **Reverted.** 2.4x worse variance for 0.3pp fewer stalls. |
| 2026-09-10 | Final state after revert | motion **cv 0.087**, stalled 0.4%; rAF p99 **16.8ms** | 0 | **Smooth here.** Stop condition met; user's stutter still not reproduced. |

## Iteration 2 — the jitter predates my changes, and was worse before them

Rebuilt WASM from `2241f04` (the commit before the geometry fixes), keeping the identical
probe, harness, bot seed and bot count:

| metric | pre-fix engine `2241f04` | current engine `66e476b` |
|---|---|---|
| frameMsg p95 | 22.3 ms | **20.0 ms** |
| frameMsg p99 | 24.7 ms | **22.8 ms** |
| frameMsg max | 36.1 ms | 35.8 ms |
| **messages over 20 ms** | **755** / 7343 | **357** / 7350 |
| heap | 28.2 MB | **23.6 MB** |
| rAF p99 | 16.8 ms | 16.8 ms |

**The old engine jitters about twice as much.** The geometry fixes did not introduce this;
they roughly halved it — plausibly because `get_cells_line` no longer double-registers every
leftward segment in the trail index, and `line_intersection` no longer returns phantom hits
to the bot raycasts.

So the report's "this is new since your changes" is **not supported by measurement**. The
jitter is pre-existing. Whatever made it newly *noticeable* is elsewhere — `three` 0.185 and
`vite` 8.2.2 arrived in the same rebase and remain unexamined, and simple attention effects
cannot be excluded either.

**This changes the goal.** There is no regression to revert. The remaining question is not
"what did I break" but "why does a 4.9%-late message produce visible stutter at all" — and
the answer is the missing interpolation, which is a design gap rather than a regression.
Fixing that helps regardless of what made it noticeable.
