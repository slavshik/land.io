/** True when a key event is text entry (the lobby's name field), not a game key. */
export function isTyping(e: KeyboardEvent): boolean {
    const t = e.target;
    return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
}
