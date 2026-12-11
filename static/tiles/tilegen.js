// Wall tile art that joins up: every piece of a wall is drawn so it meets its neighbours with no seam.
// Ported from the Foundation zone's procedural generator (ships/tilegen.py) to an ES module with no
// DOM, so the Tileset tool, the map editor and node tests share it.
//
// A wall cell's picture depends on which of its eight neighbours are wall too (its mask). Every
// pixel is drawn from two numbers:
//   d     how far the pixel is from the nearest place the wall stops: 0 on the outline, 1 next to
//         it, ... An outline runs along each closed side (no wall that way) and, where two walled
//         sides meet at an open diagonal, round the inside corner (Chebyshev distance).
//   face  which way that outline faces (N, E, S or W), for light from the top left.
// plus the pixel's place in the 16 x 16 cell. Because d and face at the edge of one tile carry on
// in the next exactly as on one big picture, pieces join seamlessly (tests/tiles checks d against a
// distance transform of whole random maps).
//
// Masks use the map editor's bits (static/map/autotile.js): N=1 E=2 S=4 W=8 NE=16 SE=32 SW=64
// NW=128. A diagonal only matters when both sides beside it are wall, so of the 256 masks only 47
// differ: canon() drops the rest. The Foundation tile layout v2 (docs/tile-layout.md) keys pieces
// by these canonical masks.

export const TS = 16, COLS = 19, ROWS = 10, SHEET_W = COLS * TS, SHEET_H = ROWS * TS;
export const B = { n: 1, e: 2, s: 4, w: 8, ne: 16, se: 32, sw: 64, nw: 128 };
const { n: N, e: E, s: S, w: W, ne: NE, se: SE, sw: SW, nw: NW } = B;
const DIAGS = [[NE, N, E], [SE, S, E], [SW, S, W], [NW, N, W]];
export const FAR = 99; // d for a pixel no outline is near
export const SETS = 4, WALL_LAST = 161;

// ---- masks ------------------------------------------------------------------------------------

/** The mask with the diagonals that can't matter dropped. */
export function canon(mask) {
  let m = mask & (N | E | S | W);
  for (const [d, a, b] of DIAGS) if (mask & d && mask & a && mask & b) m |= d;
  return m;
}

/** The 47 canonical masks, in ascending order. */
export const MASKS = [...new Set(Array.from({ length: 256 }, (_, m) => canon(m)))].sort((a, b) => a - b);

// ---- the folded layout --------------------------------------------------------------------------
// Each wall type (set) is a block 4 tiles wide and 8 high, the four side by side in columns 1-16,
// laid out the same way every time so a person can read the sheet:
//   rows 1-4  the fold: a 3 x 3 box (corners and edges round the inside piece in the middle), the
//             vertical bar down column 4, the flat bar along row 4, the single tile in the corner;
//   rows 5-6  the four inside corners, drawn as a small hole, and the four line turns, drawn as a
//             small loop;
//   rows 7-8  the line tees and the double inside corners (rarely needed).
// Each type's line cross sits in columns 17-18 of rows 7-8, and the inside details (the inside piece
// with a small detail) fill the rest of columns 17-19 and the start of row 9. Tiles 162-190 are the
// specials. 33 masks are drawn; the other 14 (a tee or an edge with one diagonal, the opposite
// double inside corners, the triple ones) use the drawn piece closest to them (nearest()).
const BOX = (m) => canon(m | NE | SE | SW | NW); // a block piece: the diagonals between its sides filled
/** The masks of a type's block, row by row (4 columns each). */
export const FOLD = [
  [BOX(E | S), BOX(E | S | W), BOX(S | W), S],
  [BOX(N | E | S), 255, BOX(N | S | W), N | S],
  [BOX(N | E), BOX(N | E | W), BOX(N | W), N],
  [E, E | W, W, 0],
  [255 & ~SE, 255 & ~SW, E | S, S | W],
  [255 & ~NE, 255 & ~NW, N | E, N | W],
  [E | S | W, N | E | S, N | S | W, N | E | W],
  [255 & ~NE & ~NW, 255 & ~NE & ~SE, 255 & ~SE & ~SW, 255 & ~SW & ~NW],
];
const CROSS = [[16, 6], [17, 6], [16, 7], [17, 7]]; // each type's line cross (column, row)
const at = (c, r) => r * COLS + c + 1;
/** The masks drawn for every type (33). */
export const DRAWN = [...FOLD.flat(), N | E | S | W];
/** Tiles holding the inside details, in order; detail k of type i is VARIANTS[k * SETS + i]. */
export const VARIANTS = (() => {
  const v = [];
  for (let r = 0; r < 6; r++) for (let c = 16; c < 19; c++) v.push(at(c, r));
  v.push(at(18, 6), at(18, 7));
  for (let c = 0; c < 9; c++) v.push(at(c, 8));
  return v;
})();
/** Drawn pieces per type. */
export const PIECES = DRAWN.length;

