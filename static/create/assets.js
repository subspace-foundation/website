// The design editor's asset library: images added to a design (PNG and BMP under assets/), the
// grid-font check, and the sheet slicer that turns a sprite sheet into frames. No DOM here.

import { safeName, pathProblem } from "./manifest.js";

export const MAX_SIDE = 4096; // pack-format: a client should refuse a larger image before decoding it
export const PACK_LIMIT = 4194304;

/** { type: "png" | "bmp", width, height } from an image's header, or null for anything else. */
export function imageSize(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
  if (u8.length >= 24 && PNG.every((b, i) => u8[i] === b) && String.fromCharCode(...u8.subarray(12, 16)) === "IHDR")
    return { type: "png", width: dv.getUint32(16), height: dv.getUint32(20) };
  if (u8.length >= 26 && u8[0] === 0x42 && u8[1] === 0x4d) {
    const header = dv.getUint32(14, true);
    if (header === 12) return { type: "bmp", width: dv.getUint16(18, true), height: dv.getUint16(20, true) };
    return { type: "bmp", width: Math.abs(dv.getInt32(18, true)), height: Math.abs(dv.getInt32(22, true)) };
  }
  return null;
}

/** Where an image added from a file goes in the pack: assets/<safe name>, not taken already. */
export function assetPath(fileName, taken = []) {
  const name = safeName(fileName);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  let p = `assets/${stem}.${ext}`;
  for (let n = 2; taken.includes(p); n++) p = `assets/${stem}-${n}.${ext}`;
  return p;
}

/** Why an image can't go in the pack, or null. */
export function imageProblem(path, bytes) {
  const size = imageSize(bytes);
  const p = pathProblem(path);
  if (p) return p.message;
  if (!size || !/\.(png|bmp)$/.test(path) || size.type !== path.slice(-3))
    return `${path.slice(7)} isn't a PNG or BMP image.`;
  if (size.width < 1 || size.height < 1) return `${path.slice(7)} has no pixels.`;
  if (size.width > MAX_SIDE || size.height > MAX_SIDE)
    return `${path.slice(7)} is ${size.width} × ${size.height}; images may be at most ${MAX_SIDE} pixels a side.`;
  return null;
}

/**
 * A grid font's cells (the spec: 16 columns and 6 rows, characters 32 to 127, the cell rounded
 * down): { ok, cell: [w, h], note }. ok is false when the image is too small to have cells; a note
 * says when rounding down leaves pixels unused, which usually means the grid is drawn wrong.
 */
export function gridFont(width, height) {
  const cw = Math.floor(width / 16), ch = Math.floor(height / 6);
  if (cw < 1 || ch < 1)
    return { ok: false, cell: [cw, ch], note: `A grid font is 16 cells across and 6 down; ${width} × ${height} is too small for that.` };
  const spare = [width - cw * 16, height - ch * 6];
  const note = spare[0] || spare[1]
    ? `Cells are ${cw} × ${ch}; the last ${spare[0]} pixels across and ${spare[1]} down aren't used. A grid font is usually exactly 16 × 6 cells.`
    : `Cells are ${cw} × ${ch}: characters 32 to 127, 16 to a row.`;
  return { ok: true, cell: [cw, ch], note };
}

/**
 * A sheet's frames, left to right then top to bottom: [[x, y, w, h], ...], for `src`. Give the
 * grid as columns and rows; cells are rounded down and pixels left over are not used.
 */
export function sliceGrid(width, height, cols, rows) {
  if (!(Number.isInteger(cols) && Number.isInteger(rows) && cols >= 1 && rows >= 1)) return [];
  const w = Math.floor(width / cols), h = Math.floor(height / rows);
  if (w < 1 || h < 1) return [];
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([c * w, r * h, w, h]);
  return out;
}

/** The images among a pack's files: [{ path, width, height, type, bytes }]. */
export function imagesIn(files) {
  const out = [];
  for (const f of files) {
    if (!/^assets\/.+\.(png|bmp)$/.test(f.path)) continue;
    const s = imageSize(f.data);
    if (s) out.push({ path: f.path, ...s, bytes: f.data.length });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** Elements that use an image, as its asset (or a variant set's default, for one bound), font or nothing. */
export function elementUsesOf(design, path) {
  return (design.elements || []).filter((e) => e.asset === path || e.asset?.default === path || e.opts?.font === path).map((e) => e.id);
}

/**
 * What uses an image: the elements (their ids), then the name effects whose glow or particles draw
 * it ("name effect <name>"). An image in use isn't removed from the pack.
 */
export function usesOf(design, path) {
  const effects = (Array.isArray(design.name_effects) ? design.name_effects : [])
    .filter((x) => x && typeof x === "object" && !Array.isArray(x))
    .filter((x) => x.glow?.image === path || (Array.isArray(x.emitters) && x.emitters.some((e) => e?.image === path)))
    .map((x) => `name effect ${typeof x.name === "string" && x.name.trim() ? x.name : x.id}`);
  return [...elementUsesOf(design, path), ...effects];
}
