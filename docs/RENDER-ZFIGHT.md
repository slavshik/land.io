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

`crates/engine/src/zone_overlap_probe.rs`, two probes over a headless 8-bot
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
legacy-parity behaviour around it (`docs/DECISIONS.md`, 2026-03-11) — not a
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
