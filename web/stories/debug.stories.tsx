import type { Meta, StoryObj } from "@storybook/preact-vite";
import { userEvent, expect, mocked, waitFor } from "storybook/test";
import { BugReportButton } from "../src/features/bug-report/bug-report-button";
import { captureReport, sendBugReport } from "../src/features/bug-report/bug-report";
import { UrlParamsHelp } from "../src/features/url-help/url-params-help";
const meta = {
    title: "Debug/Dialogs",
    beforeEach: () => {
        mocked(captureReport).mockResolvedValue({
            screenshotDataUrl:
                "data:image/svg+xml," +
                encodeURIComponent(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="240"><rect width="390" height="240" fill="#19c3f0"/><text x="30" y="120" font-size="30">Fixture screenshot</text></svg>'
                ),
            snapshot: "{}",
            debugInfo: { fixture: true }
        });
        mocked(sendBugReport).mockImplementation(() => {});
    }
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const ReportButton: Story = { render: () => <BugReportButton /> };
export const ReportPreview: Story = {
    ...ReportButton,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Report bug" }));
        await waitFor(() => expect(canvas.getByRole("img", { name: "Screenshot" })).toBeVisible());
    }
};
export const CancelReport: Story = {
    ...ReportButton,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Report bug" }));
        await userEvent.click(await canvas.findByRole("button", { name: "Cancel" }));
        await waitFor(() =>
            expect(canvas.queryByRole("img", { name: "Screenshot" })).not.toBeInTheDocument()
        );
        await expect(sendBugReport).not.toHaveBeenCalled();
    }
};
export const SendReport: Story = {
    ...ReportButton,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Report bug" }));
        const notes = await canvas.findByPlaceholderText("Describe the bug...");
        await waitFor(() => expect(notes).toHaveFocus());
        await userEvent.type(notes, "Animation test — fixture only");
        await userEvent.click(canvas.getByRole("button", { name: "Send" }));
        await expect(sendBugReport).toHaveBeenCalledWith(
            expect.objectContaining({ snapshot: "{}" }),
            "Animation test — fixture only"
        );
        await waitFor(() => expect(canvas.queryByText("✓")).not.toBeInTheDocument(), {
            timeout: 4000
        });
    }
};
export const UrlHelp: Story = {
    render: () => (
        <>
            <UrlParamsHelp />
            <div className="workshop-controls">
                <button
                    onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }))}
                >
                    Toggle URL help
                </button>
            </div>
        </>
    ),
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Toggle URL help" }));
        await waitFor(() =>
            expect(canvas.getByRole("dialog", { name: "URL parameters" })).toBeVisible()
        );
        await userEvent.keyboard("{Escape}");
        await expect(canvas.queryByRole("dialog")).not.toBeInTheDocument();
    }
};
