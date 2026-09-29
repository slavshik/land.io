# Render ledger — z-fighting where zones intersect

**Status:** active
**Started:** 2026-09-13
**Symptom (reported):** flickering / speckled surface where two players' zones meet or overlap.

## Protocol

Same discipline as `docs/PERF-WORKER.md`, which found the render-buffer hot path:

1. **Measure before changing anything.** A rendering artifact still has a
   measurable cause — coincident geometry, an ambiguous depth comparison, a
   data defect upstream. Find the number first.
2. **One hypothesis per iteration.** State it, test it, record the verdict.
3. **Record refutations explicitly.** A refuted hypothesis is a result; the
   next context reset must not re-test it.
4. **Append a row to the Log table every iteration**, including the ones that
   found nothing.

## Vocabulary

- **Zone mesh** — an extruded prism built by `zoneRenderSystem`
  (`web/src/ecs/systems/zone-render.ts`): top face at `y = ZONE_HEIGHT` (0.75),
  bottom face at `y = 0`, plus a vertical side quad per boundary edge.
- **Double-claimed ground** — 2D area that two players' zone polygons both
  cover. Renders as two *exactly coplanar* top faces.
- **Coincident wall** — a boundary edge shared by two zones, so both extrude a
  vertical quad into the same plane.

---

## Iteration 1 — where is the coincident geometry, and is it in the data or the renderer?

**Hypothesis:** the flicker is ordinary depth-buffer tie-breaking between
surfaces at identical depth, and the surfaces in question are zone top faces —
every zone's top face sits at exactly `y = 0.75`, every zone mesh carries the
same `polygonOffsetFactor: 1, polygonOffsetUnits: 1` and the same
`renderOrder = 1`. If two zones cover the same ground there is nothing to break
the tie.

That hypothesis has a precondition worth testing on its own: **do zone polygons
actually overlap?** Territory capture is supposed to *cut* the loser's polygon,
so in correct data two zones should share boundaries but never area.

### Measurement

Pairwise sampled overlap area over every committed snapshot fixture
(`scratchpad/zf/overlap.mjs`, 400x400 samples over the bbox intersection,
point-in-polygon both ways):

| Fixture | Zones | Overlapping pairs |
|---|---|---|
| `snapshot.json` | 6 | none |
| `snapshot-1774481642626.json` | 9 | **2 x 9 — 14.34 units², 13.0% of the smaller zone** |
| `snapshot-groove-tip.json` | 8 | none |
| `snapshot-groove-tip2.json` | 10 | none |

So overlap is real but not universal: 1 pair out of 4 fixtures.

### What the overlapping pair looks like

`scratchpad/zf/detail.mjs` rasterises the two polygons (`#` = both claim it):

```
AAAAAAA####BBBBBBBBBBBB
AAAAA#########BBBBBBBBB
AAAA###########BBBBBBBB
AAA#############BBBBBBB
AA###############BBBBBB
A#################BBBBB
##################BBBBB
```

- 18 of zone 2's 82 vertices lie strictly inside zone 9.
- 6 of zone 9's 16 vertices lie strictly inside zone 2.
- **Zone 9 still has exactly 16 points — a pristine starting 16-gon.** It was
  never cut at all. Zone 2 grew over it and zone 9's polygon simply did not
  react.

This is not a sliver from floating-point error along a shared edge; it is a
large region both players' polygons claim in full.

### Verdict

**Confirmed, and it splits into two independent defects:**

1. **Data defect (upstream, Rust).** Capture is not cutting the victim's
   polygon in this case. Two polygons claiming the same ground is wrong
   regardless of how it is drawn.
2. **Render defect (downstream, TS).** Even with correct data, zones that share
   a boundary extrude *coincident vertical walls*, and there is no depth
   tiebreak between any two zone meshes. A renderer should not speckle just
   because two surfaces are coplanar — and during the frames between a capture
   and its cut, overlap exists no matter how correct the cut logic is.

Fixing only the data would leave the renderer fragile; fixing only the renderer
would paint over a real ownership bug. Both get their own iteration.

---

## Iteration 2 — the render defect: a static screenshot cannot see it

**Hypothesis:** the tie between two coplanar zone faces resolves *differently
from different camera positions*, so the artifact is temporal. A still frame
shows one arbitrary winner and looks correct.

### Why the first measurement found nothing

