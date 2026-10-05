# 114. Ship Android as a WebView shell

Date: 2026-10-05

## Status

Accepted

## Context

The game should run as an installable Android app. Everything it does —
the Rust simulation in a module worker, Three.js, Preact overlays, audio,
progress in `localStorage` — already runs in mobile Chrome. A native rewrite
would duplicate the renderer and UI; Capacitor or a TWA would add a runtime
dependency or require the game to be online.

## Decision

- `android/` is a standalone Gradle project (Kotlin, AGP 9 with its built-in
  Kotlin, Gradle wrapper, minSdk 26, target/compile SDK 37) with a single
  `GameActivity` that hosts a full-screen system WebView. No game logic lives
  in it.
- The web bundle is packed into the APK under `assets/game/` and served through
  `androidx.webkit`'s `WebViewAssetLoader` at
  `https://appassets.androidplatform.net/`, a secure origin, so module workers,
  `fetch` and streaming WebAssembly work offline as on the web. A custom path
  handler sets MIME types itself; WebAssembly streaming rejects anything but
  `application/wasm`.
- `make android-web` builds that bundle with `ADS=none` into
  `web/dist-android`, kept apart from `web/dist`, which the Playwright suite
  and the web deploy use. AdSense is not permitted inside a WebView; an
  Android ad network would be a new provider (ADR 96). The Gradle task
  `syncGameAssets` copies the bundle into the build and fails with a hint when
  it is missing; `make android` then assembles the debug APK.
- The shell keeps the screen on, hides system bars, pauses the WebView with
  the activity (the page pauses on `visibilitychange`), opens foreign links
  outside, and replaces the WebView if its render process dies.
- Release builds are minified and unsigned; signing is left to the publisher.

## Consequences

Android gets every web change by rebuilding the bundle, with no second UI to
maintain. Performance depends on the device's WebView (Chrome) version, and
rewarded ads never show on Android until a native ad provider is added. The
Android build is not part of CI yet; it needs the Android SDK and a JDK 17+.
