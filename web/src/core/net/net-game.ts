import { P, PLAYER_HEADER } from "../engine/frame-layout";
import { playerColor } from "../identity/colors";
import { PROTOCOL, type ClientMsg, type Grades, type Resume, type RosterEntry, type ServerMsg } from "./protocol";
import { applyFrame, emptyState, F, MalformedFrame, type WireState } from "./wire";

/**
 * Online play inside the game worker (ADR 129): a connection to a room on the
 * game server, and frames for the main thread built from what it sends, in
 * the same layout the local engine's frames have. The main thread cannot
 * tell the two apart, which is the point: every renderer and HUD works as
 * it does offline.
 *
 * Ids are swapped so this player is id 1, the id the main thread treats as
 * the human (`HUMAN_ID`): its seat's id and 1 trade places everywhere an id
 * appears (headers, kill lists, grid owners, pickups, the roster). It is
 * also always the first player in a frame, as the human is offline.
 */

/** What a socket must do; the browser's `WebSocket` does, and tests fake it. */
export interface SocketLike {
    binaryType: string;
    readyState: number;
    send(data: string): void;
    close(): void;
    onopen: ((ev: unknown) => void) | null;
    onmessage: ((ev: { data: unknown }) => void) | null;
    onclose: ((ev: unknown) => void) | null;
    onerror: ((ev: unknown) => void) | null;
}

export type NetStatus = "connecting" | "live" | "reconnecting" | "lost";

export interface NetEvents {
    /** The first welcome: the room's world, as the worker's `ready` needs it. */
    ready(info: { gridSize: number; cellSize: number; field: number[]; playerCount: number }): void;
    /** Refused or unreachable before the first welcome. */
    failed(code: string): void;
    status(status: NetStatus, rttMs: number): void;
    roster(players: RosterEntry[]): void;
    grades(grades: Grades, xpGained: number): void;
}

export interface Hello {
    token?: string;
    name: string;
    color: number;
}

/** Steering is sent at most this often; the server keeps the last heading. */
const INPUT_INTERVAL_MS = 33;
const PING_INTERVAL_MS = 2000;
/** The server holds a dropped seat for 10 s; stop trying a little before. */
const RESUME_WINDOW_MS = 9000;
const RESUME_DELAYS_MS = [250, 500, 1000, 2000, 3000];
/** A move longer than this between two server ticks is a respawn: snap. */
const SNAP_DISTANCE = 4;

interface Motion {
    px: number;
    py: number;
    pa: number;
    x: number;
    y: number;
    a: number;
    at: number;
}

function lerpAngle(a: number, b: number, t: number): number {
    let d = (b - a) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return a + d * t;
}

export class NetGame {
    private socket: SocketLike | null = null;
    private state: WireState = emptyState();
    private me = 0;
    private resume: Resume | null = null;
    private tickMs = 50;
    private everWelcomed = false;
    private status: NetStatus = "connecting";
    private droppedAt = 0;
    private attempt = 0;
    private rtt = 0;
    private closedByUs = false;
    private killedBy = 0;
    private colors = new Map<number, number>();

    private lastAngle = NaN;
    private pendingAngle: number | null = null;
    private lastSentAt = -Infinity;
    private lastPingAt = -Infinity;

    private motion = new Map<number, Motion>();
    private sentZone = new Map<number, number>();
    private sentCapture = new Map<number, number>();
    private sentGrid = 0;
    private sentCollectibles = 0;
    /** Pickups from server ticks not yet handed to the main thread. */
    private pendingCollects: number[] = [];

    constructor(
        private readonly url: string,
        private readonly hello: Hello,
        private readonly events: NetEvents,
        private readonly open: (url: string) => SocketLike,
        private readonly clock: () => number = () => performance.now()
    ) {
        this.connect();
    }

    /** Local id for a server id: this player and id 1 trade places. */
    local(sid: number): number {
        if (this.me === 0 || this.me === 1) return sid;
        if (sid === this.me) return 1;
        if (sid === 1) return this.me;
        return sid;
    }

