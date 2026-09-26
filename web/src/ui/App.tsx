import {Joystick} from "./joystick";
import {DeathSkulls} from "./death-skulls";
import {CapturePopups} from "./capture-popups";
import {BugReportButton} from "./bug-report-button";
import {UrlParamsHelp} from "./url-params-help";

export function App({ autoplay = false }: { autoplay?: boolean }) {
    return (
        <>
            {!autoplay && <Joystick />}
            <DeathSkulls />
            <CapturePopups />
            <BugReportButton />
            <UrlParamsHelp />
        </>
    );
}
