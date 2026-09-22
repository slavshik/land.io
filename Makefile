.DEFAULT_GOAL := wasm
VITE_DIR := web
include make/vite.mk

.PHONY: wasm lint-rust hooks

wasm:
	cd crates/engine && PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack build --target web --out-dir pkg

# Project-specific prerequisites stay outside the portable Vite targets.
dev tailscale: wasm

# Rust must build without warnings. Both targets, because part of the engine is
# `cfg(target_arch = "wasm32")`-specific: native covers the lib, tests and
# probes, wasm32 covers what actually ships. Run by CI and the pre-commit hook.
lint-rust:
	PATH="$(HOME)/.cargo/bin:$(PATH)" cargo clippy -p paper-io-engine --all-targets -- -D warnings
	PATH="$(HOME)/.cargo/bin:$(PATH)" cargo clippy -p paper-io-engine --lib --target wasm32-unknown-unknown -- -D warnings

# One-time, per clone: use the versioned hooks in .githooks/.
hooks:
	git config core.hooksPath .githooks
