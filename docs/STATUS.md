# Project Status

## 2026-12-24 — Repository renamed

- [x] GitHub repository `paper-io` is now `land.io`; demo link at the top of the README (links checked).

## 2026-10-20 — Online rooms without bots

- [x] Bot fill off in online rooms, behind `RoomConfig::bots` ([ADR 132](adr/0132-online-rooms-without-bots-for-now.md)); server tests, clippy, multiplayer spec.

## 2026-10-20 — Multiplayer M4–M5: grades, sign-in, ranks

- [x] Server-written XP, levels, MMR leagues and seasons in Firestore, rules, Google/Apple linking, RANKS panel ([ADR 131](adr/0131-grades-are-server-written-leagues-and-sign-in.md)); server tests, unit, lint, build, Chromium suite, Storybook. Firestore REST and sign-in not run live (no Java for the emulator, no console setup).

## 2026-10-20 — Multiplayer M3: hosting

- [x] Fly.io image, config and deploy workflow, `GAME_SERVER_URL` in the web deploy, load test and tick metric, seat reservation ([ADR 130](adr/0130-host-the-game-server-on-fly-io.md)); server tests, lint-rust, release build smoke test, loadtest 100 players/10 rooms. Docker image not built locally (no daemon); not deployed (needs FLY_API_TOKEN).

## 2026-10-20 — Multiplayer M2: online client

- [x] `?online` plays a server room through the worker, with an online HUD and a Play online button ([ADR 129](adr/0129-online-play-is-a-second-frame-source-in-the-worker.md)); unit, lint, build, Chromium suite (101) + multiplayer spec, Storybook.

## 2026-10-20 — Multiplayer M1: game server

- [x] `crates/server`: rooms, delta wire format, lobby, auth, grades; Nakama scaffold removed ([ADR 128](adr/0128-a-rust-game-server-replaces-the-nakama-scaffold.md)); server unit and socket tests, lint-rust, bandwidth probe 7.8 KB/s.

## 2026-10-20 — Multiplayer M0: engine seats

- [x] Several human seats, smallest-free ids, zone re-offer after a removal, fixed-step replay test ([ADR 127](adr/0127-seat-several-humans-in-one-engine.md)); Rust tests, lint-rust.

## 2026-10-16 — Firebase in deploy builds

- [x] Deploy build gets the `FIREBASE_*` secrets ([ADR 122](adr/0122-storage-connector-with-a-firebase-provider.md)); workflow YAML parse.

## 2026-10-13 — Land.io

- [x] Game renamed Land.io and served at /games/land.io, old path 301s there ([ADR 126](adr/0126-rename-the-game-land-io-at-games-land-io.md)); lint, build, build:deploy, wrangler dev redirect check, Chromium suite, Storybook.

## 2026-10-11 — Haul collecting step

- [x] A level run's skulls and coins fly from the result card into a wallet panel ([ADR 125](adr/0125-collect-a-runs-haul-into-a-wallet-panel.md)); lint, unit, build, Chromium suite, Storybook, screenshots at desktop and phone sizes.

## 2026-10-09 — Cell coins, coin share per level, one-word names

- [x] Coins on cell centres, `coinShare` per level and `?coinShare`, lower-case one-word bot names ([ADR 124](adr/0124-coins-on-cell-centres-a-coin-share-per-level-and-one-word-names.md)); Rust tests, lint, unit, build, Chromium suite, Storybook.

## 2026-10-09 — Bots no longer circle by the wall

- [x] A wall turn inside home becomes the bot's exit heading ([ADR 123](adr/0123-a-wall-turn-becomes-the-bots-way-out.md)); Rust tests (level fields now check circling), lint-rust.

## 2026-10-07 — Player data behind a storage connector

- [x] Name, wallet, skins and progress go through `core/platform/storage/`, with a Firebase provider ([ADR 122](adr/0122-storage-connector-with-a-firebase-provider.md)); unit tests, lint, build, Chromium suite. Firebase not yet run live (no config/emulator).

## 2026-10-07 — Flat skull token

- [x] 3D skull is a flat token like the coin ([ADR 121](adr/0121-flat-skull-token.md)); lint, build, collectibles/shader-warmup regressions, in-game screenshot.

