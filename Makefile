WEB_DIR    := web
SERVER_DIR := server
ENGINE_DIR := crates/engine
CARGO      := PATH="$(HOME)/.cargo/bin:$(PATH)" cargo
WASM_PACK  := PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack

# Portable Vite targets (dev, lan, tailscale, preview) live in make/vite.mk so
# the same file can be dropped into any Vite repo. `dev` is defined there, not
# here; below it only gains a prerequisite.
VITE_DIR := $(WEB_DIR)
include make/vite.mk

.DEFAULT_GOAL := help

# Playwright serves the built bundle from `vite preview` on this port.
PW_PORT ?= 4173

.PHONY: help wasm install setup tun build build-web build-server \
        lint lint-rust hooks format check \
        unit test test-e2e test-perf \
        server-up server-down server-restart \
        ci clean

# Project-specific prerequisites stay outside the portable Vite targets: this
# adds a dependency to vite.mk's `dev` and `tailscale` without redefining them.
dev tailscale: wasm
preview: build

# ── HELP ─────────────────────────────────────────────────────────────

# -h matters: MAKEFILE_LIST holds more than one file once make/vite.mk is
# included, and without it grep prefixes every match with the file name, which
# the field split below would then report as the target.
help: ## Show available targets
	@grep -hE '^[a-zA-Z0-9_-]+:.*## ' $(MAKEFILE_LIST) \
	  | sort \
	  | awk 'BEGIN {FS = ":.*## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

# ── WASM ─────────────────────────────────────────────────────────────

wasm: ## Build WASM package from Rust engine
	cd $(ENGINE_DIR) && $(WASM_PACK) build --target web --out-dir pkg

# ── DEPS ─────────────────────────────────────────────────────────────

install: ## Install JS deps in web/ and server/
	cd $(WEB_DIR) && bun install
	cd $(SERVER_DIR) && bun install

# The local wasm package must exist before Bun installs it as a file: dep.
setup: wasm ## Install web deps from the lockfile (CI)
	cd $(WEB_DIR) && bun install --frozen-lockfile

# ── DEV ──────────────────────────────────────────────────────────────

tun: ## Open ngrok tunnel to local dev server (port 5173)
	ngrok http 5173 --url o0o0o0o0o0o0.ngrok.io

# ── BUILD ─────────────────────────────────────────────────────────────

build: wasm build-web ## Full production build (WASM + web bundle)

build-web: ## Build web production bundle only
	cd $(WEB_DIR) && bun run build

build-deploy: ## Build web bundle laid out for the Cloudflare Worker (games/theiogame/)
	cd $(WEB_DIR) && bun run build:deploy

build-server: ## Compile server TypeScript
	cd $(SERVER_DIR) && bun run build

# ── QUALITY ──────────────────────────────────────────────────────────

lint: ## Lint web TypeScript (ESLint)
	cd $(WEB_DIR) && bun run lint

# Rust must build without warnings. Both targets, because part of the engine is
# `cfg(target_arch = "wasm32")`-specific: native covers the lib, tests and
# probes, wasm32 covers what actually ships. Run by CI and the pre-commit hook.
lint-rust: ## Clippy, warnings are errors (native + wasm32)
	$(CARGO) clippy -p paper-io-engine --all-targets -- -D warnings
	$(CARGO) clippy -p paper-io-engine --lib --target wasm32-unknown-unknown -- -D warnings

hooks: ## One-time, per clone: use the versioned hooks in .githooks/
	git config core.hooksPath .githooks

format: ## Format web sources (Prettier)
	cd $(WEB_DIR) && bun run format

check: ## Fast Rust type-check (no WASM output)
	$(CARGO) check -p paper-io-engine --target wasm32-unknown-unknown

# ── TEST ─────────────────────────────────────────────────────────────

unit: ## Rust unit tests across the workspace
	$(CARGO) test --workspace --locked

test: build ## Run all Playwright tests
	cd $(WEB_DIR) && PW_PORT="$(PW_PORT)" bun run test --project=chromium

test-e2e: ## Run E2E tests only
	cd $(WEB_DIR) && bun run test:e2e

test-perf: ## Run performance benchmarks only
	cd $(WEB_DIR) && bun run test:perf

# ── SERVER ───────────────────────────────────────────────────────────

server-up: ## Start Nakama + CockroachDB via Docker Compose
	docker compose -f $(SERVER_DIR)/docker-compose.yml up -d

server-down: ## Stop Nakama + CockroachDB
	docker compose -f $(SERVER_DIR)/docker-compose.yml down

server-restart: ## Restart Nakama container (reload server code)
	docker compose -f $(SERVER_DIR)/docker-compose.yml restart nakama

# ── CI ────────────────────────────────────────────────────────────────

ci: install build lint test ## Full CI pipeline (matches GitHub Actions)

# ── CLEAN ─────────────────────────────────────────────────────────────

clean: ## Remove build artifacts (engine/pkg, web/dist, target/)
	rm -rf $(ENGINE_DIR)/pkg $(WEB_DIR)/dist target
