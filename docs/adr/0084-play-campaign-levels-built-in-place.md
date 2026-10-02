# 84. Play campaign levels, built in place

Date: 2026-10-02

## Status

Accepted

Amends [61. Start in a lobby over a running bot game](0061-start-in-a-lobby-over-a-running-bot-game.md)

Amended by [85. A tutorial first level and a bot respawn pool](0085-a-tutorial-first-level-and-a-bot-respawn-pool.md)

Amended by [86. Celebrate a win on the field before its card](0086-celebrate-a-win-on-the-field-before-its-card.md)

Amended by [87. Countries fill run by run](0087-countries-fill-run-by-run.md)

Amended by [88. Pick levels on a globe](0088-pick-levels-on-a-globe.md)

## Context

Phase 1 of [LEVELS-PLAN](../LEVELS-PLAN.md): levels that grow from small to
large, won at a share of the field. The client was built around one game for
the life of the page, and the lobby's Play joined the game behind it.

## Decision

- **The engine decides.** `configure_level(win_share)` makes a game a level.
  After each tick's captures and deaths, `LevelState` becomes `Won` once the
  main player (index 0) holds `win_share`, or `Failed` once it is dead. The
  first one stands. `win_share` 0 is endless play and never changes state, so
  the attract mode and every checksum are unchanged.
- **A level is a fresh game in the same worker and scene.** The worker
  message `loadLevel` frees the old `Game` and builds one with the level's
  grid, outline, bots and target, then answers `ready`. The client rebuilds
  the floor, wall and sky scale (`Renderer.setField`), resets frame state and
  per-game feature state, and disposes the players the new game lacks. IDs
  restart at 1, so the others keep their meshes and materials: no shader
  compiles on a switch.
- **The lobby flow plays levels.** Play starts the furthest open level, Play
  again after a death retries it, and a win shows the `won` card (ticks stop
  behind it) with Next and Menu. Menu parks the human in the game just
  played, which becomes the lobby's background. `?play` and `?autoplay` stay
  endless.
- **Level table** in `features/levels/level-table.ts`: 14 levels, ramping
  grid 40 → 120, bots 3 → 22, skill 0 → 1 and target 70% → 90%, on circle and
  square stand-ins until countries land.
- **Progress** (furthest open level, best share per level) lives in
  `localStorage` under `paperio.progress`, version 1, every access guarded.
- **URL params:** `level=N` skips the start screen into level N; `winShare=X`
  overrides every target (tests).
- **`bun test`** runs pure TypeScript logic from `web/unit/`, outside
  Playwright's `tests/` folder. It is `make test-web-unit`, part of
  `make check` and CI. No new dependency: Bun ships the runner.

## Consequences

- Play no longer joins the lobby's game; specs that counted its players count
  level 1's instead.
- A level switch shows the new world in the next frame. A transition effect
  belongs to the globe (phase 7).
- Bot skill is in the table but unused until phase 4.
