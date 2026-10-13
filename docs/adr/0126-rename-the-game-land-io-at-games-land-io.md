# 126. Rename the game Land.io at /games/land.io

Date: 2026-10-13

## Status

Accepted

## Context

The player renamed the game from Paper.io to Land.io and asked for the
matching address, `slavshik.me/games/land.io`. The game was served at
`slavshik.me/games/theiogame` by an assets-only Cloudflare Worker.

## Decision

- **Shown name.** Land.io is used in:
  - the page title and the start-screen logo (`LAND.IO`);
  - the Android `app_name` and the iOS `CFBundleDisplayName`;
  - the README and the agent guide.
- **Unchanged identifiers.** These keep their old names:
  - the repository, crate and package names;
  - the Android application id and the iOS bundle id, since changing
    them would make a different app in the stores;
  - the storage keys, so players keep their saves.
- **Address.** `build:deploy` stages the game under `games/land.io/`, and
  the Worker claims `slavshik.me/games/land.io*`.
- **Old address.** The Worker still claims the old route.
  `scripts/emit-redirects.mjs` writes a `_redirects` file that sends
  `/games/theiogame` and everything under it to the same path under
  `/games/land.io/`, with a 301.
- **Worker name.** The Worker keeps the name `theiogame`. Renaming it
  would deploy a second Worker, and the first would keep holding the
  old route with a stale build.

## Consequences

- Old links and bookmarks keep working through the redirect. Storage is
  per origin, not per path, so saves carry over.
- Checked with `wrangler dev`:
  - the bare `/games/land.io` 307s to the trailing slash;
  - every old path 301s to its new one.