## 2026-10-07 — Stricter skull

- [x] Skull redrawn: squarish dome, straight jaw, smaller angular eyes (HUD icon and 3D collectible); lint, build, collectibles/wallet/skin-slider/shader-warmup regressions, icon and in-game screenshots.

## 2026-10-07 — One dot grid behind the start screen

- [x] Start screen's wash drops its own dot grid, which beat against the sky's; lint, build, lobby regressions, phone screenshot.

## 2026-10-07 — Start screen without the globe

- [x] Start screen shows the globe's sky only; the globe is prebuilt, drawn from Play ([ADR 120](adr/0120-start-screen-without-the-globe.md)); lint, build, 100 Chromium regressions, Storybook checks (54), lobby frame times while stepping looks.

## 2026-10-07 — More countries

- [x] Lithuania, Latvia, Belarus, Slovakia and Moldova join the campaign, saved progress migrated ([ADR 119](adr/0119-eastern-european-countries-in-the-campaign.md)); Rust level-field tests, web unit tests, lint, build, Storybook checks, 37 globe/level/field Chromium regressions, globe screenshots.

## 2026-10-06 — iOS port

- [x] `ios/` WKWebView app serving an ad-free web bundle at `app://game/` ([ADR 118](adr/0118-ship-ios-as-a-wkwebview-shell.md)); Debug simulator and unsigned Release device builds; on an iPhone 17e simulator (iOS 27): lobby, autoplay play, background/resume, `localStorage` across relaunches.

## 2026-10-06 — Bold globe borders

- [x] Globe borders as 1.6 px dark fat lines ([ADR 115](adr/0115-bold-country-borders-on-the-globe.md)); lint, build, Storybook checks (55), 32 globe/lobby/level/screenshot Chromium regressions, phone screenshot.

## 2026-10-06 — Cloud curtain

- [x] Transition curtain is white/soft-blue clouds fading in from off-screen ([ADR 114](adr/0114-clouds-instead-of-smoke-for-the-curtain.md)); lint, build, frame captures, 24 curtain-related Chromium regressions.
- [x] Clouds: 27 puffs incl. small ones, grey/blue undersides, 1.05 s close (ADR 114); lint, Storybook checks, 24 curtain-related Chromium regressions.
- [x] Storybook curtain story renamed to clouds; AGENTS.md: Storybook checks on web/src changes; Storybook type check, build, 55 story tests.

## 2026-10-05 — Android port

- [x] `android/` WebView app serving an ad-free web bundle from APK assets ([ADR 116](adr/0116-ship-android-as-a-webview-shell.md)); WASM/Android web builds, Gradle debug/release builds and lint passed; lobby, globe and level 1 played on an emulator.

## 2026-10-05 — UI workshop

- [x] Storybook 10.6.1 with 55 UI stories, browser interactions, motion/locale/audio controls and CI ([ADR 113](adr/0113-test-ui-in-storybook.md)); lint/type check, WASM/web/Storybook builds, 55 story tests, 38 unit tests, 6 UI regressions, phone/desktop and LAN checks passed.

## 2026-10-05 — Earth field, grass meadow

- [x] Earth checker on the field, grass on the plain, one shader for both ([ADR 112](adr/0112-an-earth-field-in-a-grass-meadow.md)); zone-depth classifier ignores earth; 5 baselines updated; 95 Chromium regressions.

## 2026-10-05 — Grass ground

- [x] Per-level ground themes; every level grass for now: lawn checker, meadow plain, earth walls ([ADR 111](adr/0111-ground-themes-per-level-grass-first.md)); zone-depth classifier ignores the floor; 5 baselines updated; 95 Chromium regressions.

## 2026-10-04 — Field sunk into a plain

- [x] Opaque floor in a pit cut into a wide plain; no star sphere in levels ([ADR 110](adr/0110-sink-the-field-into-a-plain.md)); phone/desktop screenshots, 95 Chromium regressions (groove baseline updated).

## 2026-10-04 — Look picker

- [x] Start-screen colour slider with buy/wear; 3D previews drawn by an offscreen render worker with a page fallback ([ADR 109](adr/0109-draw-heavy-previews-off-the-page.md)); 38 unit tests, 95 Chromium regressions.