The obvious detector — render the overlap and look for speckle — reported a
clean frame: 3 and 2 connected components, speckle index 0.03. On this machine
(macOS/Metal) the depth tie resolves *deterministically within one frame*. Had
the investigation stopped there it would have concluded "cannot reproduce",
which is exactly the trap the perf hunt fell into on desktop Chromium.

The user's report was of **flicker**, and flicker needs two frames to exist.

### Measurement

New fixtures, so the geometry is known rather than inferred:

- `snapshot-zones-overlap.json` — two zones sharing a 20x20 block of ground,
  player 1 parked at the centre of it so the follow cam frames the overlap.
- `snapshot-zones-abut.json` — the same two zones sharing only a boundary edge.
  This is the control that separates "coplanar top faces" from "coincident
  walls".

Then nudge the camera by 0.01 world units per step (~0.3 px at this camera
distance, so the image barely moves) and count pixels that change which zone
they belong to (`measureDepthFlicker` in `web/tests/helpers/zone-speckle.ts`).

| Fixture | Static speckle | Pixels flipping zone under a sub-pixel nudge | Worst single step |
|---|---|---|---|
| overlapping | 0.03 (clean) | **77379 / 151644 = 51.03%** | 68895 |
| abutting (control) | 0.02 (clean) | 236 / 115166 = 0.20% | 37 |
| real capture fixture | 0.08 (clean) | 45 / 63083 = 0.07% | 8 |

**Half the frame changes colour when the camera moves a third of a pixel.**

### Verdict

**Confirmed**, and the control refutes the coincident-wall hypothesis: zones
that merely abut are stable at 0.20%, which is just their silhouette moving.
The defect is coplanar top faces, and only where zones genuinely overlap.

### Fix

Bias each zone's depth by its player id
(`polygonOffsetUnits = 1 + ((id - 1) % 16) * 4` in `zone-render.ts`). Depth
bias only — geometry, position and lighting are untouched, so the zone does not
move. The tie now resolves the same way from every camera angle, and the lower
player id wins, which puts the human player's zone on top.

| | before | after |
|---|---|---|
| overlapping — pixels flipping | 51.03% | **0.21%** |
| overlapping — worst single step | 68895 | **319** |
| abutting (control) | 0.20% | 0.20% |

0.21% is the same noise floor as the control: the remaining flips are the
silhouette crossing pixel boundaries, not depth.

Guarded by `web/tests/e2e/zone-depth.spec.ts`, which was checked against the
unfixed build — it reports 51.03% and fails, so the gate can actually catch a
regression.

---

## Iteration 3 — the data defect: why does the overlap exist at all?

**Hypothesis:** the cut is driven by the capturer's *trail*, but the capturer
*gains* everything its loop encloses. A zone sitting inside that enclosed
interior, which the trail itself never touches, would never be cut.

### Measurement

`crates/engine/src/probes/zone_overlap.rs`, two probes over a headless 8-bot
game (20 000 ticks):

```
=== zone overlap probe ===
checks with at least one overlapping pair: 109/400 (27.2%)
overlapping pairs: 122/10340 (1.18%)
worst overlap: 41.62 units^2 (37.8% of the smaller zone)
              - tick 1800: zone 4 (188 pts) x zone 8 (16 pts)
```

So it is **endemic, not a freak state** — at any given moment there is a better
than one-in-four chance that some pair of zones is claiming the same ground.
Note the signature, identical to the committed fixture: a large captured zone
(188 points) over a **pristine 16-point** zone that was never cut at all.

Then instrument the cut itself (`record_cut_attempt`, called from
`cut_other_zones` under `#[cfg(test)]`):

```
=== zone cut gap probe ===
cut attempts (capturer x living victim): 675
  victim polygon overlapped the capturer's new zone: 8 (1.2% of attempts)
  ...and no cut was applied: 7 (87.5% of overlapping attempts)
  ...of those, the trail never touched the victim polygon: 7 (100.0%)
```

### Verdict

**Confirmed, 7 of 7.** Every missed cut is a case where the capturer's trail
never crossed and never entered the victim polygon.

`cut_trail_from_polygon` keys entirely off trail-vs-victim intersections
(`find_all_pti`, plus the two endpoint special cases). It takes the capturer's
zone as `cut_polygon` but only consults it for a containment check. When the
victim sits in the interior the loop encloses rather than on the path the trail
walked, there is nothing to intersect, so the victim keeps a polygon that the
capturer now also owns.

### Not fixed — deliberately

