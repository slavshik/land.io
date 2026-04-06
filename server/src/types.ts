// ── Match State Types ──────────────────────────────────────────────────

interface PlayerEntry {
    id: number;
    name: string;
    presence: nkruntime.Presence;
}

interface PendingJoiner {
    presence: nkruntime.Presence;
    playerId: number;
    requestedAt: number;
}

interface MatchState {
    players: { [userId: string]: PlayerEntry };
    nextPlayerId: number;
    tick: number;
    /** Per-player batched input queues. */
    inputQueues: { [userId: string]: { tick: number; angle: number }[] };
    snapshotAuthority: string | null;
    pendingJoiners: PendingJoiner[];
}
