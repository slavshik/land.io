import { effect } from "@preact/signals";
import * as THREE from "three";
import { entitySyncSystem } from "../core/ecs/entity-sync";
import { getCameraTargetPosition } from "../core/ecs/camera-target";
import { wasmSyncSystem } from "../core/ecs/wasm-sync";
import { GameWorld } from "../core/ecs/world";
import { DEFAULT_FIELD, SQUARE_FIELD, loadFieldOutline, toGameOutline } from "../core/engine/level-field";
import { P, PLAYER_HEADER } from "../core/engine/frame-layout";
import { setOwnerGrid } from "../core/engine/owner-grid";
import {
    attachWorkerHandlers,
    createFrameState,
    LevelState,
    loadLevel,
    resetFrameState,
    waitForReady,
    type ReadyInfo
} from "../core/engine/worker-bridge";
import { playerColor, setHumanColor, setRoomColors } from "../core/identity/colors";
import { botName, displayName, setRoomNames } from "../core/identity/names";
import { listedServers, pickServer } from "../core/net/servers";
import { FollowCamera } from "../core/scene/camera";
import { Renderer } from "../core/scene/renderer";
import { parseGameParams } from "../shared/config/url-params";
import { gamePaused, pause, pausedFor, resume } from "../core/engine/pause";
import { AdService, providerByName, type AdPlacement } from "../core/platform/ads";
import { chooseStorage, initStorage, storageIdToken, storageProvider } from "../core/platform/storage";
import { CloudCurtain } from "../shared/ui/cloud-curtain";
import { initBugReport, triggerBugReport } from "../features/bug-report";
import { collectibleRenderSystem, humanCoins, humanSkulls } from "../features/collectibles";
import { bank, humanLookColour } from "../features/shop";
import { bindDevKeyboard, bindKeyboard, joystickDirection, keyboardDirection } from "../features/controls";
import { deathDetectionSystem, deathEffectsSystem, deathFadeSystem } from "../features/death";
import { killTailRenderSystem, killTailSyncSystem } from "../features/kills";
import {
    attemptGain,
    currentLevel,
    REVIVES_PER_RUN,
    hasConquered,
    levelById,
    levelResult,
    nextLevel,
    noteSteer,
    recordRun,
    resetWinCelebration,
    runTarget,
    startAttempt,
    startWinCelebration,
    winCelebrationSystem,
    type LevelDef
} from "../features/levels";
import { globeDived, globeDrawn, globeFocus, setGlobePlayHandler } from "../features/globe";
import { offerRevive } from "../features/revive";
import {
    endLife,
    lobbyFocus,
    lobbyPhase,
    setJoinHandler,
    setMenuHandler,
    setSceneCover,
    startLife,
    togglePause
} from "../features/lobby";
import { clearMinimapZone, minimapVisible, setMinimapWorld, updateMinimap } from "../features/minimap";
import { netRtt, netStatus, noteGrades, online, onlineHref } from "../features/online";
import { cubeRenderSystem, disposeCube, updateNameTags } from "../features/players";
import { disposeTrail, setTrailWeaveEnabled, trailRenderSystem, trailSyncSystem } from "../features/trails";
import {
    captureBurstSystem,
    clearCaptures,
    cutSparkSystem,
    disposeZone,
    pendingCaptureBursts,
    spawnCaptureBurst,
    zoneGrowthSystem,
    zoneRenderSystem,
    zoneSyncSystem
} from "../features/zones";
import type { FpsMeter as FpsMeterType } from "./debug/fps-meter";
import { dispatchFrame, resetFrameEvents } from "./frame-events";
import { initSentry } from "./sentry";
import { startSnapshotMode } from "./snapshot-mode";
import { warmUpShaders } from "./warm-up";
import { mountUI, showStartupError } from "./ui";

const RESPAWN_DELAY = 1.0;
/** Seconds between the human's death and the game over card: long enough to see it. */
const GAME_OVER_DELAY = 1.0;
/** How fast the game over camera eases toward the bot it follows, per second. */
const LOBBY_CAMERA_EASE = 3;
/** Longest the clouds wait on the globe's first frame before clearing. */
const GLOBE_DRAW_WAIT_MS = 3000;

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

