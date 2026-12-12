// Ship Lab: making a sheet's things turn, from their first frame.
//
//   DIRECTIONS, ROCKS            which way a thing turns, and the asteroids' own way
//   defaultTurn(kind)            how the generator makes `kind` turn (ships "plain", asteroids as the
//                                stock ones, tumbling items "right"), or null
//   turnable(kind)               the turns `kind` offers
//   turned(kind, first, n, how)  n frames of one picture turning `how`
//   turnSheet(kind, sheet, how, strength?)
//                                the sheet remade turning from its first frame: the tumbling rows of an
//                                item, every frame of an asteroid, or a ship's headings relit
//
// A direction turns the thing as a solid (relief.js): a matte, lumpy ball for an asteroid, a rounded
// slab for an item. "flat" spins an asteroid in the picture, or tumbles an item like a coin, as the
// older look did.
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/graphics.py: DIRECTIONS, ROCKS,
// default_turn, turnable, _turned, turn_sheet). Pictures are { width, height, data } with straight RGBA
// bytes; black is see-through in the game. Pure (no DOM), for node tests.

import { SHEETS, parts } from "./graphics.js";
import { MAPART } from "./mapart.js";
import { turn, relight, SHINE } from "./relief.js";

const TILT_DEGREES = 16; // the tumbling axis leans this far from square, as the stock items and asteroids do
const LEAN = (TILT_DEGREES * Math.PI) / 180;

/** Which way a turned thing goes: its front moving right, left, down toward you or up away. */
export const DIRECTIONS = {
  right: [Math.sin(LEAN), Math.cos(LEAN), 0],
  left: [-Math.sin(LEAN), -Math.cos(LEAN), 0],
  toward: [-Math.cos(LEAN), Math.sin(LEAN), 0],
  away: [Math.cos(LEAN), -Math.sin(LEAN), 0],
};
/** The asteroids, and the way the stock ones turn: the large rolls toward you, the small turn right. */
export const ROCKS = { over1: "right", over2: "toward", over3: "right" };

/** A ship sheet: 40 headings of 36×36, 10 to a row. */
export const SHIP = { cell: 36, columns: 10, headings: 40, width: 360, height: 144 };

const isShip = (kind) => kind === "ship" || /^ship[1-8]$/.test(kind);
const tumbles = (kind) => Boolean(SHEETS[kind]?.rows.some((r) => r.anim === "tilt"));

/** How the generator makes `kind` turn, or null when it doesn't. */
export function defaultTurn(kind) {
  if (isShip(kind)) return "plain";
  return ROCKS[kind] ?? (tumbles(kind) ? "right" : null);
}

/** The turns `kind` offers: a ship "plain" or "relit"; tumbling items and asteroids a direction or "flat". */
export function turnable(kind) {
  if (isShip(kind)) return ["plain", "relit"];
  return defaultTurn(kind) ? [...Object.keys(DIRECTIONS), "flat"] : [];
}

/** A picture as a premultiplied canvas, each pixel blown up `k` times (hard pixels). */
export function toCanvas(pic, k = 1) {
  const img = parts.blank(pic.width * k, pic.height * k);
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const s = (((y / k) | 0) * pic.width + ((x / k) | 0)) * 4, a = pic.data[s + 3] / 255;
      img.d.set([pic.data[s] * a, pic.data[s + 1] * a, pic.data[s + 2] * a, pic.data[s + 3]], (y * img.w + x) * 4);
    }
  return img;
}

/** A canvas as the game reads it: faint pixels dropped, the rest solid against black, never pure black. */
export function toPicture(img) {
  const out = { width: img.w, height: img.h, data: new Uint8ClampedArray(img.w * img.h * 4) };
  for (let i = 0; i < img.d.length; i += 4) {
    if (img.d[i + 3] < 40) continue;
    out.data.set([1, 1, 1].map((m, c) => Math.max(m, Math.round(img.d[i + c]))).concat(255), i);
  }
  return out;
}

/** Turned `deg` degrees clockwise about the centre, nearest pixel (no new colours). */
function spinNearest(pic, deg) {
  const w = pic.width, h = pic.height, a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - w / 2, dy = y + 0.5 - h / 2;
      const sx = Math.floor(w / 2 + cos * dx + sin * dy), sy = Math.floor(h / 2 - sin * dx + cos * dy);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      out.data.set(pic.data.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * w + x) * 4);
    }
  return out;
}

