/**
 * Nakama WebSocket client — raw WebSocket (no SDK, saves ~30KB bundle).
 *
 * Handles: authentication, match create/join, binary + JSON message routing.
 * The Nakama realtime API uses a simple envelope protocol over WebSocket.
 */

import {
    OP_INPUTS_BROADCAST,
    OP_SNAPSHOT,
    OP_INPUT_BATCH,
    OP_EVENT,
    OP_JOIN_ACK,
    OP_SNAPSHOT_REQUEST,
    OP_SNAPSHOT_RESPONSE,
    encodeInputBatch,
    decodeInputsBroadcast,
    decodeSnapshot,
    decodeControlMessage,
    type PlayerInputBatch,
    type TickInput,
    type JoinAckMessage,
    type ControlEvent,
} from "./protocol";

export interface NakamaConfig {
    host: string; // e.g. "localhost"
    port: number; // e.g. 7350
    ssl: boolean;
}

export type NakamaEvent =
    | { type: "join_ack"; data: JoinAckMessage }
    | { type: "inputs"; tick: number; players: PlayerInputBatch[] }
    | { type: "snapshot"; tick: number; json: string }
    | { type: "snapshot_request"; tick: number }
    | { type: "player_joined"; id: number; name: string; tick: number }
    | { type: "player_left"; id: number; tick: number }
    | { type: "disconnected" }
    | { type: "connected" };

type EventHandler = (event: NakamaEvent) => void;

const DEFAULT_CONFIG: NakamaConfig = {
    host: "localhost",
    port: 7350,
    ssl: false,
};

function opcodeName(opCode: number): string {
    switch (opCode) {
        case OP_INPUT_BATCH:
            return "OP_INPUT_BATCH";
        case OP_INPUTS_BROADCAST:
            return "OP_INPUTS_BROADCAST";
        case OP_SNAPSHOT:
            return "OP_SNAPSHOT";
        case OP_JOIN_ACK:
            return "OP_JOIN_ACK";
        case OP_EVENT:
            return "OP_EVENT";
        case OP_SNAPSHOT_REQUEST:
            return "OP_SNAPSHOT_REQUEST";
        case OP_SNAPSHOT_RESPONSE:
            return "OP_SNAPSHOT_RESPONSE";
        default:
            return `UNKNOWN_OPCODE_${opCode}`;
    }
}

export class NakamaClient {
    private config: NakamaConfig;
    private ws: WebSocket | null = null;
    private token: string = "";
    private matchId: string = "";
    private handlers: EventHandler[] = [];
    private _myPlayerId: number = 0;

    constructor(config?: Partial<NakamaConfig>) {
        this.config = { ...DEFAULT_CONFIG, ...config };
    }

    get myPlayerId(): number {
        return this._myPlayerId;
    }

    get connected(): boolean {
        return this.ws?.readyState === WebSocket.OPEN;
    }

    on(handler: EventHandler): () => void {
        this.handlers.push(handler);
        return () => {
            this.handlers = this.handlers.filter((h) => h !== handler);
        };
    }

    private emit(event: NakamaEvent) {
        for (const h of this.handlers) h(event);
    }

    // ── Authentication ─────────────────────────────────────────────────

