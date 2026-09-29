# Bot AI plan: smarter, then more aggressive

A task brief for a coding agent. Read [AGENTS.md](../AGENTS.md) first and
follow its worktree, check and commit rules.

## Background

Bots cannot see other players. `BotAI::steer_outside` in
`crates/engine/src/bot.rs` knows only its own position, trail start, zone and
the field edge. They cannot tell when they are in danger, and they cannot see
a chance to attack.

Read these before changing anything:

- [ADR 35](adr/0035-bots-close-loops-by-turning-at-a-constant-rate-not-by-following-a-waypoints.md):
  bots close loops by turning at a constant rate.
- [ADR 36](adr/0036-hunting-is-off-because-it-was-the-single-biggest-thing-killing-bots.md):
  hunting was turned off because it more than doubled deaths. Its conclusion
  was to hunt only near home, not to use a shorter leash.
- [ADR 37](adr/0037-a-clipped-bot-runs-for-the-nearest-point-of-its-own-zone-the-grace-period-is-what-limits-it-open.md):
  `DYING_DURATION` is 0.3 s, so escaping after a clip rarely works. Avoiding
  the clip is what matters.
- [ADR 38](adr/0038-each-bot-gets-a-boldness-trait-because-one-set-of-constants-makes-one-bot.md)
  and [ADR 51](adr/0051-vary-bot-departures-and-enclosure-curves.md):
  per-bot traits and varied loops.
- ADRs 47–48: bodies push each other, and a shove counts as movement for trail
  collisions.

Key code:

| Location | What |
| --- | --- |
| `crates/engine/src/bot.rs` | `BotAI`, `steer_outside`, `steer_inside`, `avoid_walls` |
| `crates/engine/src/engine/bots.rs` `tick_bots` | Builds bot inputs, writes `Steering.target_angle` |
| `engine/movement.rs` `resolve_body_collisions`, `engine/trail_hits.rs` `check_trail_collisions`, `engine/life.rs` `credit_kill` | Pushing, trail kills, kill credit |
| `crates/engine/src/probes/bot_quality.rs` | Diagnostic probe used as the benchmark |
| `crates/engine/src/bot/tests.rs` | Bot unit tests |

The rule is that bots get smarter first and more aggressive second. They need
to see what's around them and stay safe before they attack.

## Phase 0: groundwork

1. **Shared snapshot per tick.** Build it once in `tick_bots` with each alive
   player's position, heading, whether they're outside their zone, a trail
   bounding box, and their distance to home. There's already a stale comment
   in `tick_bots` about this. Store it in a buffer that's allocated once and
   reused, so the tick doesn't allocate.
2. **Group the inputs.** Replace the 11 arguments of `steer_outside` with one
   context struct. Its own comment already asks for this. Remove the
   `#[allow(clippy::too_many_arguments)]`.
3. **Clean up `tick_bots`.** It clones `zone.points` for every bot on every tick
   and calls `.unwrap()` several times inside the game loop. Both break the
   rules in AGENTS.md. Borrow instead of cloning, and handle the `Option`s
   explicitly.

Behavior must not change in this phase. Probe numbers should match the
baseline within noise.

## Phase 1: smarter (stay alive)

1. **Race check before heading home.** Compare two times: how long the bot
   needs to reach its zone, and how long the nearest enemy needs to reach any
   point of the bot's trail. If the gap drops below a safety margin, stop
   curling and head straight home, using the same steering as the dying
   escape but triggered early.
2. **Shorter loops when enemies are near.** Scale `enclose_at` and the turn rate
   by nearby threat. Bots draw big loops in empty areas and quick bites in
   crowded ones.
3. **Don't head into enemy bodies with a long trail.** An enemy can shove the bot
   across its own trail.
4. **Don't steer a curl back into the bot's own trail.** Test the next arc
   segment against it.

## Phase 2: aggressive, within ADR 36's limits

This phase reverses ADR 36, so it needs a new ADR that amends it. Use
filename-prefix links as AGENTS.md describes.

1. **Defend home first.** Any enemy trail inside or next to the bot's zone is
   the best target: it's close, and the bot can return to its zone quickly.
   Implement this before general hunting.
2. **Kill only when the numbers favor it.** Target a point P on an enemy trail
   only if all of these hold:
   - the bot reaches P before the enemy can get home:
     `d(me, P) < d(enemy, enemy_home)`;
   - the bot's own race margin from Phase 1 stays safe;
   - P is within some radius of the bot's own zone ("hunt only near home").

   Once the enemy gets home, or the race check fails, drop the chase.
3. **Raid neighbors.** When safe, aim departures at a nearby enemy zone edge
   instead of a random direction. Capture already cuts enemy zones, so this
   takes territory without extra rules.
4. **Shove kills (advanced, last).** Since a shove counts as movement, pushing
   an enemy with a long trail back across that trail kills it. Only bold bots
   should do this, and only when their own trail is short.

The render buffer already has a `hunting` flag. `BotAI::is_hunting` always
returns `false` today; make it report active chases.

## Phase 3: personality and fairness

1. **Separate `aggression` trait**, drawn from the seed on its own channel
   alongside `boldness`. You'd get farmers, raiders and defenders, instead of
   every bot being tuned up the same way.
2. **Reaction delay and aim error** for anything that targets the human (about
   150–250 ms of stale perception). Also cap how many bots can chase the human
   at once. Without these, aggressive bots feel like cheating rather than
   smart.
3. Optionally, **scale difficulty** by adjusting the aggression spread and the
   safety margin.

## Measurement and acceptance

Run the probe before any change to record a baseline, and after each phase:

```sh
PATH="$HOME/.cargo/bin:$PATH" cargo test --release -p paper-io-engine \
    -- --ignored --nocapture bot_quality_probe
```

Extend the probe with:

- kills per bot per minute;
- clips avoided by the race check;
- time spent chasing.

Each phase must hold the ADR 36 baselines, or explain any regression in its
ADR:

- median zone ≥ ~350;
- deaths ≤ ~2 per bot per minute;
- captures per death not falling.

For Phase 3 fairness checks, the main-player autoplay from commit `c2c046f`
can stand in for the human.

## Rules for the implementing agent

- Keep all bot logic in Rust (`bot.rs`, wired in `engine/bots.rs`). TypeScript
  must not make AI decisions.
- Don't allocate in the tick hot path, and don't use `unwrap()` in the game
  loop.
- Keep bot decisions deterministic from the seed. Draw random values with
  `BotAI::sample` on new channels, not from the tick count.
- Don't change `DYING_DURATION` or other rules that affect the human player
  without a separate balance decision.
- Per phase, run `cargo test -p paper-io-engine` and `make lint-rust`, then
  `make wasm` and the Chromium regressions if the render buffer changes.
- Commit one phase at a time, and update `docs/STATUS.md` when you finish.
