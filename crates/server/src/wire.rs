//! The binary frame the server sends every tick, and its decoder.
//!
//! A frame carries what changed since the frame before it, so it only makes
//! sense applied in order to the state the previous frames built. A WebSocket
//! is reliable and ordered, which is what makes that safe: nothing here is
//! ever resent. A client that joins gets a keyframe, the same encoding taken
//! against an empty state. The web client decodes it in
//! `web/src/core/net/wire.ts`; both follow this layout (little-endian):
//!
//! ```text
//! u8  kind              1 delta, 2 keyframe
//! u32 tick
//! u8  players
//!   u8  id
//!   u16 field mask       bit i set: field i follows, as f32
//!   f32 fields...        the engine's PLAYER_STRIDE floats, in its order
//!   u8  buffer mask      bit 0 trail, 1 groove, 2 zone, 3 capture, 4 kills
//!   per set bit: u16 keep, u16 count, then count values (f32; u8 for kills)
//!                the buffer is its first `keep` values, then these
//! u16 collectibles removed, then that many u32 ids
//! u16 collectibles added, then that many rows of COLLECTIBLE_STRIDE f32
//! u8  pickups this tick, then that many rows of COLLECT_EVENT_STRIDE f32
//! u32 grid cells (the grid's whole length)
//! u16 grid runs
//!   u32 start, u16 count, count u8 owners
//! ```

use paper_io_engine::GameEngine;

pub const DELTA: u8 = 1;
pub const KEYFRAME: u8 = 2;

/// Floats per player, as the engine's render buffer has them.
pub const FIELDS: usize = 13;
/// Index of the player id among the fields.
pub const FIELD_ID: usize = 4;
/// Index of the alive flag among the fields.
pub const FIELD_ALIVE: usize = 3;
/// Index of the share of the field held, 0..1.
pub const FIELD_ZONE_SHARE: usize = 7;
/// Floats per collectible; the first is its id.
pub const COLLECTIBLE_STRIDE: usize = 5;
/// Floats per pickup event.
pub const COLLECT_EVENT_STRIDE: usize = 6;

const TRAIL: u8 = 1;
const GROOVE: u8 = 2;
const ZONE: u8 = 4;
const CAPTURE: u8 = 8;
const KILLS: u8 = 16;

/// Changed grid cells closer than this are sent as one run: a run header
/// costs six bytes, so it is cheaper to resend a few unchanged cells.
const RUN_GAP: usize = 6;

/// One player as the renderer needs it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlayerFrame {
    pub id: u8,
    pub fields: [f32; FIELDS],
    pub trail: Vec<f32>,
    pub groove: Vec<f32>,
    pub zone: Vec<f32>,
    pub capture: Vec<f32>,
    pub kills: Vec<u8>,
}

/// Everything a client draws, as of one tick.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
    pub tick: u32,
    pub players: Vec<PlayerFrame>,
    /// Collectibles on the field, `COLLECTIBLE_STRIDE` floats each, in the
    /// order they arrived. Their time to live is as of the frame that added
    /// them; clients count it down themselves.
    pub collectibles: Vec<[f32; COLLECTIBLE_STRIDE]>,
    /// Pickups on this tick only.
    pub collects: Vec<f32>,
    pub grid: Vec<u8>,
}

impl State {
    /// Read the engine after a tick. Consumes its grid and collectible
    /// change flags, which only the room reads. Reuses this state's buffers.
    pub fn read(&mut self, engine: &mut GameEngine, tick: u32) {
        self.tick = tick;
        let count = engine.player_count() as usize;
        let rows = &engine.render_buf.players;
        self.players.resize_with(count, PlayerFrame::default);
        for (idx, p) in self.players.iter_mut().enumerate() {
            if let Some(row) = rows.get(idx * FIELDS..(idx + 1) * FIELDS) {
                p.fields.copy_from_slice(row);
            }
            p.id = p.fields[FIELD_ID] as u8;
            copy(&mut p.trail, engine.render_buf.trail_data(idx));
            copy(&mut p.groove, engine.render_buf.groove_data(idx));
            copy(&mut p.zone, engine.render_buf.zone_data(idx));
            copy(&mut p.capture, engine.render_buf.capture_data(idx));
            p.kills.clear();
            p.kills.extend_from_slice(engine.render_buf.kill_data(idx));
        }

        if std::mem::take(&mut engine.collectibles_dirty) {
            self.collectibles.clear();
            let rows = engine.render_buf.collectibles.as_chunks::<COLLECTIBLE_STRIDE>().0;
            self.collectibles.extend_from_slice(rows);
        }
        copy(&mut self.collects, &engine.render_buf.collect_events);

        if std::mem::take(&mut engine.grid_dirty) || self.grid.is_empty() {
            self.grid.clear();
            self.grid.extend_from_slice(engine.grid_cells());
        }
    }
}

