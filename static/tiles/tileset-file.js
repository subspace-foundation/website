// The Tileset tool's files and checks, with no DOM: the 8-bit .bm2, a .lvl with the tileset put in,
// the hand-off to the map editor, the free "words" table and the preview arena. Node tests import it.
import { SETS, PIECES, MASKS, SHEET_W, SHEET_H, WALL_LAST, sheet, layout, checkLayout, tileOf, maskAt, rng, MATERIALS } from "./tilegen.js";
import { Bmp, LvlFile } from "../map/tiles.js";

export const HANDOFF_KEY = "subspace.tileset.handoff"; // the same key as static/map/tilesets.js reads

/** A file name from a tileset's name: lower case, words joined by hyphens. */
export const slug = (name) => String(name || "tileset").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "tileset";

/**
 * The tileset for three wall set specs: { rgba (the sheet), img (8-bit: palette + pixels), bmp (the
 * .bm2 file's bytes), layout (the tile layout v2) }. `panels`: each set's 2 x 2 panel in four of its
 * damage slots, listed as the set's motif (website#217).
 */
export function build(specs, name = "My tileset", { panels = false } = {}) {
  const s = sheet(specs, { panels });
  const img = Bmp.quantize(s.rgba, s.width, s.height);
  return { rgba: s.rgba, img, bmp: Bmp.write(img), layout: layout(specs, panels ? { name, panels } : { name }) };
}

/** Index 0 (black: see-through in the game) in a wall tile's pixels, as a list of tiles. */
function blackInWalls(img) {
  const out = [];
  for (let t = 1; t <= WALL_LAST; t++) {
    const sx = ((t - 1) % 19) * 16, sy = Math.floor((t - 1) / 19) * 16;
    let hole = false;
    for (let y = 0; y < 16 && !hole; y++) for (let x = 0; x < 16; x++) if (img.pixels[(sy + y) * img.width + sx + x] === 0) { hole = true; break; }
    if (hole) out.push(t);
  }
  return out;
}

/** The Check panel: [{ id, label, value, ok }] for a built tileset (from build()). */
export function checks(t) {
  const back = Bmp.read(t.bmp);
  const used = new Set(back.pixels);
  used.delete(0);
  const holes = blackInWalls(back);
  const errs = checkLayout(t.layout);
  const sets = t.layout.sets.length, full = t.layout.sets.every((s) => MASKS.every((m) => s.pieces[String(m)] !== undefined));
  let specials = 0;
  for (let n = 162; n <= 190; n++) {
    if (n === 170) continue;
    const sx = ((n - 1) % 19) * 16, sy = Math.floor((n - 1) / 19) * 16;
    let any = false;
    for (let y = 0; y < 16 && !any; y++) for (let x = 0; x < 16; x++) if (back.pixels[(sy + y) * back.width + sx + x]) { any = true; break; }
    if (any) specials++;
  }
  const bits = t.bmp[28] | (t.bmp[29] << 8);
  return [
    { id: "size", label: "Size", value: `${back.width} × ${back.height}, ${bits}-bit`, ok: back.width === SHEET_W && back.height === SHEET_H && bits === 8 },
    { id: "colours", label: "Colours", value: `${used.size} of 255`, ok: used.size <= 255 },
    { id: "pieces", label: "Wall pieces", value: `${sets} × ${PIECES}`, ok: sets === SETS && full && !errs.length },
    { id: "black", label: "Black (see-through)", value: holes.length ? `in tile ${holes[0]}` : "not in walls", ok: !holes.length },
    { id: "specials", label: "Special tiles", value: `${specials} of 28 drawn`, ok: specials === 28 },
  ];
}

/**
 * A .lvl with this tileset inside: the map's eLVL data and tiles are kept byte for byte, only the
 * tileset is swapped (or added). `bmp` is a .bm2's bytes.
 */
