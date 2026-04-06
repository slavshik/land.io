import {Joystick} from "../input/joystick";
import {DeathSkulls} from "./death-skulls";
import {CapturePopups} from "./capture-popups";
import {BugReportButton} from "./bug-report-button";

export function App() {
    return (
        <>
            <Joystick />
            <DeathSkulls />
            <CapturePopups />
            <BugReportButton />
        </>
    );
}
