import { signal } from "@preact/signals";
import { useRef, useEffect } from "preact/hooks";
import { captureReport, sendBugReport } from "./bug-report";
import type { CapturedReport } from "./bug-report";
import { pause, resume } from "../../core/engine/pause";
import styles from "./bug-report-button.module.css";

type State = "idle" | "capturing" | "preview" | "closing" | "sending" | "sent" | "error";
const state = signal<State>("idle");
const captured = signal<CapturedReport | null>(null);
let generation = 0;
let resetTimer: ReturnType<typeof setTimeout> | undefined;

export function triggerBugReport() {
    if (state.value !== "idle") return;
    // Focus proxy input synchronously so iOS Safari preserves the keyboard gesture
    getProxyInput().focus();
    state.value = "capturing";
    pause("modal");
    const mine = ++generation;
    captureReport()
        .then((report) => {
            if (mine !== generation) return;
            captured.value = report;
            state.value = "preview";
        })
        .catch(() => {
            if (mine !== generation) return;
            state.value = "error";
            resetTimer = setTimeout(() => { state.value = "idle"; }, 2000);
        });
}

function closeModal() {
    state.value = "closing";
}

function onOverlayAnimEnd() {
    if (state.value === "closing") {
        captured.value = null;
        state.value = "idle";
        resume("modal");
    }
}

const BugIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 2l1.88 1.88M14.12 3.88L16 2M9 7.13v-1a3 3 0 0 1 6 0v1" />
        <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
        <path d="M12 20v-9M6.53 9C4.6 8.8 3 7.1 3 5M6 13H2M6 17l-4 1M17.47 9c1.93-.2 3.53-1.9 3.53-4M18 13h4M18 17l4 1" />
    </svg>
);

const TEXT_ICONS: Record<string, string> = {
    capturing: "...",
    sending: "...",
    sent: "\u2713",
    error: "\u2717",
};

// Persistent off-screen textarea that receives focus synchronously on tap
// so iOS Safari keeps the keyboard gesture context alive through the async capture.
let proxyInput: HTMLTextAreaElement | null = null;
function getProxyInput(): HTMLTextAreaElement {
    if (!proxyInput) {
        proxyInput = document.createElement("textarea");
        proxyInput.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;width:0;height:0;";
        document.body.appendChild(proxyInput);
    }
    return proxyInput;
}

export function BugReportButton() {
    // A workshop remount (or removal of the UI) must not retain a dialog,
    // a paused game, a pending capture, or its delayed status reset.
    useEffect(() => () => {
        generation++;
        clearTimeout(resetTimer);
        state.value = "idle";
        captured.value = null;
        resume("modal");
        proxyInput?.remove();
        proxyInput = null;
    }, []);
    const s = state.value;
    const report = captured.value;
    const notesRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        if (s === "preview") {
            // Transfer focus from proxy to real textarea
            const ta = notesRef.current;
            if (ta) {
                // Copy any text typed while capturing
                ta.value = getProxyInput().value;
                getProxyInput().value = "";
                ta.focus();
            }
        }
    }, [s]);

    const handleSend = () => {
        if (!report) return;
        const notes = notesRef.current?.value ?? "";
        state.value = "sending";
        try {
            sendBugReport(report, notes);
            state.value = "sent";
            captured.value = null;
            resume("modal");
            resetTimer = setTimeout(() => { state.value = "idle"; }, 2000);
        } catch {
            state.value = "error";
            captured.value = null;
            resume("modal");
            resetTimer = setTimeout(() => { state.value = "idle"; }, 2000);
        }
    };

    const showModal = s === "preview" || s === "closing";
    const btnCls = [styles.button, s !== "idle" && s !== "preview" && s !== "closing" ? styles[s] : ""]
        .filter(Boolean).join(" ");

    return (
        <>
            <button class={btnCls} onClick={triggerBugReport} aria-label="Report bug">
                {s === "idle" || s === "preview" || s === "closing" ? <BugIcon /> : TEXT_ICONS[s]}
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
