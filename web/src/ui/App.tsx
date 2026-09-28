import {Joystick} from "./joystick";
import {DeathSkulls} from "./death-skulls";
import {CapturePopups} from "./capture-popups";
import {Leaderboard} from "./leaderboard";
import {BugReportButton} from "./bug-report-button";
import {UrlParamsHelp} from "./url-params-help";
import {Lobby} from "./lobby";
import {NameTags} from "./name-tags";
import {Minimap} from "./minimap";
import {KillBanner} from "./kill-banner";
import {GameOver} from "./game-over";
import {lobbyPhase} from "../lobby";

export function App({ autoplay = false }: { autoplay?: boolean }) {
    return (
        <>
            {!autoplay && lobbyPhase.value === "playing" && <Joystick />}
            <NameTags />
            <DeathSkulls />
            <CapturePopups />
            <Leaderboard />
            <Minimap />
            <KillBanner />
            <Lobby />
            <GameOver />
            <BugReportButton />
            <UrlParamsHelp />
        </>
    );
}