    private connect() {
        this.closedByUs = false;
        const socket = this.open(this.url);
        socket.binaryType = "arraybuffer";
        this.socket = socket;
        socket.onopen = () => {
            const msg: ClientMsg = { t: "hello", v: PROTOCOL, name: this.hello.name, color: this.hello.color };
            if (this.hello.token) msg.token = this.hello.token;
            if (this.resume) msg.resume = this.resume;
            socket.send(JSON.stringify(msg));
        };
        socket.onmessage = ev => this.onMessage(ev.data);
        socket.onerror = () => {};
        socket.onclose = () => {
            if (this.socket !== socket) return;
            this.socket = null;
            this.onClosed();
        };
    }

    private onClosed() {
        if (this.closedByUs) return;
        if (!this.everWelcomed) {
            this.events.failed("unreachable");
            return;
        }
        const now = this.clock();
        if (this.status === "live") {
            this.droppedAt = now;
            this.attempt = 0;
            this.setStatus("reconnecting");
        }
        if (now - this.droppedAt >= RESUME_WINDOW_MS || !this.resume) {
            this.setStatus("lost");
            return;
        }
        const delay = RESUME_DELAYS_MS[Math.min(this.attempt++, RESUME_DELAYS_MS.length - 1)];
        setTimeout(() => this.connect(), delay);
    }

    private setStatus(status: NetStatus) {
        this.status = status;
        this.events.status(status, this.rtt);
    }

    private onMessage(data: unknown) {
        if (data instanceof ArrayBuffer) {
            try {
                applyFrame(this.state, new Uint8Array(data), this.clock());
            } catch (error) {
                if (!(error instanceof MalformedFrame)) throw error;
                // Out of step with the server: start over from a keyframe.
                console.warn("[net] bad frame; reconnecting", error);
                this.socket?.close();
                return;
            }
            this.noteMotion();
            for (let i = 0; i < this.state.collects.length; i++) this.pendingCollects.push(this.state.collects[i]);
            return;
        }
        if (typeof data !== "string") return;
        let msg: ServerMsg;
        try {
            msg = JSON.parse(data) as ServerMsg;
        } catch {
            return;
        }
        switch (msg.t) {
            case "welcome": {
                this.me = msg.you;
                this.resume = msg.resume;
                this.tickMs = 1000 / Math.max(1, msg.tickRate);
                this.state = emptyState();
                this.motion.clear();
                this.sentZone.clear();
                this.sentCapture.clear();
                this.sentGrid = 0;
                this.sentCollectibles = 0;
                this.setStatus("live");
                this.events.grades(msg.grades, 0);
                if (!this.everWelcomed) {
                    this.everWelcomed = true;
                    this.events.ready({
                        gridSize: msg.gridSize,
                        cellSize: msg.cellSize,
                        field: msg.field,
                        playerCount: 0
                    });
                }
                break;
            }
            case "roster": {
                this.colors.clear();
                const players = msg.players.map(p => ({ ...p, id: this.local(p.id) }));
                for (const p of players) if (!p.bot && p.color) this.colors.set(p.id, p.color);
                this.events.roster(players);
                break;
            }
            case "died":
                this.killedBy = msg.by === 0 ? 0 : this.local(msg.by);
                break;
            case "result":
                this.events.grades(msg.grades, msg.xpGained);
                break;
            case "pong":
                this.rtt = this.clock() - msg.c;
                this.events.status(this.status, this.rtt);
                break;
            case "error":
                if (!this.everWelcomed) {
                    this.closedByUs = true;
                    this.socket?.close();
                    this.events.failed(msg.code);
                }
                break;
        }
    }

    /** Remember where each player was and is, to draw between the two. */
    private noteMotion() {
        const now = this.clock();
        for (const p of this.state.players) {
            const x = p.fields[F.x];
            const y = p.fields[F.y];
            const a = p.fields[F.angle];
            const m = this.motion.get(p.id);
            if (!m || Math.hypot(x - m.x, y - m.y) > SNAP_DISTANCE) {
                this.motion.set(p.id, { px: x, py: y, pa: a, x, y, a, at: now });
                continue;
            }
            // From where it is drawn now, so a late tick does not jump back.
            const [cx, cy, ca] = this.drawnAt(m, now);
            Object.assign(m, { px: cx, py: cy, pa: ca, x, y, a, at: now });
        }
    }

