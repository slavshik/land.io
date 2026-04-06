// ── Match Handler Functions ────────────────────────────────────────────
//
// Nakama's goja JS runtime requires match handler functions to be `var`
// declarations in the global scope (not const/let).

var TICK_RATE = 20;
var MAX_PLAYERS = 8;
var SNAPSHOT_TIMEOUT = 100; // ticks (~5s at 20Hz)

var matchInit: nkruntime.MatchInitFunction = function (
    _ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    _nk: nkruntime.Nakama,
    params: { [key: string]: string }
) {
    var label = params.label || "paper-io";
    logger.info("Match created (label: " + label + ")");
    var state: MatchState = {
        players: {},
        nextPlayerId: 1,
        tick: 0,
        inputQueues: {},
        snapshotAuthority: null,
        pendingJoiners: [],
    };
    return { state: state, tickRate: TICK_RATE, label: label };
};

var matchJoinAttempt: nkruntime.MatchJoinAttemptFunction = function (
    _ctx, _logger, _nk, _dispatcher, _tick, state, _presence, _metadata
) {
    var s = state as MatchState;
    var playerCount = Object.keys(s.players).length + s.pendingJoiners.length;
    if (playerCount >= MAX_PLAYERS) {
        return { state: state, accept: false, rejectMessage: "Match full" };
    }
    return { state: state, accept: true };
};

var matchJoin: nkruntime.MatchJoinFunction = function (
    _ctx, logger, _nk, dispatcher, _tick, state, presences
) {
    var s = state as MatchState;

    for (var i = 0; i < presences.length; i++) {
        var p = presences[i];
        var playerId = s.nextPlayerId++;
        s.players[p.userId] = { id: playerId, name: p.username, presence: p };
        logger.info("Player " + p.username + " joined as id " + playerId);

        if (!s.snapshotAuthority) {
            s.snapshotAuthority = p.userId;
        }

        // Build player list
        var playerList: { id: number; name: string }[] = [];
        var playerKeys = Object.keys(s.players);
        for (var k = 0; k < playerKeys.length; k++) {
            var pl = s.players[playerKeys[k]];
            playerList.push({ id: pl.id, name: pl.name });
        }

        // Send join_ack to joiner
        dispatcher.broadcastMessage(
            OP_JOIN_ACK,
            JSON.stringify({ kind: "join_ack", your_id: playerId, tick: s.tick, players: playerList }),
            [p], null, true
        );

        // Broadcast player_joined to all
        dispatcher.broadcastMessage(
            OP_EVENT,
            JSON.stringify({ kind: "player_joined", id: playerId, name: p.username, tick: s.tick }),
            null, null, true
        );

        // Request snapshot for late joiner
        if (Object.keys(s.players).length > 1 && s.snapshotAuthority) {
            var authority = s.players[s.snapshotAuthority];
            if (authority) {
                s.pendingJoiners.push({ presence: p, playerId: playerId, requestedAt: s.tick });
                dispatcher.broadcastMessage(
                    OP_SNAPSHOT_REQUEST,
                    JSON.stringify({ tick: s.tick }),
                    [authority.presence], null, true
                );
                logger.info("Requested snapshot from " + authority.name + " for late-joiner " + p.username);
            }
        }
    }
    return { state: s };
};

var matchLeave: nkruntime.MatchLeaveFunction = function (
    _ctx, logger, _nk, dispatcher, _tick, state, presences
) {
    var s = state as MatchState;

    for (var i = 0; i < presences.length; i++) {
        var p = presences[i];
        var player = s.players[p.userId];
        if (!player) continue;

        logger.info("Player " + p.username + " (id " + player.id + ") left");

        dispatcher.broadcastMessage(
            OP_EVENT,
            JSON.stringify({ kind: "player_left", id: player.id, tick: s.tick }),
            null, null, true
        );

        delete s.players[p.userId];
        delete s.inputQueues[p.userId];

        // Transfer snapshot authority
        if (s.snapshotAuthority === p.userId) {
            var remaining = Object.keys(s.players);
            s.snapshotAuthority = remaining.length > 0 ? remaining[0] : null;
            if (s.snapshotAuthority) {
                logger.info("Snapshot authority transferred to " + s.players[s.snapshotAuthority].name);
            }
        }

        s.pendingJoiners = s.pendingJoiners.filter(function (pj) {
            return pj.presence.userId !== p.userId;
        });
    }

    if (Object.keys(s.players).length === 0) return null;
    return { state: s };
};

var matchLoop: nkruntime.MatchLoopFunction = function (
    _ctx, logger, _nk, dispatcher, tick, state, messages
) {
    var s = state as MatchState;
    s.tick = tick;

    // Process incoming messages
    for (var i = 0; i < messages.length; i++) {
        var msg = messages[i];

        if (msg.opCode === OP_INPUT_BATCH) {
            var batchBuf = toArrayBuffer(msg.data);
            if (!batchBuf) { continue; }
            var batch = decodeInputBatch(batchBuf);
            if (batch && batch.length > 0) {
                if (!s.inputQueues[msg.sender.userId]) {
                    s.inputQueues[msg.sender.userId] = [];
                }
                for (var b = 0; b < batch.length; b++) {
                    if (isValidAngle(batch[b].angle)) {
                        s.inputQueues[msg.sender.userId].push(batch[b]);
                    }
                }
            }
        } else if (msg.opCode === OP_SNAPSHOT_RESPONSE) {
            var snapshotBuf = toArrayBuffer(msg.data);
            if (s.pendingJoiners.length > 0 && snapshotBuf) {
                var snapshotData = snapshotBuf;
                var snapshotMsg = encodeSnapshot(tick, snapshotData);

                for (var j = 0; j < s.pendingJoiners.length; j++) {
                    dispatcher.broadcastMessage(
                        OP_SNAPSHOT, snapshotMsg as unknown as string,
                        [s.pendingJoiners[j].presence], null, true
                    );
                    logger.info("Snapshot forwarded to late-joiner id " + s.pendingJoiners[j].playerId);
                }
                s.pendingJoiners = [];
            }
        }
    }

    // Broadcast V2: per-player batched inputs (only players with queued inputs)
    var playerInputs: { id: number; inputs: { tick: number; angle: number }[] }[] = [];
    var userIds = Object.keys(s.players);
    for (var i = 0; i < userIds.length; i++) {
        var userId = userIds[i];
        var queue = s.inputQueues[userId];
        if (queue && queue.length > 0) {
            playerInputs.push({ id: s.players[userId].id, inputs: queue });
            s.inputQueues[userId] = []; // clear after broadcast
        }
    }

    if (playerInputs.length > 0) {
        var broadcastBuf = encodeInputsBroadcast(tick, playerInputs);
        dispatcher.broadcastMessage(
            OP_INPUTS_BROADCAST,
            broadcastBuf as unknown as string,
            null, null, true
        );
    }

    // Expire stale pending joiners
    s.pendingJoiners = s.pendingJoiners.filter(function (pj) {
        if (tick - pj.requestedAt > SNAPSHOT_TIMEOUT) {
            logger.warn("Snapshot timeout for joiner id " + pj.playerId + ", they'll start fresh");
            return false;
        }
        return true;
    });

    return { state: s };
};

var matchTerminate: nkruntime.MatchTerminateFunction = function (
    _ctx, logger, _nk, _dispatcher, _tick, state, _graceSeconds
) {
    logger.info("Match terminating");
    return { state: state };
};

var matchSignal: nkruntime.MatchSignalFunction = function (
    _ctx, _logger, _nk, _dispatcher, _tick, state, _data
) {
    return { state: state, data: "ok" };
};