## 2026-10-03 — Player colour

- [x] Colour catalogue and profile; the human wears its equipped colour and no bot shares it ([ADR 108](adr/0108-the-human-wears-its-chosen-colour.md)); 36 unit tests, 91 Chromium regressions.

## 2026-10-03 — Wallet

- [x] Coins and skulls banked once per level life, shown on the start screen ([ADR 107](adr/0107-keep-a-wallet-of-coins-and-skulls.md)); 30 unit tests, 90 Chromium regressions.

## 2026-10-03 — Skin shop plan

- [ ] Planned player and trail skins bought with coins and skulls, picked on a start-screen slider ([SHOP-PLAN](SHOP-PLAN.md)); docs only.

## 2026-10-03 — One canvas, no smoke flash

- [x] Globe and game canvases never on screen together; every switch behind full dark; fixed the smoke's open flash ([ADR 106](adr/0106-one-canvas-on-screen-switch-scenes-behind-smoke.md)); per-frame logs both ways (with and without an ad), 27 unit tests, 88 Chromium regressions.

## 2026-10-03 — Globe transition frame drops

- [x] Globe scene kept between visits, canvas box read once per frame, no hidden game draws under the dive ([ADR 105](adr/0105-keep-the-globe-scene-between-visits.md)); 6x-throttled level→globe 52→60 fps with no long tasks; passed lint, build, 88 Chromium regressions.

## 2026-10-03 — Smoke over the globe dive

- [x] Globe dive closes into smoke, the level loads behind it and opens with the intro ([ADR 104](adr/0104-smoke-over-the-globe-to-level-seam.md)); passed lint, build, 20 globe/levels/lobby/ads Chromium specs and a timed phone capture.

## 2026-10-03 — Ad smoke curtain

- [x] Smoke curtain before and after every ad; empty AdSense breaks give up in 1.5 s and back off 60 s ([ADR 103](adr/0103-smoke-curtain-and-quick-give-up-on-empty-ads.md)); passed web lint, build, 27 unit tests, ads/revive/shader-warmup Chromium specs and phone frame captures.

## 2026-10-03 — Lightning CSS and CSS refactor

- [x] CSS via Lightning CSS; every module nested with `@media (--phone)`, tokens and shared weightless pieces ([ADR 102](adr/0102-lightning-css-and-shared-weightless-styles.md)); computed styles diffed on 9 screens at phone/desktop (identical but the phone crown padding), `make check` passed (88 Chromium).

## 2026-10-03 — Raised globe continents

- [x] Raised land above the ocean with shaded coast walls and faint 13% country lines ([ADR 101](adr/0101-raised-globe-continents-with-faint-borders.md)).

## 2026-10-03 — Campaign branch review

- [x] Reviewed the diff against `main`; fixed interrupted globe starts, Escape pause handling and overlapping ad requests ([ADR 100](adr/0100-cancel-interrupted-campaign-transitions.md)); passed Rust/web lint, 353 Rust tests (8 ignored), 25 web unit tests, WASM/web builds and 88 Chromium regressions.

## 2026-10-03 — Minimap trails and dot

- [x] Minimap draws every trail out as a dashed line in its owner's colour, the camera view as a cyan-rimmed window, and the human as a small flickering yellow dot; passed `make check` and desktop/phone screenshots.

## 2026-10-03 — Country fields mirrored

- [x] Country fields showed mirrored in the game; every outline reaches the worker with x negated, and a trace of SVG → worker → engine → scene/minimap/overlays/fill screen found no other doubled scale or flip ([ADR 99](adr/0099-mirror-field-outlines-for-the-game.md)); passed `make check` and a globe/game comparison of Poland.

## 2026-10-03 — Globe start screen and dive into the field

- [x] Start screen over the turning globe (no background game), zoom in on Play, dive framed as the level's top-down opening view, then descent to the player ([ADR 98](adr/0098-start-on-the-globe-and-dive-into-the-field.md)); passed `make check` (84 Chromium) and phone/desktop frame captures.

## 2026-10-03 — Ad-paid revive

