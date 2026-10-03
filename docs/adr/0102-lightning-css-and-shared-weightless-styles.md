# 102. Lightning CSS, and shared weightless styles

Date: 2026-10-03

## Status

Accepted

## Context

About 2,250 lines of CSS Modules repeated the same pieces: overlays, cards,
title shadows, keyframes, raw colours, ad-hoc `z-index` numbers and 15
grouped phone blocks. Shared modules that features override (buttons,
stars) relied on bundle order, which Vite doesn't guarantee. The esbuild
minifier also dropped `-webkit-backdrop-filter`, which Safari before 18
needs for blur.

## Decision

- Vite runs CSS through Lightning CSS (`css.transformer`, `cssMinify`),
  with targets Chrome 104, Safari 14.1, iOS 14.5 and Firefox 104. These are
  the oldest browsers the overlays already require (individual
  `rotate`/`translate`). `build.cssTarget` repeats the targets because the
  minifier reads them from there. Lightning CSS adds vendor prefixes and
  lowers nesting and custom media for those targets.
- Write phone overrides nested in their rule, as `@media (--phone)`, from
  `shared/ui/media.css`.
- Use the `pop.css` tokens: colour channels (`--ink-rgb`, …), `--rule`,
  `--drop`, and the `--z-*` stacking scale. Don't write raw `z-index`
  numbers for screen layers.
- Shared pieces live in `shared/ui/pop.module.css` (card, backdrop, wash,
  print, column, heldTitle, note, slam, tag, halftone) and are used with
  `composes: … from`. Shared base rules are wrapped in `:where()`, so a
  feature's own class always wins, whatever the bundle order. The same
  applies to buttons and stars.
- Considered Sass/Less. Mixins add little over `composes` and tokens here,
  and would cost a second syntax and compiler.

## Consequences

- Computed styles are identical on every screen at phone and desktop size,
  with one exception. On phones, the leader's own name tag now keeps the
  room for its crown star, as on desktop.
- Blur gets its `-webkit-` prefix in Safari before 18.
- Total lines stay about the same: the shared module takes what the features
  lost. The duplication is gone, and each rule's phone sizes sit next to it.
