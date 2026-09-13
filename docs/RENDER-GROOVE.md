# Render ledger — the groove a trail leaves on a foreign zone

**Status:** fixed
**Started:** 2026-09-13
**Symptoms (reported):**

1. the growing tip flickers — driving straight across somebody else's zone, the
   last growing segment of the trail blinks;
2. the entry and exit points look torn off, where they should read as a shadow
   on top of the zone, as if something were cut out of it;
3. it should look natural and run across the whole of the territory it crosses;
4. performance must not sag.

## Protocol

Same discipline as `docs/RENDER-ZFIGHT.md` and `docs/PERF-WORKER.md`: measure
first, one hypothesis per iteration, record refutations, never claim a fix
without a before number and an after number on the same data.

## Vocabulary

- **Groove** — the dark ribbon drawn on a zone's *top face* wherever a foreign
  player's trail passes underneath it. A trail ribbon sits at `y = 0.05` and a
  zone top at `y = 0.75`, so a trail crossing a zone is completely hidden; the
  groove is the only sign of it.
- **Run** — one continuous stretch of trail inside foreign territory. One
  crossing is one run; the groove buffer holds several, separated by NaN.
- **Cap** — the end of a run. A run either ends on a zone boundary, or at the
  player's live head while the crossing is still in progress.

---

## Iteration 1 — where does the flicker live: the buffer, or the renderer?

**Hypothesis:** the groove buffer (`update_render_buffer` in
`crates/engine/src/engine.rs`) is unstable frame to frame — runs appearing,
disappearing, or moving.

**Refuted, and the real cause found in the same measurement.**

`crates/engine/src/groove_probe.rs` drives the human straight across a foreign
rectangle and dumps the last run each tick. The buffer is stable: the run's
points never move, and it extends at the tip by exactly one tick of travel. But
the run's *point count* cycles 3 → 4 → 4 → 3 → 4 → 4 …, changing on **114 of
172 frames (66%)**.

That comes from the engine and is correct behaviour. `Trail::add_point` merges a
collinear step into the previous waypoint instead of appending, and
`Trail::write_to_buffer` then drops the live head when it coincides with that
waypoint. At `PLAYER_SPEED` 8 units/s, `dt` 17 ms and `TRAIL_SAMPLE_DIST` 0.3,
the head is dropped every second or third frame.

The defect is what the renderer did with that. `updateTrailGeometry`
(`web/src/ecs/systems/trail-render.ts`) tapered the ribbon to **zero width at a
run's first and last point**, to fake an end cap aligned with the zone boundary.
A growing run's last point is the head, not a boundary — so when the head is
dropped, the taper jumps back onto the previous point, which is the far side of
the whole crossing.

Measured on the same buffer, comparing the two width rules (probe prints both):

```
frames compared: 171, per-frame area budget 0.160 units²
old taper rule:    113 frames over budget, worst jump 13.66 units²
new constant rule: 3 frames over budget, worst jump 0.16 units²
```

`old_area` reaches **0.00** on every third frame: the entire groove vanishes and
comes back, about twenty times a second. That is not a blinking tip, it is the
whole shadow strobing — which matches "сильно бьёт по глазам" better than the
original description did.

(The three frames the new rule marks as over budget are exactly at the budget,
0.16 vs 0.160; floating point, not a defect.)

## Iteration 2 — the taper is also what makes entries and exits look torn

Same cause, second symptom. The taper existed *because* a square cap across the
trail does not line up with the zone edge: an oblique crossing would leave the
ribbon either overhanging the zone into thin air or stopping short of it. The
helper points the engine pushed `EDGE_EPS = 0.17` inside each boundary were
there to give the taper somewhere to ramp from.

Rendering that at constant width instead needs the cap to be cut along the zone
edge. The engine already computes the edge's inward normal at each crossing, so
it now stores it: a groove point is four floats, `x, y, cap_nx, cap_ny`, with
the normal set at boundary points and `(0, 0)` elsewhere. The two helper points
per crossing are gone.

