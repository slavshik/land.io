import type { JoinAckMessage, PlayerInputBatch } from "../protocol";

export type NakamaEvent =
    | { type: "join_ack"; data: JoinAckMessage }
    | { type: "inputs"; tick: number; players: PlayerInputBatch[] }
    | { type: "snapshot"; tick: number; json: string }
    | { type: "snapshot_request"; tick: number }
    | { type: "player_joined"; id: number; name: string; tick: number }
    | { type: "player_left"; id: number; tick: number }
    | { type: "disconnected" }
    | { type: "connected" };
