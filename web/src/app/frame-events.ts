import { COLLECT_EVENT_STRIDE, E, P, PLAYER_HEADER } from "../core/engine/frame-layout";
import type { FrameMessage } from "../core/engine/worker-bridge";
import { botName } from "../core/identity/names";
import { clearFlights, humanCoins, humanSkulls, launchFlight, pendingCollects } from "../features/collectibles";
import { emitKill } from "../features/kills";
import { updateLeaderboard } from "../features/leaderboard";
import { noteLevelShare, noteTutorialFrame } from "../features/levels";
import { noteCollected, noteKill, noteShare } from "../features/lobby";
import { clearMinimapZone, setMinimapZone } from "../features/minimap";
import { emitCapture } from "../features/zones";

/**
 * Hand each worker frame to the features that keep their own state from it:
 * pickups, minimap zones, the human's capture bursts, life stats and kill
 * banners, and the leaderboard. The bridge keeps the render-side frame state;
 * this is everything else, wired here so the engine layer knows no feature.
 */
export function dispatchFrame(msg: FrameMessage) {
    const headers = msg.headers;
    // Header 0 is the camera-followed player, whose pickups fly to the HUD.
    if (msg.collects) queueCollects(msg.collects, headers ? headers[P.id] : -1);
    if (!headers) return;
    let zoneOff = 0;
    for (let i = 0; i < msg.pCount; i++) {
        const h = i * PLAYER_HEADER;
        const id = headers[h + P.id];
        const zLen = headers[h + P.zoneLen];
        const color = headers[h + P.color];
        if (zLen > 0 && msg.zones) {
            setMinimapZone(id, msg.zones.slice(zoneOff, zoneOff + zLen), color);
            zoneOff += zLen;
        } else if (zLen < 0) {
            clearMinimapZone(id);
        }

        // The camera-followed player is always index 0, including autoplay.
        // Only its captures get a cube burst and a "+X.X%" popup.
        if (i !== 0) continue;
        const gain = headers[h + P.captureShare];
        if (gain > 0) emitCapture(headers[h + P.x], headers[h + P.y], gain, color);
        trackHuman(headers, h, msg.kills ?? null);
    }
    updateLeaderboard(headers, msg.pCount);
}

/**
 * Queue each pickup for its fly-in. Read off every message, not per applied
 * frame: a pickup exists on one tick only, and the ECS may skip a frame.
 * `humanId`'s own pickups are in flight to the HUD from this moment, the same
 * moment `trackHuman` raises their tallies, so a counter never shows one early.
 */
function queueCollects(events: Float32Array, humanId: number) {
    for (let o = 0; o + COLLECT_EVENT_STRIDE <= events.length; o += COLLECT_EVENT_STRIDE) {
        const player = events[o + E.player];
        const kind = events[o + E.kind];
        const toHud = player === humanId;
        if (toHud) launchFlight(kind);
        pendingCollects.push({
            id: events[o + E.id],
            player,
            kind,
            x: events[o + E.x],
            y: events[o + E.y],
            value: events[o + E.value],
            toHud
        });
    }
}

/** The human's kill-list length last frame; its list only grows in a life. */
let humanKills = 0;

/** A new game: nothing carries over from the last one's frames. */
export function resetFrameEvents() {
    humanKills = 0;
    pendingCollects.length = 0;
    clearFlights();
}

/** Feed the human's life stats and raise a kill banner for each new victim. */
function trackHuman(headers: Float32Array, h: number, kills: Uint8Array | null) {
    if (headers[h + P.alive] <= 0) {
        humanKills = 0;
        return;
    }
    noteShare(headers[h + P.zoneShare]);
    noteLevelShare(headers[h + P.zoneShare]);
    noteTutorialFrame(headers[h + P.trailLen], headers[h + P.captureShare]);
    const skulls = headers[h + P.skulls];
    const coins = headers[h + P.coins];
    if (skulls < humanSkulls.peek() || coins < humanCoins.peek()) clearFlights();
    if (skulls !== humanSkulls.peek()) humanSkulls.value = skulls;
    if (coins !== humanCoins.peek()) humanCoins.value = coins;
    noteCollected(skulls, coins);
    const len = headers[h + P.killsLen];
    const off = headers[h + P.killsOffset];
    for (let k = humanKills; k < len && kills; k++) {
        emitKill(botName(kills[off + k]));
        noteKill();
    }
    humanKills = len;
}