const bits = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
/** The drawn mask a canonical mask uses: itself when drawn, else the drawn one with the same sides
    and the fewest differing diagonals (fewer diagonals first on a tie). */
export function nearest(mask) {
  const m = canon(mask);
  if (DRAWN.includes(m)) return m;
  let best = -1, cost = 99;
  for (const d of DRAWN) {
    if ((d & 15) !== (m & 15)) continue;
    const c = bits((d ^ m) & 240) * 2 + bits(d & 240) / 8;
    if (c < cost) { cost = c; best = d; }
  }
  return best;
}
const PLACE = new Map(); // `${set},${mask}` -> tile, for the drawn masks
for (let i = 0; i < SETS; i++) {
  FOLD.forEach((row, r) => row.forEach((m, c) => PLACE.set(`${i},${m}`, at(i * 4 + c, r))));
  PLACE.set(`${i},${N | E | S | W}`, at(...CROSS[i]));
}
const WHAT = new Map(); // tile -> { set, mask } or { set, variant }
for (const [k, t] of PLACE) { const [set, mask] = k.split(",").map(Number); WHAT.set(t, { set, mask }); }
VARIANTS.forEach((t, j) => WHAT.set(t, { set: j % SETS, variant: Math.floor(j / SETS) }));
/** What wall tile t (1-161) holds: { set, mask } for a piece, { set, variant } for an inside detail. */
export const tileWhat = (t) => WHAT.get(t) || null;

/** The canonical mask of (x, y), where isWall(x, y) says whether a cell is wall. */
export function maskAt(isWall, x, y) {
  let m = 0;
  for (const [bit, dx, dy] of [[N, 0, -1], [E, 1, 0], [S, 0, 1], [W, -1, 0], [NE, 1, -1], [SE, 1, 1], [SW, -1, 1], [NW, -1, -1]])
    if (isWall(x + dx, y + dy)) m |= bit;
  return canon(m);
}

// ---- distance to the outline --------------------------------------------------------------------

/** Every outline near pixel (x, y) of a piece, as [distance, facing]. A pixel on the mitre of an
 *  inside corner is listed once per side it could belong to. */
export function outlineCandidates(mask, x, y) {
  const c = [];
  if (!(mask & N)) c.push([y, "N"]);
  if (!(mask & S)) c.push([TS - 1 - y, "S"]);
  if (!(mask & W)) c.push([x, "W"]);
  if (!(mask & E)) c.push([TS - 1 - x, "E"]);
  const rx = TS - 1 - x, ry = TS - 1 - y;
  for (const [d, a, b, u, v, fu, fv] of [[NW, N, W, y, x, "N", "W"], [NE, N, E, y, rx, "N", "E"],
    [SW, S, W, ry, x, "S", "W"], [SE, S, E, ry, rx, "S", "E"]]) {
    if (mask & a && mask & b && !(mask & d)) {
      if (u >= v) c.push([u, fu]);
      if (v >= u) c.push([v, fv]);
    }
  }
  return c;
}

