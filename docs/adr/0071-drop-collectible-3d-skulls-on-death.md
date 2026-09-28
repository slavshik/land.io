# 71. Drop collectible 3D skulls on death

Date: 2026-09-28

## Status

Accepted

Amends [39. Death reads on the kill, not on the clip: the grace period is silent](0039-death-reads-on-the-kill-not-on-the-clip-the-grace-period-is-silent.md)

Amends [40. The trail and the zone clear away together, on one timer, and the skull is white](0040-the-trail-and-the-zone-clear-away-together-on-one-timer-and-the-skull-is-white.md)

Amended by [73. Show collectibles as flat icons and drop coins on kills](0073-show-collectibles-as-flat-icons-and-drop-coins-on-kills.md)

## Context

The player wanted collectibles: items lying on the field that players pick
up for points. Skulls come first: the skull shown at a death should become a
3D object that stays on the field, has a physical body, and can be collected.
Coins and items dropping from the sky are planned next, so the mechanism has
to be generic rather than skull-specific.

Until now the skull was a 2D SVG overlay that played for 1.5 s over the death
spot and then vanished.

## Decision

- Collectibles are gameplay, so the engine owns them. They live in
  `crates/engine/src/collectible.rs`. `Kind` holds everything per kind
  (radius, value, lifetime), so a new item is one variant plus one arm in each
  method. The pool holds at most 64, allocates nothing per tick, and replaces
  the oldest item when full.
- **Light physical bodies.** An item flies in hops, slides with friction,
  rebounds off the field wall, and pushes apart from other items (equal mass).
  A player hitting it knocks it away. It never pushes a player and never
  kills anyone. Player movement and trail rules are unchanged.
- **The engine stays 2D.** Height is a hop timer (`air`, `hop`), not a z
  coordinate. A hop is a ballistic arc (g = 20), so height follows from the
  time left in it. Each bounce lasts 0.45 of the one before, and a hop under
  0.08 s ends as a landing. A future sky drop starts an item halfway through
  its hop, at the apex.
- **Skull drop.** A real death (`kill_entity`) throws a skull from the death
  spot on a 0.55 s hop. It carries 30% of the victim's speed plus 1 unit/s,
  turned by up to ±0.6 rad. A deterministic hash of the item id sets the turn
  and the spin, so the simulation stays replayable. Leaving for the lobby
  (`end_life`) drops nothing.
- **Pickup.** A living player whose disc touches an item that is below 0.6
  high and at least 0.6 s old collects it. Earlier than that, the touch only
  knocks it away. If several players touch it on the same tick, the first in
  player order gets it. Bots collect too, by driving over items; they do not
  seek them.
- **Score** is a new `PlayerState.score`. Like the kill list, it lasts one
  life and a death clears it. A skull is worth 10 and lies for 30 s.
- **Contract.** `PLAYER_STRIDE` grows to 10 (score), and the frame header gets
  `P.score` (`PLAYER_HEADER` 20). Two new flat buffers carry the items and
  this tick's pickups: `id, kind, x, y, angle, height, hop_phase, ttl` (8
  floats each) and `player, kind, x, y, value, id` (6 floats each). The worker
  copies them whole every frame, since they are at most 512 floats. At
  start-up it refuses to run if the engine's strides differ from
  `frame-layout.ts`.
- **Rendering.** The skull is a low-poly model built from primitives
  (`web/src/skull-mesh.ts`), with its colour in the vertices. Every skull is
  one `InstancedMesh` draw call. Bone vertex colours are boosted 1.45×,
  because under the scene's lights a Lambert white reads as grey stone. Each
  skull lies on the back of its head, so the 45° follow camera sees its face
  at any yaw. It rides on top of zone slabs like the kill tail does, tumbles
  once through a big hop, grows in over 0.15 s and shrinks out over its last
  0.6 s, and casts a soft disc shadow. A collected skull flies into its
  collector over 0.28 s.
- The 2D SVG skull overlay (`death-skulls.tsx`, `death-events.ts`) is removed;
  the engine's skull replaces it. It stays bone-white for everyone, as ADR 40
  asked.
- HUD: a skull-and-number chip in the top-left shows the human's score while
  playing, and the game over card gains a Score stat.

## Consequences

- The death effects on the alive → dead edge (ADR 39) are now the trail fade
  and the cube shatter. The skull comes from the engine on the same tick.
- Skull pickups are recorded and scored, but the leaderboard still ranks by
  area. Using score for ranking is a later decision.
- Bots ignore skulls. Teaching them to detour for nearby items is future bot
  work, and it would change bot behaviour, which needs its own ADR.
- Per tick, collectibles cost one pass over at most 64 items, pairwise item
  separation, and a players × items distance check. They cost nothing when
  the field is empty. The WASM grew by 6.5 KB (185 → 192 KB), well inside
  the 500 KB budget.