The fix is to cut victims against the capturer's **new zone polygon**, not just
its trail, which means a real polygon-difference operation in `geometry.rs`.
That is a change to territory capture — game logic with 233 tests and explicit
legacy-parity behaviour around it ([ADR 13](adr/0013-zone-cuts-use-legacy-parity-grid-transfer.md)) — not a
rendering fix, and it is the user's call whether to open it.

It is left measured rather than half-done: the two probes above reproduce it in
under a second and will confirm any fix. The renderer no longer flickers while
it is outstanding.

---

## Iteration 4 — the overlap has a second, unrelated cause

Running the probe longer and with more bots does not just scale the numbers, it
changes their character:

| Run | Moments with an overlapping pair | Worst overlap |
|---|---|---|
| 8 bots, 20 000 ticks | 109/400 (27.2%) | 41.62 units², 37.8% of the smaller zone |
| 10 bots, 40 000 ticks | 450/800 (**56.2%**) | 110.56 units², **100.3%** of the smaller zone |

That worst case is `zone 1 (16 pts) x zone 4 (16 pts)` — **two pristine
starting zones, one entirely inside the other**. 110.21 units² is exactly the
area of an untouched spawn zone, so this is not a capture that failed to cut
anything; neither polygon has ever been modified. Two players are simply
occupying the same ground from the moment they appear.

So the missed cut from Iteration 3 is not the whole story: some overlap comes
from **spawn placement**, which corroborates the spawn-separation fallback
already listed as an open lead in `docs/TEST-LEDGER.md`. It also explains why
overlap accumulates with session length — deaths and respawns keep drawing from
the same faulty placement.

Both causes are game logic and both are left open. The render fix covers them
equally: it does not care *why* two zones overlap, only that the depth order
between them is stable.

---

## Iteration 5 — other rendering defects

Three candidates spotted while reading the render path. Two were refuted by
measurement; the third is real.

### Refuted: the 1024-point zone mesh buffer overflows

`zone-render.ts` pre-allocates for `MAX_ZONE_PTS = 1024`, and nothing on the
Rust side caps zone point count — `zone_buffers` is a growable `Vec`. A zone
past the cap would write past the typed arrays, where out-of-range writes are
silently dropped.

Measured: 40 000 ticks with 10 bots tops out at **195 points**, and the largest
committed fixture is 375. Rendering synthetic 1000- and 1100-point zones
produced 92.3% and 92.4% zone coverage with **zero GL or JS errors** — past the
cap the missing side quads are simply absent, not corrupt. Not reachable, and
not destructive when reached. Left alone.

### Refuted: the zone bottom face fights the ground plane

Both sit at exactly `y = 0`. But the zone prism is closed and the follow camera
is fixed at `(0, 25, -25)` above it, as is the minimap's top-down orthographic
camera, so the bottom face is always occluded by the top face at `y = 0.75`.
Wasted fill, not a visible defect.

### Real: the groove screenshot tests do not test the shipping groove code

`world.grooveData` has **two producers**:

- `wasm-sync.ts:54` — the live game, reading what Rust's `update_render_buffer`
  wrote.
- `snapshot-loader.ts` — `computeGroove`, a ~130-line JS reimplementation of the
  same algorithm.

`trail-render.ts` consumes both. Snapshot mode uses only the second, so the
`groove rendering` / `groove tip` / `groove tip 2` screenshot tests exercise
the JS copy and never touch the Rust code that ships.

The duplicate exists for a structural reason: `GameSnapshot` derives
`Deserialize`, but there is no `from_snapshot` anywhere — Rust can serialise a
game and not load one, so snapshot mode had to rebuild the groove in JS.

**And the two copies disagree.** `EDGE_EPS`, the distance a helper point is
pushed inside the zone along the edge inward normal:

| | value |
|---|---|
| `engine.rs` (ships) | **0.17** |
| `snapshot-loader.ts` (tested) | **0.5** |

Both were introduced in the same commit, `db8e5ea`, with different values — and
that commit also regenerated all three groove baselines, so the reference images
were captured from geometry the game never renders.

Measured effect of the constant, rendering the same three fixtures both ways
and diffing raw canvas pixels:

| fixture | pixels differing | max channel delta |
|---|---|---|
| groove-rendering | 1434/329160 (0.436%) | 227 |
| groove-tip | 2529/329160 (**0.768%**) | 111 |
| groove-tip2 | 392/329160 (0.119%) | 195 |