fn copy<T: Copy>(dst: &mut Vec<T>, src: &[T]) {
    dst.clear();
    dst.extend_from_slice(src);
}

/// Encode `now` as a change from `prev` (a keyframe when `prev` is empty and
/// `kind` is `KEYFRAME`). `out` is cleared first.
pub fn encode(prev: &State, now: &State, kind: u8, out: &mut Vec<u8>) {
    out.clear();
    out.push(kind);
    out.extend_from_slice(&now.tick.to_le_bytes());
    out.push(now.players.len().min(255) as u8);

    for p in now.players.iter().take(255) {
        let before = prev.players.iter().find(|q| q.id == p.id);
        out.push(p.id);
        let mut mask = 0u16;
        for i in 0..FIELDS {
            if before.is_none_or(|b| b.fields[i].to_bits() != p.fields[i].to_bits()) {
                mask |= 1 << i;
            }
        }
        out.extend_from_slice(&mask.to_le_bytes());
        for i in 0..FIELDS {
            if mask & (1 << i) != 0 {
                out.extend_from_slice(&p.fields[i].to_le_bytes());
            }
        }

        let empty = PlayerFrame::default();
        let b = before.unwrap_or(&empty);
        let mask_at = out.len();
        out.push(0);
        let mut bufs = 0u8;
        if delta_f32(&b.trail, &p.trail, out) {
            bufs |= TRAIL;
        }
        if delta_f32(&b.groove, &p.groove, out) {
            bufs |= GROOVE;
        }
        if delta_f32(&b.zone, &p.zone, out) {
            bufs |= ZONE;
        }
        if delta_f32(&b.capture, &p.capture, out) {
            bufs |= CAPTURE;
        }
        if delta_u8(&b.kills, &p.kills, out) {
            bufs |= KILLS;
        }
        out[mask_at] = bufs;
    }

    // Collectibles never change in place, so a change is ids gone and new.
    let id = |r: &[f32; COLLECTIBLE_STRIDE]| r[0] as u32;
    let removed: Vec<u32> = prev
        .collectibles
        .iter()
        .map(id)
        .filter(|old| !now.collectibles.iter().any(|r| id(r) == *old))
        .take(u16::MAX as usize)
        .collect();
    out.extend_from_slice(&(removed.len() as u16).to_le_bytes());
    for r in &removed {
        out.extend_from_slice(&r.to_le_bytes());
    }
    let added: Vec<&[f32; COLLECTIBLE_STRIDE]> = now
        .collectibles
        .iter()
        .filter(|r| !prev.collectibles.iter().any(|q| id(q) == id(r)))
        .take(u16::MAX as usize)
        .collect();
    out.extend_from_slice(&(added.len() as u16).to_le_bytes());
    for r in added {
        for v in r {
            out.extend_from_slice(&v.to_le_bytes());
        }
    }

    let events = (now.collects.len() / COLLECT_EVENT_STRIDE).min(255);
    out.push(events as u8);
    for v in &now.collects[..events * COLLECT_EVENT_STRIDE] {
        out.extend_from_slice(&v.to_le_bytes());
    }

    out.extend_from_slice(&(now.grid.len() as u32).to_le_bytes());
    let runs = grid_runs(&prev.grid, &now.grid);
    out.extend_from_slice(&(runs.len() as u16).to_le_bytes());
    for (start, end) in runs {
        out.extend_from_slice(&(start as u32).to_le_bytes());
        out.extend_from_slice(&((end - start) as u16).to_le_bytes());
        out.extend_from_slice(&now.grid[start..end]);
    }
}