- [x] Levels phase 3: downed state, revive, 2 s shield, 5 s offer with rewarded ad; a later run's downed human is never held ([ADR 97](adr/0097-ad-paid-revive-downs-the-human-in-level-mode.md)); passed `make check` (353 Rust, 85 Chromium) and phone screenshots of the offer.

## 2026-10-03 — Pause reasons and ad layer

- [x] Levels phase 2: pause by reason, `AdService` with AdSense (default), placeholder, instant and none providers, capped interstitials on Next and Play again, `public/ads.txt` ([ADR 96](adr/0096-pause-by-reason-and-an-ad-layer-with-adsense.md)); passed `make check` and a local check that the AdSense script loads and an unfilled break goes on.

## 2026-10-03 — Editable country SVG fields

- [x] Replaced baked point JSON with editable country SVGs, safe missing-only baking and SVG-backed runtime/regressions ([ADR 95](adr/0095-author-country-fields-as-svg.md)); passed `make check` (348 Rust, 12 unit, 75 Chromium tests), exact outline comparison and mobile game/minimap/fill checks.

## 2026-10-03 — Platform-independent field bake

- [x] The field bake used `Math.cos`, which differs in the last bit between Linux and macOS and moved a Ukraine point by 0.0056, failing CI's fresh-bake check; it now uses an arithmetic cosine (error under 1e-10), the check is exact again, and `make check` passed.

## 2026-10-03 — Globe stars and dive turn

- [x] Added the star sphere round the globe, let phones zoom out to the whole globe, and made Play turn the chosen country to the front before diving; the globe ignores input while diving, so the dive always starts the level ([ADR 94](adr/0094-stars-round-the-globe-and-turn-before-diving.md)); passed `make check`, globe-flow specs 70/70 and desktop/phone screenshots.

## 2026-10-02 — Steer along closing walls

- [x] Wall contact turns the player along closing walls and round corners, holding that way until the input moves, and never follows a wall that falls away ([ADR 93](adr/0093-steer-along-closing-walls-only.md)); passed `make check` (347 Rust tests, 12 unit tests, 58 Chromium regressions), unchanged render checksums and held-key runs on level 1.

## 2026-10-02 — Robust level specs

- [x] Level specs now steer by distance and run without bots via `?level&bots=0` ([ADR 92](adr/0092-level-specs-steer-by-distance-without-bots.md)); passed `make check` (58 Chromium regressions) and the level specs twice at 40× CPU throttling with software GL.

## 2026-10-02 — Rounded country-shaped fields

- [x] Fields are each level's country, concave and all, rounded so players slide along every wall, with levels ordered simple to complex ([ADR 91](adr/0091-rounded-country-shaped-fields.md)); passed `make check` (338 Rust tests incl. concave, baked-field bot and full-lap slide runs, 12 unit tests, 58 Chromium regressions), unchanged attract-mode checksums and screenshots.

## 2026-10-02 — Pause and exit

- [x] Added a pause button (and Escape) to levels, with Resume and an Exit that banks the run ([ADR 90](adr/0090-pause-a-level-and-exit-to-the-menu.md)); passed `make check` (0 lint errors, 327 Rust tests, 9 unit tests, build, 57 Chromium regressions) and a phone screenshot check.

## 2026-10-02 — 3D fill screen

- [x] The fill screen shows the country as a 3D slab filling west to east, with the player's cube on its edge, a flag and a percentage bubble ([ADR 89](adr/0089-fill-the-country-in-3d.md)); passed `make check` (0 lint errors, 327 Rust tests, 9 unit tests, build, 56 Chromium regressions) and desktop and phone screenshot checks.

## 2026-10-02 — Globe level select

- [x] Play now opens a 3D globe of the world to pick a level's country, with pins, arrows and taps, diving in to start it ([ADR 88](adr/0088-pick-levels-on-a-globe.md)); passed `make check` (0 lint errors, 327 Rust tests, 9 unit tests, build, 56 Chromium regressions) and desktop and phone screenshot checks.

## 2026-10-06 — No old-codebase references

- [x] Removed every reference to the old codebase from AGENTS.md, ADRs, STATUS and engine comments (ADRs 8 and 13 renamed); Rust lint and 353 engine tests.

## 2026-10-02 — Countries fill run by run