A max channel delta of 227 is a hard colour flip, not an antialiasing fringe.
But `maxDiffPixelRatio` for these tests is **0.01**, so at worst the divergence
sits 1.3x under the gate: the screenshots pass with either value and cannot
police this at all.

Fixed by setting the JS copy to the shipping value. The structural fix — give
Rust a snapshot loader so snapshot mode replays through WASM, then delete
`computeGroove` — is the one that stops this recurring, and also settles
CLAUDE.md's "no game logic in JS". Left open.

### Unresolved: `blank field renders` is flaky

Failed twice early in the session, on the unmodified build as well as the fixed
one, then passed 9 times running including immediately after a rebuild. No
reproduction, so no diagnosis and no change.

---

## Iteration 6 — the user reported it still flickering

The user recorded the defect and said it was unfixed. Two things came out of
that, one about the fix and one about how it had been verified.

### The build under test was not the one with the fix

`lsof` on port 5173 showed the dev server running from
`/Users/slavshik/Documents/dev/paper-io/web` — the main checkout, on `main`,
where `zone-render.ts` still reads `polygonOffsetUnits: 1`. The fix lived only
in this worktree on an unmerged branch. The server had started at 15:54, the
recording was 15:55.

That is also a hazard for the tests themselves: Playwright's
`reuseExistingServer` adopts whatever already holds the port, so a `vite dev`
from another checkout silently becomes the system under test. `PW_PORT` now
exists so a run can be isolated. (The earlier measurements were not affected —
that server started after them — but only by luck.)

### The verification had a real hole

The live-game check looked at **one** frame, and that frame happened to contain
no overlapping zones. It proved nothing, and was reported as if it did.

A second attempt — cross-colour adjacency over a 40-frame live sweep — **does
not discriminate at all**: mean 9.74 per 1k px with the fix against 10.41
without. The count is dominated by ordinary zone silhouettes and trail edges,
and the defect disappears into it. Recorded as refuted so it is not retried.

What works is deterministic replay of a known overlapping pair.

### Validation on real geometry

A temporary hook on the live world made it possible to walk a running 50-bot
game, find zone pairs of different palette slots claiming the same ground, and
replay those exact polygons through snapshot mode. 14 distinct pairs:

| | unfixed | fixed |
|---|---|---|
| total cross-zone edges | 3092 | **1002** |
| worst pair's edges | 596 | 105 |
| max regions in any pair | 8 | **3** |
| pairs with fewer cross-zone edges | — | **14 / 14** |

Two pairs moved from 2 regions to 3 while their edge count halved: a different
zone winning the overlap exposes one more small region. That is not shredding.

The worst single pair, a grown 102-point zone over a 24-point one, is the
configuration from the recording:

| | flicker | regions | cross-zone edges |
|---|---|---|---|
| unfixed | 5.65% | 31 | 821 |
| fixed | 0.01% | 4 | 349 |

Note it flickers at only 5.65% while shredding into 31 pieces. **Most of the
visible damage is the static shredding, not the frame-to-frame swap** — the
original flicker-only assertion would have passed this while the boundary was
visibly in ribbons. Both fixtures are now in `zone-depth.spec.ts`, and the
region count is asserted alongside the flicker.

### Still open

The groove sits `ZONE_HEIGHT + 0.005`. With `near = 0.1` and a 24-bit depth
buffer that clearance is about 7 depth units at the ~35-unit camera distance,
but only ~1.7 at 70 units and under 1 at 100 — so a groove far across the map
is theoretically unresolvable against the zone under it. Not observed, and the
zone depth bias pushes zones *away*, which widens the gap rather than
narrowing it. Noted, not chased.

---

## Iteration 7 — trails: the same structural tie, but no reproduction

The user asked for the same treatment for trails, on the same principle: two
ribbons drawn on top of each other flicker. The structural hazard is certainly
there — every trail is drawn at exactly `TRAIL_HEIGHT` (0.05) with no
per-player separation, exactly as every zone top sat at `ZONE_HEIGHT`.

### But it does not reproduce here

| configuration | result |
|---|---|
| two trails exactly collinear | one wins uniformly; share flips at 1 camera position out of 16 |
| two trails crossing at 90° | stable, 11 cross-zone edges total |
| **8 real overlapping pairs from a live 50-bot game** | **all smooth — largest ownership step 0.041 across a camera sweep** |

