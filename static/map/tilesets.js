// The map editor's tilesets, with no DOM: which tileset a map shows and keeps, the wall sets that come
// with it, and the map's prefix (tileset and eLVL) for Download. Node tests import it.
//
// A map shows one of:
//   own      the tileset inside the opened .lvl;
//   foundry  the Foundation's generated Foundry tiles (static/tiles/themes, CC0), the default;
//   handoff  a tileset made in the Tileset tool and handed over (HANDOFF_KEY in localStorage);
//   classic  Continuum's classic tiles (copied in at build time), what players see when a map has none;
//   classic:<id>  a sheet of the Classic community tilesets (static/tiles/classic.js), when the build
//            has them: rights unverified, listed apart with that notice. A map that carries one says
//            whose tiles they are when it leaves the page (website#263): classicSheetOf knows a sheet
//            by its recorded hash, then by its picture.
// Because players see the classic tiles when a map carries no tileset, Download puts the Foundry or
// handed-off tiles inside the map; Classic adds none (only the classic tiles themselves, when the map's
// labels need a tileset to be kept in).
import { Bmp, LvlFile } from "./tiles.js";
import { Autotile } from "./autotile.js";
import { oldLayouts, oldInside, oldSetsUsed } from "../tiles/legacy.js";

export const HANDOFF_KEY = "subspace.tileset.handoff";
export const FOUNDRY = { name: "Foundry", bmp: "/static/tiles/themes/foundry.bmp", layout: "/static/tiles/themes/foundry.json" };
/** The built-in themes' old four-set sheets (website#359): their fingerprints and where their sets went. */
export const LEGACY = "/static/tiles/themes/legacy.json";

/** The wall sets of a tile layout file (object or JSON text): { sets, errors }. */
export function wallSets(spec) {
  let j = spec;
  if (typeof spec === "string") { try { j = JSON.parse(spec); } catch { return { sets: [], errors: ["not JSON"] }; } }
  const { layouts, errors } = Autotile.fromSpec(j);
  return { sets: layouts, errors };
}

/** A 304 x 160 tileset BMP's bytes (any prefix of a .lvl is cut to its BMP), or null. */
export function tilesetBmp(bytes) {
  try {
    const b = LvlFile.split(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).bmp;
    if (!b) return null;
    const img = Bmp.read(b);
    return img.width === 304 && img.height === 160 ? b : null;
  } catch { return null; }
}

/** Whether two tileset BMPs show the same picture (same colours at every pixel), however written. */
export function sameArt(a, b) {
  if (!a || !b) return false;
  let x, y;
  try { x = Bmp.read(LvlFile.split(a).bmp || a); y = Bmp.read(LvlFile.split(b).bmp || b); } catch { return false; }
  if (x.width !== y.width || x.height !== y.height) return false;
  for (let i = 0; i < x.pixels.length; i++) {
    const p = x.pixels[i] * 3, q = y.pixels[i] * 3;
    if (x.palette[p] !== y.palette[q] || x.palette[p + 1] !== y.palette[q + 1] || x.palette[p + 2] !== y.palette[q + 2]) return false;
  }
  return true;
}

/**
 * The map's prefix for Download, before its labels go in: `prefix` is the opened map's (or null),
 * `choice` one of own / foundry / handoff / classic, `bmp` the chosen art's BMP (for classic: the
 * classic tiles, which hold the map's eLVL data when it has some, since a bare eLVL block isn't
 * written). Every choice keeps the map's eLVL data.
 */
export function prefixFor(prefix, choice, bmp = null) {
  const parts = prefix ? LvlFile.split(prefix) : { bmp: null, elvl: null };
  if (choice === "own") return prefix;
  if (choice === "classic") {
    if (!parts.elvl) return null; // no tileset at all: players see the classic tiles
    if (!bmp) return parts.bmp ? parts.elvl.slice() : prefix;
    return LvlFile.join(LvlFile.split(bmp).bmp, parts.elvl, new Uint8Array(0));
  }
  if (!bmp) throw new Error(`no tileset for ${choice}`);
  return LvlFile.join(LvlFile.split(bmp).bmp, parts.elvl, new Uint8Array(0));
}

/** The SHA-256 of bytes as 64 hex digits, or null where the platform can't hash them (a sheet is then
    recognised by its picture alone). */
