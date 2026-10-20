# 131. Grades are server-written: XP levels, leagues and sign-in

Date: 2026-10-20

## Status

Accepted

Amends [122. Storage connector with a Firebase provider](0122-storage-connector-with-a-firebase-provider.md)

## Context

Players need grades: an account level that grows, and a seasonal league for
online play. Whoever writes them can forge them. The wallet and progress are
client-written strings (ADR 122), which is fine for single-player data but
not for a rank other players see. Grades also need a way to survive a
browser's site data, which an anonymous account cannot.

## Decision

- **What a life earns.** One life in an online room is graded when it ends
  (`crates/server/src/meta.rs`):
  - XP is `10 + 2·(peak share %) + 5·kills + (seconds / 10, at most 60)`.
  - The account level needs `100·(n−1)^1.5` total XP.
  - The rating (MMR) starts at 1000. Performance is `peak share % + 2·kills`
    against an expectation of `4·2^((mmr−1000)/400)`. The rating moves by
    `32·tanh(ln(ratio)/2)`, so a life moves it at most 32.
- **Leagues and seasons.**
  - Leagues by rating floor: bronze, silver 900, gold 1100, platinum 1300,
    diamond 1500, legend 1700.
  - A season is four weeks from 2026-01-05. On the first game of a new
    season the rating moves halfway back to 1000.
- **Online only.** XP, levels and leagues come from online play, which the
  server sees. Offline progress stays the campaign. This is a change from
  the plan, which had offline runs earning XP; a client cannot be trusted
  with that.
- **Storage.** The server writes over Firestore's REST API as a service
  account (`FIREBASE_SERVICE_ACCOUNT`, or `FIRESTORE_EMULATOR_HOST`):
  - `grades/{uid}`: `xp`, `mmr`, `season`, `name`;
  - `seasons/{n}/players/{uid}`: the public standings.
  - The rules let a player read their own grades and anyone read the
    standings. Nobody else writes either.
  - Guests and servers without a key keep grades in memory.
- **The web client.**
  - It mirrors the level, league and season formulas only to display them.
    Unit tests pin them to the same numbers as the Rust tests.
  - The online HUD shows level, progress and league, and `+XP` after a life.
  - The start screen's RANKS panel shows the season's top 10 and the
    player's own grade.
- **Sign-in.** The Firebase provider gains `account` (link and sign out),
  `grades` and `standings`.
  - Linking Google or Apple keeps the anonymous player's uid and data.
  - If that sign-in already has a player, the page switches to that player
    and reloads. This browser's anonymous data is left behind.

## Consequences

- Sign-in needs the Firebase console to enable Google and Apple; Apple also
  needs its Services ID and key. Popups may not open inside the Android and
  iOS WebView shells, which need a native sign-in bridge later.
- The rules must be deployed again:
  `npx firebase-tools deploy --only firestore:rules`.
- Level-up coins, skins unlocked by level, and end-of-season rewards are
  not built. The wallet is client-written, so a server-granted reward needs
  a claim flow.
- The standings query orders one collection by `mmr`; Firestore's automatic
  single-field index covers it.
