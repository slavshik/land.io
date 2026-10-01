# 74. Give collectibles depth and take them by enclosure

Date: 2026-09-29

## Status

Accepted

Amends [73. Show collectibles as flat icons and drop coins on kills](0073-show-collectibles-as-flat-icons-and-drop-coins-on-kills.md)

Amended by [75. Spill a third of the coins and fly pickups to the HUD](0075-spill-a-third-of-the-coins-and-fly-pickups-to-the-hud.md)

Amended by [80. Fewer, bigger coins and a rounded skull](0080-fewer-bigger-coins-and-a-rounded-skull.md)

## Context

The player liked ADR 73's skulls and coins and asked for four more things:

- They should have some thickness instead of being flat pictures.
- They should spin. A skull should drop out of a dying player, land on the
  field, and start spinning.
- Closing a zone should take every collectible inside the enclosed piece for
  the player who closed it.
- The UI should show counters of what has been collected.

## Decision

- **Enclosure pickups.** When a player captures, every collectible inside its
  new zone and outside its old one is theirs at once, with no pickup delay.
  This happens after the capture's cuts, so loot from a victim the cut just
  killed goes too.
  - Pickups now accumulate over the whole tick. `Collectibles::begin_tick`
    clears them at the top of `GameEngine::tick`.
  - `tick_collectibles` tallies every pickup, whether taken by touch or by
    enclosure.
  - The check is a bounding-box prefilter, then point-in-polygon against the
    new and old zones. The 20-bot tick median is unchanged at about 74 µs.
- **Counters.**
  - `PlayerState.collected` counts pickups per kind this life, indexed
    `Kind as usize`, and a death clears it.
  - The render buffer grows to 12 floats (`…, score, skulls, coins`) and the
    frame header gets `P.skulls` and `P.coins`.
  - In the HUD, the top-left score chip becomes a counter chip: the skull icon
    with the skull count, and the coin's face with the coin count. Each number
    bumps when it grows.
  - The game over card replaces Score with Skulls and Coins. Its five stats
    wrap onto rows on a phone.
  - The engine still tracks `score`, but nothing shows it.
- **Depth.**
  - The skull is extruded from the original SVG path: 0.2 of its width thick,
    with a small bevel. The eye and nose holes go right through.
  - The coin is a disc 0.16 of its width thick, with the same stamped face on
    both sides.
  - Faces stay unlit (`MeshBasicMaterial`), so they keep the icon's exact
    colours. Rims are lit (`MeshLambertMaterial`), so the thickness reads as
    the models turn.
  - Items are opaque now, so ADR 73's per-instance opacity patch and sprite
    textures are gone.
  - A soft disc shadow on the ground under each item shrinks while it is in
    the air. Shadows draw after the see-through floor.
- **Arrival and spin.** Presentation only; the engine still places items
  statically.
  - A skull is thrown up out of the dying player's cube: from 0.6 to a peak of
    1.8, with one extra turn in the air.
  - A coin falls from 2.6 after a random wait of up to 0.3 s per coin, so a
    killed zone rains coins rather than dropping one sheet.
  - Arrivals fall at g = 30, bounce once keeping 30% of their speed, then spin
    in place about the vertical: skulls at 1.8 rad/s, coins at 3.2 rad/s.
  - Near the end of its life an item shrinks away. A picked-up item flies into
    its collector, spinning up. Up to 512 can be in flight, for a capture that
    takes hundreds of coins at once.
- **Pickup delay.** `PICKUP_DELAY` rises from 0.3 s to 0.8 s, so an item has
  landed before a touch can take it. Enclosure ignores the delay.

## Consequences

- Capturing ground where someone died now pays out, and a big capture over a
  coin field takes the lot. This makes coins and captures reinforce each
  other.
- The HUD shows counts, not points. If score comes back (say, to rank the
  leaderboard), it is already in the header.
- About 1,200 coins on the field is roughly 80k triangles in one instanced
  draw call. The WASM is 201 KB.
