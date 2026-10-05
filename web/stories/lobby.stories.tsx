import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, waitFor } from "storybook/test";
import { Lobby } from "../src/features/lobby/lobby";
import { GameOver } from "../src/features/lobby/game-over";
import { Logo } from "../src/features/lobby/logo";
import { lobbyPhase } from "../src/features/lobby/phase";
import { gameOver } from "../src/features/lobby/life-stats";
import { playerName } from "../src/core/identity/names";
import { joined, menu } from "./fixtures";

const meta = {
    title: "Lobby/Screens",
    parameters: {
        docs: {
            description: {
                component:
                    "Real lobby and death cards. Play logs an action and leaves the screen; use Remount to try again."
            }
        }
    }
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const Start: Story = {
    beforeEach: () => {
        lobbyPhase.value = "lobby";
    },
    render: () => <Lobby />
};
export const EnterNameAndPlay: Story = {
    ...Start,
    play: async ({ canvas }) => {
        const input = canvas.getByRole("textbox", { name: "Your name" });
        await userEvent.clear(input);
        await userEvent.type(input, "Żółw 東京{Enter}");
        await expect(joined).toHaveBeenCalledWith("lobby");
        await expect(playerName.value).toBe("Żółw 東京");
        await expect(canvas.queryByTestId("lobby")).not.toBeInTheDocument();
    }
};
export const AnimatedLogo: Story = {
    render: () => (
        <div className="workshop-center">
            <Logo />
        </div>
    )
};
function death(cause: "cut" | "self") {
    lobbyPhase.value = "over";
    gameOver.value = {
        cause,
        killerName: "Żółw • 東京",
        killerColor: 0xff6fae,
        bestShare: 0.426,
        kills: 4,
        skulls: 12,
        coins: 250,
        aliveMs: 123000
    };
}
export const CutByOpponent: Story = { beforeEach: () => death("cut"), render: () => <GameOver /> };
export const SelfIntersection: Story = {
    beforeEach: () => death("self"),
    render: () => <GameOver />
};
export const PlayAgain: Story = {
    ...CutByOpponent,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "PLAY AGAIN" }));
        await expect(joined).toHaveBeenCalledWith("over");
    }
};
export const ReturnToMenu: Story = {
    ...SelfIntersection,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "MENU" }));
        await waitFor(() => expect(lobbyPhase.value).toBe("lobby"));
        await expect(menu).toHaveBeenCalledWith("over");
    }
};
