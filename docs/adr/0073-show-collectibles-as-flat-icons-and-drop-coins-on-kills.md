# 73. Show collectibles as flat icons and drop coins on kills

Date: 2026-09-29

## Status

Accepted

Amends [71. Drop collectible 3D skulls on death](0071-drop-collectible-3d-skulls-on-death.md)

Amended by [74. Give collectibles depth and take them by enclosure](0074-give-collectibles-depth-and-take-them-by-enclosure.md)

Amended by [75. Spill a third of the coins and fly pickups to the HUD](0075-spill-a-third-of-the-coins-and-fly-pickups-to-the-hud.md)

## Context

The player asked for three changes to ADR 71's collectibles:

- The skull should look exactly like the original 2D death skull: the white
  SVG with its soft shadow that played over a death before ADR 71.
- It should not be a physical body. It should stay where it dropped and never
  roll.
- Coins should be added, working the same way. They appear after a kill, on
  the grid cells of the destroyed zone.

## Decision

- **Static collectibles.** A collectible has an id, a kind, a position and a
  lifetime, and nothing else. It stays where it appeared until someone takes
  it or it expires. The hop timer, velocity, spin, wall and item collisions,
  and knocking from ADR 71 are all gone. A player takes an item when its disc
  overlaps the item's radius (skull 0.6, coin 0.45), once the item is 0.3 s
  old, long enough to see it pop in.
- **Skulls** drop exactly where the player died, on every real death, as
  before. Leaving for the lobby drops nothing. A skull is worth 10.
- **Coins** drop only when someone killed the player, that is, when
  `dying_killer` names another player at `kill_entity`. There is one coin per
  grid cell the victim still owned, placed at the cell's centre. A crash into
  your own trail, or running out of trail, leaves only the skull. A zone that
  a capture swallows whole has already become the capturer's ground before the
  kill, so it leaves only the skull too. A coin is worth 1. Coins and skulls
  both last 30 s.
- **Scale.** With 20 bots, a game holds about 1,200 coins, up to about 3,000.
  The field holds at most 4,096 items. Past that, new coins are not placed,
  but a skull always shows, replacing whatever would expire soonest.
  - Pickups go through a counting-sort bucket index (4-unit buckets). It is
    rebuilt only when the set changes, which happens on about one tick in
    five.
  - Expiry sweeps only when the soonest item is due.
  - The clock is f64, so lifetimes stay exact in long sessions.
  - Tick cost with 20 bots is unchanged at a median of about 74 µs.
- **Contract.**
  - The collectibles buffer is `id, kind, x, y, ttl` (5 floats each).
  - The engine rewrites it only when the set changes and flags that with
    `collectibles_dirty()`, consumed like `grid_dirty()`. The worker sends it
    only then, and the bridge keeps the latest set across frames.
  - Pickup events are unchanged.
- **Look.**
  - Items are camera-facing sprites: instanced quads, one draw call per kind.
  - The skull texture is painted from the original SVG path: white, evenodd
    holes, and the old CSS `drop-shadow(0 0 6px rgba(0,0,0,0.5))` scaled to a
    256 px texture. It is 1.3 world units across, about the old 38 px on a
    phone at the follow camera.
  - The coin is a flat gold disc in the same manner: a darker rim, the Pop
    Print yellow face and a stamped star, with no outline and the same shadow.
    It is 0.85 units across and spins like an arcade coin.
  - Items pop in with the old skull's keyframes (to 1.2× over 0.225 s,
    settling by 0.375 s). They fade out over their last 0.6 s, rising half
    their height and shrinking to 0.8×. A picked-up item flies into its
    collector.
  - Opacity is per instance, through a small `onBeforeCompile` patch.
  - The sprites draw after the see-through floor (`renderOrder` 10), so the
    floor never washes over them.
  - Like the kill tail, items stand on top of a zone slab when they lie on
    one.
- The low-poly 3D skull (`skull-mesh.ts`) is removed. The score chip keeps
  the skull icon, now sharing its path with the texture.

## Consequences

- Items that cannot move need no physics, so ADR 71's physics section and its
  hop-timer rule no longer apply. The rest of ADR 71 still holds: the engine
  owns collectibles, `Kind` holds everything per kind, score is per life, and
  bots collect by driving over items without seeking them.
- A kill on a big zone now pays out: a 5% zone leaves about 400 coins. This
  changes the game's economy. Score still does not rank the leaderboard.
- The render-buffer checksum changes, because the collectibles buffer is now
  written only when the set changes. The WASM grew to 199.6 KB.
