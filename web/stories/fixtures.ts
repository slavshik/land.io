import { batch } from "@preact/signals";
import { fn } from "storybook/test";
import { playerName } from "../src/core/identity/names";
import {
    lobbyPhase,
    setJoinHandler,
    setMenuHandler,
    setSceneCover
} from "../src/features/lobby/phase";
import { gameOver } from "../src/features/lobby/life-stats";
import {
    currentLevel,
    levelBanked,
    levelResult,
    levelShare,
    levelStart
} from "../src/features/levels/level-state";
import { LEVELS } from "../src/features/levels/level-table";
import { startTutorial } from "../src/features/levels/tutorial";
import { resetWinCelebration } from "../src/features/levels/win-celebration";
import { progress } from "../src/features/levels/progress";
import { chooseRevive } from "../src/features/revive/state";
import { lastHaul, wallet } from "../src/features/shop/wallet";
import { parseProfile, profile } from "../src/features/shop/profile";
import { humanCoins, humanSkulls, clearFlights } from "../src/features/collectibles/collect-events";
import { leaderboard, leaderId, playersOnField } from "../src/features/leaderboard/standings";
import { killBanner } from "../src/features/kills/kill-events";
import { clearCaptures } from "../src/features/zones/capture-events";
import { minimapZones } from "../src/features/minimap/minimap-data";
import { globeFocus, globeDived, setGlobePlayHandler } from "../src/features/globe/globe-state";

export const joined = fn().mockName("join game");
export const menu = fn().mockName("back to menu");
export const globePlayed = fn().mockName("play selected country");
export const level = LEVELS[0];

/** Reset real UI stores; no worker, simulation, ads or network reports. */
export function resetFixtures() {
    joined.mockClear();
    menu.mockClear();
    globePlayed.mockClear();
    setJoinHandler(joined);
    setMenuHandler(menu);
    setGlobePlayHandler(globePlayed);
    setSceneCover(change => change());
    batch(() => {
        lobbyPhase.value = "playing";
        playerName.value = "Player";
        gameOver.value = null;
        currentLevel.value = null;
        levelResult.value = null;
        levelBanked.value = 0.25;
        levelStart.value = 0.05;
        levelShare.value = 0.15;
        startTutorial(false);
        resetWinCelebration();
        chooseRevive("decline");
        profile.value = parseProfile(null);
        wallet.value = { v: 1, coins: 1000, skulls: 100 };
        lastHaul.value = null;
        progress.value = { v: 3, unlocked: 3, fill: { 1: 1, 2: 0.35 } };
        humanCoins.value = 12;
        humanSkulls.value = 3;
        clearFlights();
        leaderboard.value = [];
        playersOnField.value = 0;
        leaderId.value = -1;
        killBanner.value = null;
        clearCaptures();
        minimapZones.clear();
        globeFocus.value = 2;
        globeDived.value = false;
    });
    // Preserve only keys the workshop can write; never clear unrelated storage.
    const keys = ["paperio.profile", "paperio.wallet", "paperio.progress", "paper-io:name"];
    const saved = keys.map(key => [key, localStorage.getItem(key)] as const);
    return () => {
        chooseRevive("decline");
        startTutorial(false);
        for (const [key, value] of saved) {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        }
    };
}
