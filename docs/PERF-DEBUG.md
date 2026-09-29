# Perf regression: intermittent worker stalls

## Symptom (reported 2026-09-09)
After some minutes of play the game goes **very slow**, then recovers, then goes slow
again. Crucially:
- **FPS stays at 60** — the rAF render loop is fine.
- **Controls stay responsive** — main-thread input is fine.

That combination means the *simulation* is stalling, not the renderer: the worker's
`game.tick(dt)` is intermittently taking a very long time, so the world advances in slow
motion while JS keeps painting the last state at 60fps.

Reported as **new since the test/bugfix branch** (`66e476b`). Treat that as a strong
signal but verify — a change can expose a latent problem rather than create one.

## What changed in 66e476b (the only suspects)
1. `geometry::cut_trail_from_polygon` — `start_t..end_t` → `start_t..=end_t`
   (**adds one vertex per cut pair**)
2. `geometry::on_segment` — now delegates to `on_segment_loose`
   (**returns true in strictly more cases**: negative-slope collinear)
3. `geometry::line_intersection` — added a collinearity guard to the parallel branch
   (**returns None in strictly more cases**)
4. `zone::Zone::update_grid_cells` — clamp both ends of each bbox bound
5. `grid::Grid::get_cells_line` — suppress consecutive duplicate cells
   (**returns fewer cells**)

## Ranked hypotheses

**H1 — Zone polygon vertex growth (top suspect).**
`union_polygon_and_trail` appends the whole trail to the zone boundary, and change (1)
now keeps one more vertex per cut pair. `point_in_polygon` is O(V) in vertices, and
`update_grid_cells` is O(bbox_cells × V). If V climbs into the thousands, a capture
costs tens of ms. Periodicity fits: a zone grows → ticks slow → owner dies → zone resets
→ fast again. Note `game-worker.ts` caps `MAX_ZONE_FLOATS = 2048` (1024 vertices), which
suggests growth was already anticipated.

**H2 — More intersections found.** Change (2) makes `segments_intersect` true more often,
so `find_all_pti` yields more PTIs and `cut_trail_from_polygon` processes more pairs,
each O(V). Compounds H1.

**H3 — Bots behave differently.** Change (3) makes bot raycasting miss the phantom hits it
used to see, so bots may now hug walls/trails and produce much longer trails — which feeds
H1 and H2. Indirect but plausible.

**H4 — `update_grid_cells` range got larger.** Checked by hand: the only behavioural
deltas are (a) off-grid-left no longer hangs, (b) off-grid-right now stamps one clamped
column instead of an empty range. Both are cheaper or negligible. **Low priority.**

**H5 — `get_cells_line` dedupe.** Returns strictly fewer cells and does strictly less
registration work. Should only help. **Low priority.**

## Protocol
1. **Reproduce headlessly first.** `crates/engine/examples/tick_probe.rs` runs the real
   `GameEngine` with bots for N ticks natively, recording per-tick wall time and the
   metrics each hypothesis predicts (max/total zone vertices, PTI counts, trail lengths).
   No browser, no WASM — seconds per run.
   ```bash
   PATH="$HOME/.cargo/bin:$PATH" cargo run --release --example tick_probe
   ```
2. A run **reproduces** if per-tick time shows spikes ≫ the median, or grows without
   bound. Record the numbers before changing anything.
3. **Attribute before fixing.** Selectively revert each of the five changes in the probe
   and re-measure; do not fix on suspicion alone.
4. Fix, then re-run the probe and confirm the spike profile is gone.
5. Re-run `cargo test -p paper-io-engine` — all 233 tests must stay green. A perf fix that
   breaks a correctness test is not a fix.
6. Record findings below. One hypothesis per iteration.

## Iteration 1 — the Rust tick is NOT the stall

Probe: `crates/engine/src/probes/perf.rs` (test-only, `#[ignore]`d, compiled out of the WASM
build). 30 000 ticks with 5 bots = 500s of game time, run natively in **2.9 seconds**.

```
tick time (us)          ticks over 16.7ms (misses 60fps):   0
  median        72      ticks over 66.7ms (visibly stalled): 0
  p90          200
  p99          345      worst ticks cluster at ~2450, all ~470us
  p99.9        446
  max          477
```

**Nothing in `GameEngine::tick` comes within 35x of the 60fps budget.** `update_render_buffer`
runs inside `tick()`, so the entire Rust side is covered by this measurement.

