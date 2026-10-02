# Levels Plan: Country Campaign

Branch `feat/levels`. Each phase: focused commits, `make check` green, own ADR, tick here + STATUS line.

## Progress
- [x] 0. Green gate (ADR 83)
- [x] 1. Level lifecycle, win/fail (circle/square stand-ins) (ADR 84)
- [x] 1b. Countries fill run by run, fill screen (ADR 87)
- [x] 7. Globe level select — moved up at the player's request (ADR 88)
- [x] 1c. 3D fill screen: the country as a slab filling across, cube and flag (ADR 89)
- [x] 2. Pause + ad layer (ADR 96)
- [x] 3. Revive (ADR 97)
- [ ] 4. Bot skill
- [x] 5. Concave fields (ADR 91)
- [x] 6. Country levels, ordered simple → complex (ADR 91)
- [ ] 8. Polish + design passes

## Goal
Level = country outline as field. Small → large, more and smarter bots. A country fills over several runs; full unlocks the next. Pick levels on a 3D globe (spin, tap, zoom in). One ad-paid revive per level. Ads behind a provider-neutral layer that pauses the game; placeholder provider for now. Attract mode (endless lobby match) stays unchanged.

## Flow
```text
Lobby → Globe (next unbeaten focused) → tap → card → Play → zoom → Level
Level: country full → celebration → Fill screen "CONQUERED!" → [interstitial] → Globe (next)
       death → revive left? → Revive popup (5 s, paused) → ad → resume
                                                 └ decline/timeout/no ad → run ends
             none left → run ends → Fill screen (+gain) → Play again (new run) [interstitial] | Menu
```

## Decisions (❓ = open; answered 2026-10-02 unless marked)
| Topic | Default |
| --- | --- |
| Level | Main landmass, one simple polygon; islands dropped, holes filled. |
| Difficulty | Level table sets grid, bots, skill, target; countries ordered by shape complexity (ADR 91). |
| Progress | Each country fills run by run (ADR 87): a run banks its capture beyond the starting circle over `winShare` (50% on level 1, then 70% → 90%). Full = conquered, which ends the run at once (Rust gets what is left). |
| Bots | Respawn as today. |
| Death | No revive left → run ends on the fill screen → Play again starts a new run; the fill stays. |
| Revive | Once per attempt, only while holding ground. Paused 5 s countdown, rewarded ad. Reward: cut trail removed, human back where that trail left its zone, 2 s uncuttable. Else normal death. |
| Ads | `interstitial`/`rewarded` + placement; any ad pauses; interstitial after win and on Retry, ≤1 per 90 s, none before first win; cap in our layer. |
| Ad platform | Web build: AdSense H5 Games Ads (ADR 96); other platforms get their own provider per build. |
| Storage | `localStorage` v2 (fill per level), `try/catch`; session-only fallback. |
| Level load | Worker builds a fresh `Game` with level grid; main resets world, reuses materials (ADR 76). |
| Globe | Country geometry on a sphere, own canvas; data baked to `public/globe/` and fetched on first open; code in the main bundle (ADR 88). |
| Outlines | Offline script, Natural Earth via `world-atlas` + `d3-geo` (dev deps only); output committed. |
| Exactness | Convex outlines keep half-plane field code → attract mode and checksums bit-identical. |
| Entry | Play opens globe with next level focused. |

## Chapter 1 (❓ countries still the player's call; tune by playtest)
Ordered by shape complexity (ADR 91): Luxembourg, Poland, Belgium, Ireland, Estonia, Hungary, Romania, Czechia, Netherlands, Switzerland, Spain, Germany, France, Ukraine.
- Grid (cells per side, longer outline side fills it): 40 → 120 (default today 100).
- Bots: 3 → 22. Skill: 0.0 → 1.0. Win: 70% → 90%.
- Chapter 2 candidates: Egypt, Iran, Algeria, India, Australia, Brazil, contiguous USA, China.
- Long/ragged (Chile, Norway, Italy, Greece, Croatia) only if phase 6 neck check passes.

## Architecture
**Engine (Rust)**
- `configure_level(win_share, revives, skill, seed)` after `set_field`; `win_share = 0` = endless (attract).
- `level_state()`: `Playing | Won | HumanDown | Failed`; sent every frame.
- `Field`: any simple polygon. Convex → half-planes; concave → signed distance + precomputed distance grid; centre = pole of inaccessibility.
- `Skill` 0..1 → hunting on/range, decision interval, loop greed, danger checks, line-of-sight home. Today's constants = one named point; per-bot `boldness` kept. Builds on [BOT-AI-PLAN](BOT-AI-PLAN.md) Phase 3.
- Revive: downed human frozen and unhittable; `revive_human()`, `finish_human_death()`; protection timer.

**Worker**: `loadLevel {gridSize, cellSize, outline, bots, skill, winShare, revives, seed}` → new `Game` → `ready`; `revive`, `finishDeath`; frames carry `levelState`.

**Web (ADR 72 layers)**
| Path | Role |
| --- | --- |
| `core/engine/pause.ts` | Pause reasons (ad, revive, result, modal, hidden); replaces `shared/lib/game-pause.ts`. |
| `core/platform/ads/` | `AdService`, `placeholder`/`none` providers, cap, lifecycle hooks. |
| `features/levels/` | Level table, progress, flow (extends `lobbyPhase`), loading, HUD target bar, win/failed popups. |
| `features/revive/` | Popup, countdown, rewarded ad, worker messages. |
| `features/globe/` | Lazy level select: globe, picking, card, zoom transitions. |
| `app/` | Wiring, world reset, warm-up for new materials. |
| `tools/levels/`, `web/public/levels/` | Country pipeline; outlines + globe data. |

