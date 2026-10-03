# Shop Plan: Player and Trail Skins

Each phase: focused commits, `make check` green, own ADR, tick here + STATUS line.

## Progress
- [ ] 0. Wallet: bank coins and skulls between runs
- [ ] 1. Player colour: the human's colour comes from the profile, not the palette slot
- [ ] 2. Skin catalogue + ownership store
- [ ] 3. Start screen: skin slider (cube + trail preview, buy/equip)
- [ ] 4. Cube skins (patterns on the cube)
- [ ] 5. Trail skins (patterns on the trail)
- [ ] 6. Full shop screen (grid, tabs, prices) behind the slider
- [ ] 7. Polish: unlock fanfare, ad-for-coins, balance pass

## Goal
Coins and skulls picked up in levels are kept in a wallet. They buy skins for the player's cube and for its trail. The start screen shows the equipped look on a slider; swipe to browse, then tap to buy or equip. A bigger shop comes later. The globe and the level flow stay as they are.

## Flow
```text
Start screen: logo · [◀ cube+trail preview ▶] · price/EQUIP · name · PLAY
                 └ tab: CUBE | TRAIL           └ "ALL SKINS" → Shop (phase 6)
PLAY → Globe → Level → run ends → coins/skulls banked → wallet
```

## Decisions (❓ = open, default shown)
| Topic | Default |
| --- | --- |
| Currency | Coins buy common skins; skulls (rarer, from kills) buy rare skins. Each skin has one price in one currency. |
| Earning | A run banks every coin and skull it picked up, won or lost (the life tally exists already: `life-stats.ts`). The attract match earns nothing. |
| Revive/death | ❓ Pickups on a death are kept; there is no penalty. |
| Skin = data | `{ id, slot: "cube" \| "trail", price, currency, colour?, pattern }`. A table in `features/shop/catalogue.ts`; no server. |
| Colour | ❓ The colour is a choice of its own: palette colours are free, a few special ones (gold, black, white) cost coins. Zone = the cube's colour. |
| Bots vs human colour | Bots skip the human's colour when picking from the palette, so no bot looks like the player. |
| Cube skins | One material kind: Lambert + a small pattern atlas (stripes, dots, checker, face, …), and the skin picks a tile. No new shader per skin (ADR 76). |
| Trail skins | One trail shader with a `uPattern` uniform (solid, dashed, zigzag, rainbow, dots), extending the existing weave `onBeforeCompile` hook. All variants are warmed up in `app/warm-up.ts`. |
| Effects | ❓ Particles on the trail (sparkles, fire) are out of scope for v1; they cost a draw call per player. |
| Storage | `localStorage` `paperio.profile` v1: `{ coins, skulls, owned[], equipped: {cube, trail, colour} }`, using `try/catch` and a session fallback, like `levels/progress.ts`. |
| Cheating | Accepted: the game is client-only, so the wallet is local. If Nakama ever holds it, the server validates. |
| Preview | ❓ Default: a CSS/SVG cube and trail strip on the slider (cheap, no second canvas, ADR 106). Alternative: a small Three.js preview drawn into the main canvas while in the lobby. |
| Prices/balance | Tune by playtest. Start: common 100–300 coins; rare 5–20 skulls; a level run yields about 20–60 coins. |

## Architecture (ADR 72 layers)
| Path | Role |
| --- | --- |
| `features/shop/wallet.ts` | `wallet` signal, `bank(coins, skulls)`, `spend()`, persistence. |
| `features/shop/catalogue.ts` | Skin table and atlas tile per cube skin. |
| `features/shop/profile.ts` | Owned and equipped skins, colour; `equippedLook` signal. |
| `features/shop/skin-slider.tsx` | Start-screen slider, buy/equip button, wallet chip. |
| `features/shop/shop-screen.tsx` | Full shop (phase 6). |
| `core/identity/colors.ts` | `playerColor(id)` → human override + bots skip that colour. |
| `features/players/cube-render.ts` | Human cube gets the atlas material + tile. |
| `features/trails/trail-render.ts` | Human trail gets the `uPattern` value. |
| `features/lobby/lobby.tsx` | Mounts the slider. |
| `app/main.ts` | Banks on run end; pushes the look into the render systems. |
| `app/warm-up.ts` | Stand-ins for the atlas cube and every trail pattern. |

- Colour reaches the frame through the worker (`game-worker.ts` calls `playerColor(id)`). The human's colour is sent to the worker once (`setLook`), so zones, trails, kill tails and the fill-screen cube all follow it with no other changes.
- Skins are cosmetic only: no Rust change, no gameplay effect, and checksums stay the same.

## Tests
- Unit: wallet bank/spend/persist, catalogue integrity (unique ids, prices > 0), profile migration, bots never take the human's colour.
- e2e: buy with enough coins → equipped and persisted on reload; buying without enough coins is refused; the equipped colour shows on the human's cube in a level; `shader-warmup.spec.ts` stays green for every skin.

## Open questions for the player
1. Is the colour separate from the skin, or is each skin a fixed colour + pattern?
2. Do skulls buy only rare skins, or can either currency buy any skin?
3. Ad-for-coins (rewarded ad → +N coins) in v1 or later?
4. Is the slider preview a flat CSS cube, or a real 3D cube on the start screen?