The renderer slides both rail vertices along the trail until they land on the
edge line — for rail `+p`, an offset of `-d · hw (p·n)/(d·n)` — clamped to twice
the half-width so a trail entering almost parallel to an edge cannot produce an
unbounded spike.

## Iteration 3 — making it read as a shadow rather than as paint

A flat black quad at 35% reads as a painted stripe. The long sides now fade out
over the outer 30% of the half-width (`GROOVE_SOFT`), which reads as a shadow
and incidentally hides the stair-stepping a hard-edged diagonal band shows
against a flat zone top. The ends stay hard — that is where the trail runs off
the zone, and a soft end would look like the groove fading out rather than being
cut.

The ribbon is widened by `1/(1 - GROOVE_SOFT/2)` so that, after the fade has
eaten into it, the shadow reads as the same width as the trail casting it.

The overlay is now a `ShaderMaterial`. Note the trap already recorded in
`RENDER-ZFIGHT.md`: it defaults to `FrontSide` while the ribbon is built
`DoubleSide`, so leaving `side` off makes it silently draw nothing.

The shadow also now fades with `dyingProgress`, like the trail that casts it. It
did not before, so a dying player left a dark stripe lying on the zone.

## Iteration 4 — performance

Rust tick cost, 6000 ticks at 50 bots, two samples each side:

| | median (µs) | mean (µs) |
|---|---|---|
| before | 54, 54 | 61, 57 |
| after | 55, 53 | 63, 59 |

A wash. The buffer carries two more floats per point and two fewer points per
crossing; no new per-tick work. The renderer uploads one extra float attribute
over the same vertex count and draws the same single mesh — no new draw calls.

## Iteration 5 — the existing "groove" screenshot tests gate nothing

Three tests in `web/tests/e2e/snapshot-render.spec.ts` are named after the
groove. **All three pass with the groove rendered completely invisible**,
verified by setting its opacity to zero and running them.

Two reasons, and neither is fixable in place:

- The groove is about 1% of a 390×844 frame. With it gone, 1.09% of pixels
  differ by a visible amount — against a `maxDiffPixelRatio` of 0.01 and
  Playwright's default colour `threshold` of 0.2, which swallows a 35%-opacity
  black overlay on a saturated zone.
- `snapshotPathTemplate` carries no platform token, so one baseline has to
  satisfy both macOS/Metal locally and Linux/SwiftShader in CI. The tolerance
  *has* to be loose. Tightening it to catch the groove would break CI.
- A single frame cannot show a temporal defect at all, and the flicker is
  temporal.

So the gate moved to `web/tests/e2e/groove-ribbon.spec.ts`, which tests the
rule that had the bug with no browser involved: it reproduces the engine's
collinear-merge/dropped-head trail buffer, and asserts the ribbon's area never
jumps by more than one tick of travel, that every point is full width, that a
boundary cap lands on the zone edge line, and that a NaN separator does not
bridge two runs.

Verified to bite: restoring the taper rule fails tests 1 and 2; disabling the
miter fails test 3.

## Iteration 6 — three defects found in review, all in the fix above

**1. The end cap folds over a nearby waypoint.** `MITER_LIMIT` bounds the cap's
slide by half-widths and says nothing about how far the next waypoint actually
is. At a 45° entry the slide is a full half-width (0.588); a waypoint 0.05
inside the zone is then overtaken by the cap's own corner and the first quad
turns inside out — a bow tie, which draws as a second layer of shadow over
itself. The engine offers such waypoints routinely, because a crossing lands
anywhere inside a trail segment.

Measured by a property that has to hold: adding a *collinear* waypoint cannot
change the shape of the groove, so the ribbon's area must not move. It moved,
**15.294 → 15.927 units²**, for a waypoint 0.05 units inside.

