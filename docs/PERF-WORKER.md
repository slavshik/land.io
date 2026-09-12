# Worker CPU grows during play — investigation

## Symptom (user, 2026-09-10, third report)
Still reproduces. User's own observations, which are the best evidence available:
- **"дельта иногда увеличивается"** — the `dt` handed to the worker visibly grows.
- Visually everything lags; FPS still reads 60.
- User's read: something in the **worker / Rust** takes too long, or memory grows.

**The growing `dt` is the strongest clue yet and it corroborates them.** After the
`pendingDt` fix, unspent frame time is carried forward — so a rising `dt` is a *direct
readout* that ticks are being skipped, i.e. the worker round-trip is exceeding the frame
budget. Before that fix the same condition silently produced slow motion instead.

Note the fix therefore changed the *appearance* of the fault: slow-but-smooth became
correct-speed-but-lurching. The underlying worker stall was always there.

## Lead hypothesis — H-A: the trail index accumulates duplicate entries

`engine.rs:487` calls `trail.add_point(...)` every movement sample and registers whatever
it returns:

```rust
let result = trail.add_point(new_x, new_y);
if let Some(add_result) = result {
    self.grid.register_trail_segment(player_id, add_result.segment_index,
                                     add_result.from, add_result.to);
}
```

While a player moves in a straight line, `add_point` takes its **collinear-extension**
branch: it does not append a waypoint, it stretches the last one — and returns the *same*
`segment_index` every time.

With `TRAIL_SAMPLE_DIST = 0.3` and `DEFAULT_CELL_SIZE = 5.0`, crossing one cell takes ~16
samples. Each call runs `register_trail_segment`, which pushes `(player_id, segment_index)`
into `trail_index[cell]` and the cell key into `player_trail_cells[player]`. So **one cell
accumulates ~16 identical entries for a single straight pass**, and the count grows with
trail length.

Cost lands in the per-tick hot path — `check_trail_collisions` (`engine.rs:585`) iterates
every entry in each cell along the attacker's movement and calls
`check_segment_intersection` on each:

```rust
for &(victim_id, seg_idx) in self.grid.trail_segments_at(col, row) { ... }
```

Predicts exactly the reported behaviour: cost climbs while a trail is out, drops back when
the trail is cleared on capture or death, and scales with the number of players holding long
trails.

The earlier `get_cells_line` dedupe removed duplicates **within one call**; this is
duplication **across calls** and is untouched by it.

## Other candidates
- **H-B: `player_trail_cells` cleanup cost.** Same duplication makes `clear_player_trail`
  iterate ~16x more keys, each doing a `retain` over a ~16x longer vector — an O(n·m) spike
  on every capture/death.
- **H-C: memory growth.** `trail_index` is `Vec<Vec<…>>`; duplicates inflate it. Check
  whether it is reclaimed, or whether the vectors keep their capacity forever.
- **H-D: something else in the worker entirely.** Not yet excluded — measurement decides.

## Why previous probes missed it
The native probe drove the human on a sine wave and respawned instantly; bots wander. Neither
produces the **long straight trails** that maximise collinear extension, so duplicate
accumulation stayed small (`trail_index` totals of 250–945). A human player runs long
straight lines out from their zone. **The probe must drive long straight runs.**

## Protocol
1. Extend the native probe to report, per sample: total `trail_index` entries, **max entries
   in any single cell**, and total `player_trail_cells` length.
2. Drive the human in long straight runs, not a sine wave.
3. Time `check_trail_collisions` separately from the rest of the tick.
4. Reproduce growth **before** changing anything; record the numbers.
5. One change per iteration; re-measure; keep or revert on the numbers.
6. `cargo test -p paper-io-engine` stays green (233).
7. Log every iteration below, refutations included.

## Iteration 1 — duplication is real, but it is not the stall

Probe rewritten to drive **long straight legs** (2.5s each, right-angle turns) instead of a
sine wave, which never exercised the collinear-extension path at all. 25 bots, 20 000 ticks:

