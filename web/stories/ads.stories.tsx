import type { Meta, StoryObj } from "@storybook/preact-vite";
import { useEffect, useState } from "preact/hooks";
import { userEvent, expect, waitFor, within } from "storybook/test";
import { placeholderProvider } from "../src/core/platform/ads/providers";
import type { AdKind } from "../src/core/platform/ads/types";

function Placeholder({ kind }: { kind: AdKind }) {
    const [result, setResult] = useState("Ready");
    useEffect(
        () => () => {
            // Use the provider's own close path to stop its countdown on navigation.
            document.querySelector<HTMLButtonElement>('[data-testid="ad-close"]')?.click();
        },
        []
    );
    return (
        <div className="workshop-center">
            <button
                onClick={() => {
                    setResult("Showing");
                    void placeholderProvider
                        .show(kind, kind === "rewarded" ? "revive" : "level-complete")
                        .then(r => setResult(r.rewarded ? "Reward earned" : "No reward"));
                }}
            >
                Show placeholder ad
            </button>
            <output>{result}</output>
        </div>
    );
}
const meta = {
    title: "Levels/Placeholder ad",
    render: () => <Placeholder kind="rewarded" />
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const Rewarded: Story = {};
export const Interstitial: Story = { render: () => <Placeholder kind="interstitial" /> };
export const CloseEarly: Story = {
    play: async ({ canvas, canvasElement }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Show placeholder ad" }));
        await userEvent.click(
            within(canvasElement.ownerDocument.body).getByRole("button", { name: "Close ad" })
        );
        await expect(canvas.getByText("No reward")).toBeVisible();
    }
};
export const EarnReward: Story = {
    play: async ({ canvas, canvasElement }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Show placeholder ad" }));
        const body = within(canvasElement.ownerDocument.body);
        await waitFor(() => expect(body.getByTestId("ad-countdown")).toHaveTextContent("Done"), {
            timeout: 7000
        });
        await userEvent.click(body.getByRole("button", { name: "Close ad" }));
        await expect(canvas.getByText("Reward earned")).toBeVisible();
    }
};
