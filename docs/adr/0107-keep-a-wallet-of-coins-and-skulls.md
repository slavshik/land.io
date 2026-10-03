# 107. Keep a wallet of coins and skulls

Date: 2026-10-03

## Status

Accepted

## Context

Coins and skulls are counted per life (ADRs 71, 80) and forgotten at its end. The skin shop ([SHOP-PLAN](../SHOP-PLAN.md)) needs them kept to spend.

## Decision

- `features/shop/wallet.ts` keeps `{ v: 1, coins, skulls }` in `localStorage` key `paperio.wallet`, with a session-only fallback, like level progress.
- A level life banks its whole tally once, whether it was won, died, or left from the pause menu. A downed human that is revived stays in the same life. The attract match and `?play` bank nothing.
- Banking happens on the main thread from the HUD tally (`humanCoins`, `humanSkulls`). The engine is unchanged: the wallet is cosmetic currency, not game state.
- The start screen shows the wallet top-left, where the run's counter sits in play. The coin and skull icons are shared from `features/collectibles`.
- The wallet is local and so can be cheated. That is accepted while the game has no server; Nakama would validate it if it ever holds it.

## Consequences

- Spending (`spend`) refuses anything the wallet can't cover. Shop phases build on it.
- A run's pickups count even when the run is lost, so a lost run still pays.
