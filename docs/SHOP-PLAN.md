# Shop Plan: Player and Trail Skins

Each phase: focused commits, `make check` green, own ADR, tick here + STATUS line.

## Progress
- [x] 0. Wallet: bank coins and skulls between runs (ADR 107)
- [x] 1. Player colour: the human's colour comes from the profile, not the palette slot (ADR 108)
- [~] 2. Skin catalogue + ownership store (colours done, ADR 108; patterns come with 4–5)
- [x] 3. Start screen: skin slider (cube + trail preview, buy/equip) (ADR 109; tabs come with 4–5)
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

## Decisions (2026-10-03, the player left them to the agent)
| Topic | Default |
| --- | --- |
| Currency | Coins buy common skins; skulls (rarer, from kills) buy rare skins. Each skin has one price in one currency. |
| Earning | A run banks every coin and skull it picked up, won or lost (the life tally exists already: `life-stats.ts`). The attract match earns nothing. |
| Revive/death | Pickups are kept on a death and on leaving from the pause menu; no penalty. Banked once per life. |
| Skin = data | `{ id, slot: "cube" \| "trail", price, currency, colour?, pattern }`. A table in `features/shop/catalogue.ts`; no server. |
| Colour | Its own slot, apart from the patterns. 6 palette colours are free, the other 10 cost 150 coins; ink, snow and bullion cost 10 skulls. Zone = the cube's colour. |
| Bots vs human colour | Bots skip the human's colour when picking from the palette, so no bot looks like the player. |
| Cube skins | One material kind: Lambert + a small pattern atlas (stripes, dots, checker, face, …), and the skin picks a tile. No new shader per skin (ADR 76). |
| Trail skins | One trail shader with a `uPattern` uniform (solid, dashed, zigzag, rainbow, dots), extending the existing weave `onBeforeCompile` hook. All variants are warmed up in `app/warm-up.ts`. |
| Effects | Particles on the trail (sparkles, fire) are out of scope for v1; they cost a draw call per player. |
| Storage | `localStorage` `paperio.profile` v1: `{ coins, skulls, owned[], equipped: {cube, trail, colour} }`, using `try/catch` and a session fallback, like `levels/progress.ts`. |
| Cheating | Accepted: the game is client-only, so the wallet is local. If Nakama ever holds it, the server validates. |
| Preview | Real 3D, drawn off the main thread: an offscreen render worker (see below) bakes turntable frames and thumbnails as `ImageBitmap`s. The page shows them on `bitmaprenderer` canvases: no second WebGL context on screen (ADR 106), no main-thread render cost. |
| Ad-for-coins | Phase 7. |
| Prices/balance | Tune by playtest. Start: common 100–300 coins; rare 5–20 skulls; a level run yields about 20–60 coins. |

## Architecture (ADR 72 layers)
| Path | Role |
| --- | --- |
| `features/shop/wallet.ts` | `wallet` signal, `bank(coins, skulls)`, `spend()`, persistence. |
| `features/shop/catalogue.ts` | Skin table and atlas tile per cube skin. |
| `features/shop/profile.ts` | Owned and equipped skins, colour; `equippedLook` signal. |
| `core/offscreen/` | Render worker host, job registry, main-thread fallback, bitmap cache. |
| `features/shop/skin-slider.tsx` | Start-screen slider, buy/equip button, wallet chip. |
| `features/shop/shop-screen.tsx` | Full shop (phase 6). |
| `core/identity/colors.ts` | `playerColor(id)` → human override + bots skip that colour. |
| `features/players/cube-render.ts` | Human cube gets the atlas material + tile. |
| `features/trails/trail-render.ts` | Human trail gets the `uPattern` value. |
| `features/lobby/lobby.tsx` | Mounts the slider. |
| `app/main.ts` | Banks on run end; pushes the look into the render systems. |
| `app/warm-up.ts` | Stand-ins for the atlas cube and every trail pattern. |

- Colour reaches the frame through the worker (`game-worker.ts` calls `playerColor(id)`). The human's colour is sent to the worker once (`setLook`), so zones, trails, kill tails and the fill-screen cube all follow it with no other changes.
## Offscreen rendering (general, not shop-only)
- `core/offscreen/`: one lazily started render worker. It owns a Three.js `WebGLRenderer` on an `OffscreenCanvas` and runs named jobs: `job(name, params) → ImageBitmap[]`. Shop previews are the first job; later candidates are country thumbnails, fill-screen stills and share images.
- Fallback when a worker can't get WebGL on an `OffscreenCanvas` (old Safari): the same job code runs on the main thread into an `OffscreenCanvas` or a detached canvas, during idle time. Callers can't tell the difference.
- Jobs are pure: data in, bitmaps out, no DOM, no game state. They live in `core/offscreen/jobs/`, and a feature registers its own job module.
- Results are cached by `(job, params)` key. A turntable is ~24 frames at 256 px, and the slider just swaps bitmaps.
- Not now: moving the game canvas itself into a worker (`transferControlToOffscreen`). Name tags, HUD flights and input read the camera on the main thread. The job layer keeps that path open.

- Skins are cosmetic only: no Rust change, no gameplay effect, and checksums stay the same.

## Tests
- Unit: wallet bank/spend/persist, catalogue integrity (unique ids, prices > 0), profile migration, bots never take the human's colour.
- e2e: buy with enough coins → equipped and persisted on reload; buying without enough coins is refused; the equipped colour shows on the human's cube in a level; `shader-warmup.spec.ts` stays green for every skin.

