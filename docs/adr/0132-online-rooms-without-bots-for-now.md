# 132. Online rooms without bots, for now

Date: 2026-10-20

## Status

Accepted

Amends [128. A Rust game server replaces the Nakama scaffold](0128-a-rust-game-server-replaces-the-nakama-scaffold.md)

## Context

ADR 128 fills every online room to ten with bots. While online play is
being tried out, bots make it hard to tell who is human and what the
server is doing.

## Decision

- `RoomConfig::bots` switches bot fill; it is off by default, so rooms
  hold humans only (up to `capacity`).
- The bot code stays: `bots: true` restores ADR 128's behaviour, and the
  room's bot test runs with it on.

## Consequences

- A lone player is alone in the arena; nobody to fight until a second
  joins. Matchmaking still puts players in the busiest room near their
  rating.
- Turning bots back on is a one-line default change and a new ADR.
