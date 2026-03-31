/// Binary protocol for multiplayer message encoding/decoding.
///
/// Hot-path messages use compact binary format for minimal bandwidth.
/// Control messages (join, leave) use JSON separately.

/// Opcodes for binary messages.
pub const OP_INPUT: u8 = 0x01;
pub const OP_INPUTS_BROADCAST: u8 = 0x02;
pub const OP_SNAPSHOT: u8 = 0x03;

/// Encode a client input message: [opcode(1), tick(4), angle(4)] = 9 bytes.
pub fn encode_input(tick: u32, angle: f32) -> [u8; 9] {
    let mut buf = [0u8; 9];
    buf[0] = OP_INPUT;
    buf[1..5].copy_from_slice(&tick.to_le_bytes());
    buf[5..9].copy_from_slice(&angle.to_le_bytes());
    buf
}

/// Decode a client input message. Returns (tick, angle).
pub fn decode_input(data: &[u8]) -> Option<(u32, f32)> {
    if data.len() < 9 || data[0] != OP_INPUT {
        return None;
    }
    let tick = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
    let angle = f32::from_le_bytes([data[5], data[6], data[7], data[8]]);
    Some((tick, angle))
}

/// A single player's input within a broadcast.
#[derive(Clone, Copy)]
pub struct PlayerInput {
    pub player_id: u8,
    pub angle: f32,
}

/// Encode a server inputs broadcast: [opcode(1), tick(4), count(1), (pid(1)+angle(4))...].
pub fn encode_inputs_broadcast(tick: u32, inputs: &[PlayerInput]) -> Vec<u8> {
    let count = inputs.len().min(255) as u8;
    let mut buf = Vec::with_capacity(6 + inputs.len() * 5);
    buf.push(OP_INPUTS_BROADCAST);
    buf.extend_from_slice(&tick.to_le_bytes());
    buf.push(count);
    for inp in inputs.iter().take(count as usize) {
        buf.push(inp.player_id);
        buf.extend_from_slice(&inp.angle.to_le_bytes());
    }
    buf
}

/// Decode a server inputs broadcast. Returns (tick, Vec<PlayerInput>).
pub fn decode_inputs_broadcast(data: &[u8]) -> Option<(u32, Vec<PlayerInput>)> {
    if data.len() < 6 || data[0] != OP_INPUTS_BROADCAST {
        return None;
    }
    let tick = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
    let count = data[5] as usize;
    if data.len() < 6 + count * 5 {
        return None;
    }
    let mut inputs = Vec::with_capacity(count);
    for i in 0..count {
        let offset = 6 + i * 5;
        let player_id = data[offset];
        let angle = f32::from_le_bytes([
            data[offset + 1],
            data[offset + 2],
            data[offset + 3],
            data[offset + 4],
        ]);
        inputs.push(PlayerInput { player_id, angle });
    }
    Some((tick, inputs))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_input() {
        let encoded = encode_input(42, 1.5);
        let (tick, angle) = decode_input(&encoded).unwrap();
        assert_eq!(tick, 42);
        assert!((angle - 1.5).abs() < f32::EPSILON);
    }

    #[test]
    fn roundtrip_inputs_broadcast() {
        let inputs = vec![
            PlayerInput { player_id: 1, angle: 0.5 },
            PlayerInput { player_id: 2, angle: -1.2 },
            PlayerInput { player_id: 3, angle: 3.14 },
        ];
        let encoded = encode_inputs_broadcast(100, &inputs);
        let (tick, decoded) = decode_inputs_broadcast(&encoded).unwrap();
        assert_eq!(tick, 100);
        assert_eq!(decoded.len(), 3);
        assert_eq!(decoded[0].player_id, 1);
        assert!((decoded[0].angle - 0.5).abs() < f32::EPSILON);
        assert_eq!(decoded[2].player_id, 3);
    }

    #[test]
    fn decode_input_rejects_short() {
        assert!(decode_input(&[0x01, 0, 0]).is_none());
    }

    #[test]
    fn decode_broadcast_rejects_wrong_opcode() {
        assert!(decode_inputs_broadcast(&[0xFF, 0, 0, 0, 0, 0]).is_none());
    }
}