/** [d, face] for pixel (x, y) of a piece; on a mitre the first listed side wins. */
export function field(mask, x, y) {
  let best = [FAR, "N"];
  for (const c of outlineCandidates(mask, x, y)) if (c[0] < best[0]) best = c;
  return best;
}

// ---- styles -------------------------------------------------------------------------------------

const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
const add = (c, k) => c.map((v) => Math.max(10, Math.min(255, Math.round(v + k))));

/** A small seeded random number generator (mulberry32): same seed, same art. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 16 x 16 noise that wraps at the tile edges (so it tiles), about -amp..amp. stretch > 1 smears
 *  it sideways (brushed metal). */
export function torusNoise(seed, amp, stretch = 1, smooth = 2) {
  const r = rng(seed);
  let g = Array.from({ length: TS }, () => Array.from({ length: TS }, () => r() * 2 - 1));
  for (let k = 0; k < smooth; k++) {
    g = g.map((row, y) => row.map((v, x) => (v * 2 + g[y][(x + 1) % TS] * stretch + g[y][(x + TS - 1) % TS] * stretch
      + g[(y + 1) % TS][x] + g[(y + TS - 1) % TS][x]) / (4 + 2 * stretch)));
  }
  let peak = 0;
  for (const row of g) for (const v of row) peak = Math.max(peak, Math.abs(v));
  return g.map((row) => row.map((v) => (v / (peak || 1)) * amp));
}

function bevel(s, d, face) {
  const lit = face === "N" || face === "W";
  if (d === 0) return lit ? s.hi : s.lo;
  if (d === 1) return mix(s.base, lit ? s.hi : s.lo, 0.5);
  return null;
}

// Each material shades one pixel from (style, d, face, x, y); x and y are inside the tile.
const SHADERS = {
  plate(s, d, f, x, y) {
    const b = bevel(s, d, f); if (b) return b;
    const c = add(s.base, s.noise(x, y));
    if (d === 2) return add(c, -28); // groove inside the rim
    if (d === 3) return add(c, 14);
    if (d >= 4) { // panel seams where tiles meet inside a block, rivets in the panel corners
      if (x === 0 || y === 0) return add(c, -30);
      if (x === 1 || y === 1) return add(c, 16);
      if (d >= 5) for (const [rx, ry] of [[4, 4], [12, 4], [4, 12], [12, 12]]) {
        if (x === rx && y === ry) return add(s.hi, -10);
        if (x === rx + 1 && y === ry + 1) return add(c, -34);
        if ((x === rx + 1 && y === ry) || (x === rx && y === ry + 1)) return add(c, 18);
      }
    }
    return c;
  },
  lit(s, d, f, x, y) {
    const b = bevel(s, d, f); if (b) return b;
    const c = add(s.base, s.noise(x, y));
    if (d === 2) return add(c, -14);
    if (d === 3) return (x + y) % 2 === 0 ? s.accent : mix(s.accent, s.base, 0.45); // the light strip
    if (d === 4) return mix(c, s.accent, 0.22);
    if (x === 7 || x === 8 || y === 7 || y === 8) return mix(c, s.accent, 0.12); // faint grid
    return add(c, -8);
  },
  stone(s, d, f, x, y) {
    const lit = f === "N" || f === "W";
    if (d === 0) return lit ? s.hi : s.lo;
    const c = add(s.base, s.noise(x, y));
    if (d === 1) return add(c, lit ? 20 : -22);
    const shift = (y >> 3) % 2 ? 8 : 0;
    if (y % 8 === 7 || (x + shift) % TS === 15) return mix(c, s.lo, 0.55); // mortar
    if (y % 8 === 0 || (x + shift) % TS === 0) return add(c, 12);
    return c;
  },
  hazard(s, d, f, x, y) {
    const b = bevel(s, d, f); if (b) return b;
    const c = add(s.base, s.noise(x, y));
    if (d >= 2 && d <= 4) return Math.floor((x + y) / 3) % 2 === 0 ? s.accent : add(s.lo, 8); // stripes
    if (d === 5) return add(c, -24);
    if ((x * 7 + y * 3) % 23 === 0) return add(c, -30); // rust pits
    return c;
  },
  crystal(s, d, f, x, y) {
    const b = bevel(s, d, f); if (b) return b;
    const c = add(s.base, s.noise(x, y));
    if ((x + y) % 16 === 0 || (((x - y) % 16) + 16) % 16 === 8) return mix(c, s.hi, 0.6); // facets
    if ((x + y) % 16 === 1) return add(c, -18);
    if (d === 2) return mix(c, s.accent, 0.35);
    return c;
  },
  // Dark iron with an inlaid chain along the rim and a bolt boss in the middle of wide panels.
  inlay(s, d, f, x, y) {
    const b = bevel(s, d, f); if (b) return b;
    const c = add(s.base, s.noise(x, y));
    if (d === 2) return add(c, -26);
    if (d === 3) return (x + y) % 4 < 2 ? s.accent : add(s.accent, -70);
    if (d === 4) return add(c, -20);
    const dx = 2 * x - 15, dy = 2 * y - 15, r2 = dx * dx + dy * dy; // squared, doubled: exact
    if (d >= 6 && r2 < 41) return r2 < 13 ? mix(s.accent, s.hi, 0.35) : add(s.lo, 20);
    if (d >= 6 && r2 >= 90 && r2 < 128) return add(c, -24);
    if (d >= 5 && (x === 0 || y === 0)) return add(c, -34);
    return c;
  },
};

