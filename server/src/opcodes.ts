// ── Opcodes ────────────────────────────────────────────────────────────
// Binary (hot path)
var OP_INPUT: number = 0x01;           // Client → Server: [tick:u32, angle:f32]
var OP_INPUTS_BROADCAST: number = 0x02; // Server → Clients: [tick:u32, count:u8, (pid:u8, angle:f32)...]
var OP_SNAPSHOT: number = 0x03;         // Server → Client: [tick:u32, json_bytes...]

// JSON (control path)
var OP_EVENT: number = 12;              // Server → Clients: player_joined, player_left
var OP_JOIN_ACK: number = 13;           // Server → Client: { your_id, tick, players[] }
var OP_SNAPSHOT_REQUEST: number = 14;   // Server → Authority: "send me your snapshot"
var OP_SNAPSHOT_RESPONSE: number = 15;  // Authority → Server: snapshot data
