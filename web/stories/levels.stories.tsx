import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, waitFor } from "storybook/test";
import { LevelHud } from "../src/features/levels/level-hud";
import { PauseMenu } from "../src/features/levels/pause-menu";
import { LevelResult } from "../src/features/levels/level-result";
import { TutorialHint } from "../src/features/levels/tutorial-hint";
import { currentLevel, levelResult, levelShare } from "../src/features/levels/level-state";
import { tutorialStep } from "../src/features/levels/tutorial";
import { winCardShown } from "../src/features/levels/win-celebration";
import { lobbyPhase } from "../src/features/lobby/phase";
import { lastHaul } from "../src/features/shop/wallet";
import { level, joined, menu } from "./fixtures";

const meta = {
    title: "Levels/Overlays",
    beforeEach: () => {
        currentLevel.value = level;
    }
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const ProgressHud: Story = {
    render: () => (
        <>
            <LevelHud />
            <div className="workshop-controls">
                <button
                    onClick={() => {
                        levelShare.value = Math.min(0.425, levelShare.value + 0.05);
                    }}
                >
                    Capture land
                </button>
            </div>
        </>
    )
};
export const PauseAndResume: Story = {
    render: () => (
        <>
            <LevelHud />
            <PauseMenu />
        </>
    ),
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Pause" }));
        await waitFor(() => expect(canvas.getByTestId("pause-menu")).toBeVisible());
        await userEvent.click(canvas.getByRole("button", { name: "RESUME" }));
        await expect(lobbyPhase.value).toBe("playing");
        await expect(canvas.queryByTestId("pause-menu")).not.toBeInTheDocument();
    }
};
export const Paused: Story = {
    beforeEach: () => {
        lobbyPhase.value = "paused";
    },
    render: () => <PauseMenu />
};
export const ExitPausedLevel: Story = {
    ...Paused,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "EXIT" }));
        await expect(menu).toHaveBeenCalledWith("paused");
    }
};
function result(won: boolean, self = false) {
    lobbyPhase.value = won ? "won" : "over";
    winCardShown.value = true;
    levelResult.value = {
        level,
        before: 0.25,
        after: won ? 1 : 0.62,
        won,
        conquered: won,
        cause: won
            ? undefined
            : { killerName: self ? null : "Long opponent name 東京", killerColor: 0xff6fae }
    };
}
export const Conquered: Story = { beforeEach: () => result(true), render: () => <LevelResult /> };
export const PartialCapture: Story = {
    beforeEach: () => result(false),
    render: () => <LevelResult />
};
export const SelfCrash: Story = {
    beforeEach: () => result(false, true),
    render: () => <LevelResult />
};
/** The collecting step: the run's pickups fly into the wallet panel. The
 *  wallet already holds them, as `bank` leaves it. */
export const CollectHaul: Story = {
    beforeEach: () => {
        result(false);
        lastHaul.value = { coins: 23, skulls: 4 };
    },
    render: () => <LevelResult />,
    play: async ({ canvas }) => {
        await expect(canvas.getByTestId("haul-coins")).toHaveTextContent("23");
        await expect(canvas.getByTestId("haul-wallet-coins")).toHaveTextContent("977");
        await waitFor(() => expect(canvas.getByTestId("haul-wallet-coins")).toHaveTextContent("1000"), {
            timeout: 10000
        });
        await expect(canvas.getByTestId("haul-wallet-skulls")).toHaveTextContent("100");
        await expect(canvas.getByTestId("haul-skulls")).toHaveTextContent("0");
    }
};
export const FillAnimationAndNext: Story = {
    ...Conquered,
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByTestId("level-fill")).toHaveTextContent("100%"), {
            timeout: 15000
        });
        await userEvent.click(canvas.getByRole("button", { name: "NEXT LEVEL" }));
        await expect(joined).toHaveBeenCalledWith("won");
    }
};
export const Tutorial: Story = {
    beforeEach: () => {
        tutorialStep.value = "steer";
    },
    render: () => (
        <>
            <TutorialHint />
            <div className="workshop-controls">
                {(["steer", "leave", "return", "goal"] as const).map(step => (
                    <button
                        key={step}
                        onClick={() => {
                            tutorialStep.value = step;
                        }}
                    >
                        {step}
                    </button>
                ))}
            </div>
        </>
    ),
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "return" }));
        await expect(canvas.getByTestId("tutorial-hint")).toHaveTextContent("BACK TO YOUR LAND!");
        await userEvent.click(canvas.getByRole("button", { name: "goal" }));
        await expect(canvas.getByTestId("tutorial-hint")).toHaveTextContent("50%");
    }
};