export const MATERIALS = {
  plate: "Plate (rims, rivets)",
  lit: "Lit panel (light strip)",
  stone: "Stone blocks",
  hazard: "Hazard stripes",
  crystal: "Crystal facets",
  inlay: "Inlay (dark iron, accent chain)",
};

/**
 * A style ready to draw from a plain description:
 *   { name, material, base, hi, lo, accent: [r,g,b], seed, noise (texture amount, 0-24),
 *     surface?: 16x16 numbers (a surface texture, e.g. from surfaceFromImage, used instead of noise) }
 */
export function makeStyle(spec) {
  const material = SHADERS[spec.material] ? spec.material : "plate";
  const amp = Number.isFinite(spec.noise) ? spec.noise : 8;
  const table = spec.surface || torusNoise(spec.seed ?? 1, amp, material === "plate" ? 3 : 1);
  return {
    name: spec.name || MATERIALS[material], material,
    base: spec.base, hi: spec.hi, lo: spec.lo, accent: spec.accent || [0, 0, 0],
    noise: (x, y) => table[y % TS][x % TS],
  };
}

const noBlack = (c) => (c[0] + c[1] + c[2] >= 24 ? c : [10, 10, 12]);

/** The colour of pixel (x, y) of the piece for `mask`, in a style from makeStyle. */
export function shade(style, mask, x, y) {
  const [d, face] = field(mask, x, y);
  return noBlack(SHADERS[style.material](style, d, face, x, y));
}

/** One 16 x 16 piece as RGBA. */
export function piece(style, mask) {
  const out = new Uint8ClampedArray(TS * TS * 4), m = canon(mask);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const c = shade(style, m, x, y), i = (y * TS + x) * 4;
    out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
  }
  return out;
}

/** A plain inside piece with a small detail in its middle (never near its edges, so it joins the
 *  plain inside pieces round it exactly): k picks the detail. */
