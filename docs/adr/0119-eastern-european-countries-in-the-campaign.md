# 119. Eastern European countries in the campaign

Date: 2026-10-07

## Status

Accepted

Amends [91. Rounded country-shaped fields](0091-rounded-country-shaped-fields.md)

## Context

The player asked for Lithuania, Latvia, Belarus, Slovakia and Moldova on the
globe; all are in the baked Natural Earth data but were not levels. Progress
is saved by level id, so inserting levels renumbers saved countries.

## Decision

- The campaign has 19 countries. The new ones go where ADR 91's shape score
  puts them among the old, whose order is kept: Lithuania after Poland,
  Belarus after Switzerland, Slovakia after Germany, Latvia and Moldova
  last. Slovakia (2.1:1) is the longest field so far.
- The difficulty ramps stretch over 19 levels, so each country's grid, bots
  and target change; every field SVG is rebaked for its new grid (none had
  hand edits).
- Saved progress is version 3. Versions 1 and 2 map each level id to its
  country's new place through the old list (`V2_COUNTRY_IDS`); the
  furthest open level stays the same country, and a conquered old last level
  opens the next one.

## Consequences

- Countries inserted below a player's furthest level start open but empty.
- Adding countries again needs the same id mapping, or progress keyed by
  country instead of level id.
