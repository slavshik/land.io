import { defineConfig } from "vite";
import path from "path";
import wasm from "vite-plugin-wasm";
import topLevelAwait from "vite-plugin-top-level-await";
import { coiHeaders } from "./scripts/coi.mjs";

/**
 * Cross-origin isolation, off unless `COI=1`.
 *
 * These two headers are what `SharedArrayBuffer` requires, and the reason to
 * want them: the renderer could then read WASM memory directly instead of the
 * worker copying every frame into fresh buffers and posting them across. They
 * also take `performance.now()` from 100us resolution to 5us, which is the
 * difference between being able to time a single frame's payload and not.
 *
 * Off by default because `require-corp` blocks every cross-origin subresource
 * that does not opt in with CORP, and the platform SDKs this game is headed
 * for — Yandex Games, FB Instant — load exactly that kind of script. Nothing
 * in the bundle today trips it (Sentry talks over CORS-mode fetch, which COEP
 * allows), so switching it on is currently safe and easy to do without
 * noticing; that stops being true the day a platform SDK lands.
 *
 *     COI=1 npx vite            # dev
 *     COI=1 npx vite preview    # what the Playwright suite runs on
 *     COI=1 bun run build:deploy
 */
const headers = coiHeaders(process.env.COI);

/**
 * Debug code switch — see `src/shared/types/debug-flag.d.ts`. On in dev, off in a
 * production build unless `DEBUG_BUILD=1`:
 *
 *     DEBUG_BUILD=1 bun run build    # production bundle that keeps debug tools
 */
const debug = (mode: string) => mode !== "production" || process.env.DEBUG_BUILD === "1";

/**
 * Ad provider baked into the build — see `src/shared/types/ads-flag.d.ts`.
 * `adsense` (the default) for the plain web build; each platform build will
 * name its own (ADR 96):
 *
 *     ADS=placeholder bun run build  # a stand-in card instead of real ads
 *     ADS=none bun run build         # a build that never shows ads
 */
const ADS_PROVIDERS = ["adsense", "placeholder", "instant", "none"];
const ads = process.env.ADS ?? "adsense";
if (!ADS_PROVIDERS.includes(ads)) throw new Error(`ADS must be one of ${ADS_PROVIDERS.join(", ")}, not "${ads}"`);

/**
 * CSS goes through Lightning CSS (ADR 102): nesting, `@custom-media` and other
 * modern syntax are written as is and lowered for these browsers, the oldest
 * the overlays already need (individual `rotate`/`translate`, Chrome 104 and
 * Safari 14.1). Versions are major << 16 | minor << 8.
 */
const CSS_TARGETS = { chrome: 104 << 16, safari: (14 << 16) | (1 << 8), ios_saf: (14 << 16) | (5 << 8), firefox: 104 << 16 };

export default defineConfig(({ mode }) => ({
  // Relative, so the build works under any path. It is served from
  // slavshik.me/games/theiogame/, but `vite preview` (and the Playwright
  // suite that runs on it) still serves from the root.
  base: "./",
  // Applies to the worker bundle too.
  define: {
    __DEBUG__: JSON.stringify(debug(mode)),
    __ADS__: JSON.stringify(ads),
  },
  plugins: [wasm(), topLevelAwait()],
  css: {
    transformer: "lightningcss",
    lightningcss: {
      targets: CSS_TARGETS,
      drafts: { customMedia: true },
    },
  },
  resolve: {
    alias: {
      "paper-io-engine": path.resolve(import.meta.dirname, "../crates/engine/pkg"),
    },
  },
  server: {
    allowedHosts: true,
    headers,
    fs: {
      allow: [path.resolve(import.meta.dirname, "..")],
    },
  },
  // `vite preview` serves the built bundle, and that is what the Playwright
  // suite runs against — so it needs the same switch, or a test of anything
  // isolation-dependent would silently run un-isolated.
  preview: {
    headers,
  },
  build: {
    target: "esnext",
    cssMinify: "lightningcss",
    // The minifier reads targets from here, not from `css.lightningcss`.
    cssTarget: ["chrome104", "safari14.1", "ios14.5", "firefox104"],
  },
  worker: {
    format: "es",
    plugins: () => [wasm(), topLevelAwait()],
  },
}));
