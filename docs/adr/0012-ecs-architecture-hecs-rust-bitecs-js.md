# 12. ECS architecture: hecs (Rust) + bitecs (JS)

Date: 2026-03-09

## Status

Accepted

## Context

Players and zones were flat `Vec<Player>` / `Vec<Zone>`. The legacy game used a component pattern on `GameCharacter` (Movement, Trail, Zone components).

## Decision

Migrate to `hecs::World` with component-based entities. Rust components: `Transform`, `Steering`, `PlayerState`, `Trail`, `Zone`, plus the markers `HumanPlayer` and `BotPlayer`. JS components, in bitecs: `Position`, `Rotation`, `PlayerData`, `TrailState`, `ZoneState`, `CameraTarget`. This mirrors the legacy `GameCharacter` component pattern.

## Consequences

Enables entity lifecycle, query-based iteration, and easy extension (powerups, effects). The WASM bridge is unchanged: flat buffers, zero-copy.