```
   tick  max_zone  max_trail   trail_idx  maxCell  cleanupKeys  tick_us
      0        16          0           0        0            0      129
   1000       120        122        1472       25         1472      651
   3500        87        112        1604       32         1604      412
   9000       143         41         939       26          939      813
  11000        16        154        1377       27         1377      311
```

**H-A confirmed as an inefficiency:** `maxCell` sits at **19–38 entries in a single cell**,
where correct behaviour would be 1–3. The same `(player_id, segment_index)` really is being
re-registered on every movement sample, ~20–30x redundancy, exactly as predicted.

**H-A refuted as the cause:** nothing grows. `trail_idx` oscillates 939–1604 and comes back
down whenever trails clear; `tick_us` stays at 300–800 µs and **does not correlate** with it
(tick 9000: 939 entries / 813 µs; tick 3500: 1604 entries / 412 µs). Sub-millisecond ticks
cannot produce a 16 ms stall.

`cleanupKeys` tracks `trail_idx` exactly, so H-B is the same phenomenon and equally bounded.

Worth fixing on its own merits — 20–30x redundant work in the per-tick collision loop — but
it is not what the user is seeing.

### Where the time actually is
Worker-side instrumentation has consistently said the worker's *own work* is small:
`tick` 1–3 ms in the browser, `build` 0.1 ms. Yet `frameMsg` p99 was 22–26 ms. The latency
is therefore in the **round trip**, not in `tick()` — and a growing `dt` is precisely what a
long round trip produces once `pendingDt` carries the lost time forward.

Two things in the worker are still unmeasured and could stall it without appearing in
`tick`:

**H-E — WASM linear memory growth.** The user's own suggestion. Rust allocates per tick
(`get_cells_line` returns a fresh `Vec` on every call, once per movement sample per player;
`collect_trail_snapshots`; several `Vec`s in the collision path). If the WASM heap grows,
`memory.grow` reallocates and every JS typed-array view into it is invalidated — and the
worker rebuilds those views every frame. CLAUDE.md explicitly asks to keep allocations out of
the tick; they are not.

**H-F — cost outside `doTick`.** The instrumentation only times `game.tick` and the frame
build. Message-handler work, GC inside the worker's own heap, and the structured clone of
`headerBuf` (which is *not* in `transferables`, so it is copied rather than moved) are all
outside the measured window.

## Iteration 2 — FOUND IT: the lockstep skips frames and doubles `dt`

Closed the two measurement holes first. Both of the user's worker hypotheses are refuted,
and refuting them is what isolated the real cause:

```
wasmMB = 1.4 constant, every sample          -> H-E (WASM memory growth) refuted
zero HANDLER SPIKE lines (>30ms threshold)   -> H-F (work outside doTick) refuted
tick p50 0.9-1.8ms, max 3.4ms; build 0.1ms
gap  p99 22.9-31.4ms, max 35.2ms             <- yet frames still arrive late
```

The worker is idle, and frames still arrive 23–31 ms apart. So the time is not spent
computing — **the main thread is not sending the tick.**

### Mechanism
`tickInFlight` was a boolean: exactly one tick could be outstanding, and it only cleared
when the worker's reply was *processed*. That reply arrives as its own task, which runs
**after** the current rAF callback. If it lands a fraction late, the next rAF finds the gate
shut and skips — pushing the following tick out a whole frame. ~18% of frames.

`pendingDt` then carries the skipped frame's time forward, so the next tick receives a
**doubled `dt`**. That is precisely the user's report: *"дельта иногда увеличивается"*, and
a doubled `dt` is a doubled movement step — the lurch they can see.

### Attribution — A/B on the identical harness

| | `dt` max | `gap` max |
|---|---|---|
| `ticksInFlight < 1` (original lockstep) | **33.40 / 33.30 ms** | 33.6 ms |
| `ticksInFlight < 2` (fix) | **16.80 ms** | 20.4 ms |

