/**
 * NakamaClientBase — transport layer for Nakama WebSocket communication.
 *
 * Handles: authentication, WebSocket lifecycle, event pub/sub, match data send.
 * Game-specific protocol (opcodes, message routing) belongs in the subclass.
 */

import type { NakamaConfig } from "./types/NakamaConfig";
import type { NakamaEvent } from "./types/NakamaEvent";

type EventHandler = (event: NakamaEvent) => void;

const DEFAULT_CONFIG: NakamaConfig = {
    host: "localhost",
    port: 7350,
    ssl: false,
};

export abstract class NakamaClientBase {
    protected config: NakamaConfig;
    protected ws: WebSocket | null = null;
    protected token: string = "";
    protected matchId: string = "";
    private handlers: EventHandler[] = [];

    constructor(config?: Partial<NakamaConfig>) {
        this.config = { ...DEFAULT_CONFIG, ...config };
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

    protected emit(event: NakamaEvent) {
        for (const h of this.handlers) h(event);
    }

    // ── Authentication ─────────────────────────────────────────────────

    /** Authenticate with device ID (anonymous). Returns session token. */
    async authenticate(deviceId?: string): Promise<string> {
        const id = deviceId
            ?? sessionStorage.getItem("paperio_device_id")
            ?? randomDeviceId();
        sessionStorage.setItem("paperio_device_id", id);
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

            this.ws.onerror = () => {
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

    // ── Send Helpers ──────────────────────────────────────────────────

    protected sendMatchData(opCode: number, data: Uint8Array): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            console.warn("[MP] sendMatchData skipped: websocket not open", {
                opCode, readyState: this.ws?.readyState,
            });
            return;
        }
        if (!this.matchId) {
            console.warn("[MP] sendMatchData skipped: no matchId", { opCode });
            return;
        }

        this.sendJSON({
            match_data_send: {
                match_id: this.matchId,
                op_code: opCode,
                data: arrayBufferToBase64(data),
            },
        });
    }

    protected sendJSON(obj: unknown): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(JSON.stringify(obj));
    }

    // ── Abstract ──────────────────────────────────────────────────────

    /** Subclass handles incoming WebSocket messages (JSON envelopes). */
    protected abstract handleMessage(raw: string | ArrayBuffer): void;
}

// ── Base64 Helpers (Nakama encodes binary match data as base64 in JSON) ──

function arrayBufferToBase64(buf: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < buf.length; i++) {
        binary += String.fromCharCode(buf[i]);
    }
    return btoa(binary);
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
    const binary = atob(b64);
    const buf = new ArrayBuffer(binary.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < binary.length; i++) {
        view[i] = binary.charCodeAt(i);
    }
    return buf;
}

/**
 * Anonymous device ID. `crypto.randomUUID` exists only in secure contexts
 * (HTTPS or localhost), so plain-HTTP LAN/Tailscale URLs need the fallback.
 */
function randomDeviceId(): string {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