export function variant(style, k) {
  const out = piece(style, 255), r = rng(0x9e37 + k * 7919);
  const put = (x, y, c) => { const i = (y * TS + x) * 4; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; };
  const px = (x, y) => { const i = (y * TS + x) * 4; return [out[i], out[i + 1], out[i + 2]]; };
  const ox = 4 + Math.floor(r() * 3), oy = 4 + Math.floor(r() * 3);
  switch (k % 4) {
    case 0: // a vent: three short slots
      for (let j = 0; j < 3; j++) for (let x = ox; x < ox + 6; x++) put(x, oy + j * 2, noBlack(add(px(x, oy + j * 2), -36)));
      break;
    case 1: // a hatch: a small framed square
      for (let i = 0; i < 6; i++) { put(ox + i, oy, style.hi); put(ox, oy + i, style.hi); put(ox + i, oy + 5, noBlack(style.lo)); put(ox + 5, oy + i, noBlack(style.lo)); }
      break;
    case 2: // a crack
      for (let i = 0, x = ox, y = oy; i < 7; i++) { put(x, y, noBlack(add(px(x, y), -44))); x += r() < 0.6 ? 1 : 0; y += 1; }
      break;
    default: // an accent lamp
      put(ox + 2, oy + 2, noBlack(style.accent[0] + style.accent[1] + style.accent[2] ? style.accent : style.hi));
      put(ox + 3, oy + 2, noBlack(add(px(ox + 3, oy + 2), -30)));
      put(ox + 2, oy + 3, noBlack(add(px(ox + 2, oy + 3), -30)));
  }
  return out;
}

// ---- special tiles --------------------------------------------------------------------------------
// The classic special slots: doors (vertical 162-165, horizontal 166-169, four frames), the flag
// (170, drawn by the game from its own sprite: left empty), safe zone (171), goal (172), fly-over
// (173-175) and fly-under (176-190). Black stays black: it is see-through in the game.

/** RGBA for special tile t (162-190), in a style's colours; null for a slot left empty. */
export function special(style, t) {
  if (t < 162 || t > 190 || t === 170) return null;
  const out = new Uint8ClampedArray(TS * TS * 4);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    let c = [0, 0, 0];
    if (t <= 169) {
      const along = t <= 165 ? y : x, across = t <= 165 ? x : y, frame = (t - 162) % 4;
      if (across >= 6 && across <= 9 && (along + frame * 2) % 8 < 6) c = add(style.hi, -20);
    } else if (t === 171) c = (x + y) % 4 ? [24, 72, 40] : [40, 120, 64];
    else if (t === 172) c = ((x >> 2) + (y >> 2)) % 2 ? [70, 50, 120] : [100, 76, 170];
    else if (x % 4 === 0 || y % 4 === 0) c = add(style.base, t <= 175 ? -30 : -40);
    const i = (y * TS + x) * 4;
    out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
  }
  return out;
}

// ---- tilesets and their layout ----------------------------------------------------------------------

/** Which set an inside-detail tile belongs to, and its detail number; null for other tiles. */
export const variantOf = (t) => { const w = WHAT.get(t); return w && w.variant !== undefined ? { set: w.set, k: w.variant } : null; };
/** The tile set i draws for a mask (the nearest drawn piece when that mask isn't drawn itself). */
export const tileOf = (set, mask) => PLACE.get(`${set},${nearest(mask)}`);

/**
 * A whole tileset (304 x 160 RGBA) from four style specs, in the folded layout above: each set's 33
 * pieces in its block, the inside details, the specials in set 1's colours. Returns { width, height, rgba }.
 */
export function sheet(specs) {
  if (!Array.isArray(specs) || specs.length !== SETS) throw new Error(`a tileset has ${SETS} wall sets`);
  const styles = specs.map(makeStyle), rgba = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
  const blit = (t, px) => {
    if (!px) return;
    const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
    for (let y = 0; y < TS; y++) rgba.set(px.subarray(y * TS * 4, (y + 1) * TS * 4), ((sy + y) * SHEET_W + sx) * 4);
  };
  styles.forEach((s, i) => DRAWN.forEach((m) => blit(tileOf(i, m), piece(s, m))));
  for (const t of VARIANTS) { const v = variantOf(t); blit(t, variant(styles[v.set], v.k)); }
  for (let t = 162; t <= 190; t++) blit(t, special(styles[0], t));
  // the rest stays black (index 0, see-through): only empty slots
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return { width: SHEET_W, height: SHEET_H, rgba };
}

