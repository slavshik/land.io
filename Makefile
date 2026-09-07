.DEFAULT_GOAL := wasm
VITE_DIR := web
include make/vite.mk

.PHONY: wasm

wasm:
	cd crates/engine && PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack build --target web --out-dir pkg

# Project-specific prerequisites stay outside the portable Vite targets.
dev tailscale: wasm
