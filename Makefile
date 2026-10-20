.DEFAULT_GOAL := wasm
VITE_DIR := web
include make/vite.mk

CARGO_ENV ?= PATH="$(HOME)/.cargo/bin:$(PATH)"
CARGO ?= $(CARGO_ENV) cargo
WASM_PACK ?= $(CARGO_ENV) wasm-pack

PW_PORT ?= 4173

.PHONY: setup build test test-rust test-web-unit wasm lint lint-rust lint-web check hooks server android-web android ios-web ios-project ios

# The local file: dependency must exist before Bun installs it.
setup: wasm
	cd web && bun install --frozen-lockfile

build: wasm
	cd web && bun run build

test: build
	cd web && PW_PORT="$(PW_PORT)" bun run test --project=chromium

wasm:
	cd crates/engine && $(WASM_PACK) build --target web --out-dir pkg

# Project-specific prerequisites stay outside the portable Vite targets.
dev tailscale: wasm
preview: build

test-rust:
	$(CARGO) test -p paper-io-engine -p paper-io-server

# The multiplayer game server (crates/server), guests allowed, on :8787.
server:
	$(CARGO) run -p paper-io-server

# Pure TypeScript logic, no browser: Bun's built-in runner.
test-web-unit:
	cd web && bun run test:unit

# Rust must build without warnings. Both targets, because part of the engine is
# `cfg(target_arch = "wasm32")`-specific: native covers the lib, tests and
# probes, wasm32 covers what actually ships. Run by CI and the pre-commit hook.
lint-rust:
	$(CARGO) clippy -p paper-io-engine --all-targets -- -D warnings
	$(CARGO) clippy -p paper-io-engine --lib --target wasm32-unknown-unknown -- -D warnings
	$(CARGO) clippy -p paper-io-server --all-targets -- -D warnings

lint-web:
	cd web && bun run lint

lint: lint-rust lint-web

# Unified verification gate: lint both Rust and web, run Rust and web unit tests, build, and run browser regressions.
check: lint test-rust test-web-unit build test

# Android wraps the web build in a WebView (ADR 116). Its bundle has no ads
# and its own output directory, so it never replaces the web `dist`.
android-web: wasm
	cd web && ADS=none bun run build --outDir dist-android --emptyOutDir

android: android-web
	cd android && ./gradlew assembleDebug

# iOS wraps the same web build in a WKWebView (ADR 118), with its own
# ad-free bundle. The Xcode project is generated from ios/project.yml.
ios-web: wasm
	cd web && ADS=none bun run build --outDir dist-ios --emptyOutDir

ios-project:
	cd ios && xcodegen generate

ios: ios-web ios-project
	xcodebuild -project ios/PaperIO.xcodeproj -scheme PaperIO -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/build build

# One-time, per clone: use the versioned hooks in .githooks/.
hooks:
	git config core.hooksPath .githooks
