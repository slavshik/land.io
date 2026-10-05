# 113. Test UI in Storybook

Date: 2026-10-05

## Status

Accepted

## Context

The UI's clicks, countdowns and animations are difficult to inspect independently
of the game. Upcoming translations and sounds will need the same isolated
surfaces. Most Preact overlays depend on module-level signals; several use real
canvas previews or project world positions into the DOM.

## Decision

- Add the latest stable Storybook verified on npm, 10.6.1, with its Preact/Vite,
  docs, accessibility and Vitest addons. Pin matching Storybook versions and use
  Vitest 5.0.3 with Playwright Chromium for browser interaction tests.
- Keep stories and fixtures outside production `src`, in `web/stories`. Reuse the
  game's Vite configuration, fonts and public assets; explicitly compile workshop
  JSX for Preact. Type-check the workshop separately. CI builds Storybook and
  runs stories at a phone viewport, alongside the existing unit/game tests.
- Exercise the real UI stores, reset them between stories, restore touched
  storage keys, and spy on game transitions. Mock reporting transport and camera
  projection, without starting the worker or any real ad provider. Render real
  globe, shop and country-fill previews. Use the existing placeholder ad for
  ad interactions. Do not copy component markup into fixture-only replicas.
- Override Storybook's Preact canvas mounting to flush effects and return an
  unmount cleanup. Version 10.6.1's renderer does neither; portable tests otherwise
  retain subscribers (old shop instances fight over the equipped skin). Keep
  docs stories in separate iframes. Clean up debug dialogs on unmount, including
  pending report capture/status callbacks and the temporary focus input.
- Provide viewport, CSS/Web Animations playback, locale/direction and sound
  globals. Locale and sound expose a story-only provider boundary for future
  services; they do not claim to translate current English or supply game audio.
  A gesture-triggered audio probe verifies browser unlocking. Keep animation
  timers real and assert outcomes, including expiration and fill completion.
- Accessibility results are advisory (`todo`) for the existing UI; interaction
  failures remain blocking. No hosted visual testing service is required.

## Consequences

The workshop covers existing UI elements and their important states and can run
locally or as a static build. It adds development dependencies and a browser CI
step, without adding Storybook to the shipped game. Fixture authors must reset
shared state and clean up listeners, timers and previews. The renderer workaround
must be revisited on Storybook upgrades. Motion controls do not control JavaScript
clocks or canvas animation; translations and game sound still need implementation.

See [the workshop guide](../STORYBOOK.md) for commands and coverage. The integration
follows [Storybook's Vitest documentation](https://storybook.js.org/docs/writing-tests/integrations/vitest-addon)
and [module mocking API](https://storybook.js.org/docs/writing-stories/mocking-data-and-modules/mocking-modules).