async function start() {
    initSentry();
    const gameParams = parseGameParams();

    const canvas = document.getElementById("game") as HTMLCanvasElement;
    mountUI(!!gameParams.autoplay);
    // Saved data from the chosen provider, before anything below reads it;
    // features update from it as it differs from this browser's (ADR 122).
    await initStorage(await storageProvider(chooseStorage(gameParams.storage, navigator.webdriver)));

    // --- Snapshot mode: skip worker, render from JSON ---
    if (gameParams.snapshotMode) {
        return startSnapshotMode(canvas, gameParams);
    }

    // Every field reaches the worker through `toGameOutline`, once (ADR 99).
    const fieldOutline = toGameOutline(
        await loadFieldOutline(gameParams.field === "square" ? SQUARE_FIELD : DEFAULT_FIELD)
    );
    const worker = new Worker(new URL("../core/engine/game-worker.ts", import.meta.url), { type: "module" });
    // The human's colour, in both threads, from the start and on each change.
    effect(() => {
        const color = humanLookColour.value;
        setHumanColor(color);
        worker.postMessage({ type: "look", color });
    });
    setTrailWeaveEnabled(!!gameParams.weave);
    const world = new GameWorld();
    const frame = createFrameState();

    attachWorkerHandlers(worker, frame, dispatchFrame);

    // Online (ADR 129): the worker plays a room on the game server, and its
    // frames look like the engine's. Who is who, the connection and the
    // player's grades come alongside.
    if (gameParams.online) {
        online.value = true;
        worker.addEventListener("message", (e: MessageEvent) => {
            const msg = e.data;
            if (msg.type === "roster") {
                setRoomNames(msg.players);
                setRoomColors(msg.players);
            } else if (msg.type === "net") {
                netStatus.value = msg.status;
                netRtt.value = msg.rtt;
            } else if (msg.type === "grades") {
                noteGrades(msg.grades, msg.xpGained);
            }
        });
    }
    const onlineSetup = gameParams.online
        ? {
              url: await pickServer(listedServers(gameParams.server, __GAME_SERVERS__, location.hostname)),
              hello: { token: (await storageIdToken()) ?? undefined, name: displayName(), color: humanLookColour.peek() }
          }
        : undefined;
    let ready: ReadyInfo;
    try {
        ready = await waitForReady(worker, gameParams, fieldOutline, onlineSetup);
    } catch (error) {
        if (!gameParams.online) throw error;
        // No server, or it said no: play offline instead of a dead page.
        console.warn("[net] online play unavailable", error);
        location.replace(onlineHref(false, location));
        return;
    }
    // A level brings its own grid; see `enterWorld`.
    let { gridSize, cellSize } = ready;
    const { field } = ready;

    // --- Ads: every ad pauses the game; interstitials are capped (ADR 96) ---
    // An automated browser (the test suite) never asks a real network for ads.
    const adProvider = gameParams.ads ?? (navigator.webdriver && __ADS__ === "adsense" ? "none" : __ADS__);
    // The same clouds hide the seam from the globe's dive into a level.
    const curtain = new CloudCurtain();
    const ads = new AdService(providerByName(adProvider), { hasWon: hasConquered, curtain });
    ads.loadingFinished();
    let wasPlaying = false;
    lobbyPhase.subscribe(phase => {
        const playing = phase === "playing";
        if (playing !== wasPlaying) {
            if (playing) ads.gameplayStart();
            else ads.gameplayStop();
        }
        wasPlaying = playing;
    });
    // A hidden tab holds the game rather than piling up time for later.
    document.addEventListener("visibilitychange", () =>
        document.hidden ? pause("hidden") : resume("hidden")
    );

    // The start screen shows the globe's sky, with no game behind it: the
    // start-up game is parked and not ticked until Play, which opens the
    // globe on the furthest level open. Autoplay and `?play` skip it for
    // endless play; `?level` goes straight into a level.
    // Online play is endless and respawns like `?play`; it has no levels.
    const useLobby =
        !gameParams.online && (gameParams.level !== undefined || (!gameParams.autoplay && !gameParams.play));
    if (useLobby) {
        worker.postMessage({ type: "leave" });
        globeFocus.value = nextLevel().id;
    } else {
        lobbyPhase.value = "playing";
    }

    const renderer = new Renderer(
        canvas,
        gridSize,
        cellSize,
        gameParams.preserveBuffer,
        !!gameParams.cells,
        field
    );
    const scene = renderer.scene;
    // Dynamic resolution, except under test automation: a software-rendered
    // browser would step it down and change what screenshots compare.
    const adaptResolution = !navigator.webdriver && !gameParams.preserveBuffer;
    const followCam = new FollowCamera(window.innerWidth / window.innerHeight, cellSize);

    // --- Bug report ---
    let fpsFrames = 0;
    let fpsLastTime = performance.now();
    let fpsValue = 60;

    initBugReport({
        canvas,
        worker,
        getDebugInfo: () => ({
            playerCount: frame.pCount,
            alive: frame.alive,
            fps: fpsValue,
            userAgent: navigator.userAgent,
            screen: `${window.innerWidth}x${window.innerHeight}`,
            pixelRatio: window.devicePixelRatio,
            timestamp: new Date().toISOString()
        }),
        forceRender: () => renderer.render(followCam.camera)
    });

    // --- Keyboard shortcuts ---
    setMinimapWorld(gridSize * cellSize * 0.5, field);
    bindKeyboard({
        toggleMinimap: () => (minimapVisible.value = !minimapVisible.value),
        requestSnapshot: () => worker.postMessage({ type: "snapshot" }),
        reportBug: triggerBugReport,
        togglePause: () => {
            // The pause menu belongs to campaign levels. A modal or revive
            // must finish before Escape can change the underlying phase.
            if (currentLevel.peek() && !gamePaused.peek()) togglePause();
        }
    });

    // --- Debug-only (`__DEBUG__`): fps meter + ray debug ---
    let fpsMeter: FpsMeterType | null = null;
    let devRayDebugSystem: ((world: GameWorld) => void) | null = null;
    let devWaypointSystem: (() => void) | null = null;

    if (__DEBUG__) {
        const { FpsMeter } = await import("./debug/fps-meter");
        fpsMeter = new FpsMeter();

        // Hide FPS meter when game is paused (e.g. bug report modal)
        gamePaused.subscribe(paused => fpsMeter?.setVisible(!paused));

        const rayMod = await import("./debug/ray-debug");
        rayMod.initRayDebug(scene);
        devRayDebugSystem = world => rayMod.rayDebugSystem(world, !!gameParams.autoplay);

        if (gameParams.waypoints) {
            const waypointMod = await import("./debug/waypoint-debug");
            waypointMod.initWaypointDebug(scene, cellSize);
            devWaypointSystem = () => waypointMod.updateWaypointDebug(frame.waypoints, cellSize);
        }

        bindDevKeyboard({
            toggleRays: () => rayMod.setRaysVisible(!rayMod.isRaysVisible())
        });
    }

    // --- Game loop ---
    let respawnTimer = -1;
    let lobbyTimer = -1;
    /** The player the lobby camera follows, until it dies. */
    let lobbyFollowId = -1;
    let camReady = false;
    /** Shader programs compiled up front, once the first frame's systems
     *  have built their meshes. See `warmUpShaders`. */
    let shadersWarm = false;
    const timer = new THREE.Timer();

    // Real time that has elapsed but not yet been handed to the simulation.
    // Ticks are gated on frame.ticksInFlight, so on any
    // frame where the previous tick has not come back we must carry that
    // frame's time forward instead of discarding it — otherwise the sim
    // silently falls behind the wall clock and the game runs in slow motion
    // while rAF, and therefore the FPS counter, stays at 60.
    let pendingDt = 0;
    /** Last simulation frame whose state has been pushed into the ECS. */
    let appliedSeq = -1;
    /** Player `i`'s trail as last synced, for the minimap. */
    const minimapTrail = (i: number) => {
        const h = frame.headers;
        const eid = h ? world.eidOf(h[i * PLAYER_HEADER + P.id]) : undefined;
        return eid === undefined ? undefined : world.trailData.get(eid);
    };
    /** Reused so the camera update does not allocate a Vector3 every frame. */
    const camVec = new THREE.Vector3();

    /** The field's box: what a level's opening view frames. Game x, y map
     *  to scene x, z. */
    const fieldCentre = new THREE.Vector3();
    let fieldExtent = 0;
    function frameField(outline: ArrayLike<number>) {
        let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let i = 0; i + 1 < outline.length; i += 2) {
            minX = Math.min(minX, outline[i]);
            maxX = Math.max(maxX, outline[i]);
            minY = Math.min(minY, outline[i + 1]);
            maxY = Math.max(maxY, outline[i + 1]);
        }
        if (minX > maxX) {
            // No outline: the square grid.
            const half = gridSize * cellSize * 0.5;
            [minX, maxX, minY, maxY] = [-half, half, -half, half];
        }
        fieldCentre.set((minX + maxX) / 2, 0, (minY + maxY) / 2);
        fieldExtent = Math.max(maxX - minX, maxY - minY);
    }
    frameField(field);

    // --- Levels ---
    /** A level is being built: no ticks, and the old game's frames mean nothing. */
    let levelLoading = false;
    /** The game's canvas is hidden while the globe is up. */
    let canvasHidden = false;

    /**
     * Swap the scene over to a freshly built game: its grid and outline, and
     * no trace of the last game's players beyond those it still has. Player
     * IDs restart at 1, so the rest keep their meshes and materials (no
     * shader compiles) and simply take the new game's state.
     */
    function enterWorld(next: ReadyInfo) {
        gridSize = next.gridSize;
        cellSize = next.cellSize;
        frameField(next.field);
        renderer.setField(gridSize, cellSize, next.field);
        setMinimapWorld(gridSize * cellSize * 0.5, next.field);
        for (const id of world.playerIds()) {
            if (id <= next.playerCount) continue;
            const eid = world.eidOf(id);
            if (eid !== undefined) {
                disposeCube(world, eid, scene);
                disposeTrail(world, eid, scene);
                disposeZone(world, eid, scene);
            }
            world.removePlayer(id);
            clearMinimapZone(id);
        }
        resetFrameState(frame);
        appliedSeq = -1;
        // Frame numbers start over with the new game; a decision from the
        // last one must not hide this one's downed frames.
        downDecidedAt = -1;
        resetFrameEvents();
        clearCaptures();
        respawnTimer = -1;
        lobbyTimer = -1;
        lobbyFollowId = -1;
    }

    /** `cover`, when given, is the clouds closing over the dived globe: the level
     *  loads behind them, and once the screen is covered the globe goes and the
     *  level comes in, so only one canvas is ever on screen. */
    async function startLevel(def: LevelDef, cover?: Promise<void>) {
        levelLoading = true;
        // `?winShare` and `?coinShare` stand in for the level's own, in tests and tuning.
        const level = {
            ...def,
            winShare: gameParams.winShare ?? def.winShare,
            coinShare: gameParams.coinShare ?? def.coinShare
        };
        startAttempt(level);
        try {
            // The country's own outline; the old disc or square if it will not load.
            const outline = await loadFieldOutline(level).catch(() =>
                loadFieldOutline(level.field === "square" ? SQUARE_FIELD : DEFAULT_FIELD)
            );
            const next = await loadLevel(
                worker,
                {
                    bots: gameParams.levelBots ?? level.bots,
                    gridSize: level.gridSize,
                    cellSize,
                    autoplay: gameParams.autoplay,
                    // What is left of the country, after the runs before.
                    winShare: runTarget(level),
                    botRespawns: level.botRespawns,
                    coinShare: level.coinShare,
                    revives: REVIVES_PER_RUN
                },
                toGameOutline(outline)
            );
            if (cover) {
                await cover;
                globeDived.value = false;
            }
            enterWorld(next);
            renderer.setGround(def.ground);
        } catch (error) {
            console.error("Level failed to load", error);
            introFromDive = false;
            globeDived.value = false;
            lobbyPhase.value = "lobby";
            if (cover) void cover.then(whenGlobeDrawn).then(() => curtain.open());
        } finally {
            levelLoading = false;
        }
    }

    /** The globe has drawn its first frame since coming on screen; or a
     *  while has passed (its countries still loading), so the clouds over the
     *  switch never stay. */
    function whenGlobeDrawn(): Promise<void> {
        return new Promise(resolve => {
            let stop: (() => void) | undefined;
            const done = () => {
                clearTimeout(timer);
                stop?.();
                stop = undefined;
                resolve();
            };
            const timer = setTimeout(done, GLOBE_DRAW_WAIT_MS);
            stop = globeDrawn.subscribe(drawn => drawn && queueMicrotask(done));
        });
    }

    /** A switch from a level to the globe: clouds close, `change` swaps the
     *  scene behind it, and it clears once the globe is drawn. */
    async function cloudsToGlobe(change: () => void) {
        await curtain.close();
        change();
        await whenGlobeDrawn();
        void curtain.open();
    }

    /** The clouds came from the globe's dive: they clear as the level's intro
     *  starts. */
    let introFromDive = false;
    /** The life's pickups are in the wallet; one bank per life. */
    let lifeBanked = true;
    const bankLife = () => {
        if (lifeBanked) return;
        lifeBanked = true;
        bank(humanCoins.peek(), humanSkulls.peek());
    };

    /** An interstitial, if the cap allows, before `then`. The joining phase
     *  holds behind it, as it does behind a loading level. */
    async function afterAd(placement: AdPlacement, then: () => void) {
        levelLoading = true;
        await ads.interstitial(placement);
        levelLoading = false;
        then();
    }

    /** Frames up to this one may still say the human is downed: they were
     *  ticked before the decision reached the worker. Reset with each new
     *  game (`enterWorld`), whose frames count from 0 again. */
    let downDecidedAt = -1;

    /**
     * The human is downed with a revive left (ADR 97): the game holds while
     * the player chooses. Watching the ad to its end revives; declining,
     * the countdown running out, an ad cut short or none to show is the
     * death it would have been.
     */
    async function decideDown() {
        pause("revive");
        let revived = false;
        try {
            if (ads.rewardedReady() && (await offerRevive()) === "watch") {
                revived = (await ads.rewarded("revive")).rewarded;
            }
        } finally {
            worker.postMessage({ type: revived ? "revive" : "finishDeath" });
            downDecidedAt = frame.seq + frame.ticksInFlight;
            resume("revive");
        }
    }

    if (useLobby) {
        // Play again after a death starts another run of the level. Play on
        // the start screen, and Next after a conquest, open the globe on the
        // furthest level open, which after a conquest is the next.
        setJoinHandler(from => {
            const retry = from === "over" ? currentLevel.peek() : null;
            if (retry) {
                void afterAd("level-retry", () => void startLevel(retry));
                return;
            }
            const openGlobe = () => {
                globeFocus.value = nextLevel().id;
                lobbyPhase.value = "globe";
            };
            if (from !== "won") {
                openGlobe();
                return;
            }
            // From the won level to the globe, behind the clouds the ad (if
            // any) already brought down. The joining phase holds meanwhile.
            levelLoading = true;
            void ads
                .interstitial("level-complete", { stayCovered: true })
                .then(() =>
                    cloudsToGlobe(() => {
                        levelLoading = false;
                        openGlobe();
                    })
                );
        });
        setSceneCover(change => void cloudsToGlobe(change));
        setGlobePlayHandler(level => {
            lobbyPhase.value = "joining";
            introFromDive = true;
            void startLevel(level, curtain.close());
        });
        // The menu's game is the one just played, with the human parked and
        // the camera back in from the win. Leaving a run from the pause menu
        // banks what it took, as a death would.
        setMenuHandler(from => {
            const level = currentLevel.peek();
            if (from === "paused" && level) {
                recordRun(level, attemptGain(), false);
                bankLife();
            }
            worker.postMessage({ type: "leave" });
            resetWinCelebration();
            globeFocus.value = nextLevel().id;
        });
        if (gameParams.level !== undefined) {
            lobbyPhase.value = "joining";
            void startLevel(levelById(gameParams.level));
        }
    }

    function loop(timestamp: number) {
        requestAnimationFrame(loop);
        timer.update(timestamp);
        // Never negative: a step back in time froze the engine (ADR 117).
        const frameDt = Math.max(0, timer.getDelta());

        if (gamePaused.value) return;

        pendingDt += frameDt;
        // Still capped, so a long stall (backgrounded tab, breakpoint) cannot
        // produce one enormous step that tunnels players through trails.
        const dt = Math.min(pendingDt, 0.05);
        // This frame's own elapsed time, for the purely visual animations that
        // do not wait on a tick. Capped for the same reason `dt` is: coming
        // back to a backgrounded tab must not fling a burst across the map.
        const renderDt = Math.min(frameDt, 0.05);

        // Send input every frame; tick while fewer than two are in flight.
        const joy = joystickDirection.value;
        const kb = keyboardDirection.value;
        const [dx, dy] = joy[0] !== 0 || joy[1] !== 0 ? joy : kb;
        if (!gameParams.autoplay && (dx !== 0 || dy !== 0)) {
            worker.postMessage({ type: "input", angle: Math.atan2(-dy, -dx) });
            noteSteer();
        }
        // Up to two ticks in flight — see FrameState.ticksInFlight. With a
        // strict one-at-a-time gate the worker's reply routinely landed just
        // after the next rAF had already checked, skipping that frame and
        // handing the following tick a doubled dt.
        // A won level holds still behind its card, the globe covers the game,
        // and a loading level has no game yet.
        const phaseNow = lobbyPhase.value;
        if (
            levelLoading ||
            phaseNow === "lobby" ||
            phaseNow === "won" ||
            phaseNow === "globe" ||
            phaseNow === "paused"
        ) {
            pendingDt = 0;
        } else if (frame.ticksInFlight < 2) {
            frame.ticksInFlight++;
            pendingDt = 0;
            worker.postMessage({ type: "tick", dt });
        }

        // Lobby: Play respawns the human; dying shows the game over card.
        if (useLobby) {
            const phase = lobbyPhase.value;
            const level = currentLevel.peek();
            if (phase === "joining" && !levelLoading && frame.alive) {
                // From the globe's dive: open on the whole field, framed as
                // the dive left the country, and come down to the player.
                // The clouds from the dive clear as the intro begins.
                if (introFromDive) {
                    introFromDive = false;
                    followCam.startIntro(fieldCentre, fieldExtent);
                    void curtain.open();
                }
                lobbyPhase.value = "playing";
                startLife();
                lifeBanked = !level;
            } else if (
                phase === "playing" &&
                frame.levelState === LevelState.Down &&
                frame.seq > downDecidedAt &&
                !pausedFor("revive")
            ) {
                void decideDown();
            } else if (phase === "playing" && level && frame.levelState === LevelState.Won) {
                const h = frame.headers;
                levelResult.value = recordRun(level, attemptGain(), true);
                bankLife();
                lobbyPhase.value = "won";
                if (h) {
                    const eid = world.eidOf(h[P.id]);
                    const zone = eid === undefined ? undefined : world.zoneData.get(eid);
                    startWinCelebration([h[P.x], h[P.y]], zone, h[P.color]);
                }
            } else if (phase === "playing" && !frame.alive) {
                if (lobbyTimer < 0) {
                    lobbyTimer = GAME_OVER_DELAY;
                    const killer = frame.killedBy;
                    const killerName = killer > 0 ? botName(killer) : null;
                    endLife(killerName, playerColor(killer));
                    if (level) {
                        const cause = { killerName, killerColor: playerColor(killer) };
                        levelResult.value = { ...recordRun(level, attemptGain(), false), cause };
                        bankLife();
                    }
                }
                lobbyTimer -= renderDt;
                if (lobbyTimer <= 0) {
                    lobbyTimer = -1;
                    lobbyPhase.value = "over";
                }
            }
        } else if (!gameParams.autoplay && !frame.alive) {
            // `?play`: respawn automatically. Autoplay uses the engine's bot
            // respawn timer.
            if (respawnTimer < 0) respawnTimer = RESPAWN_DELAY;
            respawnTimer -= dt;
            if (respawnTimer <= 0) {
                worker.postMessage({ type: "respawn" });
                respawnTimer = -1;
            }
        }

        // While the globe is up the game's canvas is hidden and not drawn:
        // one canvas on screen at a time. After a dive the globe goes once
        // the clouds cover and the level is in, and drawing resumes behind
        // the clouds, so the first frames' uploads happen unseen.
        const globeUp =
            lobbyPhase.value === "globe" ||
            lobbyPhase.value === "lobby" ||
            (lobbyPhase.value === "joining" && globeDived.peek());
        if (globeUp !== canvasHidden) {
            canvasHidden = globeUp;
            canvas.style.visibility = globeUp ? "hidden" : "";
        }
        if (globeUp) return;

        // Render latest frame
        if (!frame.ready || !frame.headers) {
            renderer.render(followCam.camera);
            if (__DEBUG__) fpsMeter?.tick();
            return;
        }

        if (__DEBUG__) fpsMeter?.mark("update");

        // ── ECS pipeline ──────────────────────────────────────
        // Sync only on a genuinely new simulation state. Re-running it on a
        // repeat would overwrite PrevPosition with the current one and destroy
        // the interpolation window — and it was redundant work regardless.
        if (frame.seq !== appliedSeq) {
            appliedSeq = frame.seq;
            // Sampled here rather than every rAF: on a repeat frame the worker
            // did no new work, and counting it again would dilute the average.
            if (__DEBUG__) fpsMeter?.sampleWasm(frame.tickMs, frame.bytes);
            const eidByIndex = entitySyncSystem(world, frame.headers, frame.pCount);
            wasmSyncSystem(frame.headers, frame.pCount, eidByIndex);
            trailSyncSystem(
                world,
                frame.headers,
                frame.pCount,
                eidByIndex,
                frame.trails,
                frame.grooves
            );
            zoneSyncSystem(
                world,
                eidByIndex,
                frame.pendingZones,
                frame.headers,
                frame.pCount,
                frame.pendingCaptures
            );
            killTailSyncSystem(frame.headers, frame.pCount, eidByIndex, frame.kills);
            deathDetectionSystem(world, scene);
        }

        // NOTE: render-side interpolation was tried here and removed — it made
        // motion measurably worse (step-length cv 0.123 -> 0.300) while saving
        // only 0.3pp of stalled frames. Uneven frame arrival is already
        // absorbed by carrying unspent time forward in `pendingDt` above: a
        // late frame produces a proportionally larger step rather than a
        // freeze. See docs/PERF-JITTER.md.
        cubeRenderSystem(world, scene);
        killTailRenderSystem(scene, renderDt);
        trailRenderSystem(world, scene);
        zoneRenderSystem(world, scene);
        // Death effects run off the frame's own time, not the simulation step,
        // so the shards keep tumbling smoothly on frames where no tick landed.
        deathEffectsSystem(scene, renderDt);
        collectibleRenderSystem(scene, frame.collectibles, frame.headers, frame.pCount, renderDt);
        for (const b of pendingCaptureBursts) spawnCaptureBurst(scene, b.worldX, b.worldY, b.color, b.gain);
        pendingCaptureBursts.length = 0;
        followCam.setZoom(winCelebrationSystem(scene, renderDt));
        captureBurstSystem(scene, renderDt);
        cutSparkSystem(scene, frame.headers, renderDt);
        // Advanced last, after the two renderers above have read it: the first
        // frame of a death then draws whole, and no frame draws a fade that has
        // already finished. Captured ground rises on the same terms.
        deathFadeSystem(world, renderDt);
        zoneGrowthSystem(world, renderDt);

        if (__DEBUG__ && devRayDebugSystem) {
            devRayDebugSystem(world);
        }
        if (__DEBUG__ && devWaypointSystem) {
            devWaypointSystem();
        }

        if (__DEBUG__) fpsMeter?.measure("update");

        if (frame.pendingGridData) {
            renderer.updateZoneGrid(frame.pendingGridData);
            setOwnerGrid(frame.pendingGridData, gridSize, cellSize);
            frame.pendingGridData = null;
        }

        const camTarget = getCameraTargetPosition(world);
        if (camTarget) {
            camVec.set(camTarget.x, 0, camTarget.y);
            followCam.update(camVec);
            camReady = true;
        } else if (useLobby && lobbyPhase.value === "over") {
            // Behind the game over card: follow a bot, easing across when it changes.
            const [pick, x, y] = lobbyFocus(frame.headers, frame.pCount, lobbyFollowId);
            if (pick >= 0) {
                lobbyFollowId = pick;
                const k = camReady ? 1 - Math.exp(-LOBBY_CAMERA_EASE * renderDt) : 1;
                camVec.x += (x - camVec.x) * k;
                camVec.z += (y - camVec.z) * k;
                followCam.update(camVec);
                camReady = true;
            }
        }

        if (__DEBUG__) fpsMeter?.mark("render");
        if (!shadersWarm) {
            shadersWarm = true;
            warmUpShaders(renderer, followCam.camera);
        }
        renderer.render(followCam.camera);
        if (adaptResolution) renderer.noteFrame(frameDt);
        // After the render, which has brought the camera's matrices up to date.
        updateNameTags(frame.headers, frame.pCount);
        updateMinimap(frame.headers, frame.pCount, minimapTrail);
        if (__DEBUG__) fpsMeter?.measure("render");
        if (__DEBUG__) fpsMeter?.tick();

        // Lightweight FPS tracking for bug reports
        fpsFrames++;
        const now = performance.now();
        if (now - fpsLastTime >= 1000) {
            fpsValue = fpsFrames;
            fpsFrames = 0;
            fpsLastTime = now;
        }
    }

    // From the first animation frame, whose timestamp is on the timer's clock.
    // Calling it directly with 0 made the first step minus the page's age.
    requestAnimationFrame(loop);
}

start().catch(error => {
    console.error(error);
    showStartupError();
});
