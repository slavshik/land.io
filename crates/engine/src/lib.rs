use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn ping() -> String {
    "paper-io engine alive".into()
}
