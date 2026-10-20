//! Grades: account XP and level, the hidden rating (MMR) and the league it
//! shows as, and seasons. The server is the only writer of online grades;
//! the web client mirrors the level and league maths for display
//! (`web/src/features/account/grades.ts`, pinned to the same numbers).

use crate::protocol::Grades;

/// Where everyone starts, and where a season reset pulls back towards.
pub const START_MMR: i32 = 1000;
/// Most a single life can move the rating.
const K: f32 = 32.0;
/// A season is four weeks, counted from this Monday (2026-01-05, UTC).
const SEASON_EPOCH_SECS: u64 = 1_767_571_200;
const SEASON_SECS: u64 = 28 * 24 * 3600;

/// League bands by rating, lowest first: a player is in the last whose floor
/// it reaches.
pub const LEAGUES: [(&str, i32); 6] = [
    ("bronze", i32::MIN),
    ("silver", 900),
    ("gold", 1100),
    ("platinum", 1300),
    ("diamond", 1500),
    ("legend", 1700),
];

/// What one life in an online room came to.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Life {
    /// The largest share of the field held during the life, 0..1.
    pub peak_share: f32,
    pub kills: u32,
    pub seconds: f32,
}

/// Total XP needed to reach `level` (level 1 needs none):
/// `100 · (n − 1)^1.5`, rounded down.
pub fn xp_for_level(level: u32) -> u64 {
    let n = level.saturating_sub(1) as f64;
    (100.0 * n.powf(1.5)) as u64
}

/// The account level `xp` reaches.
pub fn level_for_xp(xp: u64) -> u32 {
    let mut level = 1;
    while xp_for_level(level + 1) <= xp {
        level += 1;
    }
    level
}

pub fn league_for(mmr: i32) -> &'static str {
    LEAGUES.iter().rev().find(|(_, floor)| mmr >= *floor).map_or("bronze", |(name, _)| name)
}

/// XP a life earns: something for playing, more for land, kills and
/// staying alive.
pub fn life_xp(life: Life) -> u32 {
    let share_pct = (life.peak_share.clamp(0.0, 1.0) * 100.0).round() as u32;
    let minutes_ish = (life.seconds.max(0.0) / 10.0) as u32;
    10 + share_pct * 2 + life.kills * 5 + minutes_ish.min(60)
}

/// How well a life went, in the same units the rating expects: percent of
/// the field held at best, plus two per kill.
fn performance(life: Life) -> f32 {
    life.peak_share.clamp(0.0, 1.0) * 100.0 + 2.0 * life.kills as f32
}

/// The performance a rating predicts: 4 points at the start rating, double
/// for every 400 above, half for every 400 below.
fn expected(mmr: i32) -> f32 {
    4.0 * 2f32.powf((mmr - START_MMR) as f32 / 400.0)
}

/// The rating after `life`. Beating the prediction raises it, falling short
/// lowers it, never by more than `K`, and the same miss in either direction
/// moves it the same amount.
pub fn rate(mmr: i32, life: Life) -> i32 {
    let e = expected(mmr);
    let ratio = (performance(life) + 0.5) / (e + 0.5);
    let delta = K * (ratio.ln() / 2.0).tanh();
    mmr + delta.round() as i32
}

/// The season `unix_secs` falls in, from 1.
pub fn season_at(unix_secs: u64) -> u32 {
    (unix_secs.saturating_sub(SEASON_EPOCH_SECS) / SEASON_SECS) as u32 + 1
}

/// A rating carried into a new season: halfway back to the start.
pub fn season_reset(mmr: i32) -> i32 {
    START_MMR + (mmr - START_MMR) / 2
}

pub fn grades(xp: u64, mmr: i32, season: u32) -> Grades {
    Grades {
        xp,
        level: level_for_xp(xp),
        mmr,
        league: league_for(mmr).to_string(),
        season,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The web client shows the same levels and leagues; these numbers are
    /// pinned on both sides (`web/unit/grades.test.ts`).
    #[test]
    fn levels_and_leagues_match_the_client() {
        assert_eq!([xp_for_level(1), xp_for_level(2), xp_for_level(3), xp_for_level(10)], [0, 100, 282, 2700]);
        assert_eq!([level_for_xp(0), level_for_xp(99), level_for_xp(100), level_for_xp(2700)], [1, 1, 2, 10]);
        assert_eq!(
            [league_for(0), league_for(900), league_for(1099), league_for(1100), league_for(1700)],
            ["bronze", "silver", "silver", "gold", "legend"]
        );
    }

    #[test]
    fn beating_the_prediction_raises_the_rating_and_missing_it_lowers_it() {
        let good = Life { peak_share: 0.2, kills: 3, seconds: 120.0 };
        let poor = Life { peak_share: 0.005, kills: 0, seconds: 8.0 };
        assert!(rate(START_MMR, good) > START_MMR);
        assert!(rate(START_MMR, poor) < START_MMR);
        // Never more than K either way, however lopsided.
        let huge = Life { peak_share: 1.0, kills: 50, seconds: 900.0 };
        assert!(rate(START_MMR, huge) - START_MMR <= K as i32);
        assert!(START_MMR - rate(3000, poor) <= K as i32);
        // The same life is worth less to a higher rating.
        assert!(rate(1600, good) - 1600 < rate(START_MMR, good) - START_MMR);
    }

    #[test]
    fn a_life_s_xp_rewards_land_kills_and_time() {
        assert_eq!(life_xp(Life::default()), 10);
        assert_eq!(life_xp(Life { peak_share: 0.25, kills: 2, seconds: 95.0 }), 10 + 50 + 10 + 9);
    }

    #[test]
    fn seasons_are_four_weeks_and_reset_halfway() {
        assert_eq!(season_at(SEASON_EPOCH_SECS), 1);
        assert_eq!(season_at(SEASON_EPOCH_SECS + SEASON_SECS - 1), 1);
        assert_eq!(season_at(SEASON_EPOCH_SECS + SEASON_SECS), 2);
        assert_eq!(season_reset(1600), 1300);
        assert_eq!(season_reset(800), 900);
    }
}