```ts
type AdKind = "interstitial" | "rewarded";
type AdPlacement = "level-complete" | "level-retry" | "revive";
interface AdResult { shown: boolean; rewarded: boolean }
interface AdProvider {
    readonly name: string;
    init(): Promise<void>;
    isReady(kind: AdKind): boolean;
    show(kind: AdKind, placement: AdPlacement): Promise<AdResult>;
    gameplayStart?(): void; gameplayStop?(): void; loadingFinished?(): void;
}
```
`showAd()` pauses (`ad`), calls provider, always resumes (throw or timeout too). Placeholder: full-screen "AD" card, countdown, close; closing early = not rewarded.

## Phases
**0. Green gate**
- Fix `lobby.spec.ts` (expects "OOPS."; on CI a bot cut gives "SPLAT.") and `shader-warmup.spec.ts` (sometimes no death in window).
- Done: CI green on `feat/levels`.

**1. Level lifecycle, win/fail**
- Level table, `?level=N`, `loadLevel`, `configure_level`, win check, world reset, HUD bar, win popup (Next), failed popup (Retry), progress. Lobby Play → next unbeaten level until phase 7.
- Test params in `URL_PARAMS`: `level`, `winShare`. Add `bun test` for pure TS (flow, storage, table) to `make check` (ADR).
- Rust: win fires exactly at target crossing, never with 0; bot count; attract checksums unchanged.
- E2E `levels.spec.ts`: win (autoplay, `winShare=0.04`) → ticks stop → progress saved → Next → level 2 grid + bots, 0 new shader programs; die → failed → Play again rebuilds level 1. Geometry/texture counts not checked: the production build exposes no renderer.
- Done: levels 1→3 → menu without reload.
- Follow-up (ADR 85): level 1 is a tutorial (grid 20, 1 bot, hints); bots respawn from a per-level pool.

**2. Pause + ad layer**
- Pause reasons; `AdService`, providers via build setting (ADR) + `?ads=placeholder|instant|none`; interstitial after win and on Retry, capped.
- E2E `ads-pause.spec.ts`: no ticks and no input during ad; resume after; early close = no reward; throwing/hanging provider still resumes. `bun test`: cap.
- Done: every ad path pauses/resumes with each provider.

**3. Revive**
- Downed state, protection, worker messages, popup, rewarded ad. Amends ADR 43 (pause in level mode only).
- Rust: downed human static, unhittable, keeps zone through in-flight ticks; revive → trail start, no trail; protected crossing survives, later one kills; `finish_human_death()` = today's death (loot, kill credit); never downed with no revives or in attract.
- E2E `revive.spec.ts`: revive (`?ads=instant`) keeps share; decline and timeout → failed.

**4. Bot skill**
- `Skill` profile per level.
- Rust seeded headless arena: skill 1.0 vs 0.0 in one match, several seeds → more capture, fewer deaths; 0.5 between. `bot_quality_probe` thresholds hold. Attract checksums unchanged.
- Done: ordering holds; levels 1/7/14 feel different in playtest.

**5. Concave fields**
- `Field` simple polygons, distance grid, concave wall slide, pole of inaccessibility. Bots: waypoints inside, line-of-sight home, wall-follow when blocked. SVG loader accepts concave; update [LEVEL_FIELDS](LEVEL_FIELDS.md).
- Rust on L/U/comb/cross/boot: random walks never leave; no tunnelling through narrowest allowed neck; slide keeps along-wall motion; zone area ≤ field area; spawns and coins inside; 120 sim-s per shape, no bot wall-stuck > 3 s, all bots capture. Convex checksums unchanged. Tick cost on 400-vertex concave vs circle measured.
- Done: no stuck bot, no escape on every shape.

**6. Country levels**
- `tools/levels/` (Bun): equal-area projection centred per country, largest ring, holes dropped, ≤300 vertices, normalised → `web/public/levels/countries/<iso3>.json`. Globe data: 110m, quantised, antimeridian split.
- Rust over every shipped level: simple, ≤512 vertices, fits grid, min neck width, spawn room for bots + human. Script rerun = no diff.
- Done: all chapter 1 fields pass; contact sheet reviewed.

**7. Globe level select**
- Lazy chunk; `?unlockAll` test param; locked/open/beaten colours + borders; drag spin with inertia, pinch/wheel zoom bounds; tap → ray → lat/lon → point-in-polygon; card → Play → fly in, fade, load; result → zoom out, next focused.
- E2E `globe.spec.ts`: tap at a country's projected point → right card; Play loads its outline (vertex count matches file); locked shows locked. Main bundle growth budget (already 218 KB gzip vs 200 KB target). Globe fps at phone size (diagnostic).
- Done: globe → level → globe loop on a phone.

**8. Polish + design**
- Many passes expected; logic first, one commit per pass. Thin screens over state; copy in one module. Screenshot sets at 390×844 and 1280×800 for review, not a gate (ADR 25).

## Testing
- Gates: `make check` per commit; attract checksums hold unless an ADR says otherwise.
- Rust: win, revive, field, skill, level files. `bun test`: pure TS. Playwright: flows via `level`, `winShare`, `ads`, `unlockAll` (phase 7).
- Diagnostics: tick cost per level, globe fps, bundle size.

## Risks
- Bots on concave walls (biggest): synthetic shapes + stuck check first.
- Narrow country necks: curated list + neck check.
- Bundle over target: globe lazy; trim later.
- Level-switch leaks/shader compiles: material reuse, counted in tests.
- Two ticks in flight at pause: sticky engine state; UI follows state.
- Ad networks differ (gameplay start/stop, no ads before interaction): hooks in interface.

## Out of Scope
Multiplayer levels, account progress sync, localisation.
