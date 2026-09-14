/**
 * Cross-origin isolation, in one place so the dev server, `vite preview` and
 * the deployed Worker cannot drift apart on what "on" means.
 *
 * See the note in vite.config.ts for why this is opt-in.
 */

/** The two headers that make a document cross-origin isolated. */
export const COI_HEADERS = {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp"
};

/**
 * Is the flag on? Anything set counts, except the spellings people reach for
 * when they mean off — `COI=0` reading as enabled would be a nasty surprise.
 */
export function coiEnabled(value) {
    if (value === undefined || value === null) return false;
    const v = String(value).trim().toLowerCase();
    return v !== "" && v !== "0" && v !== "false" && v !== "off" && v !== "no";
}

/** Headers for a vite `server`/`preview` config, or undefined when off. */
export function coiHeaders(value) {
    return coiEnabled(value) ? COI_HEADERS : undefined;
}
