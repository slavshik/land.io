# Android

A WebView shell around the web build ([ADR 114](../docs/adr/0114-ship-android-as-a-webview-shell.md)).
The game itself is `web/`; this project only packs its bundle into the APK and
hosts it full screen.

Requirements: the Android SDK (platform 37), JDK 17+, plus the web toolchain
from [AGENTS.md](../AGENTS.md). Point Gradle at the SDK with `ANDROID_HOME` or
`android/local.properties` (`sdk.dir=...`); Android Studio writes the latter.

```sh
make android-web                      # WASM + ad-free web bundle -> web/dist-android
cd android && ./gradlew assembleDebug # app/build/outputs/apk/debug/app-debug.apk
./gradlew installDebug                # onto a connected device or emulator
```

`make android` runs the first two steps. Rebuild the web bundle after any web
or Rust change; Gradle copies it into the APK assets on every build.

Debug builds allow `chrome://inspect` remote debugging of the WebView.
`./gradlew assembleRelease` produces a minified, unsigned APK to sign for
distribution.
