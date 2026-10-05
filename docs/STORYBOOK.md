# UI workshop

Storybook 10.6.1 uses the game's Preact components, fonts, public assets and
Lightning CSS configuration. It runs separately from the game, without a Rust
simulation or ad network. Dependencies are development-only; stories are outside
`src` and do not enter the game's production bundle.

From `web/`, after the repository's normal setup:

```sh
bun run storybook              # http://localhost:6006 (fails if occupied)
bun run storybook --port 6010  # another port for another session
bun run build-storybook       # standalone site in web/storybook-static/
bun run typecheck:stories
bun run test:stories           # all stories, headless Chromium, phone viewport
bun run test:stories:watch     # repeat on edits
# One group:
bun run test:stories stories/shop.stories.tsx
```

Install Chromium with `npx playwright install chromium` if needed. The Vitest
addon also runs stories from Storybook's test panel. CI builds the workshop and
runs its browser tests as well as the existing game regressions.

## On an iPad on the same Wi-Fi

Start the workshop on the Mac with:

```sh
cd web
bun run storybook --host 0.0.0.0
```

Open `http://<Mac-Wi-Fi-IP>:6006` in iPad Safari. Find the address in
System Settings → Wi-Fi → Details → TCP/IP, or with `ipconfig getifaddr en0`
on a Mac whose Wi-Fi uses `en0`. Keep the server running. Allow Node through the
macOS firewall if prompted; guest Wi-Fi networks may isolate devices. Use the
**Open in isolation mode** toolbar button to give a component the full iPad
screen. Choose normal motion for interaction tests, and tap the audio probe
with sound enabled to unlock audio. Edits on the Mac update through Vite HMR.

## Using the workshop

- **Controls** edits button labels and disabled states. Other stories offer
  explicit states or on-canvas buttons for captures, counters and hints.
- **Actions** records join/menu/country callbacks and mocked report submissions.
  The **Interactions** panel shows each click, keyboard action and assertion.
  Stories with a `play` function run it when opened. Choose a plain state story
  to explore manually; use **Remount** to reset fixtures and replay entry effects.
- **Viewport** offers 390×844, 320×568 and 1280×800. The CLI suite uses 390×844.
- **Motion** slows or pauses CSS transitions, CSS animations and Web Animations
  (including smoke). It does not stop JavaScript timers or canvas rendering:
  timed banners still expire, and revive still counts down. Run automated
  completion assertions with normal motion. Browser reduced-motion emulation
  exercises the actual application's reduced-motion behavior.
- **Locale** sets `lang` and `dir` (`ar` is RTL). The existing UI remains English:
  changing locale is not a translation implementation. The long-label and
  multilingual-name fixtures expose layout constraints today. Connect the future
  i18n provider to `WorkshopEnvironment` in `web/stories/workshop.tsx`, then add
  translated variants and assertions using the same stories.
- **Sound** defaults to muted. The guide's button plays a short test tone when
  enabled, testing browser audio unlock after a user gesture. This is a workshop
  probe, not a game sound. Connect the future sound service to the same context;
  add effect spies and audible stories when assets exist.
- **Accessibility** is available for inspection. Existing violations are reported
  as `todo`, not suppressed or claimed as passing an accessibility gate.

## Coverage

| Group | Components and states |
| --- | --- |
| Design | Shared primary/secondary buttons, disabled/long labels, both star shapes, spinning stars, coin/skull icons, palette |
| Lobby | Logo, start/name form, opponent/self death, play again, menu |
| Shop | Real rotating look preview, browsing, purchase/equip, insufficient funds, wallet/large balances |
| Levels | Progress HUD, pause/resume/exit, conquered/partial/self-crash result, 3D fill completion, all tutorial steps, revive/watch/decline/timeout, placeholder ads |
| HUD | Leaderboard/top/solo/outside top five, pickup bumps, kill/combo/capture replay and expiration, player names/crown, minimap |
| Controls | Real pointer-capture joystick with direction readout |
| Globe | Real GlobeScreen and GlobeView, idle, picking, locked countries, navigation and dive/play |
| Debug | Report button/preview/cancel/send with mocked transport, URL help toggle/Escape |
| Workshop | Guide/audio probe and replayable smoke curtain |

This covers the current UI and its canvas previews. Full game rendering (terrain,
trails, player meshes and other simulation effects) remains in the game's
Playwright regression suite.

## Writing stories

Keep fixtures and stories in `web/stories/`; import the real component rather than
copying markup. Story files can reach feature internals as a test harness; runtime
layer rules still apply to `src`. Use typed CSF stories and `storybook/test`
assertions. Wait for observable state or animation completion instead of sleeping.
Keep real timers for countdown tests. Test irreversible effects through mocks.

The preview resets UI signals and restores only the local-storage keys stories
can write. Game transitions log spy actions instead of starting the worker.
Bug-report transport and world-to-screen projection are mocked; globe, country
fill, shop previews, CSS animations and placeholder ad UI are real. Module mocks
are registered in `.storybook/preview.tsx`. No Sentry report is sent by a story.

The Preact renderer override flushes mount effects and returns an unmount cleanup.
This is necessary in Storybook 10.6.1: its default Preact renderer does not return
cleanup for portable tests, leaving old signal subscribers and canvas effects
alive. Recheck this workaround when upgrading Storybook. Docs render stories in
separate iframes because components share global UI state.
