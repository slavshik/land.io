# 4. Vite + wasm-pack

Date: 2026-03-05

## Status

Accepted

## Context

The Rust core has to be built to WASM and loaded by the TypeScript frontend.

## Decision

Build the engine with wasm-pack; serve and bundle the frontend with Vite.

## Consequences

A modern toolchain, a fast dev loop, and native WASM support.