/** `n` frames of `first` turning `how`: a ball for an asteroid, a solid for an item. */
export function turned(kind, first, n, how) {
  if (DIRECTIONS[how]) {
    if (ROCKS[kind]) // a lumpy round rock: a ball, matte
      return turn(first, n, DIRECTIONS[how], { depth: 0.75, metal: 0, gain: 0.4, sphere: true, shine: 0, brightest: 1.15 });
    return turn(first, n, DIRECTIONS[how]);
  }
  if (ROCKS[kind]) return Array.from({ length: n }, (_, i) => spinNearest(first, (360 * i) / n)); // flat: spinning in the picture
  // an item's coin: tumbled at 4x, then brought down
  const side = Math.max(first.width, first.height), big = toCanvas(first, parts.SUPER);
  return Array.from({ length: n }, (_, i) => toPicture(parts.reduce(parts.tilt(big, i / n), side)));
}

/** A cell of a sheet, and pasting one back (replacing what was there). */
export function cellOf(sheet, c, r, cw, ch) {
  const out = { width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) };
  for (let y = 0; y < ch; y++) {
    const s = ((r * ch + y) * sheet.width + c * cw) * 4;
    out.data.set(sheet.data.subarray(s, s + cw * 4), y * cw * 4);
  }
  return out;
}
export function putCell(sheet, cell, c, r) {
  for (let y = 0; y < cell.height; y++)
    sheet.data.set(cell.data.subarray(y * cell.width * 4, (y + 1) * cell.width * 4), ((r * cell.height + y) * sheet.width + c * cell.width) * 4);
}
const drawn = (cell) => { for (let i = 3; i < cell.data.length; i += 4) if (cell.data[i]) return true; return false; };

/**
 * The sheet remade turning `how` from its first frame (tumbling rows, or every drawn frame of an
 * asteroid), or a ship's headings "relit" (every pixel kept, only its light changed); "plain" is the
 * ship as it is; `strength` (0..1) is how strong a ship's shine is.
 */
export function turnSheet(kind, sheet, how, strength = null) {
  if (!turnable(kind).includes(how)) throw new RangeError("That graphic can't turn that way.");
  if (!sheet?.data || sheet.data.length !== sheet.width * sheet.height * 4) throw new RangeError("Load a picture to turn.");
  const out = { width: sheet.width, height: sheet.height, data: new Uint8ClampedArray(sheet.data) };
  if (isShip(kind)) {
    if (sheet.width !== SHIP.width || sheet.height !== SHIP.height) throw new RangeError("A ship sheet is 360×144: 40 headings of 36×36.");
    if (how === "plain") return out;
    const at = (i) => [i % SHIP.columns, Math.floor(i / SHIP.columns)];
    const frames = Array.from({ length: SHIP.headings }, (_, i) => cellOf(sheet, ...at(i), SHIP.cell, SHIP.cell));
    relight(frames, strength ?? SHINE).forEach((f, i) => putCell(out, f, ...at(i)));
    return out;
  }
  const cell = SHEETS[kind]?.cell ?? MAPART[kind].cell;
  if (sheet.width % cell || sheet.height % cell) throw new RangeError(`That picture doesn't match the game's ${cell}×${cell} frames.`);
  const cols = sheet.width / cell, rows = sheet.height / cell;
  let runs;
  if (ROCKS[kind]) { // one turn through every drawn frame, left to right, top to bottom
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (drawn(cellOf(sheet, c, r, cell, cell))) cells.push([c, r]);
    runs = [cells];
  } else {
    runs = [];
    for (let r = 0; r < rows; r++) if ((SHEETS[kind].rows[r] ?? SHEETS[kind].rows.at(-1)).anim === "tilt") runs.push(Array.from({ length: cols }, (_, c) => [c, r]));
  }
  for (const cells of runs) {
    if (!cells.length) continue;
    const first = cellOf(sheet, ...cells[0], cell, cell);
    if (!drawn(first)) continue;
    turned(kind, first, cells.length, how).forEach((f, i) => putCell(out, f, ...cells[i]));
  }
  return out;
}