The live pairs were collected the same way the zone ones were: walk the running
game, find trail centre lines within 0.9 units (ribbons are 1.0 wide, so that
puts them on the same ground), replay deterministically. The closest pair ran
0.15 apart over 23 segment pairs — trails lying along each other — and its
ownership share moved smoothly from 0.07 to 0.26 across the sweep with no jump.

Unlike the zones, where the sub-pixel probe found a 51% flip immediately, no
probe finds anything here.

The groove-at-distance idea from Iteration 6 also failed to reproduce: at 55
units up-field the zone occupies 335 pixels, far too few to tell a breakup from
ordinary undersampling.

### Fixed anyway, and why that is defensible

The tie is real, and this session has already seen once that "clean on desktop
Metal" was a false negative for a defect that reproduced on the user's iPad.
The change costs nothing visually and removes the ambiguity. What cannot be
claimed is a before/after improvement number — there isn't one on this GPU.

The bias helper now lives in `web/src/ecs/depth-bias.ts` and is shared by zones
and trails. A constant duplicated between two copies of the same idea is what
caused the `EDGE_EPS` divergence in Iteration 5; it is not worth repeating.

### The sign is not a detail — a positive bias broke the trails

Applying the zone bias unchanged to trails **regressed two groove
screenshots**. A trail clears the ground by 0.05, and the largest bias is worth
about 0.045 world units at the usual camera distance, so biasing *away* from
the viewer sank high-slot players' trails into the field. Zones never hit this
because they clear the ground by 0.75.

Trails therefore bias *toward* the viewer: below a trail the ground is 0.05
away, above it the nearest surface is a zone top 0.7 away, so that direction has
fifteen times the margin.

Worth noting which test caught it: the groove screenshots — the ones Iteration 5
showed were too loose to police the groove geometry itself. They were still
sharp enough to catch a trail sinking into the ground.

---

## Iteration 8 — weaving overlapping trails instead of picking a winner

Proposal: where two trails cover the same ground, show a checker of both
colours rather than letting one win outright.

### Is it worth building?

`trail_overlap_probe` — 20 bots, 10 000 ticks, sampled every tick:

```
checks with at least one overlapping trail pair: 7072/10000 (70.7%)
overlapping pairs: 12042/849371 (1.418%)
overlap episodes: 347 total, median 425ms, longest 8500ms
```

Frequent, and a median episode of 425 ms is about 25 frames — long enough to
read as a state rather than a flash. Worth building.

Note the rule in `check_trail_collisions`: an attacker whose movement crosses a
victim's trail marks the victim dying, so a true *crossing* is short-lived.
What lasts is trails running alongside each other, which no rule punishes.

### How, without the renderer knowing which pairs overlap

A second pass over **the same geometry buffer** — no extra geometry, no extra
per-frame updates — with two changes: a world-space checker discard, and the
per-player depth ordering *reversed*.

The result needs no pair knowledge. Every trail weaves on the same cells; in
those cells the reversed ordering hands the win to whichever trail loses the
normal pass. So two overlapping trails split the checker between them, and a
trail that overlaps nobody simply repaints its own colour and looks unchanged.

The checker is world-space rather than screen-space, so it stays put on the
ground instead of swimming as the camera moves.

### Cost

Live 50-bot game, render submission timed synchronously (the rAF interval is
useless here — vsync pins it to 16.5 ms either way):

| | draw calls | triangles | render submit |
|---|---|---|---|
| off | 296.4 | 6848 | 2.354 ms |
| on, every trail | 346.9 | 7597 | **2.387 ms** |

**+50 draw calls, +0.033 ms — about 1.4%.** Cheap here; +17% draw calls is
worth more on a budget mobile GPU, which is why shipping it should gate the
weave to trails that actually overlap someone. That flag is nearly free on the
Rust side: `grid.trail_segments_at` already indexes trail segments per cell and
`check_trail_collisions` already walks it.

### Two things the prototype got wrong first

- **`ShaderMaterial` defaults to `FrontSide`.** The ribbon is built
  `DoubleSide`, so the weave pass was back-face culled and drew nothing at all,
  silently and with no console error.
- **Flat colour against a lit base checkers every trail, not just overlaps.**
  The first version used a custom unlit shader, so a lone trail alternated
  between lit and unlit squares. The weave has to be the *same*
  `MeshLambertMaterial` with the discard injected via `onBeforeCompile`, so an
  unoverlapped trail is pixel-identical.

Behind `?weave` for now — opt-in, and with the flag off the mesh is invisible
and costs nothing.

### Known limits

- Three or more trails on one patch still show only two colours: the normal
  winner and the reversed winner.
