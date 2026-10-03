# 108. The human wears its chosen colour

Date: 2026-10-03

## Status

Accepted

## Context

A player's colour was its palette slot, `(id - 1) % 16`, so the human (id 1) was always red-pink. The shop ([SHOP-PLAN](../SHOP-PLAN.md)) sells colours, so the human's colour has to come from the player's choice.

## Decision

- `features/shop/catalogue.ts` lists colours as skins. The 16 palette colours are listed: 6 are free and 10 cost 150 coins. Three rare colours no bot wears (ink, snow, bullion) cost 10 skulls each.
- `features/shop/profile.ts` keeps owned and equipped skins in `localStorage` key `paperio.profile`. Parsing drops unknown, unowned and wrong-slot skins. Buying pays once from the wallet (ADR 107), and only an owned skin can be worn.
- `core/identity/colors.ts` takes the human's colour from `setHumanColor`. main.ts calls it in both threads, the page and the game worker (`look` message), at start and on every change. Zones, trails, kill tails, the leaderboard and the fill screen follow without other changes.
- A bot keeps its palette slot unless that slot is the human's colour; then it takes the next one. With the default colour, bots look as before, except ids 17, 33, … that used to clash with the human. Recorded snapshot fixtures still render unchanged.
- Skins are cosmetic only: the engine and its checksums are untouched.

## Consequences

- There is no picker yet; the start-screen slider (plan phase 3) will call `buy` / `equip`.
- Snow and ink zones may read poorly on the field; tune them in the polish phase.
