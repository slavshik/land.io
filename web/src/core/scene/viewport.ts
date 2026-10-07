/**
 * The window's size in CSS pixels, read once per resize.
 *
 * Reading `innerWidth` or `innerHeight` right after a DOM write forces the
 * browser to lay the page out there and then. The render loop writes name
 * tag transforms between projections, so every projection that read the
 * window size paid for a layout: the largest single cost on the main thread
 * in a phone's WebView (ADR 117). Per-frame code reads this instead.
 */
export const viewport = { width: window.innerWidth, height: window.innerHeight };

window.addEventListener("resize", () => {
    viewport.width = window.innerWidth;
    viewport.height = window.innerHeight;
});
