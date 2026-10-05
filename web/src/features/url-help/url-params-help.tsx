import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { URL_PARAMS } from "../../shared/config/url-params";
import styles from "./url-params-help.module.css";

const open = signal(false);

function isTyping(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA")
    );
}

function onKeyDown(e: KeyboardEvent) {
    if (e.repeat || isTyping(e.target)) return;
    if (e.key === "?") {
        open.value = !open.value;
    } else if (e.key === "Escape" && open.value) {
        open.value = false;
    }
}

/** Lists every URL parameter with its description. Toggled with `?`. */
export function UrlParamsHelp() {
    useEffect(() => {
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            open.value = false;
        };
    }, []);

    if (!open.value) return null;

    // Read when opened, not per frame: the query string doesn't change in play.
    const search = new URLSearchParams(window.location.search);
    return (
        <div class={styles.overlay} onClick={() => (open.value = false)}>
            <div
                class={styles.modal}
                role="dialog"
                aria-label="URL parameters"
                onClick={e => e.stopPropagation()}
            >
                <h2 class={styles.title}>URL parameters</h2>
                <dl class={styles.list}>
                    {URL_PARAMS.map(p => (
                        <>
                            <dt class={`${styles.usage} ${search.has(p.key) ? styles.active : ""}`}>
                                ?{p.usage}
                            </dt>
                            <dd class={styles.description}>{p.description}</dd>
                        </>
                    ))}
                </dl>
                <p class={styles.hint}>
                    Combine with &amp;, e.g. ?bots=0&amp;field=circle. Green ones are set now.
                    Press ? or Esc to close.
                </p>
            </div>
        </div>
    );
}