export function intoLvl(lvl, bmp) {
  const parts = LvlFile.split(lvl instanceof Uint8Array ? lvl : new Uint8Array(lvl));
  return LvlFile.join(LvlFile.split(bmp).bmp, parts.elvl, parts.tiles);
}

const base64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The text to store under HANDOFF_KEY for the map editor (/create/map/?tileset=handoff). */
export const handoffText = (name, bmp, lay) => JSON.stringify({ name, bmp: base64(bmp), layout: lay });

// ---- words: a keyword table, no AI -------------------------------------------------------------------

/** Words that pick a material and colours. Shown on the page, so a creator knows what works. */
export const WORDS = [
  { words: ["rust", "bronze", "copper"], set: { material: "plate", base: [128, 92, 58], hi: [226, 180, 120], lo: [50, 32, 20] } },
  { words: ["gold", "brass"], set: { material: "plate", base: [160, 128, 40], hi: [250, 226, 140], lo: [70, 52, 10] } },
  { words: ["steel", "metal", "plate"], set: { material: "plate", base: [118, 122, 130], hi: [214, 218, 226], lo: [44, 46, 54] } },
  { words: ["ice", "frost", "glass", "crystal"], set: { material: "crystal", base: [84, 140, 196], hi: [226, 244, 255], lo: [26, 48, 86], accent: [170, 230, 255] } },
  { words: ["stone", "rock", "brick", "castle"], set: { material: "stone", base: [112, 102, 90], hi: [176, 166, 150], lo: [40, 36, 32] } },
  { words: ["hazard", "warning", "caution"], set: { material: "hazard", base: [110, 70, 44], hi: [200, 150, 110], lo: [36, 26, 20], accent: [232, 186, 40] } },
  { words: ["gothic", "iron", "rune", "dark"], set: { material: "inlay", base: [78, 80, 86], hi: [170, 172, 180], lo: [24, 24, 28], accent: [214, 36, 40] } },
  { words: ["neon", "light", "lit", "glow"], set: { material: "lit", base: [46, 54, 66], hi: [130, 140, 156], lo: [18, 22, 28], accent: [96, 255, 120] } },
];
export const ACCENTS = [
  { words: ["red", "blood", "crimson"], accent: [255, 70, 60] },
  { words: ["green"], accent: [96, 255, 120] },
  { words: ["cyan", "blue", "teal"], accent: [90, 230, 255] },
  { words: ["white"], accent: [238, 240, 250] },
  { words: ["purple", "violet"], accent: [190, 110, 255] },
  { words: ["yellow", "amber", "orange"], accent: [240, 200, 40] },
];

/**
 * A wall set from words ("rusty bronze plates with red lights"): the first material word found sets
 * the material and colours, a colour word the accent. Returns { set, matched: [words] }; set is the
 * old one, unchanged, when no word is known.
 */
export function fromWords(text, old) {
  const words = String(text || "").toLowerCase().match(/[a-z]+/g) || [];
  const has = (w) => words.some((x) => x.startsWith(w));
  const matched = [];
  let set = { ...old };
  const m = WORDS.find((e) => e.words.some(has));
  if (m) {
    matched.push(m.words.find(has));
    set = { ...set, ...m.set, accent: m.set.accent || set.accent };
    set.name = words.slice(0, 3).join(" ").replace(/^./, (c) => c.toUpperCase()).slice(0, 40);
  }
  const a = ACCENTS.find((e) => e.words.some(has));
  if (a) { matched.push(a.words.find(has)); set.accent = a.accent; }
  if (set.surface) delete set.surface;
  return { set, matched };
}

/** The materials, as [id, label] pairs for a list. */
export const materialList = () => Object.entries(MATERIALS);

// ---- the preview arena --------------------------------------------------------------------------------

export const PREVIEW_W = 64, PREVIEW_H = 40;
export const FLAG = 170, SAFE = 171, DOOR_H = 166;

