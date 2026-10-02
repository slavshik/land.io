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
import {LevelHud, LevelWon, TutorialHint} from "../../features/levels";

export function App({ autoplay = false }: { autoplay?: boolean }) {
    return (
        <>
            {!autoplay && lobbyPhase.value === "playing" && <Joystick />}
            <NameTags />
            <CapturePopups />
            <Leaderboard />
            {lobbyPhase.value === "playing" && <CollectCounter />}
            <LevelHud />
            <TutorialHint />
            <Minimap />
            <KillBanner />
            <Lobby />
            <GameOver />
            <LevelWon />
            <BugReportButton />
            <UrlParamsHelp />
        </>
    );
}