Growth metrics stayed bounded and oscillating over the whole run — no unbounded accumulation:

| metric | range across 60 samples |
|---|---|
| max zone vertices | 16 – 233 |
| total zone vertices | 48 – 411 |
| max trail points | 38 – 296 |
| trail-index entries | 250 – 945 |

**H1 and H2 are dead** — zone polygons do not grow without bound, and even the largest
observed polygon costs microseconds. H4 and H5 were already low-priority and are covered by
the same absolute measurement.

⚠️ **Caveat:** the probe's human player steers on a sine wave and respawns instantly on
death. That is not identical to real play, so this rules out "tick is inherently slow",
not "tick can never be slow". But a 100x stall would have to show up somewhere in 30 000
samples, and nothing did.

### New hypothesis raised by this result

**H6 — the regression may not be mine at all.** The "last changes" the user tested include
the **rebase onto main**, which pulled in 8 commits of dependency updates: `three` 0.185,
`vite` 8.2.2, `hecs` 0.11, `wasm-pack` 0.15. The engine tick is fast *under hecs 0.11*
(this probe), so hecs is clear — but `three` and `vite` are squarely in the render/worker
path and were never suspected. Do not assume authorship of the bug; attribute it.

**H7 — the cost is in the worker's JS frame-building or `postMessage`.** `doTick` does far
more than `game.tick()`: it reads WASM memory into buffers, `slice()`s three arrays per
frame (fresh ArrayBuffer allocations), and transfers them. None of that is visible to the
Rust probe. This is where the next measurement belongs.

## Iteration 2 — found the amplifier: lost time on skipped ticks

Ran the real game in Chrome with the worker instrumented to time `tick()` and
frame-building separately (`window.__perf`). Under 50 bots for ~75s:

```
frames=4500 | tick p50=2.80 p99=5.00 max=5.10 | build p50=0.00 max=0.20 | gap p50=16.70 max=17.80
```

Healthy, 0 spikes — **the stall did not reproduce**. But reading the loop while it ran
turned up the mechanism that makes the reported symptom possible at all.

### The bug

`main.ts` locksteps the simulation to the worker: a tick is sent only when the previous
frame has come back (`frame.tickInFlight`, cleared in `worker-bridge.ts:46`). The `dt`
handed to that tick came from `timer.getDelta()` — **time since the last rAF, not since the
last tick**. On any frame where the tick is skipped, that frame's elapsed time was
**discarded**.

Modelled numerically (`scratchpad/dt-model.mjs`), as a fraction of real time the simulation
actually advances:

| worker round-trip | before (discard) | after (accumulate) |
|---|---|---|
| 15 ms | 100% | 100% |
| **17 ms** | **50%** | 100% |
| 20 ms | 50% | 100% |
| 40 ms | 33% | 100% |
| 60 ms | 25% | 75% (50ms cap, intentional) |

**A 2 ms regression takes the game to half speed.** It is a cliff at the 16.7 ms frame
budget, not a gradient — which is why a small worker hiccup reads as "VEEERYY SLOW", why it
recovers completely when the hiccup passes, and why the FPS counter never moves: rAF is
entirely unaffected, and input is posted every frame regardless of the tick gate.

### The fix
`web/src/main.ts` — carry unspent frame time forward in `pendingDt` and hand the
accumulated value to the next tick that actually goes out; reset it when a tick is sent.
The `Math.min(dt, 0.05)` cap stays, so a long stall (backgrounded tab, breakpoint) still
cannot produce one huge step that tunnels players through trails.

### What this does and does not settle
- **Settles:** why any worker hiccup becomes dramatic slow-motion at a steady 60 FPS.
  After the fix a hiccup costs a dropped frame, not half the game speed.
- **Does NOT settle:** what makes the worker occasionally exceed 16.7 ms in the first
  place. Not reproduced here — tick measured 2–5 ms with 50 bots. Candidates remain GC
  from the per-frame `slice()` allocations in `doTick`, a `gridDirty` burst, or something
  outside the engine entirely (H6: `three` 0.185 landed in the same rebase).

⚠️ A false start worth recording: an apparent "freeze" mid-investigation (FPS 0, 21776 ms)
was **my own tab going `visibilityState: "hidden"`**, which throttles rAF. Not the bug.
Browser timing tests are only valid with the tab visible and focused.

## Iteration 3 — measuring the symptom directly

The previous iterations measured *causes* (tick time, build time, zone growth). None
reproduced. This one measures the **symptom**:

```
simRatio = simulated ms delivered to the engine / real ms elapsed while alive
```

`1.0` is correct speed; `0.5` is the reported "very slow at 60fps". It is cumulative, so a
sustained stall drags it down and it stays down — no sampling luck required. Reported in the
worker's periodic perf line.

Harness: `web/tests/performance/sim-speed.spec.ts` drives the existing `runBot` helper for
four minutes at 30 bots under Playwright, which controls its own browser so the page is
genuinely visible (the extension tab was `hidden`, which throttles rAF and invalidates any
timing test — see the iteration 2 false start).

**What this can settle:** whether the game falls behind real time at all under sustained
automated play, and if so whether `tick`, `build` or `gap` moves with it.

**What it cannot settle:** if `simRatio` holds at 1.0, that is evidence the *fixed* build is
healthy — not proof the original bug is gone, because this harness never reproduced the
original. Attribution of the trigger still requires either a reproduction or the user's
`window.__perf` from a session where they actually see the stall.

### Result — with the fix (4.1 min, 31 players, 14 400 frames)

```
simRatio: worst=0.935 (startup transient)  final=0.998
tick   p50 1.2–2.5ms   max 4.6ms
build  p50 0.0ms       max 0.3ms
gap    p50 16.7ms      p99 20–30ms   max 33–36ms
```

The simulation holds **99.8%** of real time. Two findings matter more than the pass:

1. **`gap` routinely exceeds the 16.7 ms budget** — p99 sits at 20–30 ms with maxima of
   33–36 ms. Every one of those frames is a skipped tick, and under the old code each
   silently discarded ~16.7 ms of simulated time. The mechanism is not hypothetical; it
   fires continuously, just at low amplitude here.
2. **One genuine 116 ms stall was captured**, and it exonerates the engine outright:
   ```
   SPIKE frame=10210 tick=0.3 build=0.1 gap=116.7
   ```
   The worker did essentially *nothing* for 116 ms — 0.3 ms of tick, 0.1 ms of build. The
   time went somewhere between the main thread's `postMessage` and the worker's next entry:
   GC, main-thread jank, or message-port scheduling. Under the old code that single event
   would have thrown away ~100 ms of game time. **Zone growth is also ruled out again** —
   `maxZoneFloats` oscillated 38–312 with no trend across the whole run.

### Result — A/B with the fix reverted (identical harness)

```
with fix:      simRatio worst=0.935  final=0.998
without fix:   simRatio worst=0.972  final=0.997
```

**Statistically identical.** Under four minutes of automated play at 31 players, the dt fix
is worth roughly **0.1%** — not the difference between a playable game and slow motion.

### What this forces us to conclude

The earlier framing was too confident and is corrected here. Precisely:

- The dt bug **is real**, and the cliff **is real**: `dt-model.mjs` shows that *if* the
  worker round-trip sits above 16.7 ms, the simulation drops to 50% speed. That arithmetic
  is not in doubt.
- But the cliff only bites when the worker is **sustainedly** slow. In every workload
  reproduced here it is not: `gap` p50 stays at 16.7 ms and only its tail crosses the
  budget, so the old code loses ~0.1–0.3% of time rather than half.
- Therefore: **the dt fix is a correct fix for a latent cliff, and is NOT demonstrated to be
  the cause of the reported stall.** Keep it — it removes a genuine failure mode and costs
  nothing — but do not close the report on it.

**The trigger remains unreproduced and unattributed.** What is now well established is where
it is *not*: not the Rust engine (max 477 us native, 1–5 ms in browser), not zone growth
(bounded across three independent runs), not frame-building (0.0 ms), not hecs 0.11. The one
real stall captured (116 ms) had the worker idle throughout, pointing at GC / main-thread
jank / message-port scheduling — none of which the geometry changes plausibly touch.

## Iteration 4 — closing off the engine

Two gaps in the earlier measurements, both now filled.

**Bot count.** Iteration 1 ran 5 bots, which leaves the map nearly empty. Re-ran at 30
(`PROBE_BOTS=30`, the probe now reads `PROBE_TICKS`/`PROBE_BOTS` from the environment):

```
tick time (us): median 409  p99 989  max 1871
ticks over 16.7ms: 0
```