Fixed by dropping the waypoints an end cap swallows — anything inside the reach
is within one cube of the boundary and the cap already covers that ground — plus
a second limit clamping the slide to the neighbour's distance, for a run with
nothing left to skip to. `groove-ribbon.spec.ts` now pins the area across gaps
of 0.05, 0.1, 0.2 and 0.4.

**2. The shadow fade was undefined behaviour.** `smoothstep(1.0, 1.0 - uSoft, x)`
passes `edge0 > edge1`, which the GLSL spec leaves undefined. It produced the
intended reversed ramp on the one driver everything here was checked against
(ANGLE/Metal) and was free to produce anything elsewhere. Respelled ascending
and inverted: `1.0 - smoothstep(1.0 - uSoft, 1.0, x)`. The screenshots do not
move, which is the expected result on this driver and says nothing about the
others — the point is the drivers that cannot be tested here.

**3. The weave double-paints a fading trail.** Both passes carry the dying
fade's opacity and draw the same geometry, so on the checker's lit half they
composite to `1-(1-a)²`: at `a = 0.5` half the squares land at 0.75 and half stay
at 0.5, and a trail overlapping nobody dissolves into a checkerboard for the
0.3 s of the fade — the exact artifact the weave exists to avoid. Compositing
the passes before applying opacity needs a render target, which a prototype
behind a flag has not earned, so the weave stands down while `dyingProgress > 0`.
At full opacity the two passes are already indistinguishable from one.

---

## Log

| # | Hypothesis | Verdict |
|---|---|---|
| 1 | The groove buffer is unstable frame to frame | **Refuted.** Buffer is stable; the renderer's width rule is not. 66% of frames change a run's point count, and the old taper turned that into an area swing of up to 13.66 units², repeatedly to zero. |
| 2 | Entries/exits look torn because of the same taper | **Confirmed.** Replaced by an edge normal stored per boundary point and a cap mitered onto the zone edge; the `EDGE_EPS` helper points are gone. |
| 3 | A flat black quad reads as paint, not a shadow | **Confirmed.** Soft long sides, hard ends, width compensated for the fade; also fades with `dyingProgress`. |
| 4 | Four floats per point costs tick time | **Refuted.** 54→55 µs median at 50 bots, inside noise; no extra draw calls. |
| 5 | The three "groove" screenshot tests cover the groove | **Refuted.** They pass with it invisible. Replaced by unit tests on the ribbon rule; the screenshot tolerance cannot be tightened because one baseline serves two rasterizers. |
| 6a | The miter limit is enough to stop the cap folding | **Refuted.** It bounds the slide in half-widths and ignores the neighbour's distance. A collinear waypoint 0.05 inside a 45 degree entry moved the ribbon's area 15.294 -> 15.927 units^2 — a bow tie drawing shadow over itself. Swallowed waypoints are now dropped, with the neighbour distance as a second clamp. |
| 6b | `smoothstep(1.0, 1.0 - uSoft, x)` is a fine way to write a reversed ramp | **Refuted.** `edge0 >= edge1` is undefined in GLSL; it worked because every check ran on one driver. Respelled ascending and inverted. |
| 6c | The weave is free at any opacity | **Refuted.** Two passes over one geometry composite to 1-(1-a)^2, so a fading lone trail checkerboards at 0.75/0.5 for the 0.3s of the death fade. The weave now hides while dying. |

## Open, not addressed here

- **Rust cannot load a snapshot.** `GameSnapshot` derives `Deserialize` but
  nothing reads one, so snapshot mode rebuilds the groove in JS
  (`computeGroove` in `web/src/ecs/systems/snapshot-loader.ts`). Two
  implementations of the same rule, kept in step by hand — they have drifted
  before (`RENDER-ZFIGHT.md`). A Rust snapshot loader would delete the copy.
- **Three or more trails over one patch of zone** still produce one groove per
  trail, stacked and coplanar at `ZONE_HEIGHT + 0.005`. Not reported, not
  measured.
