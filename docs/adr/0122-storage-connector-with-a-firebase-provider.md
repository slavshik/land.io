# 122. Storage connector with a Firebase provider

Date: 2026-10-07

## Status

Accepted

Amended by [131. Grades are server-written: XP levels, leagues and sign-in](0131-grades-are-server-written-leagues-and-sign-in.md)

## Context

The name, wallet, skins and level progress lived in `localStorage`, through
four copies of the same `load()`/`save()` pair. We want the data in the cloud
(Firebase first), and platform builds (social networks) need their own saves.
Every feature reads its value synchronously at import, and boot depends on
those reads (the look colour, the globe's level, the bot-name deal).

## Decision

- `core/platform/storage/` is the only code that knows where data lives.
  A `StorageProvider` has `load()`, `save(key, raw)`, and an optional
  `subscribe` for changes made elsewhere. Values are the raw JSON strings the
  features already parse, so their `parseX` migrations stay as they are.
- Features read through `storageGet` at import, as before; until a provider
  loads, that is `localStorage`. `start()` awaits `initStorage` right after
  mounting the UI. Values that differ reach the features through
  `onStorageChange`, which updates their signals. `localStorage` stays as a
  cache of the provider's values, so the next visit starts close to them.
  A provider slower than 3 s (or failing) does not hold the game; its values
  arrive later as changes.
- **Firebase provider.** Anonymous auth and Firestore `users/{uid}`, with one
  string field per key plus `updatedAt`. The cache is persistent and shared
  across tabs. The SDK is a lazy chunk (~176 KB gzip) fetched only when
  Firebase is chosen.
- **Identity.** The anonymous uid is kept in IndexedDB, so it holds for every
  tab of one browser profile. Another browser or device, or clearing site
  data, gives a new player. Linking an account is left for later.
- **Migration.** A uid with no document uploads this browser's `localStorage`
  once. After that, the cloud copy wins.
- **Conflicts.** Last write wins per key. Other tabs get the change live
  through `onSnapshot`.
- **Choice.**
  - `?storage=local|firebase` overrides it.
  - Under WebDriver it is `local`, so e2e specs keep seeding `localStorage`.
  - Otherwise it is Firebase when the build has a project.
- **Build variables.** These come from the environment or `web/.env.local`
  (gitignored; see `web/.env.example`) and are baked in as `__FIREBASE__`:
  - `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID` and
    `FIREBASE_APP_ID`;
  - `FIREBASE_EMULATOR=1` points the SDK at the emulator (auth :9099,
    Firestore :8080, project `demo-paper-io`). Run it with
    `npx firebase-tools emulators:start --project demo-paper-io` (needs Java).
- `firestore.rules`: a player reads and writes only their own document, only
  these string fields, within size caps, and cannot delete it.
- The core layer lint rule now matches relative paths only, so package
  subpaths such as `firebase/app` are not taken for `app/`.
- `build.minify` is set to `"oxc"` (Vite's default) explicitly. With a lazy
  chunk in the bundle, `vite-plugin-top-level-await` rewrites the entry, and
  it minifies only when that field is set: without it the main bundle grew
  by 35 KB gzip.

## Consequences

- A new platform adds one provider file and a case in `providerByName`.
- With Firebase, `start()` waits for sign-in and the first read (at most
  3 s). Later visits are served from Firestore's cache.
- The deploy and CI builds need the `FIREBASE_*` variables to ship Firebase.
  Without them, a build behaves as before.
- The Firebase console must have Anonymous sign-in enabled and the rules
  deployed (`npx firebase-tools deploy --only firestore:rules`).
- Native shells: anonymous auth needs no authorised domain. The uid lives
  in the WebView's IndexedDB.
- Concurrent wallet writes from two tabs can lose one bank. This is
  acceptable for now; a transaction or `increment` would fix it.
