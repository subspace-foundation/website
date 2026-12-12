// A tiny synthetic classic sheet for the Classic community tilesets' tests (the real sheets are kept
// outside this repository): four styles in the classic 4x4 blocks along the top (3x3 box, vertical bar
// to its right, flat bar below, single in the corner), drawn from the Foundry sets; a "text" tile of
// noise at column 1, row 6 (tile 96, the sheet's "text") that must never reach a sheet; the Foundry's special tiles.
// With `studs`, the styles it names are box-style: every piece of their box and bars carries a stud in its
// middle (a bevelled square, away from the rims), as the classic box-style sheets do. With `tintBars`,
// the styles it names have their bars and single drawn bluer than their box, so a piece taken from a
// bar can be told from one taken from the box.
//   node tests/tiles/classic-fixture.mjs <dir>   writes <dir>/2003/Fixture0001.bmp and <dir>/styles.json
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as T from "../../static/tiles/tilegen.js";
import { Bmp } from "../../static/map/tiles.js";

const { n: N, e: E, s: S, w: W, ne: NE, se: SE, sw: SW, nw: NW } = T.B, TS = T.TS;
// a classic piece's full mask: the diagonals between two wall sides are wall, as inside a box
const full = (m) => m | (m & N && m & E ? NE : 0) | (m & S && m & E ? SE : 0) | (m & S && m & W ? SW : 0) | (m & N && m & W ? NW : 0);

/** A piece with a stud in its middle: a square from `a` to `b` (an 8 x 8 by default), lit from the top
    left, in its own colours, `amp` brighter. */
export function studded(px, { a = 4, b = 12, amp = 45 } = {}) {
  const o = new Uint8Array(px), add = (i, d) => { for (let c = 0; c < 3; c++) o[i + c] = Math.max(16, Math.min(255, o[i + c] + d)); };
  for (let y = a; y < b; y++) for (let x = a; x < b; x++) add((y * TS + x) * 4, y === a || x === a ? 2 * amp : y === b - 1 || x === b - 1 ? -(amp - 5) : amp);
  return o;
}

/** A piece made bluer: its red and green lowered, its blue raised. */
export const tinted = (px) => { const o = new Uint8Array(px); for (let i = 0; i < o.length; i += 4) { o[i] = o[i] >> 1; o[i + 1] = o[i + 1] >> 1; o[i + 2] = Math.min(255, o[i + 2] + 80); } return o; };

export function fixtureSheet({ studs = [], tintBars = [], stud = {} } = {}) {
  // four styles in the source, as the classic sheets have; a built sheet takes three of them
  const sets = [...T.THEMES.foundry.sets, T.THEMES.annex.sets[0]], rgba = new Uint8Array(T.SHEET_W * T.SHEET_H * 4);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const put = (x, y, px) => { for (let r = 0; r < TS; r++) rgba.set(px.subarray(r * TS * 4, (r + 1) * TS * 4), ((y * TS + r) * T.SHEET_W + x * TS) * 4); };
  const BOX = [[E | S, E | S | W, S | W], [N | E | S, 15, N | S | W], [N | E, N | E | W, N | W]];
  sets.forEach((spec, i) => {
    const st = T.makeStyle(spec), x0 = 3 + 4 * i, plain = (m) => T.piece(st, T.canon(full(m)));
    const p = studs.includes(i) ? (m) => (m === 0 ? plain(m) : studded(plain(m), stud)) : plain;
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) put(x0 + k, j, p(BOX[j][k]));
    const bar = tintBars.includes(i) ? (m) => tinted(p(m)) : p;
    [S, N | S, N].forEach((m, k) => put(x0 + 3, k, bar(m)));
    [E, E | W, W].forEach((m, k) => put(x0 + k, 3, bar(m)));
    put(x0 + 3, 3, bar(0));
  });
  const noise = new Uint8Array(TS * TS * 4), r = T.rng(9);
  for (let i = 0; i < noise.length; i += 4) noise.set([200 + ((r() * 50) | 0), 30, 30, 255], i);
  put(0, 5, noise);
  const sp = T.sheet(T.THEMES.foundry.sets).rgba;
  for (let t = 162; t <= 190; t++) {
    const sx = ((t - 1) % 19) * TS, sy = Math.floor((t - 1) / 19) * TS;
    for (let y = 0; y < TS; y++) rgba.set(sp.subarray(((sy + y) * T.SHEET_W + sx) * 4, ((sy + y) * T.SHEET_W + sx + TS) * 4), ((sy + y) * T.SHEET_W + sx) * 4);
  }
  return { bmp: Bmp.write(Bmp.quantize(rgba, T.SHEET_W, T.SHEET_H)), noise };
}

/** Writes the sheet under dir/2003/ and returns { bmp, noise, spec } (spec: a styles file for it). */
export function writeFixture(dir, opts = {}) {
  const { bmp, noise } = fixtureSheet(opts), sha256 = createHash("sha256").update(bmp).digest("hex");
  mkdirSync(join(dir, "2003"), { recursive: true });
  writeFileSync(join(dir, "2003", "Fixture0001.bmp"), bmp);
  const style = (i) => ({ id: `s${i}`, name: `Style ${i}`, source: "Fixture0001.bmp", box: [3 + 4 * i, 0] });
  const spec = {
    sources: { "Fixture0001.bmp": { year: "2003", sha256, duplicates: [], text: [{ tiles: [96, 96], text: "Fixture Zone" }] } },
    sheets: [{ id: "fixture", name: "Fixture", specials: "Fixture0001.bmp", styles: [0, 1, 2].map(style) }],
  };
  writeFileSync(join(dir, "styles.json"), JSON.stringify(spec, null, 1) + "\n");
  return { bmp, noise, spec };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFixture(process.argv[2]);
