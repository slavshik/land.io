import {Joystick} from "./joystick";
import {DeathSkulls} from "./death-skulls";
import {CapturePopups} from "./capture-popups";
import {BugReportButton} from "./bug-report-button";

export function App({ autoplay = false }: { autoplay?: boolean }) {
    return (
        <>
            {!autoplay && <Joystick />}
            <DeathSkulls />
            <CapturePopups />
            <BugReportButton />
        </>
    );
}
