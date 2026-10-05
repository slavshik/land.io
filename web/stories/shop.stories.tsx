import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, waitFor } from "storybook/test";
import { SkinSlider } from "../src/features/shop/skin-slider";
import { WalletChip } from "../src/features/shop/wallet-chip";
import { wallet } from "../src/features/shop/wallet";
import { profile } from "../src/features/shop/profile";
import { CATALOGUE } from "../src/features/shop/catalogue";

const meta = {
    title: "Shop/Looks and wallet",
    render: () => (
        <>
            <WalletChip />
            <div className="workshop-center">
                <SkinSlider />
            </div>
        </>
    )
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const Browse: Story = {};
export const BuyAndWear: Story = {
    play: async ({ canvas }) => {
        const paid = CATALOGUE.find(skin => skin.price > 0)!;
        const start = wallet.value[paid.currency];
        for (let i = 0; i < CATALOGUE.indexOf(paid); i++)
            await userEvent.click(canvas.getByRole("button", { name: "Next look" }));
        await userEvent.click(canvas.getByTestId("skin-buy"));
        await expect(wallet.value[paid.currency]).toBe(start - paid.price);
        await waitFor(() => expect(profile.value.equipped.colour).toBe(paid.id));
        await expect(canvas.getByTestId("skin-wearing")).toBeVisible();
    }
};
export const CannotAfford: Story = {
    beforeEach: () => {
        wallet.value = { v: 1, coins: 0, skulls: 0 };
    },
    play: async ({ canvas }) => {
        const paid = CATALOGUE.findIndex(skin => skin.price > 0);
        for (let i = 0; i < paid; i++)
            await userEvent.click(canvas.getByRole("button", { name: "Next look" }));
        await expect(canvas.getByTestId("skin-buy")).toBeDisabled();
    }
};
export const LargeBalance: Story = {
    beforeEach: () => {
        wallet.value = { v: 1, coins: 9999999, skulls: 99999 };
    },
    render: () => <WalletChip />
};
