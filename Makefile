export PATH := $(HOME)/.cargo/bin:$(PATH)
.DEFAULT_GOAL := help

.PHONY: help setup wasm dev build unit lint typecheck check e2e e2e-update perf
help:
	@echo "setup       Build WASM and install locked web dependencies"
	@echo "dev         Build WASM and start Vite"
	@echo "check       Rust tests, WASM build, lint, types, production build"
	@echo "e2e         Build and run Chromium screenshot tests"
	@echo "e2e-update  Intentionally regenerate screenshot baselines"
	@echo "perf        Build and run performance tests"

setup: wasm
	cd web && bun install --frozen-lockfile

wasm:
	cd crates/engine && wasm-pack build --target web --out-dir pkg --locked

dev: wasm
	cd web && bun run dev

build: wasm
	cd web && bun run build

unit:
	cd . && cargo test --workspace --locked

lint:
	cd web && bun run lint

typecheck: wasm
	cd web && bun run typecheck

check: unit typecheck lint build

e2e: build
	cd web && bun run test:e2e --project=chromium

e2e-update: build
	cd web && bun run test:e2e --project=chromium --update-snapshots

perf: build
	cd web && bun run test:perf --project=chromium

# Multiplayer branch commands retained for development and deployment.
.PHONY: install build-web build-deploy build-server format test test-e2e test-perf server-up server-down server-restart tun ci
install: setup
	cd server && bun install --frozen-lockfile

build-web:
	cd web && bun run build

build-deploy:
	cd web && bun run build:deploy

build-server:
	cd server && bun run build

format:
	cd web && bun run format

test: build
	cd web && bun run test --project=chromium

test-e2e: e2e

test-perf: perf

server-up:
	docker compose -f server/docker-compose.yml up -d

server-down:
	docker compose -f server/docker-compose.yml down

server-restart:
	docker compose -f server/docker-compose.yml restart nakama

tun:
	ngrok http 5173 --url o0o0o0o0o0o0.ngrok.io

ci: install
	$(MAKE) check build-server test

.PHONY: clean
clean:
	rm -rf crates/engine/pkg web/dist target