- [x] Made each country fill over several runs, banking what a run captured, with a fill screen at the end of every run ([ADR 87](adr/0087-countries-fill-run-by-run.md)); passed `make check` (0 lint errors, 327 Rust tests, 9 unit tests, build, 53 Chromium regressions), unchanged attract-mode checksums and a mobile screenshot check.

## 2026-10-02 — Campaign levels

- [x] Added 14 levels won at a share of the field, built in place with win and retry cards, progress and `bun test` ([ADR 84](adr/0084-play-campaign-levels-built-in-place.md)); level 1 is a 20-cell tutorial with hints, one bot and a 50% target, and bots respawn from a per-level pool ([ADR 85](adr/0085-a-tutorial-first-level-and-a-bot-respawn-pool.md)); a win bursts over the land before its card ([ADR 86](adr/0086-celebrate-a-win-on-the-field-before-its-card.md)); passed `make check` (0 lint errors, 326 Rust tests, 8 unit tests, build, 52 Chromium regressions), unchanged attract-mode checksums and mobile screenshots.

## 2026-10-02 — Slow-runner specs

- [x] Made the autoplay, lobby and shader-warmup specs wait for events instead of fixed windows ([ADR 83](adr/0083-browser-specs-wait-for-events-not-fixed-windows.md)); passed them at 40× CPU throttling with software GL, and `make check` (0 lint errors, 320 Rust tests, build, 48 Chromium regressions).

## 2026-10-02 — Levels plan

- [x] Wrote the phased plan for country levels, the globe, revive and ads ([LEVELS-PLAN](LEVELS-PLAN.md)); checked its links and the facts it cites against the code.

## 2026-10-02 — Capture popup text only

- [x] Dropped the star flash under the capture popup, keeping only the "+X.X%" text ([ADR 82](adr/0082-show-the-capture-popup-as-text-only.md)); passed web lint (0 errors), build, the capture-popup and shader-warmup specs and a mobile screenshot check.

## 2026-10-01 — Capture popup back

- [x] Restored the "+X.X%" capture popup and star flash removed in ADR 65, now in the zones slice ([ADR 81](adr/0081-bring-back-the-capture-share-popup.md)); passed `make check` (0 lint errors, 320 Rust tests, build, 48 Chromium regressions incl. the returned capture-popup spec) and a mobile screenshot check.

## 2026-10-01 — Bigger coins, rounded skull

- [x] Halved kill coins to 15% of cells, made coins bigger and thicker with a matching pickup radius, and remade the skull as a rounded cushion ([ADR 80](adr/0080-fewer-bigger-coins-and-a-rounded-skull.md)); passed `make check` (0 lint errors, 320 Rust tests, build, 48 Chromium regressions) and a mobile screenshot check.

## 2026-09-29 — Engine tick 2.4× cheaper, capture lag gone

- [x] Profiled the tick and cut it without changing its output: scanline grid stamping, banded point-in-polygon, cached grooves, hunting trail boxes, edge box pre-filters, one lookup per step ([ADR 79](adr/0079-make-the-tick-cheaper-without-changing-its-output.md)); native mean 63 → 26 µs, big-zone capture 3 ms → 0.04 ms, browser WASM mean 0.41 → 0.21 ms; checksums identical on three runs; passed `make check` (0 lint errors, 320 Rust tests, build, 47 Chromium regressions).

## 2026-09-29 — Cut trails eaten from the cut

- [x] Made a cut trail vanish from the cut towards both its base and its player over the grace period, reaching the player as it dies ([ADR 78](adr/0078-eat-a-cut-trail-away-from-the-cut.md)); passed `make check` (0 lint errors, 318 Rust tests, build, 47 Chromium regressions incl. new trail-erase unit specs) and a staged screenshot check.

## 2026-09-29 — 3D pickups fly to the HUD

- [x] Flew the human's pickups to their counter as the 3D model, turning face on to land, with the counter icon popping on arrival ([ADR 77](adr/0077-fly-pickups-to-the-hud-as-the-3d-model.md)); passed `make check` (0 lint errors, 314 Rust tests, build, 43 Chromium regressions) and a mobile screenshot check.

## 2026-09-29 — Agentic workflow improvements & clean web lint

