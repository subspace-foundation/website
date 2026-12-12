// Writes the built-in tilesets (static/tiles/themes/<id>.bmp and <id>.json) from static/tiles/tilegen.js.
//   node tools/tilesets.mjs
// The outputs are committed (CC0). tests/tiles checks they match what this writes, so change the
// generator, run this, and commit both.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES, sheet, layout } from "../static/tiles/tilegen.js";
import { Bmp } from "../static/map/tiles.js";
import { joinStress, STRESS_SEEDS } from "./joins.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const THEMES_DIR = join(ROOT, "static", "tiles", "themes");

/** The files for one built-in theme: { bmp: Uint8Array (8-bit BMP), json: string }. */
export function themeFiles(id) {
  const t = THEMES[id];
  if (!t) throw new Error(`no theme ${id}`);
  const s = sheet(t.sets);
  const bmp = Bmp.write(Bmp.quantize(s.rgba, s.width, s.height));
  const json = JSON.stringify(layout(t.sets, { name: t.name, licence: "CC0-1.0" }), null, 1) + "\n";
  return { bmp, json };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(THEMES_DIR, { recursive: true });
  for (const id of Object.keys(THEMES)) {
    const { bmp, json } = themeFiles(id);
    // every built-in tileset joins: no broken join over the stress maps (website#359)
    const jc = joinStress(sheet(THEMES[id].sets).rgba);
    if (jc.broken) { console.error(`${id}: ${jc.broken} of ${jc.joins} joins break over ${STRESS_SEEDS} maps`); process.exit(1); }
    writeFileSync(join(THEMES_DIR, `${id}.bmp`), bmp);
    writeFileSync(join(THEMES_DIR, `${id}.json`), json);
  }
  console.log(`wrote ${Object.keys(THEMES).length} tilesets to ${THEMES_DIR}`);
}
