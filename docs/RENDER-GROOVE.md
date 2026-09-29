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
`crates/engine/src/engine/render.rs`) is unstable frame to frame — runs appearing,
disappearing, or moving.

**Refuted, and the real cause found in the same measurement.**

`crates/engine/src/probes/groove.rs` drives the human straight across a foreign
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
(`web/src/features/trails/trail-render.ts`) tapered the ribbon to **zero width at a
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

## Iteration 7 — the trail showing under the player's cube

Reported as a sliver of trail visible beneath the cube. Reproduced in snapshot
mode first, which settles the biggest question for free: it is present with no
simulation and no interpolation running, so it is geometry, not a timing
mismatch between the cube's position and the trail's.

**The first hypothesis was wrong.** The obvious suspect was the per-player depth
bias added in iteration 8 of `RENDER-ZFIGHT.md` — a negative `polygonOffset`
worth up to 62 units, pulling the trail toward the viewer, plausibly through the
cube's face. Disabling it moved the intrusion from 49 pixels to 40. Not the
cause.

The cause is that the ribbon's head point *is* the player's position, which is
also the cube's centre. So the ribbon ran half a cube deep into the cube's own
volume, one cube-width wide — exactly the cube's width — at `TRAIL_HEIGHT`
0.05, a hair above the cube's floor. Three coincidences, each a depth
comparison too close to call, and the only geometry involved is geometry the
cube is supposed to hide anyway.

`TRAIL_HEAD_INSET` stops the ribbon half a cube short, on the cube's trailing
face. Measured as trail pixels drawn inside the cube's silhouette, over three
headings:

| scene | before | after |
|---|---|---|
| straight | 49 px, a 15x21 patch | 21 px, a 1px seam |
| diagonal | 63 px, a 29x18 patch | 23 px, a 1px diagonal seam |
| corner | 49 px, a 15x21 patch | 21 px, a 1px seam |

The remainder is the antialiased seam where the two shapes meet, which cannot
be removed and should not be.

### Two measurements that looked fine and were not

Worth recording, because both would have passed a fix that did nothing.

**A screen-space box is not a silhouette.** The first metric counted changed
pixels inside a rectangle drawn around the cube. It reported 89 -> 0 for the
fix, which was wrong twice over: the box included ground beside the cube, so
moving the trail's end merely moved legitimate trail pixels out of the box. The
metric now takes the silhouette from a render with the trail hidden.

**A vertex test is blind to this bug.** The natural geometric assertion is "no
ribbon vertex inside the cube's box". It reports zero penetration in the broken
version too: the ribbon ending at the player's position puts its end-cap corners
at `(0, +/-half)`, exactly *on* the boundary, with nothing strictly inside,
while the quad's face sweeps straight through the cube. The gate measures the
centre-line instead.

And pixels turned out to be the wrong tool for the gate altogether: both states
hug the silhouette's bottom edge, so both reach only two or three pixels in, and
the counts that do separate them (49 against 21) separate them by a factor that
depends on the rasterizer and the camera distance. `cube-seam.spec.ts` asserts
on the geometry: the centre-line must not end inside the cube, and must still
reach it.

### A third divergence in snapshot mode

`loadSnapshot` copies `trail.points` verbatim. `Trail::write_to_buffer` also
appends the live head and prepends the anchor. So snapshot mode draws a trail
that stops up to `TRAIL_SAMPLE_DIST` short of the player and has no anchor —
which is why the first fixture measured a head 0.2 units adrift and made a
correct fix look like it opened a gap. The fixtures compensate by putting the
player's position in `trail.points`; the real fix is the Rust snapshot loader
already listed under "Open".

## Iteration 8 — the gap the previous fix opened, and the shape that closes both

Stopping the ribbon at the cube's trailing face removed the sliver and broke the
other end. The end cap is square to the *ribbon*; the trailing face is square to
the *facing*. While a player turns, the two disagree, and between them a wedge
of background opens at the seam. Reproduced by holding the trail on +x and
turning the cube away from it:

| mismatch | seam |
|---|---|
| 0 deg | flush |
| 30 deg | an obvious triangular notch |
| 45 deg | wider still |

Note what cannot cause it: trimming a fixed half-cube along the centre-line can
never leave the *centre-line* short, because a square's extent from its centre
is never less than half its width — it is 0.5 across the faces and 0.707 across
the corners. The gap is at the ribbon's edges, where the end cap's corners and
the cube's rear corners stop coinciding.

The shape that satisfies both ends, and the user's own suggestion: bring the
centre-line back to the player's position — the one point inside the cube at
every rotation, so nothing can open between them — but arrive there at **zero
width**, widening to full width by the trailing face. The wedge that leaves
inside the cube is much narrower than the cube everywhere except at that face,
so it stays hidden where the full-width ribbon could not.

### The gate had to change with it

The previous iteration's assertions — centre-line must not end inside the cube,
end cap must sit on the trailing face — describe the square cut, which is the
thing being replaced. They now state the defect.

What the three variants actually differ in:

| variant | centre-line reaches player | width in excess of the wedge, inside the cube |
|---|---|---|
| original, full width at the player | 0.0 | **0.5** |
| square cut at the trailing face | **0.5** | 0.0 |
| tapered head | 0.0 | 0.0 |

So the gate asserts both, and each bad variant fails on the one that names its
defect: the original on width (the sliver), the square cut on reach (the gap).
Verified by putting each back. A fourth fixture holds the cube 30 degrees off
the trail, since none of straight, diagonal or corner exercises a mismatch.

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
| 7a | The trail under the cube is the per-player depth bias punching through | **Refuted.** Disabling the bias moved the intrusion 49px -> 40px. The cause is the ribbon's head being the player's position, which is the cube's centre: it ran half a cube into the cube, at exactly the cube's width, 0.05 above its floor. `TRAIL_HEAD_INSET` stops it on the trailing face; 49 -> 21px, and the 21 is the antialiased seam. |
| 7b | A screen-space box around the cube measures what the trail draws over it | **Refuted.** It also contains ground beside the cube, so a fix that merely moved the ribbon's end read as 89 -> 0. Silhouette now taken from a trail-hidden render. |
| 7c | "No ribbon vertex inside the cube's box" states the property | **Refuted.** Reports zero penetration on the broken version too: the end-cap corners sit exactly *on* the boundary at (0, +/-half) while the quad's face sweeps through. The gate measures the centre-line. |
| 8a | Stopping the ribbon at the cube's trailing face settles the seam | **Refuted.** The end cap is square to the ribbon, the trailing face to the facing; during a turn a wedge of background opens between them, obvious by 30 degrees. Not the centre-line falling short — a square's extent from its centre is never below half its width. The head now tapers to a point at the player instead, full width by the trailing face. |
| 8b | The iteration-7 assertions still describe what is wanted | **Refuted.** "Centre-line must not end inside the cube" and "end cap sits on the trailing face" describe the square cut, which is the thing being replaced. The gate now asserts reach (0 to the player) and width excess inside the cube (0); the original fails the second at 0.5, the square cut fails the first at 0.5. |

## Open, not addressed here

- **Rust cannot load a snapshot.** `GameSnapshot` derives `Deserialize` but
  nothing reads one, so snapshot mode rebuilds the groove in JS
  (`computeGroove` in `web/src/core/ecs/snapshot-loader.ts`). Two
  implementations of the same rule, kept in step by hand — they have drifted
  before (`RENDER-ZFIGHT.md`). A Rust snapshot loader would delete the copy.
- **Three or more trails over one patch of zone** still produce one groove per
  trail, stacked and coplanar at `ZONE_HEIGHT + 0.005`. Not reported, not
  measured.