/// The values that differ, as `[start, end)` runs, at most `u16::MAX` long.
/// A missing old value counts as 0 (nobody's cell).
fn grid_runs(prev: &[u8], now: &[u8]) -> Vec<(usize, usize)> {
    let mut runs: Vec<(usize, usize)> = Vec::new();
    for (i, &v) in now.iter().enumerate() {
        if prev.get(i).copied().unwrap_or(0) == v {
            continue;
        }
        if let Some(last) = runs.last_mut() {
            if i - last.1 <= RUN_GAP && i + 1 - last.0 <= u16::MAX as usize {
                last.1 = i + 1;
                continue;
            }
        }
        if runs.len() == u16::MAX as usize {
            break;
        }
        runs.push((i, i + 1));
    }
    runs
}

fn common_prefix<T: PartialEq>(a: &[T], b: &[T]) -> usize {
    a.iter().zip(b).take_while(|(x, y)| x == y).count()
}

/// Append `now` as kept-prefix + tail against `prev`; false (nothing written)
/// when they are the same.
fn delta_f32(prev: &[f32], now: &[f32], out: &mut Vec<u8>) -> bool {
    if prev.len() == now.len() && prev.iter().zip(now).all(|(a, b)| a.to_bits() == b.to_bits()) {
        return false;
    }
    let now = &now[..now.len().min(u16::MAX as usize)];
    let keep = prev.iter().zip(now).take_while(|(a, b)| a.to_bits() == b.to_bits()).count();
    out.extend_from_slice(&(keep as u16).to_le_bytes());
    out.extend_from_slice(&((now.len() - keep) as u16).to_le_bytes());
    for v in &now[keep..] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    true
}

fn delta_u8(prev: &[u8], now: &[u8], out: &mut Vec<u8>) -> bool {
    if prev == now {
        return false;
    }
    let now = &now[..now.len().min(u16::MAX as usize)];
    let keep = common_prefix(prev, now);
    out.extend_from_slice(&(keep as u16).to_le_bytes());
    out.extend_from_slice(&((now.len() - keep) as u16).to_le_bytes());
    out.extend_from_slice(&now[keep..]);
    true
}

/// A frame that does not parse: cut short or out of range.
#[derive(Debug, PartialEq)]
pub struct Malformed;

