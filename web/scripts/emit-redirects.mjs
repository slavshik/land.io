/**
 * Write the `_redirects` file that sends the game's old address to its new
 * one (ADR 126). Run by `build:deploy`, after the assets are staged. Like
 * `_headers`, it sits at the root of the assets directory and its paths are
 * served URL paths. The Worker still claims the old route for this.
 */
import fs from "fs";
import path from "path";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../.cf-assets");
const FROM = "/games/theiogame";
const TO = "/games/land.io";

if (!fs.existsSync(ASSETS_DIR)) {
    console.error(`redirects: ${ASSETS_DIR} does not exist — run this after the assets are staged`);
    process.exit(1);
}

const body = `${FROM} ${TO}/ 301\n${FROM}/* ${TO}/:splat 301\n`;
fs.writeFileSync(path.join(ASSETS_DIR, "_redirects"), body);
console.log(`redirects: ${FROM} -> ${TO}`);
