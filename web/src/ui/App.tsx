import {Joystick} from "../input/joystick";
import {DeathSkulls} from "./death-skulls";
import {BugReportButton} from "./bug-report-button";

export function App() {
    return (
        <>
            <Joystick />
            <DeathSkulls />
            <BugReportButton />
        </>
    );
}