**`respawn()` was never being timed — in either probe.** In the Rust probe it was called
*before* `Instant::now()`; in the browser it is a separate message handler outside the
instrumented `doTick`. It was worth suspecting: `Grid::spawn_position` rejects any candidate
without a clear 13x13 neighbourhood, so as bots fill the map more candidates fail and it can
fall through to a second full scan. It is also exactly what runs in the state the 116 ms
spike was captured in (`tick=0.3ms` is too cheap for a live tick — the player was dead).

```
respawn() — 108 calls, us: median 356  p90 605  p99 797  MAX 1044
respawns over the 16.7ms frame budget: 0
```

**Refuted.** Respawn is microseconds even on a busy map.

### Standing conclusion

Everything inside the engine and the worker has now been measured and is fast:

| Ruled out | Best evidence |
|---|---|
| Rust tick, 5 bots | max 477 us / 30 000 ticks |
| Rust tick, 30 bots | max 1871 us / 30 000 ticks |
| `respawn()` / `spawn_position` | max 1044 us / 108 calls |
| Zone polygon growth | bounded, no trend, 3 independent runs |
| Worker frame-building | 0.0 ms p50, 0.3 ms max |
| `hecs` 0.11 | every probe above ran under it |

The only genuine stall captured had the worker **idle**: `tick=0.3ms build=0.1ms gap=116.7ms`.
Whatever consumes that time is outside the code this investigation can reach from Rust — GC,
main-thread jank, or message-port scheduling. None of the five geometry changes plausibly
touch any of those.

## Log
| Date | Hypothesis | Measurement | Verdict |
|---|---|---|---|
| 2026-09-09 | H1/H2 (zone growth, extra PTIs) | 30k-tick native probe: max tick 477us, 0 over budget; zone vertices bounded 16–233 | **Refuted.** Rust tick is not the stall. |
| 2026-09-10 | H7 (cost in worker JS frame-build) | In-browser split timing, 50 bots, 4500 frames: build p50 0.00ms max 0.20ms | **Refuted.** Frame-building is free. |
| 2026-09-10 | NEW — lost time on skipped ticks | `dt-model.mjs`: 17ms round-trip → sim runs at 50% of real time, FPS unaffected | **Mechanism confirmed + fixed.** Real latent cliff. |
| 2026-09-10 | Does the dt bug explain the report? | A/B, same 4min/31-player harness: with fix 0.998, without fix 0.997 | **No.** Worth ~0.1% under reproducible load. Fix is correct but is not the reported cause. |
| 2026-09-10 | H8 — `respawn()`/`spawn_position` cost on a crowded map | 30 bots, 108 respawns: median 356us, MAX 1044us, 0 over budget | **Refuted.** Also fixed a blind spot: respawn was untimed in both probes. |
| 2026-09-10 | Engine cost scales with bot count | 30 bots: tick median 409us, max 1871us, 0 over budget | **Refuted.** Engine is fast at 6x the bot count. |
| 2026-09-10 | Slow-onset degradation over a long session | 14min soak, 30 bots, 50 400 frames: simRatio final 1.000, 0 spikes, zone floats 32–152 with no trend | **Refuted.** No accumulation of any kind. |

## Iteration 5 — stopping: cannot reproduce, and further solo iterations cannot progress

A 14-minute continuous soak at 30 bots (50 400 frames) is flat end to end:

```
simRatio  worst=0.989  final=1.000     SPIKEs: 0
tick      p50 0.3ms → 0.7ms            (start → end of run)
maxZoneFloats   152 → 76               totalZoneFloats 824 → 748
```

No drift, no accumulation, no stalls. Combined with the native probes, **every component
this investigation can reach has been measured and is fast.**

### Status

**Fixed and keeping:** the lost-time-on-skipped-ticks cliff in `main.ts`. Correct on its own
merits — it removes a real failure mode where a sustained >16.7 ms round-trip silently halves
game speed — but the A/B proved it is **not** the cause of the report (0.997 vs 0.998).

**Not found:** the trigger. It did not reproduce in ~25 minutes of instrumented play across
5/20/30/50 bots, nor in 60 000 native ticks.

### What would actually settle it

The instrumentation is still in the tree and prints one line per 300 frames into
`window.__perf`. From a session where the stall is *actually visible*:

```js
copy(window.__perf.slice(-30))
```

That single paste discriminates between every remaining possibility:
- `tick` spikes → the engine, and something above is wrong.
- `build` spikes → the frame builder / WASM memory reads.
- `gap` spikes while `tick` and `build` stay flat → outside the engine entirely (GC,
  main-thread jank, message-port scheduling), which is what the one captured stall looked
  like and which no geometry change plausibly touches.