    private drawnAt(m: Motion, now: number): [number, number, number] {
        const t = Math.min(1, Math.max(0, (now - m.at) / this.tickMs));
        return [m.px + (m.x - m.px) * t, m.py + (m.y - m.py) * t, lerpAngle(m.pa, m.a, t)];
    }

    input(angle: number) {
        this.pendingAngle = angle;
    }

    respawn() {
        this.send({ t: "respawn" });
    }

    close() {
        this.closedByUs = true;
        this.socket?.close();
        this.socket = null;
    }

    private send(msg: ClientMsg) {
        const s = this.socket;
        if (s && s.readyState === 1 && this.status === "live") s.send(JSON.stringify(msg));
    }

    /** Send what is due: the latest steering, a ping. Called every frame. */
    private flush(now: number) {
        if (this.pendingAngle !== null && now - this.lastSentAt >= INPUT_INTERVAL_MS) {
            const a = this.pendingAngle;
            this.pendingAngle = null;
            if (!(Math.abs(a - this.lastAngle) < 1e-3)) {
                this.send({ t: "in", a });
                this.lastAngle = a;
                this.lastSentAt = now;
            }
        }
        if (now - this.lastPingAt >= PING_INTERVAL_MS) {
            this.lastPingAt = now;
            this.send({ t: "ping", c: now });
        }
    }

