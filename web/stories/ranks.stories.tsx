import type { Meta, StoryObj } from "@storybook/preact-vite";
import { expect, waitFor } from "storybook/test";
import { initStorage, resetStorage, type Account, type StorageProvider } from "../src/core/platform/storage";
import { RanksPanel, ranksOpen } from "../src/features/online/ranks";

function provider(account: Account): StorageProvider {
    return {
        name: "story",
        load: async () => ({}),
        save: () => {},
        account: {
            current: () => account,
            onChange: () => () => {},
            link: async () => "linked",
            signOut: async () => {}
        },
        grades: async () => ({ xp: 2700, mmr: 1180, season: 999 }),
        standings: async () =>
            ["nova", "ann", "pixel", "Żółw 東京", "comet"].map((name, i) => ({
                uid: name === "ann" ? account.uid : `u${i}`,
                name,
                mmr: 1820 - i * 160,
                league: ["legend", "diamond", "platinum", "gold", "silver"][i],
                xp: 9000 - i * 1000
            }))
    };
}

const meta = {
    title: "Screens/Ranks",
    render: () => <RanksPanel />
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Anonymous: Story = {
    beforeEach: async () => {
        await initStorage(provider({ uid: "me", anonymous: true, name: null, providers: [] }));
        ranksOpen.value = true;
        return () => {
            ranksOpen.value = false;
            resetStorage();
        };
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByTestId("ranks-list")).toHaveTextContent("nova"));
        // The panel fades in.
        await waitFor(() => expect(canvas.getByText("GOOGLE")).toBeVisible());
    }
};

export const SignedIn: Story = {
    beforeEach: async () => {
        await initStorage(provider({ uid: "me", anonymous: false, name: "Ann", providers: ["google.com"] }));
        ranksOpen.value = true;
        return () => {
            ranksOpen.value = false;
            resetStorage();
        };
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("SIGN OUT")).toBeVisible());
    }
};
