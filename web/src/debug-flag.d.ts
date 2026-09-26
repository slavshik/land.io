/**
 * Compile-time debug switch, replaced with a literal by Vite's `define`.
 *
 * `true` under `vite` (dev) and in a `DEBUG_BUILD=1 vite build`; `false` in a plain
 * production build. Because it is a literal by the time the minifier runs,
 * `if (__DEBUG__) { ... }` and `__DEBUG__ && ...` are removed from the bundle
 * entirely, and a module reached only through `await import()` inside such a
 * branch is never emitted. Guard debug-only code with it; don't read it
 * through a variable or object, or the branch survives.
 */
declare const __DEBUG__: boolean;