- [x] Fixed 5 pre-existing web lint errors, added make check/lint/test-rust targets, added agent entry points (GEMINI.md, .cursorrules, .windsurfrules, .clinerules) and .agents/ project skills; passed make check (314 Rust tests, native/WASM Clippy, web lint with 0 errors, web build, 43 Chromium regressions).

## 2026-09-29 — Capture hitch: shader recompiles

- [x] Profiled the lag after a zone cut to a shader recompiled on every capture and death, pooled effect materials and warmed programs on the first frame ([ADR 76](adr/0076-compile-shaders-before-play-and-pool-effect-materials.md)); capture frames 4–7 ms → 0.7–2.9 ms; passed 43 Chromium regressions (new shader-warmup spec, verified to fail on the old code) and the web build.

## 2026-09-29 — Sparser coins, pickups fly to the counter

- [x] Cut kill coins to a random, scattered ~30% of the victim's cells and flew the human's pickups into their HUD counter ([ADR 75](adr/0075-spill-a-third-of-the-coins-and-fly-pickups-to-the-hud.md)); passed 314 Rust tests, native/WASM Clippy, an unchanged 20-bot tick median, WASM/web builds, 42 Chromium regressions, and mobile screenshot checks.

## 2026-09-29 — Thick spinning collectibles, enclosure pickups, counters

- [x] Gave skulls and coins thickness, a drop-and-spin arrival, capture pickups of everything enclosed, and HUD/game over counters ([ADR 74](adr/0074-give-collectibles-depth-and-take-them-by-enclosure.md)); passed 312 Rust tests, native/WASM Clippy, an unchanged 20-bot tick median, WASM/web builds, 41 Chromium regressions, and mobile screenshot checks.

## 2026-09-29 — Flat skulls and coins

- [x] Made collectibles static, redrew the skull as the original SVG icon, and added coins dropped on a killed player's grid cells ([ADR 73](adr/0073-show-collectibles-as-flat-icons-and-drop-coins-on-kills.md)); passed 310 Rust tests, native/WASM Clippy, an unchanged 20-bot tick median, WASM/web builds, 41 Chromium regressions, and mobile screenshot checks.

## 2026-09-28 — Feature-sliced code layout

- [x] Reorganized web code into `app/features/core/shared` with lint-enforced layers, and split `engine.rs` into per-system modules with `territory/` and `probes/` folders ([ADR 72](adr/0072-organize-code-by-feature-on-a-layered-core.md)); passed 308 Rust tests, native/WASM Clippy, unchanged render-buffer checksums, WASM/web/debug builds, and 41 Chromium regressions.

## 2026-09-28 — Collectible skulls

- [x] Added engine collectibles and turned the death skull into a 3D, physical, collectible item with a score HUD chip ([ADR 71](adr/0071-drop-collectible-3d-skulls-on-death.md)); passed 308 Rust tests, native/WASM Clippy, WASM/web builds, 41 Chromium regressions, and mobile screenshot checks.

## 2026-09-28 — Spawn overlap fix

- [x] Stopped bots spawning on top of each other on the round field ([ADR 70](adr/0070-spawn-at-the-most-open-cell-inside-the-field.md)); passed 296 Rust tests, native/WASM Clippy, WASM/web builds, and 39 Chromium regressions.

## 2026-09-28 — Tiled floor and cut sparks

- [x] Replaced the uncommitted asphalt floor with translucent blue tiles ([ADR 68](adr/0068-render-the-field-as-translucent-blue-tiles.md)) and added sparks while cutting foreign zones ([ADR 69](adr/0069-throw-sparks-while-cutting-through-a-zone.md)); passed the web build, 39 Chromium regressions with five regenerated floor baselines, and screenshot checks.

## 2026-09-28 — Remove sphere wireframe

- [x] Removed the outer sphere's wireframe while retaining its star texture ([ADR 67](adr/0067-remove-the-outer-sphere-wireframe.md)); passed the web build, five Chromium rendering regressions, and a mobile visual check.

## 2026-09-28 — SVG field walls

