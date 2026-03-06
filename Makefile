.PHONY: wasm

wasm:
	cd crates/engine && wasm-pack build --target web --out-dir pkg
