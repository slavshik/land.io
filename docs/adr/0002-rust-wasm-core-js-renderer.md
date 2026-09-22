# 2. Rust WASM core + JS renderer

Date: 2026-03-05

## Status

Accepted

## Context

The game's heavy math — grid, collision, territory, AI — has to run every tick in the browser.

## Decision

All of it lives in a Rust core compiled to WASM. JavaScript only renders. Data crosses the boundary zero-copy, via shared memory.

## Consequences

Game logic has one home, and the renderer reads it from WASM memory instead of receiving copies.