    /**
     * A frame for the main thread, as `game-worker.ts` posts it offline:
     * the message and the buffers to transfer.
     */
    frame(dt: number): { msg: Record<string, unknown>; transfer: ArrayBuffer[] } {
        const now = this.clock();
        this.flush(now);
        // This player first: the main thread reads the human at header 0 as
        // well as by id (the leaderboard, name tags, the minimap's dot).
        const mine = this.state.players.findIndex(p => p.id === this.me);
        const players =
            mine > 0
                ? [this.state.players[mine], ...this.state.players.filter((_, i) => i !== mine)]
                : this.state.players;
        const n = players.length;
        const headers = new Float32Array(n * PLAYER_HEADER);
        const sizes = { trail: 0, zone: 0, capture: 0, groove: 0, kills: 0 };
        const zoneDue: boolean[] = [];
        const captureDue: boolean[] = [];
        for (let i = 0; i < n; i++) {
            const p = players[i];
            sizes.trail += p.trail.length >= 4 ? p.trail.length : 0;
            sizes.groove += p.groove.length;
            sizes.kills += p.kills.length;
            zoneDue[i] = (this.sentZone.get(p.id) ?? 0) !== p.zoneVersion && p.zoneVersion > 0;
            if (zoneDue[i] && p.zone.length >= 6) sizes.zone += p.zone.length;
            captureDue[i] = (this.sentCapture.get(p.id) ?? 0) !== p.captureVersion && p.capture.length >= 6;
            if (captureDue[i]) sizes.capture += p.capture.length;
        }
        const trails = new Float32Array(sizes.trail);
        const zones = sizes.zone > 0 ? new Float32Array(sizes.zone) : null;
        const captures = sizes.capture > 0 ? new Float32Array(sizes.capture) : null;
        const grooves = sizes.groove > 0 ? new Float32Array(sizes.groove) : null;
        const kills = sizes.kills > 0 ? new Uint8Array(sizes.kills) : null;
        const off = { trail: 0, zone: 0, capture: 0, groove: 0, kills: 0 };

        let alive = false;
        for (let i = 0; i < n; i++) {
            const p = players[i];
            const f = p.fields;
            const id = this.local(p.id);
            const m = this.motion.get(p.id);
            const [x, y, a] = m ? this.drawnAt(m, now) : [f[F.x], f[F.y], f[F.angle]];
            if (id === 1) alive = f[F.alive] > 0.5;

            const tLen = p.trail.length >= 4 ? p.trail.length : 0;
            if (tLen > 0) {
                trails.set(p.trail, off.trail);
                // The trail ends at the head; end it where the head is drawn.
                const end = off.trail + tLen;
                if (Math.hypot(trails[end - 2] - f[F.x], trails[end - 1] - f[F.y]) < SNAP_DISTANCE) {
                    trails[end - 2] = x;
                    trails[end - 1] = y;
                }
            }
            if (grooves && p.groove.length > 0) grooves.set(p.groove, off.groove);
            if (kills && p.kills.length > 0) kills.set(p.kills.map(k => this.local(k)), off.kills);

            let zLen = 0;
            if (zoneDue[i]) {
                this.sentZone.set(p.id, p.zoneVersion);
                if (p.zone.length >= 6 && zones) {
                    zones.set(p.zone, off.zone);
                    zLen = p.zone.length;
                } else {
                    zLen = -1;
                }
            }
            let cLen = 0;
            if (captureDue[i] && captures) {
                this.sentCapture.set(p.id, p.captureVersion);
                captures.set(p.capture, off.capture);
                cLen = p.capture.length;
            }

            const h = i * PLAYER_HEADER;
            headers[h + P.id] = id;
            headers[h + P.x] = x;
            headers[h + P.y] = y;
            headers[h + P.angle] = a;
            headers[h + P.alive] = f[F.alive];
            headers[h + P.dyingProgress] = f[5];
            headers[h + P.color] = this.colors.get(id) ?? playerColor(id);
            headers[h + P.trailLen] = tLen;
            headers[h + P.zoneLen] = zLen;
            headers[h + P.trailOffset] = off.trail;
            headers[h + P.grooveOffset] = off.groove;
            headers[h + P.grooveLen] = p.groove.length;
            headers[h + P.hunting] = f[6];
            headers[h + P.captureOffset] = off.capture;
            headers[h + P.captureLen] = cLen;
            headers[h + P.zoneShare] = f[F.zoneShare];
            // A capture's gain belongs to the one frame that carries its piece.
            headers[h + P.captureShare] = cLen > 0 ? f[8] : 0;
            headers[h + P.killsOffset] = off.kills;
            headers[h + P.killsLen] = p.kills.length;
            headers[h + P.score] = f[9];
            headers[h + P.skulls] = f[10];
            headers[h + P.coins] = f[11];
            headers[h + P.cutAt] = f[12];

            off.trail += tLen;
            off.groove += p.groove.length;
            off.kills += p.kills.length;
            if (zLen > 0) off.zone += zLen;
            off.capture += cLen;
        }

        let collectibles: Float32Array | null = null;
        if (this.sentCollectibles !== this.state.collectiblesVersion) {
            this.sentCollectibles = this.state.collectiblesVersion;
            const list = this.state.collectibles;
            collectibles = new Float32Array(list.length * 5);
            for (let i = 0; i < list.length; i++) {
                collectibles.set(list[i].row, i * 5);
                // Its time to live as of now, not of the frame that brought it.
                collectibles[i * 5 + 4] = list[i].row[4] - (now - list[i].at) / 1000;
            }
        }
        let collects: Float32Array | null = null;
        if (this.pendingCollects.length > 0) {
            collects = new Float32Array(this.pendingCollects);
            for (let i = 0; i < collects.length; i += 6) collects[i] = this.local(collects[i]);
            this.pendingCollects.length = 0;
        }
        let gridData: Uint8Array | null = null;
        if (this.sentGrid !== this.state.gridVersion && this.state.grid.length > 0) {
            this.sentGrid = this.state.gridVersion;
            gridData = this.state.grid.slice();
            if (this.me > 1) {
                for (let i = 0; i < gridData.length; i++) {
                    const v = gridData[i];
                    if (v === this.me) gridData[i] = 1;
                    else if (v === 1) gridData[i] = this.me;
                }
            }
        }

        const transfer: ArrayBuffer[] = [headers.buffer, trails.buffer];
        for (const b of [zones, captures, grooves, kills, collectibles, collects, gridData]) if (b) transfer.push(b.buffer as ArrayBuffer);
        const bytes = transfer.reduce((sum, b) => sum + b.byteLength, 0);
        return {
            msg: {
                type: "frame",
                alive,
                killedBy: alive ? 0 : this.killedBy,
                levelState: 0,
                dt,
                pCount: n,
                headers,
                trails,
                zones,
                captures,
                grooves,
                kills,
                collectibles,
                collects,
                gridData,
                gridDirty: gridData !== null,
                waypoints: null,
                tickMs: 0,
                bytes
            },
            transfer
        };
    }
}
