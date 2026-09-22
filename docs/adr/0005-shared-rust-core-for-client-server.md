# 5. Shared Rust core for client + server

Date: 2026-03-05

## Status

Accepted

## Context

Multiplayer puts the game rules on the server as well as in the client.

## Decision

The client and the server share one Rust core.

## Consequences

Same logic everywhere, so no desync, and the server can run the core as native Rust.
