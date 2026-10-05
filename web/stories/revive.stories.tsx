import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, fn, waitFor } from "storybook/test";
import { ReviveOffer } from "../src/features/revive/revive-offer";
import { offerRevive, chooseRevive, reviveOffer } from "../src/features/revive/state";

const chosen = fn().mockName("revive choice (no ad requested)");
const meta = {
    title: "Levels/Revive",
    render: () => <ReviveOffer />,
    beforeEach: () => {
        chosen.mockClear();
        void offerRevive().then(chosen);
        return () => chooseRevive("decline");
    }
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const Countdown: Story = {};
export const Watch: Story = {
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByTestId("revive-watch"));
        await waitFor(() => expect(chosen).toHaveBeenCalledWith("watch"));
        await expect(canvas.queryByTestId("revive-offer")).not.toBeInTheDocument();
    }
};
export const Decline: Story = {
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "No thanks" }));
        await waitFor(() => expect(chosen).toHaveBeenCalledWith("decline"));
    }
};
export const Expires: Story = {
    play: async () => {
        await waitFor(() => expect(chosen).toHaveBeenCalledWith("decline"), { timeout: 7000 });
        await expect(reviveOffer.value).toBeNull();
    }
};
