# iOS

A WKWebView shell around the web build ([ADR 118](../docs/adr/0118-ship-ios-as-a-wkwebview-shell.md)).
The game itself is `web/`; this project only packs its bundle into the app and
hosts it full screen at `app://game/`.

Requirements: Xcode 27 with an iOS platform (`xcodebuild -downloadPlatform iOS`),
[XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`),
plus the web toolchain from [AGENTS.md](../AGENTS.md).

```sh
make ios-web       # WASM + ad-free web bundle -> web/dist-ios
make ios-project   # ios/project.yml -> ios/PaperIO.xcodeproj (not committed)
make ios           # both, then a simulator build into ios/build
open ios/PaperIO.xcodeproj
```

Rebuild the web bundle after any web or Rust change; the build copies it into
the app on every build. Edit `project.yml`, not the generated project.

| Task | Command |
| --- | --- |
| Run on a simulator | `xcrun simctl install booted ios/build/Build/Products/Debug-iphonesimulator/PaperIO.app && xcrun simctl launch booted me.slavshik.paperio` |
| Sign for a device | `echo 'DEVELOPMENT_TEAM = <team id>' > ios/Local.xcconfig`, then run from Xcode |
| Debug the page | Safari → Develop → the simulator or device → `index.html` (Debug builds only) |
