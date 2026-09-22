# 27. Cross-origin isolation is a flag, `COI=1`, and it is off

Date: 2026-09-14

## Status

Accepted

## Context

COOP `same-origin` + COEP `require-corp` are what `SharedArrayBuffer` needs, and the reason to want it is the frame payload: the renderer could read WASM memory directly instead of the worker slicing ~9KB of fresh buffers per frame and posting them. They also take `performance.now()` from 100us resolution to 5us — the difference between being able to time one frame's payload and not, which is why measuring that payload needed a loop benchmark instead. But `require-corp` blocks every cross-origin subresource that does not opt in with CORP, which is exactly how Yandex Games and FB Instant load their SDKs.

## Decision

Put cross-origin isolation behind `COI=1`, off by default. One definition of "on" in `web/scripts/coi.mjs`, shared by the vite config (dev + preview) and the deploy step, which writes `.cf-assets/_headers` — a Workers `_headers` file has to sit at the assets ROOT, not beside the files it covers.

## Consequences

Nothing in the bundle trips it today (Sentry uses CORS-mode fetch, which COEP allows), so it is easy to switch on and not notice the trap until a platform SDK lands. Verified both states: off gives no headers, `crossOriginIsolated` false, no `SharedArrayBuffer`, 100us clock; on gives both headers, isolation true, `SharedArrayBuffer` constructs, 5us clock, game renders with no console errors, and all 15 other tests still pass under it.