- Two players sharing a palette slot share a colour, so their weave is
  invisible — the same wrap that makes the depth bias safe.

---

## Log

| # | Hypothesis | Verdict | Evidence |
|---|---|---|---|
| 1 | Zone top faces are coplanar with no tiebreak; and polygons may genuinely overlap | **Confirmed, two defects** | 1 of 4 fixtures has a true 14.34-unit² double-claimed region; victim polygon still a pristine 16-gon, never cut |
| 2 | Static speckle is the artifact | **Refuted** | Overlap renders clean in a still frame on Metal: 5 components, speckle index 0.03. A screenshot test would have reported "cannot reproduce" |
| 2 | Coincident *walls* between abutting zones are a significant source | **Refuted** | Abutting control is stable at 0.20% flips, indistinguishable from the fixed overlap case |
| 2 | The tie resolves differently from different camera positions (flicker, not speckle) | **Confirmed** | 51.03% of pixels flip zone ownership under a 0.3 px camera nudge; 68895 in one step. Per-player depth bias takes it to 0.21% |
| 3 | Overlapping polygons are a rare freak state | **Refuted** | 27.2% of sampled moments have at least one overlapping pair; worst 41.62 units², 37.8% of the smaller zone |
| 3 | The cut misses victims the capturer's trail never touched | **Confirmed, 7/7** | `zone_cut_gap_probe`: every missed cut had no trail-victim intersection. Root cause of the overlap; left unfixed as game logic |
| 4 | The missed cut is the only cause of overlap | **Refuted** | At 10 bots / 40 000 ticks, 56.2% of moments overlap and the worst pair is two *pristine 16-point spawn zones*, one fully inside the other. Spawn placement is a second, independent cause |
| 5 | The 1024-point zone mesh buffer overflows in play | **Refuted** | 40 000 ticks peaks at 195 points, largest fixture 375; synthetic 1100-point zones render with zero GL/JS errors |
| 5 | The zone bottom face fights the ground plane at `y = 0` | **Refuted** | Prism is closed and both cameras sit above it; the face is always occluded |
| 5 | The groove screenshot tests exercise the shipping groove code | **Refuted — they test a JS reimplementation** | Two producers for `grooveData`; `EDGE_EPS` is 0.17 in Rust and was 0.5 in JS, both added in `db8e5ea`, which also regenerated the baselines. Divergence moves 0.12–0.77% of pixels (max channel delta 227) against a 1% gate |
| 6 | The fix was in the build the user tested | **Refuted** | Port 5173 served `/Users/slavshik/Documents/dev/paper-io/web` on `main`, still `polygonOffsetUnits: 1`; the fix was on an unmerged branch in a worktree |
| 6 | A whole-frame live metric can detect the defect | **Refuted** | Cross-colour adjacency over 40 live frames: mean 9.74 fixed vs 10.41 unfixed. Ordinary silhouettes swamp it |
| 6 | Flicker alone is a sufficient assertion | **Refuted** | The worst real pair flickers at 5.65% yet shreds into 31 regions; the visible damage is static. Region count now asserted too |
| 6 | Some real configuration still shreds with the fix | **Refuted over 14 pairs** | Pairs pulled from a live 50-bot game: 14/14 improved, total cross-zone edges 3092 → 1002, max regions 8 → 3 |
| 7 | Overlapping trails flicker the way zones did | **Not reproduced** | 8 real overlapping pairs from a live game all move smoothly (largest step 0.041); collinear and crossing synthetics stable. Bias applied as a structural fix, with no improvement number to show |
| 7 | The zone bias can be reused unchanged for trails | **Refuted** | A trail clears the ground by 0.05 and the bias is worth ~0.045, so biasing away sank high-slot trails into the field and broke two groove screenshots. Trails bias toward the viewer instead |
| 8 | Trail overlaps are too rare or brief to be worth drawing specially | **Refuted** | 70.7% of ticks have one somewhere; 347 episodes in ~170s of play, median 425ms, longest 8.5s |
| 8 | Weaving needs the renderer to know which pairs overlap | **Refuted** | A second pass with the depth ordering reversed hands the checker cells to whoever loses the normal pass; a trail overlapping nobody repaints itself unchanged |
| 8 | The weave pass is expensive | **Refuted** | +50 draw calls, +0.033ms render submit (2.354 -> 2.387ms) at 50 bots; gating to overlapping trails would cut the draw calls to a handful |
