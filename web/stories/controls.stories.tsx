import type { Meta, StoryObj } from "@storybook/preact-vite";
import { Joystick, joystickDirection } from "../src/features/controls/joystick";
export default {
    title: "Controls/Joystick",
    parameters: {
        docs: {
            description: {
                component:
                    "Drag anywhere to steer; release or cancel to reset. Uses real pointer capture. Direction is shown below. Use a phone viewport for touch layout."
            }
        }
    }
} satisfies Meta;
type Story = StoryObj;
export const DragToSteer: Story = {
    render: () => (
        <>
            <Joystick />
            <div className="workshop-controls" style={{ pointerEvents: "none" }}>
                <output data-testid="direction">
                    {joystickDirection.value.map(v => v.toFixed(2)).join(", ")}
                </output>
            </div>
        </>
    )
};