- [x] Loaded level field outlines from SVG assets, defaulting to a circle, and shared the accepted outline across collision, fences, and minimap ([ADR 66](adr/0066-load-field-walls-from-level-svg-assets.md)); passed 293 Rust tests, native/WASM Clippy, WASM/web builds, 39 Chromium regressions, and mobile/desktop visual checks.

## 2026-09-28 — HUD corners, no capture popup

- [x] Kept the leaderboard top-right and minimap bottom-right on phones and removed the capture popup ([ADR 65](adr/0065-restyle-the-hud-as-pop-print.md)); passed the web build and 34 Chromium regressions.

## 2026-09-28 — Pop Print HUD

- [x] Replaced the Candy look with the Pop Print design across the HUD ([ADR 65](adr/0065-restyle-the-hud-as-pop-print.md)); passed the web build, 35 Chromium regressions, and desktop/mobile screenshot checks against the mock.

## 2026-09-28 — Candy HUD

- [x] Restyled the HUD from the Candy design: start screen, name tags with crown, leaderboard, Canvas 2D minimap, capture popup, kill banner with combo, game over card ([ADR 64](adr/0064-restyle-the-hud-as-the-candy-design.md)); passed 292 Rust tests, native/WASM Clippy, WASM/web builds, 35 Chromium regressions, and desktop/mobile screenshot checks against the mock.

## 2026-09-28 — Bug button bottom-left

- [x] Moved the bug-report button to the bottom-left and the leaderboard into the top-right corner ([ADR 62](adr/0062-deal-names-from-a-pool-and-show-name-bubbles.md)).

## 2026-09-28 — Names, bubbles, capture burst, sphere

- [x] Added the name pool, name bubbles, lobby blur, zone-aware kill tails and the capture burst ([ADR 62](adr/0062-deal-names-from-a-pool-and-show-name-bubbles.md)), and the see-through field inside a starry sphere ([ADR 63](adr/0063-put-the-game-inside-a-sphere-seen-through-the-field.md)); passed the web build, 34 Chromium regressions with a regenerated blank-field baseline, and mobile screenshot checks.

## 2026-09-28 — Lobby and bot names

- [x] Added the start-screen lobby over a running bot game and named bots ([ADR 61](adr/0061-start-in-a-lobby-over-a-running-bot-game.md)); passed 291 Rust tests, native/WASM Clippy, WASM/web builds, 33 Chromium regressions, and a mobile screenshot check.

## 2026-09-28 — Share leaderboard

- [x] Added the top-right share leaderboard and a gain-only capture popup ([ADR 60](adr/0060-show-a-share-leaderboard-and-a-gain-only-capture-popup.md)); passed the web build, 32 Chromium regressions, and a mobile screenshot check.

## 2026-09-28 — 100×2 default grid

- [x] Changed the default grid to 100 cells of 2 units ([ADR 59](adr/0059-default-to-a-100-cell-grid-of-2-unit-cells.md)); passed 289 Rust tests, native/WASM Clippy, WASM/web builds, 31 Chromium regressions, and the bot quality and perf probes.

## 2026-09-28 — Two-waypoint bot loops

- [x] Replaced the bot loop curl with two waypoints ([ADR 58](adr/0058-drive-bot-loops-through-two-waypoints.md)); passed 289 Rust tests, native/WASM Clippy, WASM/production/debug web builds, 31 Chromium regressions, the 510-second bot quality probe, and a debug-overlay screenshot check.

## 2026-09-28 — Bot waypoint debug cubes

- [x] Added the debug-only `?waypoints` overlay ([ADR 57](adr/0057-show-bot-waypoints-as-debug-cubes.md)); passed 288 Rust tests, native/WASM Clippy, WASM/production/debug web builds, 31 Chromium regressions, and a debug-build screenshot check.

## 2026-09-28 — Bots avoid their own trails

- [x] Routed bots home around their own trails ([ADR 56](adr/0056-route-bots-home-around-their-own-trail.md)); passed 287 Rust tests, native/WASM Clippy, WASM/web builds, 31 Chromium regressions, and the 510-second bot quality probe.

## 2026-09-27 — Hunting outside home

- [x] Removed hunting's territory restriction ([ADR 55](adr/0055-allow-bot-hunts-outside-home.md)); passed 284 Rust tests, native/WASM Clippy, WASM/web builds, six Chromium regressions, and the 510-second bot quality probe.

