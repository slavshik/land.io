/**
 * Nakama WebSocket envelope types.
 *
 * The Nakama realtime API sends JSON envelopes over WebSocket.
 * Each envelope has exactly one top-level key indicating the message type.
 */

/** Match data message (binary payload encoded as base64). */
export interface NakamaMatchData {
    match_data: {
        match_id: string;
        op_code: number;
        data: string; // base64-encoded binary
        presence?: { user_id: string; session_id: string; username: string };
    };
}

/** Match presence update (joins/leaves). */
export interface NakamaMatchPresenceEvent {
    match_presence_event: {
        match_id: string;
        joins?: { user_id: string; session_id: string; username: string }[];
        leaves?: { user_id: string; session_id: string; username: string }[];
    };
}

/** Match join confirmation. */
export interface NakamaMatchJoin {
    match: {
        match_id: string;
        authoritative: boolean;
        size: number;
    };
}

/** Error response. */
export interface NakamaError {
    error: {
        code: number;
        message: string;
    };
}

/** Discriminated union of all Nakama WebSocket envelopes we handle. */
export type NakamaEnvelope =
    | NakamaMatchData
    | NakamaMatchPresenceEvent
    | NakamaMatchJoin
    | NakamaError;

// ── Type Guards ───────────────────────────────────────────────────────

export function isMatchData(msg: NakamaEnvelope): msg is NakamaMatchData {
    return "match_data" in msg;
}

export function isMatchPresenceEvent(msg: NakamaEnvelope): msg is NakamaMatchPresenceEvent {
    return "match_presence_event" in msg;
}

export function isMatchJoin(msg: NakamaEnvelope): msg is NakamaMatchJoin {
    return "match" in msg;
}

export function isError(msg: NakamaEnvelope): msg is NakamaError {
    return "error" in msg;
}