33.4 ms is exactly two frames. With the fix, `dt` never exceeds 16.80 ms in any window —
no tick is ever skipped.

### The fix
`FrameState.tickInFlight: boolean` → `ticksInFlight: number`, and the send condition becomes
`< 2`. The cap keeps the queue bounded if the worker ever really is slower than the frame
budget. One-line change in `main.ts`, one field in `worker-bridge.ts`.

### Note on the earlier `pendingDt` fix
These two interact and the order matters. Before `pendingDt`, a skipped tick silently *lost*
its time and the game ran in slow motion. After it, the time is preserved but delivered as
one double-sized step — correct in aggregate, lurching to look at. Removing the skip is what
makes both correct. `pendingDt` should stay: it is still the right behaviour whenever a frame
genuinely is delayed.

## Log
| Date | Hypothesis | Measurement | Verdict |
|---|---|---|---|
| 2026-09-10 | H-E: WASM linear memory grows (user's) | `wasmMB` 1.4 constant across every sample | **Refuted.** |
| 2026-09-10 | H-F: cost outside the instrumented `doTick` | whole message handler timed; zero spikes over 30ms | **Refuted.** |
| 2026-09-10 | Lockstep gate skips frames and doubles dt | A/B: `dt` max **33.4ms** with lockstep vs **16.8ms** with 2 in flight | **CONFIRMED + FIXED.** Matches the reported symptom exactly. |
| 2026-09-10 | H-A: duplicate trail-index registration | `maxCell` 19–38 per cell (should be 1–3) | **Confirmed as inefficiency** — ~20–30x redundant entries. |
| 2026-09-10 | H-A causes the stall | `trail_idx` oscillates 939–1604 with no trend; `tick_us` 300–800µs, uncorrelated | **Refuted.** Bounded, and sub-ms ticks cannot stall a 16.7ms budget. |

## Iteration 3 — the target platform has never been measured

The user is testing **on an iPad**. Every number in this document, and in
PERF-DEBUG.md and PERF-JITTER.md before it, comes from headless Chromium on
macOS. Different JS engine, different WASM JIT, different worker and rAF
scheduling, and a CPU that thermally throttles. "The worker is fast" has been
established only on a platform the user is not using — which plausibly explains
every failure to reproduce so far.

Note what this does *not* invalidate: the three fixes attributed by controlled
A/B (`pendingDt`, `ticksInFlight < 2`, `MAX_PLAYERS`) were real bugs measured
directly, and the native Rust probe is platform-independent. What is unsupported
is the negative conclusion — "nothing in the worker stalls" — since it was only
ever tested on desktop Chromium.

### Capture path, second attempt
The first attempt (press `P`, copy to clipboard) produced nothing on the iPad,
for three independent reasons, each sufficient on its own:
1. `navigator.clipboard` is `undefined` outside a secure context; the page is
   served over plain `http://` on a Tailscale IP.
2. The `navigator.clipboard?.writeText(...)` optional chain short-circuited, so
   the `console.log` fallback never ran either.
3. An iPad may have no physical keyboard.

Replaced with an on-screen **PERF** button that POSTs the dump to a dev-server
middleware, which appends it to `web/perf-dumps.jsonl`. Verified end to end.
Nothing to copy, no console needed, no secure context required.

### Next
Get one dump captured **while the stutter is visible on the iPad**, then compare
`frameMsgGaps` and the worker `gap`/`tick`/`dt` percentiles against the desktop
baselines above. Also worth establishing whether the user sees it in desktop
Chrome at all — that splits an iOS/WebKit-specific fault from a general one.

| Date | Hypothesis | Measurement | Verdict |
|---|---|---|---|
| 2026-09-10 | Desktop-Chromium results generalise to the user's device | User is on iPad/WebKit; no measurement exists there | **Unsupported.** Negative results above apply to desktop Chromium only. |

## Iteration 4 — REPRODUCED on the iPad, and it is the worker

First capture from the user's actual device (Safari 27 / WebKit, iPad, 8 cores,
dpr 2), 51 players. The symptom is finally in the numbers:

```
rafGaps       p50=17  p95=18  p99=20   over20ms=2/206     <- main thread is FINE
frameMsgGaps  p50=17  p95=35  p99=50   over20ms=41/168    <- worker frames are LATE
                                       over33ms=24/168
motionRaw     cv=1.418  stalled=61.7%  double=29.1%       <- the visible stutter
HANDLER SPIKE type=tick took=35.0 / 38.0 / 47.0 ms        <- inside the worker
```

Both gap series are measured on the main thread with the same clock, so the
contrast between them is meaningful rather than an artefact: **rAF fires on time,
frames from the worker do not.** `motionRaw.cv` is 1.418 against a desktop
Chromium baseline of 0.085 — 17x worse — with 62% of drawn frames barely moving
and 29% double-stepping. That stall/lurch pattern is exactly what the user has
been describing, and the FPS counter reads a clean 60 throughout it.

`HANDLER SPIKE` had never once fired in any desktop run.

### Refuted immediately
**Payload size / structured clone.** The grid is `DEFAULT_GRID_SIZE = 30`, so
`gridSlice` is 900 bytes; headers are 51x13x4 = 2.6KB; measured payload 5.4-7.8KB.
About 10KB per frame total. Nothing there costs 35ms.

### Two instrumentation errors this dump exposed
1. **`longTasks: 0` and `heapMb: null` were false negatives, not clean results.**
   WebKit implements neither the Long Tasks API nor `performance.memory`. The
   observer's `try/catch` swallowed the failure and reported a zero. On the one
   platform where the fault reproduces, both blocking instruments were blind.
   They now report `"UNSUPPORTED on this browser"` explicitly.
2. **`HANDLER SPIKE` was a ratchet** — it fired only on a new worst
   (`if (d > handlerWorst)`), so three lines could mean three stalls or three
   hundred. Frequency was unmeasurable. Now counted, with the first five and
   then every twentieth reported.

### Changes for the next capture
- `post` (structured clone + transfer) timed separately from `build`.
- Spike thresholds 50/50/100ms -> 20/20/40ms; every spike stamped with elapsed
  time, so startup transients are separable from steady state.
- Summary every 120 frames instead of 300 (a 4s capture must still produce one).
- **Worker-thread drift monitor**: a 20ms `setInterval` reporting how late it
  actually fired, minus time the handler itself was busy. This is the Long Tasks
  substitute that works on Safari, and it is the first instrument in this
  investigation able to see worker-side GC or any other thread blocking.

Desktop Chromium baseline with the new instrumentation, 51 players:
`tick p50=1.1-1.9 max=2.8 | build max=1.7 | post max=0.5 | drift max=5-10 over25=0 | handlerSpikes=0`

### Caveat on this dump
`elapsedSec` was 3.9 and includes startup — the 402ms outlier at frame 3 is WASM
init, not the reported fault. The p95/p99 figures are the signal; the `max`
column is contaminated. A steady-state capture after 60s+ of play is needed
before attributing the 35-47ms handler cost.

| Date | Hypothesis | Measurement | Verdict |
|---|---|---|---|
| 2026-09-10 | The stutter reproduces on the user's device and lives in the worker | iPad: rAF p99=20 clean, frameMsg p99=50, motion cv=1.418, handler spikes 35-47ms | **REPRODUCED.** First time in the investigation. |
| 2026-09-10 | Frame payload / structured clone is the cost | ~10KB per frame total (grid is 30x30=900B) | **Refuted.** |
| 2026-09-10 | Main thread is implicated | rAF p50=17 p99=20, 2 frames over 20ms of 206 | **Refuted.** Main thread is healthy. |

## Iteration 5 — the cost is inside `game.tick()`, and nowhere else

