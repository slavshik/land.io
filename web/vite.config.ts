import { defineConfig } from "vite";
import path from "path";
import wasm from "vite-plugin-wasm";
import topLevelAwait from "vite-plugin-top-level-await";

export default defineConfig({
  // Relative, so the build works under any path. It is served from
  // slavshik.me/games/theiogame/, but `vite preview` (and the Playwright
  // suite that runs on it) still serves from the root.
  base: "./",
  plugins: [wasm(), topLevelAwait()],
  resolve: {
    alias: {
      "paper-io-engine": path.resolve(__dirname, "../crates/engine/pkg"),
    },
  },
  server: {
    allowedHosts: true,
    fs: {
      allow: [path.resolve(__dirname, "..")],
    },
    proxy: {
      "/v2": {
        target: "http://localhost:7350",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:7350",
        ws: true,
      },
    },
  },
  build: {
    target: "esnext",
  },
  worker: {
    format: "es",
    plugins: () => [wasm(), topLevelAwait()],
  },
});
