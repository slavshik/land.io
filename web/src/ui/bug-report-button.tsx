import { signal } from "@preact/signals";
import { useRef } from "preact/hooks";
import { captureReport, sendBugReport } from "../bug-report";
import type { CapturedReport } from "../bug-report";
import styles from "./bug-report-button.module.css";

type State = "idle" | "capturing" | "preview" | "closing" | "sending" | "sent" | "error";
const state = signal<State>("idle");
const captured = signal<CapturedReport | null>(null);

export function triggerBugReport() {
    if (state.value !== "idle") return;
    state.value = "capturing";
    captureReport()
        .then((report) => {
            captured.value = report;
            state.value = "preview";
        })
        .catch(() => {
            state.value = "error";
            setTimeout(() => { state.value = "idle"; }, 2000);
        });
}

function closeModal() {
    state.value = "closing";
}

function onOverlayAnimEnd() {
    if (state.value === "closing") {
        captured.value = null;
        state.value = "idle";
    }
}

const ICONS: Record<string, string> = {
    idle: "\u{1fab2}",
    capturing: "...",
    sending: "...",
    sent: "\u2713",
    error: "\u2717",
};

export function BugReportButton() {
    const s = state.value;
    const report = captured.value;
    const notesRef = useRef<HTMLTextAreaElement>(null);

    const handleSend = () => {
        if (!report) return;
        const notes = notesRef.current?.value ?? "";
        state.value = "sending";
        try {
            sendBugReport(report, notes);
            state.value = "sent";
            captured.value = null;
            setTimeout(() => { state.value = "idle"; }, 2000);
        } catch {
            state.value = "error";
            captured.value = null;
            setTimeout(() => { state.value = "idle"; }, 2000);
        }
    };

    const showModal = s === "preview" || s === "closing";
    const btnCls = [styles.button, s !== "idle" && s !== "preview" && s !== "closing" ? styles[s] : ""]
        .filter(Boolean).join(" ");

    return (
        <>
            <button class={btnCls} onClick={triggerBugReport} aria-label="Report bug">
                {ICONS[s] ?? ICONS.idle}
            </button>
            {showModal && report && (
                <div
                    class={`${styles.overlay} ${s === "closing" ? styles.overlayOut : ""}`}
                    onClick={closeModal}
                    onAnimationEnd={onOverlayAnimEnd}
                >
                    <div
                        class={`${styles.modal} ${s === "closing" ? styles.modalOut : ""}`}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <img class={styles.preview} src={report.screenshotDataUrl} alt="Screenshot" />
                        <textarea
                            ref={notesRef}
                            class={styles.textarea}
                            placeholder="Describe the bug..."
                            rows={3}
                        />
                        <div class={styles.actions}>
                            <button class={styles.cancelBtn} onClick={closeModal}>Cancel</button>
                            <button class={styles.sendBtn} onClick={handleSend}>Send</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
