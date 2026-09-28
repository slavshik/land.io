# 57. Show bot waypoints as debug cubes

Date: 2026-09-28

## Status

Accepted

Amended by [58. Drive bot loops through two waypoints](0058-drive-bot-loops-through-two-waypoints.md)

## Context

Bots steer by angle and keep no explicit path, which makes the loop and
return routing from ADR 56 hard to inspect while watching a game.

## Decision

- `BotAI` records two debug waypoints: the planned turn point where the loop
  starts curling, and the point currently steered at (home, a hunt, or an
  escape). Each clears once reached or abandoned; steering never reads them.
- `Game.bot_waypoints()` returns them as flat `[id, kind, x, y]` quads. It is
  outside the per-frame render buffer and copies only when called.
- The debug-only `?waypoints` URL parameter (ADR 53) makes the worker send
  them and draws each as a transparent cell-sized cube in the bot's colour,
  fainter for turn points. Production builds drop the overlay.

## Consequences

The frame message gains an optional `waypoints` field, null unless the flag
is on. The two fields are serialized in snapshots with serde defaults, so
older snapshots still load.