    /** Authenticate with device ID (anonymous). Returns session token. */
    async authenticate(deviceId?: string): Promise<string> {
        const id = deviceId ?? crypto.randomUUID();
        const proto = this.config.ssl ? "https" : "http";
        const url = `${proto}://${this.config.host}:${this.config.port}/v2/account/authenticate/device?create=true`;

        const res = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: "Basic " + btoa("defaultkey:"),
            },
            body: JSON.stringify({ id }),
        });

        if (!res.ok) {
            throw new Error(`Nakama auth failed: ${res.status} ${await res.text()}`);
        }

        const data = await res.json();
        this.token = data.token;
        return this.token;
    }

    // ── WebSocket Connection ───────────────────────────────────────────

    /** Connect WebSocket to Nakama realtime API. Must authenticate first. */
    connect(): Promise<void> {
        return new Promise((resolve, reject) => {
            const proto = this.config.ssl ? "wss" : "ws";
            const url = `${proto}://${this.config.host}:${this.config.port}/ws?lang=en&status=true&token=${encodeURIComponent(this.token)}`;

            this.ws = new WebSocket(url);
            this.ws.binaryType = "arraybuffer";

            this.ws.onopen = () => {
                this.emit({ type: "connected" });
                resolve();
            };

            this.ws.onerror = (err) => {
                reject(new Error("WebSocket connection failed"));
            };

            this.ws.onclose = () => {
                this.emit({ type: "disconnected" });
            };

            this.ws.onmessage = (ev) => {
                this.handleMessage(ev.data);
            };
        });
    }

    disconnect() {
        this.ws?.close();
        this.ws = null;
    }

    // ── Match Management ───────────────────────────────────────────────

    /**
     * Create a new match via server RPC, then join it. Returns match ID.
     * Or join an existing match by ID.
     */
    async joinMatch(matchId?: string): Promise<string> {
        if (!matchId) {
            // Create match via RPC
            matchId = await this.createMatchRpc();
        }

        // Join the match via WebSocket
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
                Authorization: `Bearer ${this.token}`,
            },
            body: JSON.stringify(""),
        });

        if (!res.ok) {
            throw new Error(`Failed to create match: ${res.status} ${await res.text()}`);
        }

        const data = await res.json();
        // Nakama wraps RPC response in { payload: "..." }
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
                    const msg = JSON.parse(ev.data as string);
                    if (msg.match) {
                        this.matchId = msg.match.match_id;
                        clearTimeout(timeout);
                        this.ws?.removeEventListener("message", handler);
                        resolve(this.matchId);
                    } else if (msg.error) {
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

    /** Send a match data message via Nakama envelope. */
    private sendMatchData(opCode: number, data: Uint8Array): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            console.warn("[MP] sendMatchData skipped: websocket not open", {
                opCode,
                opName: opcodeName(opCode),
                readyState: this.ws?.readyState,
            });
            return;
        }
        if (!this.matchId) {
            console.warn("[MP] sendMatchData skipped: no matchId", { opCode, opName: opcodeName(opCode) });
            return;
        }

        console.log("[MP] sendMatchData", { opCode, opName: opcodeName(opCode), matchId: this.matchId, bytes: data.length });
        // Nakama expects match_data_send envelope with base64-encoded data
        this.sendJSON({
            match_data_send: {
                match_id: this.matchId,
                op_code: opCode,
                data: arrayBufferToBase64(data),
            },
        });
    }

    private sendJSON(obj: unknown): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(JSON.stringify(obj));
    }

    // ── Message Handling ───────────────────────────────────────────────

    private handleMessage(raw: string | ArrayBuffer): void {
        // Nakama sends JSON envelopes even for binary match data
        if (typeof raw !== "string") return;

        let msg: any;
        try {
            msg = JSON.parse(raw);
        } catch {
            return;
        }

        // Match data — binary messages wrapped in JSON envelope
        if (msg.match_data) {
            const { op_code, data, presence } = msg.match_data;
            const opCode = Number(op_code);
            const bytes = base64ToArrayBuffer(data);
            if (opCode !== OP_INPUTS_BROADCAST) {
                console.log("[MP] recv match_data", {
                    opCode,
                    opName: opcodeName(opCode),
                    bytes: bytes.byteLength,
                    presence
                });
            }
            this.handleMatchData(opCode, bytes);
            return;
        }

        // Match presence events
        if (msg.match_presence_event) {
            // Handled via OP_EVENT from server match handler
            return;
        }

        // Match join confirmation
        if (msg.match) {
            this.matchId = msg.match.match_id;
            return;
        }
    }

    private handleMatchData(opCode: number, data: ArrayBuffer): void {
        switch (opCode) {
            case OP_INPUTS_BROADCAST: {
                const decoded = decodeInputsBroadcast(data);
                if (decoded) {
                    this.emit({
                        type: "inputs",
                        tick: decoded.tick,
                        players: decoded.players,
                    });
                }
                break;
            }

            case OP_SNAPSHOT: {
                const decoded = decodeSnapshot(data);
                if (decoded) {
                    this.emit({
                        type: "snapshot",
                        tick: decoded.tick,
                        json: decoded.json,
                    });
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
                        tick: event.tick,
                    });
                } else if (event.kind === "player_left") {
                    this.emit({
                        type: "player_left",
                        id: event.id,
                        tick: event.tick,
                    });
                }
                break;
            }

            case OP_SNAPSHOT_REQUEST: {
                const msg = decodeControlMessage(data) as any;
                this.emit({
                    type: "snapshot_request",
                    tick: msg?.tick ?? 0,
                });
                break;
            }
        }
    }
}

// ── Base64 Helpers (Nakama encodes binary match data as base64 in JSON) ──

function arrayBufferToBase64(buf: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < buf.length; i++) {
        binary += String.fromCharCode(buf[i]);
    }
    return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
    const binary = atob(b64);
    const buf = new ArrayBuffer(binary.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < binary.length; i++) {
        view[i] = binary.charCodeAt(i);
    }
    return buf;
}