Second iPad capture, 12.4s of play, 51 players. Forty consecutive frames, not a
spike but a steady state:

```
SPIKE t=11.6s frame=367 tick=40.0 build=0.0 post=0.0 gap=36.0
SPIKE t=12.8s frame=394 tick=52.0 build=0.0 post=0.0 gap=45.0
SPIKE t=13.3s frame=405 tick=45.0 build=0.0 post=0.0 gap=45.0
HANDLER SPIKE #200 t=12.5s type=tick took=44.0ms tick=42.0 post=0.0
frameMsgGaps p50=31 p95=50 p99=65   over20ms=219/404  over33ms=166/404
rafGaps      p50=17 p95=17 p99=23   over20ms=12/715
motionRaw    cv=1.284 stalled=57.1% double=31.6%
```

`build` and `post` are both under Safari's 1ms timer resolution. **The entire
cost is the `game.tick()` call itself.** `gap` tracks `tick` one-for-one, so the
worker thread is saturated: each tick consumes the whole inter-frame budget, and
the next message is already waiting when it finishes. 200 handler spikes in 12
seconds — this is the steady state, not a transient.

### Refuted: payload size and transfer (the user's hypothesis)
The user asked whether kilobytes per tick and re-sending every trail is the
problem, and whether SharedArrayBuffer would help. Measured: `build=0.0ms`,
`post=0.0ms`. Total per frame is ~10KB (5-8KB trail/zone/groove + 2.6KB headers
+ 900B grid). Removing all of it saves under 1ms of a 44ms tick. SAB also needs
COOP/COEP cross-origin isolation, which this deployment does not have, and
CLAUDE.md requires verifying platform support first. **Refuted as the cause** —
though re-sending every trail every frame is genuine waste and worth fixing on
its own merits, alongside the confirmed trail-index duplication from Iteration 1.

### The remaining question, and the instrument for it
Same code, same work: 1.0ms native, 1.7ms desktop Chrome WASM, **40-46ms iPad
Safari WASM**. A 25x gap is far outside normal engine variation. Hypothesis:
the module is not reaching WebKit's optimizing tier on that device.

Added `bench_f64` (Rust) and `benchJs` (identical loop in JS), best-of-5, run
once at worker init. The JS number is the device's raw speed, so it normalises
the device out and isolates the WASM penalty.

**First version of this benchmark was wrong** and reported a meaningless 6.85x
on desktop: the Rust side used `(i as f64) % 7.0`, which lowers to a call to
`fmod`, against the JS side's integer `i % 7`. Rewritten to pure multiply-add.

Desktop Chromium baseline: `wasm=6.2ms js=3.9ms ratio=1.59x`.

The comparison that decides it is **across devices**, not against 1.0: if the
iPad's `js=` is ~1.5-2x the desktop's while its `wasm=` is ~20x, the WASM tier
is the fault and not the CPU.

