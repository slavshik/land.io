# 75. Spill a third of the coins and fly pickups to the HUD

Date: 2026-09-29

## Status

Accepted

Amends [73. Show collectibles as flat icons and drop coins on kills](0073-show-collectibles-as-flat-icons-and-drop-coins-on-kills.md)

Amends [74. Give collectibles depth and take them by enclosure](0074-give-collectibles-depth-and-take-them-by-enclosure.md)

Amended by [77. Fly pickups to the HUD as the 3D model](0077-fly-pickups-to-the-hud-as-the-3d-model.md)

Amended by [80. Fewer, bigger coins and a rounded skull](0080-fewer-bigger-coins-and-a-rounded-skull.md)

Amended by [124. Coins on cell centres, a coin share per level, and one-word names](0124-coins-on-cell-centres-a-coin-share-per-level-and-one-word-names.md)

## Context

One coin per grid cell of a killed player's zone (ADR 73) put too many coins
on the field. The player asked for 70% fewer, spilled at random. They also
asked for each coin they take to fly from the field into the coin counter.

## Decision

- **Coin spill.** A kill now puts a coin on about 30% (`COIN_SHARE`) of the
  cells the victim held, picked at random. Each coin lands at a random spot
  within ±0.4 of a cell from the cell's centre, clamped inside the field, so
  there is no grid pattern. `Collectibles::spill_coins` draws both from a
  murmur hash of the item-id counter and the cell index, so a replay spills
  the same way. In the same 20-bot game, the field holds 175 coins after 30 s
  instead of 556.
- **Flight to the counter.** A pickup by the camera-followed player (header
  0) leaves the 3D scene. A copy of that counter's HUD icon then flies from
  the item's projected screen point to the counter:
  - It arcs 80 px above the straight line and spins twice about its vertical
    axis over 0.65 s.
  - Pickups made on the same frame leave 35 ms apart.
  - At most 40 are in the air at once; past that, a pickup counts at once. A
    capture can take hundreds.
  - It is DOM plus Web Animations, transforms only (`counter-flight.ts`).
  - Other players' pickups still fly into them in 3D.
- **Counting on landing.**
  - When `app/frame-events.ts` queues the human's pickups, it marks them in
    flight per kind (`inFlight`). This happens on the same message whose
    header raises the tallies.
  - A counter shows its tally minus what is in flight, so its number goes up,
    and bumps, only as each icon lands. No frame shows it early.
  - A flight with no counter to reach counts at once, for example after
    death, when the chip has gone.
  - A new life clears the flights.
- `worldToScreen` takes an optional height, so the flight starts where the
  item was drawn, not at cube height.

## Consequences

- A big kill pays about a third of what it did, and the coins land looser, so
  sweeping them takes more driving. Captures still take everything they
  enclose.
- The HUD number can trail the engine's tally by up to about 2 s after a big
  capture: 40 flights at 35 ms apart, plus 0.65 s in the air. The tally
  itself (header, game over) is always exact.
