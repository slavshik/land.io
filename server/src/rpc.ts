// ── RPC Handlers ──────────────────────────────────────────────────────

var OPEN_FIELD_LABEL = "open-field";

var rpcCreateMatch: nkruntime.RpcFunction = function (
    _ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    _payload: string
): string {
    // Find an existing open field match with room (prefer fuller games)
    var matches = nk.matchList(10, true, OPEN_FIELD_LABEL, 0, MAX_PLAYERS - 1, "");
    if (matches.length > 0) {
        matches.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
        var found = matches[0];
        logger.info("Open field: joining existing match " + found.matchId + " (" + found.size + " players)");
        return JSON.stringify({ match_id: found.matchId });
    }
    // No open field match — create one
    var matchId = nk.matchCreate("paper-io", { label: OPEN_FIELD_LABEL });
    logger.info("Open field: created new match " + matchId);
    return JSON.stringify({ match_id: matchId });
};
