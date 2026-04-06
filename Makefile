.PHONY: wasm dev

wasm:
	cd crates/engine && PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack build --target web --out-dir pkg

dev: wasm
	cd web && npx vite --host 0.0.0.0

tun:
	ngrok http 5173 --url o0o0o0o0o0o0.ngrok.io
