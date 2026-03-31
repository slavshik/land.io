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
    inputs: { [userId: string]: number };
    snapshotAuthority: string | null;
    pendingJoiners: PendingJoiner[];
}
