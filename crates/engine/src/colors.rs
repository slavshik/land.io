/// Player color palette (16 colors, indexed by player_id - 1).
/// Player IDs are 1-based (0 = free cell), so color index = id - 1.
pub const PALETTE: [u32; 16] = [
    0xe94560, // red-pink
    0x4ecdc4, // teal
    0xf7dc6f, // yellow
    0x8e44ad, // purple
    0x2ecc71, // green
    0xe67e22, // orange
    0x3498db, // blue
    0x1abc9c, // mint
    0xff6b9d, // hot pink
    0x00b894, // emerald
    0xfdcb6e, // gold
    0x6c5ce7, // indigo
    0x00cec9, // cyan
    0xd63031, // crimson
    0x74b9ff, // sky blue
    0xa29bfe, // lavender
];

/// Get the color for a player ID (1-based). Wraps around if more than 8 players.
pub fn player_color(id: u8) -> u32 {
    if id == 0 {
        return 0x888888; // fallback for invalid id
    }
    PALETTE[((id - 1) as usize) % PALETTE.len()]
}
