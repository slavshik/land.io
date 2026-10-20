import {Joystick} from "../../features/controls";
import {CollectCounter} from "../../features/collectibles";
import {Leaderboard} from "../../features/leaderboard";
import {BugReportButton} from "../../features/bug-report";
import {UrlParamsHelp} from "../../features/url-help";
import {Lobby, GameOver, lobbyPhase} from "../../features/lobby";
import {NameTags} from "../../features/players";
import {CapturePopups} from "../../features/zones";
import {Minimap} from "../../features/minimap";
import {KillBanner} from "../../features/kills";
import {currentLevel, LevelHud, LevelResult, PauseMenu, TutorialHint} from "../../features/levels";
import {GlobeScreen} from "../../features/globe";
import {ReviveOffer} from "../../features/revive";
import {OnlineHud, RanksPanel} from "../../features/online";

export function App({ autoplay = false }: { autoplay?: boolean }) {
    return (
        <>
            {!autoplay && lobbyPhase.value === "playing" && <Joystick />}
            <NameTags />
            <CapturePopups />
            <Leaderboard />
            {lobbyPhase.value === "playing" && <CollectCounter />}
            <LevelHud />
            <OnlineHud />
            <TutorialHint />
            <Minimap />
            <KillBanner />
            <Lobby />
            {/* A level's runs end on its fill screen instead. */}
            {!currentLevel.value && <GameOver />}
            <LevelResult />
            <PauseMenu />
            <ReviveOffer />
            <GlobeScreen />
            <RanksPanel />
            <BugReportButton />
            <UrlParamsHelp />
        </>
    );
}
