# 53. Strip web debug code with a compile-time flag

Date: 2026-09-27

## Status

Accepted

## Context

Debug tools (FPS meter, bot-ray view, the `?cells` grid overlay) shipped in
production or were guarded inconsistently by `import.meta.env.DEV`, which ties
them to the dev server and cannot produce a production bundle that keeps them
for on-device debugging. TypeScript has no preprocessor; the common substitute
is a bundler `define` that replaces an identifier with a literal so the
minifier deletes dead branches. URL parameters were also undocumented outside
the parser.

## Decision

Vite defines `__DEBUG__` (declared in `web/src/debug-flag.d.ts`): `true` in dev
and in `DEBUG_BUILD=1 bun run build`, `false` in a plain production build. Guard
debug-only code with it directly (`if (__DEBUG__)`, `__DEBUG__ && ...`) and
load debug modules with `await import()` inside such a branch so no chunk is
emitted. The name `DEBUG` is avoided because other tooling reads it.

Test hooks the Playwright suite drives against the production build
(`?snapshot`, `?preserveBuffer`, `?autoplay`, `?bots`, `?gridSize`, `?field`)
are not debug code and stay in production. `?cells` is debug-only.

`URL_PARAMS` in `web/src/url-params.ts` documents every parameter next to the
parser; `?` toggles an overlay listing them, showing debug-only ones only in
debug builds.

## Consequences

Production bundles contain no debug code, verified by comparing a normal build
with a `DEBUG_BUILD=1` build. A debug build's main chunk is larger (about
1,050 KB vs 713 KB) because the lazily loaded ray-debug chunk's
`import * as THREE` keeps all of three.js. Debug branches must use the literal
`__DEBUG__`; reading it through a variable or object defeats elimination. New
URL parameters need a `URL_PARAMS` entry or the help overlay goes stale.
