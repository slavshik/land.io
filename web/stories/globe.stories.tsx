import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, waitFor } from "storybook/test";
import { GlobeScreen } from "../src/features/globe/globe-screen";
import { GlobeView } from "../src/features/globe/globe-view";
import { lobbyPhase } from "../src/features/lobby/phase";
import { globeFocus } from "../src/features/globe/globe-state";
import { globePlayed } from "./fixtures";
const meta = {
    title: "Globe/Country picker",
    render: () => <GlobeScreen />,
    beforeEach: () => {
        lobbyPhase.value = "globe";
    }
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const CountryPicker: Story = {};
export const IdleGlobe: Story = { render: () => <GlobeView idle /> };
export const LockedCountry: Story = {
    beforeEach: () => {
        globeFocus.value = 4;
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByTestId("globe-play")).toBeDisabled();
        await expect(canvas.getByTestId("globe-play")).toHaveTextContent("BEAT LEVEL 3");
    }
};
export const NavigateAndPlay: Story = {
    play: async ({ canvas }) => {
        await waitFor(
            () =>
                expect(
                    canvas.getByTestId("globe").querySelector("[data-ready=true]")
                ).not.toBeNull(),
            { timeout: 15000 }
        );
        await userEvent.click(canvas.getByRole("button", { name: "Previous level" }));
        await expect(canvas.getByTestId("globe-level")).toHaveTextContent("LEVEL 1");
        await expect(canvas.getByRole("button", { name: "Previous level" })).toBeDisabled();
        await userEvent.click(canvas.getByTestId("globe-play"));
        await waitFor(() => expect(globePlayed).toHaveBeenCalled(), { timeout: 10000 });
        await expect(globePlayed.mock.calls[0][0].id).toBe(1);
    }
};
