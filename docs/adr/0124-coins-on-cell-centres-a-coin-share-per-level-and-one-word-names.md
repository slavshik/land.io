# 124. Coins on cell centres, a coin share per level, and one-word names

Date: 2026-10-09

## Status

Accepted

Amends [75. Spill a third of the coins and fly pickups to the HUD](0075-spill-a-third-of-the-coins-and-fly-pickups-to-the-hud.md)

Amends [62. Deal names from a pool and show name bubbles](0062-deal-names-from-a-pool-and-show-name-bubbles.md)

## Context

The player asked for three changes:
- coins tied to the grid's cells;
- a way to balance how many coins each level hands out;
- bot names that are one lower-case word each.

## Decision

- **Coins.** A kill puts each coin on its cell's centre, pulled inside the
  field at the edge. They no longer scatter within the cell.
- **Coin share per level.**
  - The share of the victim's cells that get a coin is now the engine's
    `coin_share`, set through `Game.set_coin_share`. `COIN_SHARE` (0.15) is
    the default.
  - Each `LevelDef` carries `coinShare`, ramped first level to last by
    `COINS` in `level-table.ts`. It is flat at 0.15 until tuned.
  - `?coinShare=X` overrides every level, for balancing.
  - The start-up game keeps the default.
- **Names.** The pool is 30 single lower-case words. Name tags and the
  kill banner show names as written, with no forced capitals. Other
  headings stay in capitals.

## Consequences

- Coins sit on a visible grid, one per cell at most.
- Balancing coins is one number per level, or one ramp, with no engine
  change needed.
- With 30 names, a game with more than 30 bots numbers its second round
  of names (`pickles 2`).
