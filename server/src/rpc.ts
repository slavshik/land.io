// ── RPC Handlers ──────────────────────────────────────────────────────

var rpcCreateMatch: nkruntime.RpcFunction = function (
    _ctx: nkruntime.Context,
    _logger: nkruntime.Logger,
    nk: nkruntime.Nakama,
    _payload: string
): string {
    var matchId = nk.matchCreate("paper-io", {});
    return JSON.stringify({ match_id: matchId });
};
