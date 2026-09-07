PORT ?= 5173
TAILSCALE ?= tailscale

.PHONY: wasm dev tailscale

wasm:
	cd crates/engine && PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack build --target web --out-dir pkg

dev: wasm
	cd web && npx vite --host 0.0.0.0

# Bind only to the tailnet interface, as in ../slavshik.github.io.
tailscale: wasm
	@command -v "$(TAILSCALE)" >/dev/null 2>&1 || { echo "Tailscale CLI not found; set TAILSCALE=/path/to/cli" >&2; exit 1; }
	@set -eu; \
		tailnet_ip=$$("$(TAILSCALE)" ip -4); \
		printf '%s\n' "$$tailnet_ip" | awk 'END { exit !(NR == 1 && $$0 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$$/) }' || \
			{ echo "No Tailscale IPv4: connect this machine to Tailscale first." >&2; exit 1; }; \
		echo "http://$$tailnet_ip:$(PORT)/ — open on a device connected to Tailscale; Ctrl-C to stop"; \
		cd web; \
		exec npx vite --host "$$tailnet_ip" --port $(PORT) --strictPort
