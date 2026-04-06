.DEFAULT_GOAL := wasm
VITE_DIR := web
include make/vite.mk

PW_PORT ?= 4173

.PHONY: setup build test wasm lint-rust hooks

# The local file: dependency must exist before Bun installs it.
setup: wasm
	cd web && bun install --frozen-lockfile

build: wasm
	cd web && bun run build

test: build
	cd web && PW_PORT="$(PW_PORT)" bun run test --project=chromium

wasm:
	cd crates/engine && PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack build --target web --out-dir pkg

# Project-specific prerequisites stay outside the portable Vite targets.
dev tailscale: wasm
preview: build

# Rust must build without warnings. Both targets, because part of the engine is
# `cfg(target_arch = "wasm32")`-specific: native covers the lib, tests and
# probes, wasm32 covers what actually ships. Run by CI and the pre-commit hook.
lint-rust:
	PATH="$(HOME)/.cargo/bin:$(PATH)" cargo clippy -p paper-io-engine --all-targets -- -D warnings
	PATH="$(HOME)/.cargo/bin:$(PATH)" cargo clippy -p paper-io-engine --lib --target wasm32-unknown-unknown -- -D warnings

# One-time, per clone: use the versioned hooks in .githooks/.
hooks:
	git config core.hooksPath .githooks

tun:
	ngrok http 5173 --url o0o0o0o0o0o0.ngrok.io
