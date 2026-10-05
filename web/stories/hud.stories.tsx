import type { Meta, StoryObj } from "@storybook/preact-vite";
import { useEffect } from "preact/hooks";
import { userEvent, expect, mocked, waitFor } from "storybook/test";
import { CollectCounter } from "../src/features/collectibles/collect-counter";
import { humanCoins, humanSkulls } from "../src/features/collectibles/collect-events";
import { Leaderboard } from "../src/features/leaderboard/leaderboard";
import { leaderboard, leaderId, playersOnField } from "../src/features/leaderboard/standings";
import { KillBanner } from "../src/features/kills/kill-banner";
import { killBanner } from "../src/features/kills/kill-events";
import { CapturePopups } from "../src/features/zones/capture-popups";
import { captureEvents } from "../src/features/zones/capture-events";
import { NameTags, updateNameTags } from "../src/features/players/name-tags";
import { Minimap, setMinimapWorld, updateMinimap } from "../src/features/minimap/minimap";
import { setMinimapZone } from "../src/features/minimap/minimap-data";
import { worldToScreen } from "../src/core/scene/world-to-screen";
import { P, PLAYER_HEADER } from "../src/core/engine/frame-layout";

const meta = {
    title: "HUD/Elements",
    beforeEach: () => {
        mocked(worldToScreen).mockImplementation((x, y) => ({
            x: innerWidth / 2 + x,
            y: innerHeight * 0.65 + y
        }));
    }
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
function standings(you = 1) {
    playersOnField.value = 12;
    leaderboard.value = [1, 2, 3, 4, 5, ...(you > 5 ? [you] : [])].map(rank => ({
        id: rank,
        rank,
        name: rank === you ? "Żółw 東京 مرحبا" : `Opponent ${rank}`,
        share: 0.3 / rank,
        color: [0x19c3f0, 0xff6fae, 0xffd400][rank % 3],
        isYou: rank === you
    }));
}
export const Standings: Story = { beforeEach: () => standings(), render: () => <Leaderboard /> };
export const OutsideTopFive: Story = {
    beforeEach: () => standings(8),
    render: () => <Leaderboard />
};
export const SoloPlayer: Story = {
    beforeEach: () => {
        standings();
        leaderboard.value = leaderboard.value.slice(0, 1);
        playersOnField.value = 1;
    },
    render: () => <Leaderboard />
};
export const PickupCounters: Story = {
    render: () => (
        <>
            <CollectCounter />
            <div className="workshop-controls">
                <button
                    onClick={() => {
                        humanCoins.value += 5;
                    }}
                >
                    Collect coins
                </button>
                <button
                    onClick={() => {
                        humanSkulls.value++;
                    }}
                >
                    Collect skull
                </button>
            </div>
        </>
    ),
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Collect coins" }));
        await expect(canvas.getByTestId("coins")).toHaveTextContent("17");
        await userEvent.click(canvas.getByRole("button", { name: "Collect skull" }));
        await expect(canvas.getByTestId("skulls")).toHaveTextContent("4");
    }
};
function kill(combo: number) {
    killBanner.value = { id: (killBanner.value?.id ?? 0) + 1, victim: "Żółw 東京", combo };
}
export const KillAnimation: Story = {
    render: () => (
        <>
            <KillBanner />
            <div className="workshop-controls">
                <button onClick={() => kill(1)}>Replay kill</button>
                <button onClick={() => kill(3)}>Replay combo</button>
            </div>
        </>
    ),
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Replay combo" }));
        await expect(canvas.getByTestId("kill-combo")).toHaveTextContent("×3");
        await waitFor(() => expect(canvas.queryByTestId("kill-banner")).not.toBeInTheDocument(), {
            timeout: 5000
        });
    }
};
export const CaptureAnimation: Story = {
    render: () => (
        <>
            <CapturePopups />
            <div className="workshop-controls">
                <button
                    onClick={() => {
                        captureEvents.value = [
                            { id: performance.now(), worldX: 0, worldY: 0, gain: 0.031 },
                            { id: performance.now() + 1, worldX: 0, worldY: 0, gain: 0.0003 }
                        ];
                    }}
                >
                    Replay capture
                </button>
            </div>
        </>
    ),
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Replay capture" }));
        await waitFor(() => expect(canvas.getByText("+3.1%")).toBeVisible());
        await waitFor(() => expect(canvas.getByText("+<0.1%")).toBeVisible());
        await waitFor(() => expect(canvas.queryAllByTestId("capture-popup")).toHaveLength(0), {
            timeout: 5000
        });
    }
};
function FrameOverlays({ names = false }: { names?: boolean }) {
    useEffect(() => {
        const headers = new Float32Array(2 * PLAYER_HEADER);
        for (let i = 0; i < 2; i++) {
            const h = i * PLAYER_HEADER;
            headers[h + P.id] = i + 1;
            headers[h + P.alive] = 1;
            headers[h + P.color] = i ? 0xff6fae : 0x19c3f0;
            headers[h + P.x] = i ? 60 : -60;
            headers[h + P.y] = i ? -70 : 0;
        }
        leaderId.value = 1;
        setMinimapWorld(100, [-100, -100, 100, -100, 100, 100, -100, 100]);
        setMinimapZone(1, new Float32Array([-95, -80, 0, -80, 0, 40, -95, 40]), 0x19c3f0);
        setMinimapZone(2, new Float32Array([20, -95, 90, -95, 90, 40, 20, 40]), 0xff6fae);
        const draw = () => {
            if (names) updateNameTags(headers, 2);
            else updateMinimap(headers, 2, () => new Float32Array([0, 0, 15, 30, 60, 40]));
        };
        const timer = setInterval(draw, 100);
        return () => clearInterval(timer);
    }, [names]);
    return names ? <NameTags /> : <Minimap />;
}
export const PlayerNames: Story = {
    render: () => <FrameOverlays names />,
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getAllByTestId("name-tag")).toHaveLength(2));
        await expect(canvas.getByText("Player")).toBeVisible();
    }
};
export const FieldMinimap: Story = {
    render: () => <FrameOverlays />,
    play: async ({ canvas }) => {
        await expect(canvas.getByTestId("minimap")).toBeVisible();
    }
};