// How often the plain inside piece comes up among its variants (a tile may repeat in a list): 12 to
// a set's 7 or 8 details, so about one inside cell in three carries one.
const FILL_WEIGHT = 12;

/**
 * The Foundation tile layout v2 for a tileset drawn by sheet(): one set per style, every canonical
 * mask -> its tile (the nearest drawn piece for the 14 that aren't drawn); the inside piece (mask
 * 255) also lists the set's details.
 */
export function layout(specs, meta = {}) {
  const sets = specs.map((s, i) => {
    const pieces = {};
    for (const m of MASKS) pieces[String(m)] = tileOf(i, m);
    const variants = [];
    for (const t of VARIANTS) if (variantOf(t).set === i) variants.push(t);
    pieces["255"] = [...Array(FILL_WEIGHT).fill(tileOf(i, 255)), ...variants];
    return { id: s.id || `set-${i + 1}`, name: s.name || `Set ${i + 1}`, pieces };
  });
  const out = { format: "subspace-tile-layout", version: 2, name: meta.name || "Generated tileset" };
  if (meta.licence) out.licence = meta.licence;
  out.tileset = { columns: COLS, rows: ROWS, tileSize: TS };
  out.sets = sets;
  return out;
}

/** Errors in a v2 layout, as strings; [] when it follows the rules in docs/tile-layout.md. */
export function checkLayout(spec) {
  const errs = [];
  if (!spec || spec.format !== "subspace-tile-layout") return ['not a "subspace-tile-layout" file'];
  if (spec.version !== 2) return [`version ${spec.version} is not 2`];
  if (!Array.isArray(spec.sets) || !spec.sets.length) return ["a v2 layout needs sets"];
  const owner = new Map(), ids = new Set();
  spec.sets.forEach((set, si) => {
    const where = `set ${set && set.id ? set.id : si + 1}`;
    if (!set || typeof set.id !== "string" || !set.id) { errs.push(`${where}: no id`); return; }
    if (ids.has(set.id)) errs.push(`${where}: id used twice`);
    ids.add(set.id);
    if (!set.pieces || typeof set.pieces !== "object") { errs.push(`${where}: no pieces`); return; }
    for (const [key, v] of Object.entries(set.pieces)) {
      const m = Number(key);
      if (!/^\d+$/.test(key) || m > 255 || canon(m) !== m) { errs.push(`${where}: ${key} is not a canonical mask`); continue; }
      const tiles = Array.isArray(v) ? v : [v];
      if (!tiles.length) errs.push(`${where}: mask ${key} has an empty list`);
      for (const t of tiles) {
        if (!Number.isInteger(t) || t < 1 || t > 161) { errs.push(`${where}: mask ${key}: tile ${t} is not a wall tile (1-161)`); continue; }
        if (owner.has(t) && owner.get(t) !== si) errs.push(`${where}: tile ${t} is also in another set`);
        owner.set(t, si);
      }
    }
  });
  return errs;
}

// ---- a surface from a picture -----------------------------------------------------------------------

/**
 * A creator's picture as a style's surface: shrunk to 8 x 8, then mirrored to 16 x 16 so it wraps
 * at the tile edges with no seam. Returns { surface (16x16 brightness offsets), base [r,g,b] }.
 * `amount` scales the texture (default 0.6).
 */
