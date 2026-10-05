import type { Meta, StoryObj } from "@storybook/preact-vite";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { userEvent, expect, waitFor } from "storybook/test";
import { CloudCurtain } from "../src/shared/ui/cloud-curtain";
import { WorkshopEnvironment } from "./workshop";
export default { title: "Workshop/Testing tools" } satisfies Meta;
type Story = StoryObj;
function Guide() {
    const { locale, sound } = useContext(WorkshopEnvironment);
    const audio = useRef<AudioContext | null>(null);
    const [status, setStatus] = useState("Ready");
    useEffect(
        () => () => {
            void audio.current?.close();
        },
        []
    );
    async function probe() {
        if (sound !== "enabled") {
            setStatus("Muted");
            return;
        }
        const context = (audio.current ??= new AudioContext());
        await context.resume();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 440;
        gain.gain.setValueAtTime(0.05, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.15);
        oscillator.connect(gain).connect(context.destination);
        oscillator.onended = () => {
            oscillator.disconnect();
            gain.disconnect();
        };
        oscillator.start();
        oscillator.stop(context.currentTime + 0.15);
        setStatus("Played 150 ms test tone");
    }
    return (
        <div className="workshop-note">
            <h1>UI workshop</h1>
            <p>
                Open any story to use the real component. Controls edit inputs; Actions records
                callbacks; Interactions replays assertions. Remount restarts entry animations and
                fixtures.
            </p>
            <p>
                Use the viewport toolbar for phone and desktop sizes. Motion slows or pauses CSS and
                Web Animations. JavaScript timers, countdowns and canvas animations keep real time.
                Use the browser's reduced-motion emulation to test the application's reduced-motion
                support.
            </p>
            <p>
                Locale sets lang and text direction: {locale}. Existing game copy remains English
                until the i18n service is added. Long labels and multilingual player names stress
                the current layouts.
            </p>
            <p>
                Sound starts muted. Enable it in the toolbar and press the probe to check browser
                audio unlocking. This is a workshop tone, not a game sound. Connect future
                translation and audio providers in stories/workshop.tsx.
            </p>
            <button onClick={() => void probe()}>Test audio</button>
            <p role="status">{status}</p>
        </div>
    );
}
export const GuideAndAudioProbe: Story = {
    render: () => <Guide />,
    play: async ({ canvas, globals }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Test audio" }));
        await waitFor(() =>
            expect(canvas.getByRole("status")).toHaveTextContent(
                globals.sound === "enabled" ? "Played 150 ms test tone" : "Muted"
            )
        );
    }
};
function CurtainDemo() {
    const host = useRef<HTMLDivElement>(null);
    const curtain = useRef<CloudCurtain | null>(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const el = host.current!;
        curtain.current = new CloudCurtain(el);
        return () => {
            for (const animation of el.getAnimations({ subtree: true })) animation.cancel();
            el.replaceChildren();
            curtain.current = null;
        };
    }, []);
    async function replay() {
        setBusy(true);
        const c = curtain.current;
        await c?.close();
        await c?.open();
        setBusy(false);
    }
    return (
        <>
            <div className="workshop-center">
                <h1>Cloud transition</h1>
            </div>
            <div ref={host} />
            <div className="workshop-controls">
                <button disabled={busy} onClick={() => void replay()}>
                    Replay clouds
                </button>
            </div>
        </>
    );
}
export const CloudTransition: Story = {
    render: () => <CurtainDemo />,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Replay clouds" }));
        await expect(canvas.getByTestId("cloud-curtain")).toBeVisible();
        await waitFor(() => expect(canvas.getByTestId("cloud-curtain")).not.toBeVisible(), {
            timeout: 6000
        });
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "Replay clouds" })).toBeEnabled()
        );
    }
};
