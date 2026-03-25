// Paper.io Nakama Server — Match Handler

const TICK_RATE = 20; // 20 Hz server tick
const MAX_PLAYERS = 8;

// Opcodes
const OP_INPUT = 1;
const OP_INPUTS_BROADCAST = 10;
const _OP_SNAPSHOT = 11; // reserved for future use
const OP_EVENT = 12;

interface MatchState {
    players: { [userId: string]: { id: number; name: string; presence: nkruntime.Presence } };
    nextPlayerId: number;
    tick: number;
    inputs: { [userId: string]: number }; // direction per player
}

const matchInit: nkruntime.MatchInitFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    _nk: nkruntime.Nakama,
    _params: { [key: string]: string }
): { state: nkruntime.MatchState; tickRate: number; label: string } {
    logger.info("Match created");
    const state: MatchState = {
        players: {},
        nextPlayerId: 1,
        tick: 0,
        inputs: {}
    };
    return { state, tickRate: TICK_RATE, label: "paper-io" };
};

const matchJoinAttempt: nkruntime.MatchJoinAttemptFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    dispatcher: nkruntime.MatchDispatcher,
    tick: number,
    state: nkruntime.MatchState,
    _presence: nkruntime.Presence,
    _metadata: { [key: string]: unknown }
): { state: nkruntime.MatchState; accept: boolean; rejectMessage?: string } {
    const s = state as MatchState;
    const playerCount = Object.keys(s.players).length;
    if (playerCount >= MAX_PLAYERS) {
        return { state, accept: false, rejectMessage: "Match full" };
    }
    return { state, accept: true };
};

const matchJoin: nkruntime.MatchJoinFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    dispatcher: nkruntime.MatchDispatcher,
    tick: number,
    state: nkruntime.MatchState,
    presences: nkruntime.Presence[]
): { state: nkruntime.MatchState } | null {
    const s = state as MatchState;
    for (const p of presences) {
        const playerId = s.nextPlayerId++;
        s.players[p.userId] = { id: playerId, name: p.username, presence: p };
        logger.info(`Player ${p.username} joined as id ${playerId}`);

        // Notify all players
        dispatcher.broadcastMessage(
            OP_EVENT,
            JSON.stringify({ kind: "player_joined", id: playerId, name: p.username }),
            null,
            null,
            true
        );
    }
    return { state: s };
};

const matchLeave: nkruntime.MatchLeaveFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    dispatcher: nkruntime.MatchDispatcher,
    tick: number,
    state: nkruntime.MatchState,
    presences: nkruntime.Presence[]
): { state: nkruntime.MatchState } | null {
    const s = state as MatchState;
    for (const p of presences) {
        const player = s.players[p.userId];
        if (player) {
            logger.info(`Player ${p.username} (id ${player.id}) left`);
            dispatcher.broadcastMessage(
                OP_EVENT,
                JSON.stringify({ kind: "player_left", id: player.id }),
                null,
                null,
                true
            );
            delete s.players[p.userId];
            delete s.inputs[p.userId];
        }
    }
    // End match if empty
    if (Object.keys(s.players).length === 0) {
        return null;
    }
    return { state: s };
};

const matchLoop: nkruntime.MatchLoopFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    dispatcher: nkruntime.MatchDispatcher,
    tick: number,
    state: nkruntime.MatchState,
    messages: nkruntime.MatchMessage[]
): { state: nkruntime.MatchState } | null {
    const s = state as MatchState;
    s.tick = tick;

    // Collect inputs from messages
    for (const msg of messages) {
        if (msg.opCode === OP_INPUT) {
            try {
                const data = JSON.parse(new TextDecoder().decode(msg.data));
                s.inputs[msg.sender.userId] = data.direction;
            } catch {
                logger.warn(`Bad input from ${msg.sender.username}`);
            }
        }
    }

    // Broadcast all inputs to all players
    const inputList = Object.entries(s.players).map(([userId, player]) => ({
        id: player.id,
        dir: s.inputs[userId] ?? -1 // -1 = no input
    }));

    dispatcher.broadcastMessage(
        OP_INPUTS_BROADCAST,
        JSON.stringify({ tick, players: inputList }),
        null,
        null,
        true
    );

    return { state: s };
};

const matchTerminate: nkruntime.MatchTerminateFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    dispatcher: nkruntime.MatchDispatcher,
    tick: number,
    state: nkruntime.MatchState,
    _graceSeconds: number
): { state: nkruntime.MatchState } | null {
    logger.info("Match terminating");
    return { state };
};

const matchSignal: nkruntime.MatchSignalFunction = function (
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    dispatcher: nkruntime.MatchDispatcher,
    tick: number,
    state: nkruntime.MatchState,
    _data: string
): { state: nkruntime.MatchState; data?: string } | null {
    return { state, data: "ok" };
};

// Register match handler
function InitModule(
    ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    initializer: nkruntime.Initializer
) {
    initializer.registerMatch("paper-io", {
        matchInit,
        matchJoinAttempt,
        matchJoin,
        matchLeave,
        matchLoop,
        matchTerminate,
        matchSignal
    });
    logger.info("Paper.io match handler registered");
}

// Entry point — Nakama calls this
// eslint-disable-next-line @typescript-eslint/no-unused-expressions
!InitModule;
