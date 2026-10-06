# 13. Zone cuts with endpoint handling + grid transfer

Date: 2026-03-11

## Status

Accepted

## Context

Zone cuts mishandled trail endpoints, and zone-change detection compared vertex counts only.

## Decision

Handle cut details — inside-endpoint handling, stable trail-order pairing — and detect zone changes by geometric comparison, not vertex count alone. On a cut, the victim's grid ownership is rebuilt and the transferred overlap is explicitly stamped to the capturer.

## Consequences

Dirty flags then force zone mesh rebuilds on the web side.