export async function sha256Hex(bytes) {
  try {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

/**
 * The `classic:<id>` key when a map's tileset is a Classic community sheet's art, else null (website#263):
 * the sheet's recorded hash first, so a map that carries the sheet's own bytes is known at once, then its
 * picture, for a sheet written differently. `arts` holds the loaded sheets, each with its `bmp` and, once
 * its art is known, its `sha256`; `ownBmp` the map's tileset BMP (null when it has none).
 */
export async function classicSheetOf(arts, ownBmp) {
  if (!ownBmp) return null;
  const keys = Object.keys(arts || {}).filter((k) => k.startsWith("classic:") && arts[k] && arts[k].bmp);
  if (!keys.length) return null; // the build has no Classic community sheets
  const hash = await sha256Hex(ownBmp);
  if (hash) for (const k of keys) if (arts[k].sha256 === hash) return k;
  for (const k of keys) if (sameArt(ownBmp, arts[k].bmp)) return k;
  return null;
}

/** The tileset a map shows when it's opened: its own unless that is the Foundry, handed-off or a Classic
    community sheet's art. */
export function choiceFor(ownBmp, arts) {
  if (ownBmp) {
    for (const k of ["handoff", "foundry", ...Object.keys(arts).filter((k) => k.startsWith("classic:"))]) if (arts[k] && sameArt(ownBmp, arts[k].bmp)) return k;
    return "own";
  }
  return arts.handoff ? "handoff" : arts.foundry ? "foundry" : "classic";
}

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/**
 * A tileset handed over from the Tileset tool: the text stored under HANDOFF_KEY, as
 * { name, bmp: base64 of the BMP, layout: its tile layout }. Returns { ok, name, bmp, sets } or
 * { ok: false, error } in plain words.
 */
export function readHandoff(text) {
  if (!text) return { ok: false, error: "No tileset was handed over: make one in the Tileset tool and choose Open in the map editor." };
  let j;
  try { j = JSON.parse(text); } catch { return { ok: false, error: "The handed-over tileset couldn't be read. Open it from the Tileset tool again." }; }
  let bytes = null;
  try { bytes = typeof j.bmp === "string" ? b64(j.bmp) : null; } catch { bytes = null; }
  const bmp = bytes && tilesetBmp(bytes);
  if (!bmp) return { ok: false, error: "The handed-over tileset isn't a 304 × 160 tileset. Open it from the Tileset tool again." };
  const { sets, errors } = wallSets(j.layout || {});
  const name = typeof j.name === "string" && j.name.trim() ? j.name.trim().slice(0, 60) : "Your tileset";
  return { ok: true, name, bmp, sets, errors };
}

// ---- maps saved with an old four-set sheet (website#359) -------------------------------------------
// The generated sheets went from four wall sets to three. A map saved with one of the old sheets still
// carries it, so it shows as saved; on opening, the page moves it to the sheet that replaced it: the
// old sheet is known by its art's fingerprint (the legacy tables: static/tiles/themes/legacy.json for
// the built-in themes, and each Classic community sheet's), sets 1-3 go to their new sets, a map that
// only uses set 4 moves to set 4's new home, and in a map that mixes set 4 with sets 1-3, set 4's walls
// take whichever of the new sheet's sets is closest in colour.

/** A fingerprint of a tileset BMP's picture (its colour at every pixel, however the BMP is written):
    16 hex digits, or null when it can't be read. */
export function artHash(bytes) {
  let img;
  try { img = Bmp.read(LvlFile.split(bytes).bmp || bytes); } catch { return null; }
  // two 32-bit FNV-1a hashes, different seeds, over width, height and every pixel's r, g, b
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  const eat = (v) => { a = Math.imul(a ^ v, 0x01000193) >>> 0; b = Math.imul(b ^ v, 0x5bd1e995) >>> 0; b = (b ^ (b >>> 15)) >>> 0; };
  eat(img.width & 255); eat(img.width >> 8); eat(img.height & 255); eat(img.height >> 8);
  for (let i = 0; i < img.pixels.length; i++) { const p = img.pixels[i] * 3; eat(img.palette[p]); eat(img.palette[p + 1]); eat(img.palette[p + 2]); }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** The legacy entry for a map's tileset BMP among the tables' entries, or null: { hash, name, sets:
    [{ sheet, set }] x4 }, `sheet` the address of the new sheet without .bmp / .json. */
export function findLegacy(bytes, entries) {
  if (!bytes || !entries || !entries.length) return null;
  const h = artHash(bytes);
  return (h && entries.find((e) => e && e.hash === h && Array.isArray(e.sets) && e.sets.length === 4)) || null;
}

/** The mean colour [r, g, b] of a tile (1-190) of a BMP. */
export function tileColour(bytes, t) {
  const img = Bmp.read(LvlFile.split(bytes).bmp || bytes), c = [0, 0, 0];
  const sx = ((t - 1) % 19) * 16, sy = Math.floor((t - 1) / 19) * 16;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const p = img.pixels[(sy + y) * img.width + sx + x] * 3;
    for (let k = 0; k < 3; k++) c[k] += img.palette[p + k];
  }
  return c.map((v) => v / 256);
}

/**
 * Where a map saved with an old sheet goes: the sheet it moves to (set 4's new home when the map uses
 * only set 4, else the first used set's), and for each old set (0-3) the set of that sheet it becomes
 * (null where the map doesn't use it), plus `byColour` when a used set's new home is another sheet
 * and its walls took the sheet's closest set by colour instead. `targets` holds the new sheets the entry names, by address: { bmp, sets }.
 */
export function legacyPlan(grid, entry, oldBmp, targets) {
  const used = oldSetsUsed(grid);
  if (!used.length) return { sheet: entry.sets[0].sheet, map: [null, null, null, null], used, byColour: false };
  const only4 = used.length === 1 && used[0] === 3;
  const sheet = only4 ? entry.sets[3].sheet : entry.sets[used.find((k) => k < 3)].sheet;
  const map = [0, 1, 2, 3].map((k) => (used.includes(k) && entry.sets[k].sheet === sheet ? entry.sets[k].set : null));
  // a used set with no place on this sheet (set 4 beside sets 1-3): the closest of its sets by the
  // colour of their inside piece
  let byColour = false;
  for (const k of used) {
    if (map[k] !== null) continue;
    const t = targets[sheet], want = tileColour(oldBmp, oldInside(k));
    let best = 0, dist = Infinity;
    t.sets.forEach((s, j) => {
      const v = s.pieces && s.pieces["255"], tile = Array.isArray(v) ? v[0] : v;
      if (!tile) return;
      const c = tileColour(t.bmp, tile), d = (c[0] - want[0]) ** 2 + (c[1] - want[1]) ** 2 + (c[2] - want[2]) ** 2;
      if (d < dist) { dist = d; best = j; }
    });
    map[k] = best; byColour = true;
  }
  return { sheet, map, used, byColour };
}

/** Retiles a map saved with an old sheet for the plan's sheet: the changes [index, old, new]. */
export function legacyRetile(grid, plan, sets) {
  return Autotile.retile(grid, oldLayouts(), sets, (k) => plan.map[k]);
}
