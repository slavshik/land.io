WEB_DIR    := web
SERVER_DIR := server
ENGINE_DIR := crates/engine
CARGO      := PATH="$(HOME)/.cargo/bin:$(PATH)" cargo
WASM_PACK  := PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack

.DEFAULT_GOAL := help

.PHONY: help wasm install dev tun build build-web build-server \
        lint format check \
        test test-e2e test-perf \
        server-up server-down server-restart \
        ci clean

# ── HELP ─────────────────────────────────────────────────────────────

help: ## Show available targets
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
	  | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

# ── WASM ─────────────────────────────────────────────────────────────

wasm: ## Build WASM package from Rust engine
	cd $(ENGINE_DIR) && $(WASM_PACK) build --target web --out-dir pkg

# ── DEPS ─────────────────────────────────────────────────────────────

install: ## Install JS deps in web/ and server/
	cd $(WEB_DIR) && bun install
	cd $(SERVER_DIR) && bun install

# ── DEV ──────────────────────────────────────────────────────────────

dev: wasm ## Rebuild WASM then start Vite dev server
	cd $(WEB_DIR) && bun run dev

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

format: ## Format web sources (Prettier)
	cd $(WEB_DIR) && bun run format

check: ## Fast Rust type-check (no WASM output)
	$(CARGO) check -p paper-io-engine --target wasm32-unknown-unknown

# ── TEST ─────────────────────────────────────────────────────────────

test: ## Run all Playwright tests
	cd $(WEB_DIR) && bun run test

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
