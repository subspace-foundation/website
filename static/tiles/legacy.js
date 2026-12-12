// The generated sheets' old layout (four sets a sheet, 33 pieces a set), so a map saved with one of the
// old sheets can be moved to the three-set sheets that replaced it (website#359). Plain module: no DOM.
//
// Old layout: each set a block 4 tiles wide and 8 high in columns 1-16 (the same fold, inside, turns,
// tees and double rows the new blocks start with), each set's line cross and inside scuff in row 9
// (columns 2i+1 and 2i+2), damage placeholders in columns 17-19 (two rows a set), a spare at row 9,
// column 9. The 14 shapes that weren't drawn used the drawn piece closest to them, so a map only ever
// holds the tiles listed here.
import { FOLD, COLS, MASKS, canon } from "./tilegen.js";

export const OLD_SETS = 4;
const at = (c, r) => r * COLS + c + 1;
const CROSS = 15;
/** The 33 masks the old sheets drew. */
export const OLD_DRAWN = [...FOLD.flat(), CROSS];
const bits = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
/** The drawn mask an old sheet used for a mask: as the old nearest() chose it. */
export function oldNearest(mask) {
  const m = canon(mask);
  if (OLD_DRAWN.includes(m)) return m;
  let best = -1, cost = 99;
  for (const d of OLD_DRAWN) {
    if ((d & 15) !== (m & 15)) continue;
    const c = bits((d ^ m) & 240) * 2 + bits(d & 240) / 8;
    if (c < cost) { cost = c; best = d; }
  }
  return best;
}
/** The tile old set i (0-3) drew for a mask. */
export function oldTileOf(i, mask) {
  const m = oldNearest(mask);
  if (m === CROSS) return at(2 * i, 8);
  for (let r = 0; r < FOLD.length; r++) { const c = FOLD[r].indexOf(m); if (c >= 0) return at(4 * i + c, r); }
  return null;
}
/** The tile of old set i's inside scuff. */
export const oldScuff = (i) => at(2 * i + 1, 8);
/** The tile of old set i's plain inside piece. */
export const oldInside = (i) => oldTileOf(i, 255);

/** The wall tiles of old set i: its block, its cross and its inside scuff. */
export function oldTiles(i) {
  const out = [];
  FOLD.forEach((row, r) => row.forEach((_, c) => out.push(at(4 * i + c, r))));
  out.push(at(2 * i, 8), oldScuff(i));
  return out;
}

/** The old sets as v2 layouts (every canonical mask to the tile the old sheet drew for it, the inside
    piece with its scuff), for Autotile.retile's `from`. */
export const oldLayouts = () => Array.from({ length: OLD_SETS }, (_, i) => {
  const pieces = {};
  for (const m of MASKS) pieces[String(m)] = oldTileOf(i, m);
  pieces["255"] = [oldTileOf(i, 255), oldScuff(i)];
  return { id: `old-set-${i + 1}`, name: `Old set ${i + 1}`, pieces };
});

/** Which old sets a map's tiles use, in order: [0, 3] when it has set 1's and set 4's walls. */
export function oldSetsUsed(grid) {
  const setOf = new Map();
  for (let i = 0; i < OLD_SETS; i++) for (const t of oldTiles(i)) setOf.set(t, i);
  const seen = new Set();
  for (let i = 0; i < grid.length; i++) { const k = setOf.get(grid[i]); if (k !== undefined) seen.add(k); }
  return [...seen].sort();
}
