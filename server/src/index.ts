// Paper.io Nakama Server — Entry Point
//
// Architecture: Server-Validated Deterministic Simulation
// Server relays inputs, does NOT run game physics.
// Each client runs identical WASM engine with same inputs.
//
// File order matters — goja executes as concatenated scripts.
/// <reference path="opcodes.ts" />
/// <reference path="types.ts" />
/// <reference path="protocol.ts" />
/// <reference path="match-handlers.ts" />
/// <reference path="rpc.ts" />

function InitModule(
    _ctx: nkruntime.Context,
    logger: nkruntime.Logger,
    _nk: nkruntime.Nakama,
    initializer: nkruntime.Initializer
) {
    initializer.registerMatch("paper-io", {
        matchInit,
        matchJoinAttempt,
        matchJoin,
        matchLeave,
        matchLoop,
        matchTerminate,
        matchSignal,
    });

    initializer.registerRpc("create_match", rpcCreateMatch);

    logger.info("Paper.io match handler registered");
}

!InitModule;
