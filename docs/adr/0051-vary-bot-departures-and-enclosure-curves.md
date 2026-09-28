# 51. Vary bot departures and enclosure curves

Date: 2026-09-26

## Status

Accepted

Amended by [58. Drive bot loops through two waypoints](0058-drive-bot-loops-through-two-waypoints.md)

Amended by [52. Restore territory-bound bot hunting](0052-restore-territory-bound-bot-hunting.md).

Amends [35. Bots close loops by turning at a constant rate](0035-bots-close-loops-by-turning-at-a-constant-rate-not-by-following-a-waypoints.md)
and [38. Each bot gets a boldness trait](0038-each-bot-gets-a-boldness-trait-because-one-set-of-constants-makes-one-bot.md).

## Context

Reach jitter alone still produces similar petals: each bot uses one lifetime
turn rate tied to its reach, always chooses its turn from the zone centroid,
and crosses home without changing its heading. All bots initially face the
same direction. Respawning also retains the previous excursion's navigation.
The optional legacy checkout was unavailable; the accepted ADRs and current
implementation supply the reference behavior.

## Decision

Keep local enclosure steering, with independent seeded choices at decision
boundaries rather than fresh noise each tick:

- Choose a full-circle heading on spawn and respawn, and a bounded heading
  change after each capture. Hold the chosen heading while crossing home.
- Retain per-bot boldness for reach, increase excursion reach jitter to 40%,
  and give curvature an independent per-bot contribution.
- Sample separate start and end turn rates for every excursion. Smoothly
  interpolate over the first half-turn, then hold the final rate; positive
  rates keep the loop curling in one direction. Once curling starts, keep
  closing even as distance from departure shrinks.
- Randomize left/right when home lies nearly straight behind the bot;
  otherwise turn toward home's nearer side.
- Vary home-ray range (10–18 units), wall anticipation (12–18% of field
  inradius), and respawn delay (1.5–2.5 seconds) within bounded ranges.
- Clear navigation on respawn without resetting the random sequence.

Separate random channels prevent one draw from coupling several decisions.
The seed, sequence counters, and selected plan remain serializable and
reproducible. Nearest-home escape when clipped, visible capture banking, wall
normals, movement speed, collision rules, and disabled hunting retain priority.

## Consequences

Bots can draw tightening or widening curves of different widths and reaches,
instead of scaling the same circular lobe. The tick path adds no allocations.
Existing snapshots receive defaults for new navigation fields.

Regression coverage checks both turn directions, changing curvature, stable
headings, deterministic continuation, old snapshot defaults, safety steering,
and completed polygon captures across 32 isolated bot seeds.

The existing release-mode quality probe (20 bots, 30,000 ticks at 17 ms) measured
15.20 captures per bot per minute versus 14.61 before, mean exposed trail length
12.60 versus 12.74, and deaths 2.21 versus 2.05. Median sampled zone area was
315.9 versus 321.9. This is one deterministic simulation, not a claim that every
match improves: added variety trades a modest increase in deaths for more
captures while keeping exposure and typical territory comparable.