| Date | Hypothesis | Measurement | Verdict |
|---|---|---|---|
| 2026-09-10 | The 40ms is frame-building or postMessage | `build=0.0ms post=0.0ms` across 40 consecutive spiking frames | **Refuted.** |
| 2026-09-10 | Payload size / re-sending trails / needs SharedArrayBuffer (user's) | ~10KB per frame, `post` under 1ms | **Refuted as the cause.** Still real waste. |
| 2026-09-10 | The cost is `game.tick()` itself | `tick=40-52ms` sustained, `gap` tracking it one-for-one, 200 handler spikes in 12s | **CONFIRMED.** |
| 2026-09-10 | First `bench_f64` measured code quality | Rust `fmod` vs JS integer remainder — different operations | **Invalid benchmark, rewritten.** |

## Iteration 6 — FOUND AND FIXED: O(n²) zone cloning in `update_render_buffer`

### What the benchmark actually said
```
iPad:    wasm=35.0ms  js=44.0ms  ratio=0.80x
desktop: wasm= 6.2ms  js= 3.9ms  ratio=1.59x
```
WASM *outruns* JS on the iPad, so **the WASM JIT is working** — the Lockdown-Mode
/ interpreter hypothesis is refuted. The device is 5.6x slower than the desktop
on WASM. But `tick` was 12-25x slower there, not 5.6x, and `drift maxUnattributed=0`
ruled out GC and any other thread blocking. So the extra factor had to be
something the tick does that a register-only benchmark does not: memory traffic
and allocation.

### The phase split — which nobody had ever run
The browser can only see `tick()` as one opaque block. Splitting it natively
(50 bots, 4000 ticks) pointed straight at the culprit:

```
  tick_bots                 8.1us    0.7%
  tick_entity loop         10.9us    0.9%
  check_trail_collisions   18.7us    1.5%
  update_render_buffer   1172.0us   96.9%   <-- here
```

**All of the game logic is 38µs. The render-buffer pack is 1172µs.** Every
earlier hypothesis in this document was about the 3% — bots, collisions, trail
indexing, zone growth — which is why nothing ever correlated.

### The bug
`update_render_buffer` built its list of foreign zone polygons *inside* the
per-player loop:

```rust
for (idx, &entity) in self.player_entities.iter().enumerate() {   // 51 players
    for &other_entity in &self.player_entities {                  // x 51 players
        foreign_zones.push(other_zone.points.clone());            // = ~2550 Vec clones/tick
```

At 51 players: ~2550 heap allocations and ~35k point copies per tick, plus a
fresh `Vec` per trail segment for `hits`, feeding roughly 1.4M polygon-edge tests
per tick. CLAUDE.md's "keep allocations out of the hot path" was being violated
about as hard as it can be.

### The fix
1. Collect zone polygons **once per tick** into one flat point buffer with
   `(owner, range, bbox)` metadata — no per-polygon `Vec` at all.
2. Reject by **bounding box**, once per player against the whole trail's box and
   again per segment. A player's trail is local; most zones are nowhere near it.
3. Reuse the `near` and `hits` buffers instead of allocating per segment.

### Result

| 50 bots, native | before | after |
|---|---|---|
| `update_render_buffer` | 1172.0µs | **20.9µs** (56x) |
| whole tick, median | 1185µs | **54µs** (22x) |
| 10 bots, whole tick | 187µs | **11µs** (17x) |

In the browser at 51 players: `tick p50 1.70ms -> 0.10ms`, `p99 2.20 -> 0.30`.

### Correctness
The groove pass feeds rendering and the suite does not cover it, so speed alone
proves nothing. Added `render_buffer_checksum`: an FNV-1a hash over the raw bits
of every float the renderer reads (players, trails, grooves, zones) across 2000
ticks with 20 bots. Original and optimised code both produce
**`a3fc391450d57234`** over 148 806 groove floats — bit-for-bit identical.
233 tests still pass.

### Why it took this long
The fault scaled with player count, which matched several wrong hypotheses, and
every browser-side instrument reported `tick()` as a single number. The one
measurement that would have found it immediately — splitting the tick into
phases — was step 3 of this document's own protocol and was never carried out
until now.

| Date | Hypothesis | Measurement | Verdict |
|---|---|---|---|
| 2026-09-10 | WASM JIT is off on the iPad (interpreter/baseline only) | bench ratio 0.80x — WASM beats JS there | **Refuted.** |
| 2026-09-10 | Worker GC or external thread blocking | `drift maxUnattributed=0` | **Refuted.** |
| 2026-09-10 | Larger `dt` makes ticks costlier (feedback loop) | native dt=17/33/50ms -> 1189/738/866µs | **Refuted.** Cost falls. |
| 2026-09-10 | `update_render_buffer` dominates the tick | phase split: **96.9%** at 50 bots | **CONFIRMED.** |
| 2026-09-10 | O(n²) zone cloning is the cost | hoist + bbox reject + buffer reuse: 1172µs -> 20.9µs, checksum identical | **CONFIRMED + FIXED.** |
