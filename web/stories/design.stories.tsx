import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, fn } from "storybook/test";
import { Star } from "../src/shared/ui/star";
import { CoinIcon, SkullIcon } from "../src/features/collectibles/icons";
import buttons from "../src/shared/ui/buttons.module.css";

const meta = {
    title: "Design/Elements",
    args: { label: "PLAY", disabled: false, onClick: fn() },
    argTypes: { label: { control: "text" }, disabled: { control: "boolean" } }
} satisfies Meta<{ label: string; disabled: boolean; onClick: () => void }>;
export default meta;
type Story = StoryObj<{ label: string; disabled: boolean; onClick: () => void }>;
export const PrimaryButton: Story = {
    render: args => (
        <div className="workshop-center">
            <button
                type="button"
                className={`${buttons.btn} ${buttons.primary} workshop-button`}
                disabled={args.disabled}
                onClick={args.onClick}
            >
                <span className={buttons.text}>{args.label}</span>
            </button>
        </div>
    ),
    play: async ({ canvas, args }) => {
        await userEvent.click(canvas.getByRole("button"));
        if (!args.disabled) await expect(args.onClick).toHaveBeenCalled();
    }
};
export const SecondaryButton: Story = {
    render: args => (
        <div className="workshop-center">
            <button
                type="button"
                className={`${buttons.btn} ${buttons.secondary} workshop-button`}
                disabled={args.disabled}
                onClick={args.onClick}
            >
                {args.label}
            </button>
        </div>
    ),
    args: { label: "MENU" }
};
export const LongLabel: Story = { ...SecondaryButton, args: { label: "ZURÜCK ZUM HAUPTMENÜ" } };
export const DisabledButton: Story = {
    ...PrimaryButton,
    args: { disabled: true, label: "NEED 200" }
};
export const Starbursts: Story = {
    render: () => (
        <div className="workshop-center">
            <Star color="var(--cyan)" spin className="workshop-star">
                GO!
            </Star>
            <Star points={10} color="var(--yellow)" className="workshop-star">
                ×3
            </Star>
            <Star color="var(--red)" shadow={false} className="workshop-star">
                KO
            </Star>
        </div>
    )
};
export const CollectibleIcons: Story = {
    render: () => (
        <div className="workshop-center">
            <CoinIcon className="workshop-icon" />
            <SkullIcon className="workshop-icon" />
        </div>
    )
};
export const Palette: Story = {
    render: () => (
        <div className="workshop-center">
            {["ink", "cream", "yellow", "red", "cyan", "pink", "world"].map(color => (
                <div key={color}>
                    <div
                        style={{
                            width: 80,
                            height: 80,
                            border: "2px solid var(--cream)",
                            background: `var(--${color})`
                        }}
                    />
                    <p>{color}</p>
                </div>
            ))}
        </div>
    )
};