/**
 * A small random arena to show a tileset on: caves in set 1, a base in set 2 with doors and a flag,
 * a thin-wall maze in set 3, a pillar block in set 3 with a bar off it, and a safe zone. Returns { w, h, tiles: Uint8Array (tile numbers, 0 empty) }.
 * Walls join within their own set, as the map editor's wall tools draw them.
 */
export function previewMap(seed, lay) {
  const w = PREVIEW_W, h = PREVIEW_H, r = rng(seed * 7919 + 1);
  const set = new Int8Array(w * h).fill(-1); // which wall set a cell is, -1 none
  const special = new Uint8Array(w * h);
  let g = Array.from({ length: w * h }, () => (r() < 0.46 ? 1 : 0));
  for (let k = 0; k < 5; k++) {
    g = g.map((_, i) => {
      const x = i % w, y = (i / w) | 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        n += xx < 0 || yy < 0 || xx >= w || yy >= h ? 1 : g[yy * w + xx];
      }
      return n >= 5 ? 1 : 0;
    });
  }
  g.forEach((v, i) => { if (v) set[i] = 0; });
  const clear = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && x < w && y < h) { set[y * w + x] = -1; special[y * w + x] = 0; } };
  const wall = (x, y, s) => { set[y * w + x] = s; };
  // the base: a two-thick ring with a door gap in its top, an inner wall and the flag behind it
  const bx = 5 + Math.floor(r() * 4), by = 12 + Math.floor(r() * 6), bw = 16, bh = 12;
  clear(bx - 2, by - 2, bx + bw + 1, by + bh + 1);
  for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++)
    if (y < by + 2 || y >= by + bh - 2 || x < bx + 2 || x >= bx + bw - 2) wall(x, y, 1);
  for (const x of [bx + 7, bx + 8]) for (const y of [by, by + 1]) { set[y * w + x] = -1; special[y * w + x] = DOOR_H; }
  for (let x = bx + 5; x < bx + 11; x++) wall(x, by + 6, 1);
  special[(by + 8) * w + bx + 8] = FLAG;
  // the maze: thin walls on the right
  const mx = 38 + Math.floor(r() * 4), my = 5 + Math.floor(r() * 4);
  clear(mx - 2, my - 2, mx + 22, my + 24);
  const lines = [[0, 0, 20, 0], [0, 0, 0, 22], [20, 0, 20, 22], [0, 22, 20, 22], [4, 4, 16, 4], [4, 4, 4, 12], [8, 8, 20, 8],
    [12, 8, 12, 18], [4, 16, 12, 16], [16, 12, 16, 22], [0, 12, 8, 12]];
  for (const [x0, y0, x1, y1] of lines) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) wall(mx + x, my + y, 2);
  set[(my + 22) * w + mx + 10] = -1; set[my * w + mx + 6] = -1;
  for (let y = my + 18; y < my + 21; y++) for (let x = mx + 1; x < mx + 4; x++) special[y * w + x] = SAFE;
  // a pillar block in the maze's set with a bar off it, in open space low in the middle
  const qx = 27 + Math.floor(r() * 4), qy = h - 10;
  clear(qx - 2, qy - 2, qx + 9, qy + 5);
  for (let y = qy; y < qy + 3; y++) for (let x = qx; x < qx + 4; x++) wall(x, y, 2);
  for (let x = qx + 4; x < qx + 8; x++) wall(x, qy + 1, 2);
  // tiles: each wall the piece of its set for its neighbours; the inside piece may be a variant
  const tiles = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, s = set[i];
    if (s < 0) { tiles[i] = special[i]; continue; }
    const m = maskAt((xx, yy) => xx < 0 || yy < 0 || xx >= w || yy >= h || set[yy * w + xx] === s, x, y);
    const v = lay && lay.sets[s] && lay.sets[s].pieces[String(m)];
    const pick = (((x * 73856093) ^ (y * 19349663) ^ seed) >>> 0);
    tiles[i] = Array.isArray(v) ? v[pick % v.length] : v || tileOf(s, m);
  }
  return { w, h, tiles };
}

