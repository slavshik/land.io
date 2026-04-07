/**
 * NakamaClient — game-specific Nakama client for paper-io.
 *
 * Extends NakamaClientBase with match management, game protocol encoding/decoding,
 * and opcode-based message routing.
 */

import {
    decodeControlMessage,
    decodeInputsBroadcast,
    decodeSnapshot,
    encodeInputBatch,
    type JoinAckMessage,
    OP_EVENT,
    OP_INPUT_BATCH,
    OP_INPUTS_BROADCAST,
    OP_JOIN_ACK,
    OP_SNAPSHOT,
    OP_SNAPSHOT_REQUEST,
    OP_SNAPSHOT_RESPONSE,
    type TickInput
} from "./protocol";
import type { NakamaConfig } from "./types/NakamaConfig";
import type { NakamaEnvelope, NakamaError, NakamaMatchJoin } from "./types/NakamaEnvelope";
import { isMatchData, isMatchPresenceEvent, isMatchJoin, isError } from "./types/NakamaEnvelope";
import { NakamaClientBase, base64ToArrayBuffer } from "./nakama-client-base";

export class NakamaClient extends NakamaClientBase {
    private _myPlayerId: number = 0;

    constructor(config?: Partial<NakamaConfig>) {
        super(config);
    }

    get myPlayerId(): number {
        return this._myPlayerId;
    }

    // ── Match Management ───────────────────────────────────────────────

    /**
     * Create a new match via server RPC, then join it. Returns match ID.
     * Or join an existing match by ID.
     */
    async joinMatch(matchId?: string): Promise<string> {
        if (!matchId) {
            matchId = await this.createMatchRpc();
        }
        return this.joinMatchById(matchId);
    }

    /** Create a match via HTTP RPC. Returns match ID. */
    private async createMatchRpc(): Promise<string> {
        const proto = this.config.ssl ? "https" : "http";
        const url = `${proto}://${this.config.host}:${this.config.port}/v2/rpc/create_match`;

        const res = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${this.token}`
            },
            body: JSON.stringify("")
        });

        if (!res.ok) {
            throw new Error(`Failed to create match: ${res.status} ${await res.text()}`);
        }

        const data = await res.json();
        const payload = JSON.parse(data.payload);
        return payload.match_id;
    }

    /** Join a match by ID via WebSocket. Returns match ID on success. */
    private joinMatchById(matchId: string): Promise<string> {
        this.matchId = matchId;
        this.sendJSON({ match_join: { match_id: matchId } });

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.ws?.removeEventListener("message", handler);
                reject(new Error("Match join timeout"));
            }, 10000);

            const handler = (ev: MessageEvent) => {
                try {
                    const msg = JSON.parse(ev.data as string) as NakamaMatchJoin | NakamaError;
                    if (isMatchJoin(msg)) {
                        this.matchId = msg.match.match_id;
                        clearTimeout(timeout);
                        this.ws?.removeEventListener("message", handler);
                        resolve(this.matchId);
                    } else if (isError(msg)) {
                        clearTimeout(timeout);
                        this.ws?.removeEventListener("message", handler);
                        reject(new Error(msg.error.message || "Match join failed"));
                    }
                } catch {
                    // Binary message, ignore
                }
            };
            this.ws?.addEventListener("message", handler);
        });
    }

    /** Join match by sending match_join envelope (fire-and-forget). */
    joinMatchDirect(matchId: string): void {
        this.matchId = matchId;
        this.sendJSON({ match_join: { match_id: matchId } });
    }

    // ── Send Messages ──────────────────────────────────────────────────

    /** Send a batch of tick-aligned inputs to the match. */
    sendInputBatch(inputs: TickInput[]): void {
        if (inputs.length === 0) return;
        const buf = encodeInputBatch(inputs);
        this.sendMatchData(OP_INPUT_BATCH, new Uint8Array(buf));
    }

    /** Send snapshot response (when we are the authority). */
    sendSnapshotResponse(snapshotJson: string): void {
        const encoder = new TextEncoder();
        const bytes = encoder.encode(snapshotJson);
        this.sendMatchData(OP_SNAPSHOT_RESPONSE, bytes);
    }

    // ── Message Handling ───────────────────────────────────────────────

    protected handleMessage(raw: string | ArrayBuffer): void {
        if (typeof raw !== "string") return;

        let msg: NakamaEnvelope;
        try {
            msg = JSON.parse(raw) as NakamaEnvelope;
        } catch {
            throw new Error("JSON parse error");
        }

        switch (true) {
            case isMatchData(msg): {
                const { op_code, data } = msg.match_data;
                return this.handleMatchData(Number(op_code), base64ToArrayBuffer(data));
            }
            case isMatchPresenceEvent(msg):
                return;
            case isMatchJoin(msg):
                this.matchId = msg.match.match_id;
                return;
        }
    }

    private handleMatchData(opCode: number, data: ArrayBuffer): void {
        switch (opCode) {
            case OP_INPUTS_BROADCAST: {
                const decoded = decodeInputsBroadcast(data);
                if (decoded) {
                    this.emit({ type: "inputs", tick: decoded.tick, players: decoded.players });
                }
                break;
            }

            case OP_SNAPSHOT: {
                const decoded = decodeSnapshot(data);
                if (decoded) {
                    this.emit({ type: "snapshot", tick: decoded.tick, json: decoded.json });
                }
                break;
            }

            case OP_JOIN_ACK: {
                const msg = decodeControlMessage(data) as JoinAckMessage | null;
                if (msg && msg.kind === "join_ack") {
                    this._myPlayerId = msg.your_id;
                    this.emit({ type: "join_ack", data: msg });
                }
                break;
            }

            case OP_EVENT: {
                const event = decodeControlMessage(data) as any;
                if (!event) break;
                if (event.kind === "player_joined") {
                    this.emit({
                        type: "player_joined",
                        id: event.id,
                        name: event.name,
                        tick: event.tick
                    });
                } else if (event.kind === "player_left") {
                    this.emit({ type: "player_left", id: event.id, tick: event.tick });
                }
                break;
            }

            case OP_SNAPSHOT_REQUEST: {
                const msg = decodeControlMessage(data) as any;
                this.emit({ type: "snapshot_request", tick: msg?.tick ?? 0 });
                break;
            }
        }
    }
}
