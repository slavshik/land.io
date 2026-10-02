/**
 * Compile-time ad provider name, replaced with a literal by Vite's `define`
 * from the `ADS` build variable: `adsense` (default), `placeholder`,
 * `instant` or `none`. `?ads=` overrides it at run time (ADR 96).
 */
declare const __ADS__: "adsense" | "placeholder" | "instant" | "none";