struct Reader<'a> {
    buf: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], Malformed> {
        let end = self.at.checked_add(n).ok_or(Malformed)?;
        let s = self.buf.get(self.at..end).ok_or(Malformed)?;
        self.at = end;
        Ok(s)
    }
    fn u8(&mut self) -> Result<u8, Malformed> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, Malformed> {
        let b = self.take(2)?;
        Ok(u16::from_le_bytes([b[0], b[1]]))
    }
    fn u32(&mut self) -> Result<u32, Malformed> {
        let b = self.take(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn f32(&mut self) -> Result<f32, Malformed> {
        Ok(f32::from_bits(self.u32()?))
    }
    fn delta_f32(&mut self, buf: &mut Vec<f32>) -> Result<(), Malformed> {
        let keep = self.u16()? as usize;
        let count = self.u16()? as usize;
        if keep > buf.len() {
            return Err(Malformed);
        }
        buf.truncate(keep);
        for _ in 0..count {
            buf.push(self.f32()?);
        }
        Ok(())
    }
    fn delta_u8(&mut self, buf: &mut Vec<u8>) -> Result<(), Malformed> {
        let keep = self.u16()? as usize;
        let count = self.u16()? as usize;
        if keep > buf.len() {
            return Err(Malformed);
        }
        buf.truncate(keep);
        buf.extend_from_slice(self.take(count)?);
        Ok(())
    }
}

/// Apply one frame to `state`. On error `state` may be half updated and the
/// connection should be dropped.
pub fn decode(state: &mut State, frame: &[u8]) -> Result<(), Malformed> {
    let mut r = Reader { buf: frame, at: 0 };
    let kind = r.u8()?;
    if kind == KEYFRAME {
        *state = State::default();
    } else if kind != DELTA {
        return Err(Malformed);
    }
    state.tick = r.u32()?;
    let count = r.u8()? as usize;
    let mut players = Vec::with_capacity(count);
    for _ in 0..count {
        let id = r.u8()?;
        let mut p = state
            .players
            .iter()
            .position(|q| q.id == id)
            .map(|i| state.players.swap_remove(i))
            .unwrap_or_else(|| PlayerFrame { id, ..PlayerFrame::default() });
        let mask = r.u16()?;
        for i in 0..FIELDS {
            if mask & (1 << i) != 0 {
                p.fields[i] = r.f32()?;
            }
        }
        let bufs = r.u8()?;
        if bufs & TRAIL != 0 {
            r.delta_f32(&mut p.trail)?;
        }
        if bufs & GROOVE != 0 {
            r.delta_f32(&mut p.groove)?;
        }
        if bufs & ZONE != 0 {
            r.delta_f32(&mut p.zone)?;
        }
        if bufs & CAPTURE != 0 {
            r.delta_f32(&mut p.capture)?;
        }
        if bufs & KILLS != 0 {
            r.delta_u8(&mut p.kills)?;
        }
        players.push(p);
    }
    state.players = players;

    let removed = r.u16()? as usize;
    for _ in 0..removed {
        let id = r.u32()?;
        state.collectibles.retain(|c| c[0] as u32 != id);
    }
    let added = r.u16()? as usize;
    for _ in 0..added {
        let mut row = [0.0; COLLECTIBLE_STRIDE];
        for v in &mut row {
            *v = r.f32()?;
        }
        state.collectibles.push(row);
    }

    let events = r.u8()? as usize;
    state.collects.clear();
    for _ in 0..events * COLLECT_EVENT_STRIDE {
        state.collects.push(r.f32()?);
    }

    let cells = r.u32()? as usize;
    state.grid.resize(cells, 0);
    let runs = r.u16()? as usize;
    for _ in 0..runs {
        let start = r.u32()? as usize;
        let n = r.u16()? as usize;
        let dst = state.grid.get_mut(start..start + n).ok_or(Malformed)?;
        dst.copy_from_slice(r.take(n)?);
    }
    if r.at != frame.len() {
        return Err(Malformed);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use paper_io_engine::{DEFAULT_CELL_SIZE, DEFAULT_GRID_SIZE};

    /// A state as keyframe bytes: equal bit for bit, NaN separators included
    /// (grooves hold them, and NaN != NaN under `PartialEq`).
    /// Collectibles are a set, and each keeps the time to live of the frame
    /// that added it (the server rewrites them all on any change): neither
    /// their order nor a later ttl is part of the state.
    fn key(s: &State) -> Vec<u8> {
        let mut s = s.clone();
        s.collectibles.sort_by(|a, b| a[0].total_cmp(&b[0]));
        for c in &mut s.collectibles {
            c[4] = 0.0;
        }
        let mut out = Vec::new();
        encode(&State::default(), &s, KEYFRAME, &mut out);
        out
    }

    /// A client that applies every frame in order holds exactly the server's
    /// state, and one that joins late catches up from a single keyframe.
    #[test]
    fn deltas_and_a_late_keyframe_rebuild_the_server_state() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.set_field_circle(64);
        engine.enable_autoplay();
        for _ in 0..7 {
            engine.add_bot();
        }
        let mut prev = State::default();
        let mut now = State::default();
        let mut early = State::default();
        let mut out = Vec::new();
        let mut biggest_delta = 0;
        for tick in 0..1200 {
            engine.tick(1.0 / 20.0);
            now.read(&mut engine, tick);
            let kind = if tick == 0 { KEYFRAME } else { DELTA };
            encode(&prev, &now, kind, &mut out);
            if tick > 0 {
                biggest_delta = biggest_delta.max(out.len());
            }
            decode(&mut early, &out).unwrap();
            assert_eq!(key(&early), key(&now), "tick {tick}");
            std::mem::swap(&mut prev, &mut now);
            now.clone_from(&prev);
        }
        let mut late = State::default();
        encode(&State::default(), &prev, KEYFRAME, &mut out);
        decode(&mut late, &out).unwrap();
        assert_eq!(key(&late), key(&prev));
        assert!(biggest_delta < 16 * 1024, "a delta frame is {biggest_delta} bytes");
    }

    /// `cargo test -p paper-io-server bandwidth -- --ignored --nocapture`:
    /// bytes per second a client receives in a full arena.
    #[test]
    #[ignore]
    fn bandwidth() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.set_field_circle(64);
        engine.enable_autoplay();
        for _ in 0..9 {
            engine.add_bot();
        }
        let (mut prev, mut now, mut out) = (State::default(), State::default(), Vec::new());
        let (mut total, mut max) = (0usize, 0usize);
        let ticks = 20 * 120;
        for tick in 0..ticks {
            engine.tick(1.0 / 20.0);
            now.read(&mut engine, tick);
            encode(&prev, &now, DELTA, &mut out);
            if tick > 0 {
                total += out.len();
                max = max.max(out.len());
            }
            std::mem::swap(&mut prev, &mut now);
            now.clone_from(&prev);
        }
        encode(&State::default(), &prev, KEYFRAME, &mut out);
        eprintln!("avg {} B/s, max frame {max} B, keyframe {} B", total * 20 / ticks as usize, out.len());
    }

    /// Frames for the web decoder's test (`web/unit/wire.test.ts`), and the
    /// state they decode to. Regenerate after a format change:
    /// `cargo test -p paper-io-server write_web_fixture -- --ignored`.
    #[test]
    #[ignore]
    fn write_web_fixture() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.set_field_circle(32);
        engine.enable_autoplay();
        for _ in 0..3 {
            engine.add_bot();
        }
        let (mut prev, mut now, mut out) = (State::default(), State::default(), Vec::new());
        let mut file = Vec::new();
        for tick in 0..120 {
            engine.tick(1.0 / 20.0);
            now.read(&mut engine, tick);
            encode(&prev, &now, if tick == 0 { KEYFRAME } else { DELTA }, &mut out);
            file.extend_from_slice(&(out.len() as u32).to_le_bytes());
            file.extend_from_slice(&out);
            std::mem::swap(&mut prev, &mut now);
            now.clone_from(&prev);
        }
        let players: Vec<serde_json::Value> = prev
            .players
            .iter()
            .map(|p| {
                serde_json::json!({
                    "id": p.id,
                    "fields": p.fields.to_vec(),
                    "trail": p.trail,
                    "zone": p.zone,
                    "kills": p.kills,
                    "grooveLen": p.groove.len(),
                })
            })
            .collect();
        let mut ids: Vec<u32> = prev.collectibles.iter().map(|c| c[0] as u32).collect();
        ids.sort();
        let expected = serde_json::json!({
            "tick": prev.tick,
            "players": players,
            "gridLen": prev.grid.len(),
            "gridSum": prev.grid.iter().map(|&c| c as u64).sum::<u64>(),
            "collectibles": ids,
        });
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../web/unit/fixtures");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("wire-frames.bin"), &file).unwrap();
        std::fs::write(dir.join("wire-expected.json"), serde_json::to_string(&expected).unwrap()).unwrap();
    }

    #[test]
    fn a_cut_short_frame_is_refused() {
        let mut engine = GameEngine::new(DEFAULT_GRID_SIZE, DEFAULT_CELL_SIZE);
        engine.tick(0.05);
        let mut now = State::default();
        now.read(&mut engine, 1);
        let mut out = Vec::new();
        encode(&State::default(), &now, KEYFRAME, &mut out);
        for cut in [1, 5, out.len() / 2, out.len() - 1] {
            assert_eq!(decode(&mut State::default(), &out[..cut]), Err(Malformed));
        }
        assert_eq!(decode(&mut State::default(), &[9]), Err(Malformed));
    }

    #[test]
    fn nearby_grid_changes_share_a_run() {
        let prev = vec![0u8; 100];
        let mut now = prev.clone();
        now[10] = 1;
        now[13] = 1;
        now[50] = 2;
        assert_eq!(grid_runs(&prev, &now), vec![(10, 14), (50, 51)]);
    }
}