export function surfaceFromImage(rgba, w, h, amount = 0.6) {
  const cells = Array.from({ length: 64 }, () => [0, 0, 0, 0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, c = cells[Math.min(7, Math.floor((y * 8) / h)) * 8 + Math.min(7, Math.floor((x * 8) / w))];
    c[0] += rgba[i]; c[1] += rgba[i + 1]; c[2] += rgba[i + 2]; c[3]++;
  }
  const avg = cells.map((c) => (c[3] ? [c[0] / c[3], c[1] / c[3], c[2] / c[3]] : [0, 0, 0]));
  const lum = avg.map((c) => (c[0] + c[1] + c[2]) / 3), mean = lum.reduce((a, b) => a + b, 0) / 64;
  const base = [0, 1, 2].map((k) => Math.round(avg.reduce((a, c) => a + c[k], 0) / 64));
  const surface = Array.from({ length: TS }, (_, y) => Array.from({ length: TS }, (_, x) => {
    const sx = x < 8 ? x : 15 - x, sy = y < 8 ? y : 15 - y;
    return (lum[sy * 8 + sx] - mean) * amount;
  }));
  return { surface, base };
}

// ---- the built-in themes (CC0) --------------------------------------------------------------------------

const st = (id, name, material, base, hi, lo, accent, seed, noise = 8) => ({ id, name, material, base, hi, lo, accent, seed, noise });
export const THEMES = {
  foundry: { name: "Foundry", sets: [
    st("steel", "Steel plate", "plate", [118, 122, 130], [214, 218, 226], [44, 46, 54], [0, 0, 0], 11),
    st("green-lit", "Green lit", "lit", [46, 54, 66], [130, 140, 156], [18, 22, 28], [96, 255, 120], 13, 5),
    st("hazard", "Hazard", "hazard", [110, 70, 44], [200, 150, 110], [36, 26, 20], [232, 186, 40], 18, 12),
    st("concrete", "Concrete", "stone", [104, 104, 110], [168, 168, 176], [36, 36, 40], [0, 0, 0], 21, 12),
  ] },
  station: { name: "Station", sets: [
    st("navy", "Navy plate", "plate", [52, 62, 104], [150, 164, 214], [18, 22, 42], [0, 0, 0], 20),
    st("cyan-lit", "Cyan lit", "lit", [40, 50, 70], [124, 140, 168], [16, 20, 30], [90, 230, 255], 14, 5),
    st("ice", "Ice crystal", "crystal", [84, 140, 196], [226, 244, 255], [26, 48, 86], [170, 230, 255], 19, 10),
    st("white-plate", "White plate", "plate", [168, 174, 186], [236, 240, 248], [70, 74, 86], [0, 0, 0], 22),
  ] },
  ruins: { name: "Ruins", sets: [
    st("stone", "Stone", "stone", [112, 102, 90], [176, 166, 150], [40, 36, 32], [0, 0, 0], 17, 14),
    st("bronze", "Bronze plate", "plate", [128, 98, 62], [226, 192, 128], [52, 36, 22], [0, 0, 0], 12),
    st("red-lit", "Red lit", "lit", [58, 40, 46], [156, 120, 128], [26, 14, 18], [255, 80, 70], 16, 5),
    st("moss", "Mossy stone", "stone", [84, 98, 72], [146, 166, 124], [30, 36, 26], [0, 0, 0], 23, 14),
  ] },
  "crimson-works": { name: "Crimson works", sets: [
    st("iron-inlay", "Iron inlay", "inlay", [78, 80, 86], [170, 172, 180], [24, 24, 28], [214, 36, 40], 31, 7),
    st("dark-plate", "Dark plate", "plate", [64, 66, 72], [150, 152, 160], [20, 20, 24], [0, 0, 0], 32),
    st("red-lit", "Red lit", "lit", [44, 40, 46], [140, 120, 128], [20, 14, 18], [255, 60, 56], 33, 5),
    st("red-hazard", "Red hazard", "hazard", [96, 52, 40], [190, 130, 100], [34, 20, 16], [232, 60, 40], 34, 12),
  ] },
};
