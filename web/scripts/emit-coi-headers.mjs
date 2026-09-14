/**
 * Write (or remove) the `_headers` file that turns cross-origin isolation on
 * for the deployed game. Run by `build:deploy`, after the assets are staged.
 *
 * A Workers `_headers` file has to sit at the ROOT of the assets directory,
 * not next to the files it describes — `.cf-assets/_headers`, while the game
 * itself lands in `.cf-assets/games/theiogame/`. The pattern inside is the
 * served URL path.
 *
 * Off unless `COI=1`; see vite.config.ts for why.
 */
import fs from "fs";
import path from "path";
import { COI_HEADERS, coiEnabled } from "./coi.mjs";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../.cf-assets");
const ROUTE = "/games/theiogame/*";
const file = path.join(ASSETS_DIR, "_headers");

if (!fs.existsSync(ASSETS_DIR)) {
    console.error(`coi: ${ASSETS_DIR} does not exist — run this after the assets are staged`);
    process.exit(1);
}

if (!coiEnabled(process.env.COI)) {
    // `build:deploy` wipes the directory first, so there is normally nothing
    // to remove; do it anyway so a stale file can never outlive the flag.
    fs.rmSync(file, { force: true });
    console.log("coi: off — no _headers written");
} else {
    const body =
        `${ROUTE}\n` +
        Object.entries(COI_HEADERS)
            .map(([k, v]) => `  ${k}: ${v}`)
            .join("\n") +
        "\n";
    fs.writeFileSync(file, body);
    console.log(`coi: on — wrote ${path.relative(process.cwd(), file)}`);
}
