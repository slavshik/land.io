import type { Meta, StoryObj } from "@storybook/preact-vite";
import { expect } from "storybook/test";
import { OnlineHud } from "../src/features/online/online-hud";
import { grades, netRtt, netStatus, online, xpGained } from "../src/features/online/state";

const meta = {
    title: "HUD/Online",
    beforeEach: () => {
        online.value = true;
        netStatus.value = "live";
        netRtt.value = 42;
        xpGained.value = 0;
        grades.value = { xp: 191, level: 2, mmr: 1120, league: "gold", season: 1 };
        return () => {
            online.value = false;
        };
    },
    render: () => <OnlineHud />
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Live: Story = {
    play: async ({ canvas }) => {
        await expect(canvas.getByTestId("online-grade")).toHaveTextContent("LV 2");
        await expect(canvas.getByText("42 ms")).toBeVisible();
    }
};
export const AfterALife: Story = { beforeEach: () => void (xpGained.value = 79) };
export const Legend: Story = {
    beforeEach: () => void (grades.value = { xp: 9000, level: 21, mmr: 1820, league: "legend", season: 3 })
};
export const Reconnecting: Story = {
    beforeEach: () => void (netStatus.value = "reconnecting"),
    play: async ({ canvas }) => {
        await expect(canvas.getByTestId("online-banner")).toHaveTextContent("RECONNECTING");
    }
};
export const Lost: Story = { beforeEach: () => void (netStatus.value = "lost") };
