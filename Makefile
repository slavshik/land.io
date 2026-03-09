.PHONY: wasm dev

wasm:
	cd crates/engine && PATH="$(HOME)/.cargo/bin:$(PATH)" wasm-pack build --target web --out-dir pkg

dev: wasm
	cd web && npx vite --host 0.0.0.0