## 2026-09-27 — 2D hunting raycasts

- [x] Switched hunting to exact x/y ray–trail crossings ([ADR 54](adr/0054-use-2d-ray-trail-crossings-for-hunting.md)); passed 283 Rust tests, native/WASM Clippy, WASM/web builds, five Chromium regressions, and the 510-second bot quality probe.

## 2026-09-27 — Debug stripping and URL help

- [x] Stripped web debug code from production builds and added a `?` URL-parameter overlay ([ADR 53](adr/0053-strip-web-debug-code-with-a-compile-time-flag.md)); passed the web build and 31 Chromium regressions.

## 2026-09-27 — Commit format

- [x] Required brief Conventional Commits with gitmoji in `AGENTS.md`, preserving the 50-character subject limit.

## 2026-09-27 — Autoplay debug rays

- [x] R now includes player 1's rays in autoplay; verified mobile on/off visibility and manual-player exclusion, the web build, and four autoplay regressions.

## 2026-09-27 — Bot hunting

- [x] Restored short-range hunting inside the bot's own territory, with thick-trail detection, bounded pursuit, cancellation/cooldown, and older snapshot compatibility ([ADR 52](adr/0052-restore-territory-bound-bot-hunting.md)).
- [x] Passed 282 Rust tests, native/WASM Clippy, WASM/web builds, and 30 Chromium regressions. The 510-second quality probe recorded 200 hunts; a separate 20-bot timing probe averaged 89 µs per tick.

## 2026-09-27 — Debug ray scale

- [x] Sized debug rays at 5 cube widths forward and 6 sideways using the rendered cube size; verified mobile ray geometry, the web build, and five Chromium regressions.

## 2026-09-26 — Kill tail

- [x] The engine credits kills (trail crossings and destroyed zones) and ships each life's kill list; every player drags a snake-like tail of small cubes in its victims' colours, newest first, cleared on death.
- [x] The tail rides above territory tops so a zone never hides it; a mobile-viewport regression pins its visibility.
- [x] Passed 273 Rust tests, native/WASM Clippy, the web build, and 30 Chromium regressions.

## 2026-09-26 — Main-player autoplay

- [x] Added `?autoplay`: bot steering and engine-owned respawns for player 1, with camera/capture UI preserved and manual movement controls disabled.
- [x] Passed 267 Rust tests, native/WASM Clippy, WASM/web builds, and six mobile-viewport Chromium regressions covering autoplay, manual controls, captures, and respawn.

## 2026-09-26 — Bot expansion variety

- [x] Randomized departures, reach, handedness, evolving curvature, bounded return/wall anticipation, and respawn timing; reset stale navigation on respawn ([ADR 51](adr/0051-vary-bot-departures-and-enclosure-curves.md)).
- [x] Validated 264 Rust tests, native/WASM Clippy, the optimized WASM build, and a before/after 510-second bot simulation; 32 isolated seeds all completed captures.

## 2026-09-22 — Parallel worktrees

- [x] Standardized task worktrees on ignored `.worktrees/` paths with explicit agent assignments.
- [x] Added setup/build/test targets, isolated browser test servers, and documented
  per-worktree dependencies, outputs, and ports ([ADR 50](adr/0050-isolate-worktree-builds-and-test-servers.md)).

## 2026-09-22 — Agent-agnostic repository guidance

- [x] Established `AGENTS.md` as the shared project guide; Claude Code and Copilot
  entry points now refer to it instead of maintaining separate instructions.
- [x] Documented setup, current architecture, and validation commands from the
  tracked source and CI configuration; agent-specific local tooling is optional.
- [x] Ignored local Claude Flow state without removing existing local tools.
- [x] Added limits on commit scope, message length, and commit reporting.
- [x] Agents now commit completed, validated tasks locally by default.
- [x] Claude Code imports `AGENTS.md`; Gemini CLI and Aider are configured to load it.
- Decision: [ADR 49](adr/0049-use-agents-md-as-the-shared-agent-guide.md).

## Historical Milestones

Foundational development (project scaffold, grid system, polygon capture, Three.js migration, and core ECS) is complete. See the [ADR index](adr/README.md) for architectural history.
