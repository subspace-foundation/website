// Builds the Classic community tilesets (static/tiles/classic.js) from the classic sheets they come
// from, which are never kept in this repository:
//   node tools/classic_tilesets.mjs <folder with the source sheets> <out folder> [styles.json]
// Its output goes into the private repository that holds the classic sheets, where it can be reviewed;
// the website's build copies it from there (docs/classic-tilesets.md). tools/classic-styles.json names
// each source sheet (file name, year, SHA-256, any zone or author text on it) and the styles that make
// each sheet, with where their pieces are (the 3x3 box, the bars, the single). Only those tiles, and
// the special tiles (162-190) of the sheet named in `specials`, are read: anything else in a source
// sheet (zone names, map credits, logos, fonts) never reaches a sheet, and the text a source carries
// goes into the credit of every sheet made from it instead.
//
// For each style every wall slot of the band layout (static/tiles/tilegen.js) is filled:
//   moved        a classic piece as it is (its source tile is recorded);
//   derived      made from the style's own art: inside corners cut from its edge rims, so the light
//                still comes from the top-left; a missing bar or single from quarters of its box;
//   placeholder  the damage slots and the inside scuff hold the plain piece they go on, until those are
//                drawn; no layout piece points at them.
// It writes <id>.bmp (8-bit, 304 x 160) and <id>.json (a version 2 tile layout with a `classic` record
// of where every tile came from) for each sheet, and index.json for the pickers. Every sheet is then
// auto-tiled on a random straight-walled map: joins whose step in brightness is far above the steps
// inside the tiles are counted, and a sheet over its `maxBrokenJoins` stops the build.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Bmp } from "../static/map/tiles.js";
import { TS, COLS, SHEET_W, SHEET_H, SETS, SLOTS, VARIANTS, B, tileWhat, tileOf, variantOf, layout, checkLayout, nearest, canon, maskAt, rng } from "../static/tiles/tilegen.js";
import { CLASSIC, shortCredit } from "../static/tiles/classic.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const STYLES_FILE = join(ROOT, "tools", "classic-styles.json");
const { n: N, e: E, s: S, w: W, ne: NE, se: SE, sw: SW, nw: NW } = B;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Every file under `dir` by its name: { name: path }. A name found twice with other bytes is an error. */
export function findSources(dir, names) {
  const want = new Set(names), found = {};
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (want.has(f)) {
        if (found[f] && sha256(readFileSync(found[f])) !== sha256(readFileSync(p))) throw new Error(`two different ${f} under ${dir}`);
        found[f] = found[f] || p;
      }
    }
  };
  walk(dir);
  for (const n of names) if (!found[n]) throw new Error(`no source sheet ${n} under ${dir}`);
  return found;
}

/** A source sheet as RGBA: 304 x 160, black and index 0 see-through black. */
export function readSheet(bytes, name = "sheet") {
  const img = Bmp.read(bytes);
  if (img.width !== SHEET_W || img.height !== SHEET_H) throw new Error(`${name} is ${img.width} x ${img.height}, not ${SHEET_W} x ${SHEET_H}`);
  const rgba = new Uint8Array(SHEET_W * SHEET_H * 4);
  for (let i = 0; i < img.pixels.length; i++) {
    const p = img.pixels[i];
    if (p) rgba.set([img.palette[p * 3], img.palette[p * 3 + 1], img.palette[p * 3 + 2]], i * 4);
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

const tileNo = ([x, y]) => y * COLS + x + 1;
function tilePx(rgba, t) {
  const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS, o = new Uint8Array(TS * TS * 4);
  for (let y = 0; y < TS; y++) o.set(rgba.subarray(((sy + y) * SHEET_W + sx) * 4, ((sy + y) * SHEET_W + sx + TS) * 4), y * TS * 4);
  return o;
}
function blit(rgba, t, px) {
  const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
  for (let y = 0; y < TS; y++) rgba.set(px.subarray(y * TS * 4, (y + 1) * TS * 4), ((sy + y) * SHEET_W + sx) * 4);
}

/** The box, bars and single of a style entry, as [x, y] tile positions (null: the style has none). */
export function arrangement(st) {
  const [x, y] = st.box;
  const pick = (k, d) => (st[k] === null ? null : st[k] || d);
  return { box: [x, y], vbar: pick("vbar", [x + 3, y]), hbar: pick("hbar", [x, y + 3]), single: pick("single", [x + 3, y + 3]) };
}

// ---- the plain inside piece (box-style styles) ------------------------------------------------------
// Most classic styles are box-style: every piece of the 3x3 box carries part of a stud or a pyramid, so
// a wall three or more tiles thick, filled with the box's middle piece, tiles as a waffle of little
// panels. Those styles get a plain inside piece: the style's field colour (what its edge pieces show on
// their inner side), with a faint speck in a near shade of it, no rim and no motif, so the inside of a
// thick wall reads as one surface. Their other pieces become calm: each keeps its rim and is plain
// further in, so they meet the inside piece with no step (the join check holds them to that). The box's
// middle piece is kept as the inside variant (the inside scuff's slot), so a few motifs still show.
// Logic after the Foundation zone's interiors tool (its interior pieces and calm edges).

const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const isBlack = (c) => c[0] + c[1] + c[2] < 24; // see-through in the game
/** Box-style is a motif at the scale of the tile: the spread (standard deviation) of the middle piece's
    brightness averaged over 4 x 4 blocks, which fine noise, rivets and specks don't reach. Above this a
    style is box-style. Of the 24 styles of the six classic sheets, 23 measure 13 and up; plates/blue
    measures 8.4 (an even panel) and is left as it is, as are the generated inside pieces (3 to 8.5). */
export const MOTIF_SPREAD = 10;

/** The field of a style's card: { field, speck, motif } (field null: none found, e.g. all black;
    motif: the middle piece's spread, see MOTIF_SPREAD). */
export function fieldOf(card) {
  const counts = new Map(), key = (c) => (c[0] << 16) | (c[1] << 8) | c[2];
  const at = (px, x, y) => { const i = (y * TS + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  const sample = (m, xy) => { const px = card.get(m).px; for (let k = 2; k < TS - 2; k++) { const c = at(px, ...xy(k)); if (!isBlack(c)) counts.set(key(c), (counts.get(key(c)) || 0) + 1); } };
  sample(E | S | W, (k) => [k, TS - 1]);  // the top edge's inner side is its bottom line
  sample(N | E | W, (k) => [k, 0]);       // the bottom edge's: its top line
  sample(N | E | S, (k) => [TS - 1, k]);  // the left edge's (open to the west): its right line
  sample(N | S | W, (k) => [0, k]);       // the right edge's: its left line
  if (!counts.size) return { field: null, speck: null, motif: 0 };
  const rgb = (k) => [k >> 16, (k >> 8) & 255, k & 255];
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([k]) => rgb(k));
  const field = ranked[0], fl = lum(field);
  const speck = ranked.slice(1).find((c) => Math.abs(lum(c) - fl) >= 3 && Math.abs(lum(c) - fl) <= 14) || null;
  return { field, speck, motif: motifSpread(card.get(15).px) };
}

/** The spread of a piece's brightness over its 16 blocks of 4 x 4 (see MOTIF_SPREAD). */
export function motifSpread(px) {
  const blocks = [];
  for (let by = 0; by < TS; by += 4) for (let bx = 0; bx < TS; bx += 4) {
    let a = 0;
    for (let y = by; y < by + 4; y++) for (let x = bx; x < bx + 4; x++) { const i = (y * TS + x) * 4; a += lum([px[i], px[i + 1], px[i + 2]]); }
    blocks.push(a / 16);
  }
  const m = blocks.reduce((a, b) => a + b) / blocks.length;
  return Math.sqrt(blocks.reduce((a, b) => a + (b - m) ** 2, 0) / blocks.length);
}

/** The plain inside piece: the field colour, with the speck at two points of every 8 x 8 (so it repeats
    every 16 px and joins itself on all four sides). Only colours read from the style's own pieces. */
export function plainInside(field, speck) {
  const o = new Uint8Array(TS * TS * 4);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const c = speck && ((x % 8 === 2 && y % 8 === 2) || (x % 8 === 6 && y % 8 === 6)) ? speck : field;
    o.set([c[0], c[1], c[2], 255], (y * TS + x) * 4);
  }
  return o;
}

/** One style's 16 side pieces ({ mask: { px, from, tile } }) and rim width, from its source sheet. A
    box-style style's middle piece (mask 15) is the plain inside piece, and `motif` holds the box's
    middle as it was ({ px, tile }), for the inside variant. */
export function styleFrom(rgba, st, { plain = true } = {}) {
  const a = arrangement(st), card = new Map();
  const put = (m, p) => { const t = tileNo(p); card.set(m, { px: tilePx(rgba, t), from: "moved", tile: t }); };
  const BOX = [[E | S, E | S | W, S | W], [N | E | S, 15, N | S | W], [N | E, N | E | W, N | W]];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) put(BOX[j][i], [a.box[0] + i, a.box[1] + j]);
  if (a.vbar) [S, N | S, N].forEach((m, k) => put(m, [a.vbar[0], a.vbar[1] + k]));
  if (a.hbar) [E, E | W, W].forEach((m, k) => put(m, [a.hbar[0] + k, a.hbar[1]]));
  if (a.single) put(0, a.single);
  // a missing piece from quarters of the box: each quarter from the box piece with the same two sides
  for (let m = 0; m < 16; m++) if (!card.has(m)) {
    const o = new Uint8Array(TS * TS * 4);
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const top = y < TS / 2, left = x < TS / 2;
      let src = 15;
      if (!(top ? m & N : m & S)) src &= ~(top ? N : S);
      if (!(left ? m & W : m & E)) src &= ~(left ? W : E);
      const i = (y * TS + x) * 4;
      o.set(card.get(src).px.subarray(i, i + 4), i);
    }
    card.set(m, { px: o, from: "derived", how: "quarters of the box" });
  }
  // the rim: the rows at the top of the top edge piece that differ from the middle piece
  const full = card.get(15).px, top = card.get(E | S | W).px, lum = (p, i) => 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
  let r = 0;
  for (let y = 0; y < TS / 2; y++) {
    let d = 0;
    for (let x = 4; x < 12; x++) d += Math.abs(lum(top, (y * TS + x) * 4) - lum(full, (y * TS + x) * 4));
    if (d / 8 > 10) r = y + 1;
  }
  const out = { card, rim: Math.max(2, Math.min(6, r || 3)) };
  const f = fieldOf(card);
  out.boxStyle = !!(f.field && f.motif > MOTIF_SPREAD);
  if (out.boxStyle && plain) {
    const mid = card.get(15), plain = plainInside(f.field, f.speck);
    out.motif = { px: mid.px, tile: mid.tile };
    // calm pieces: every side piece keeps its rim (the pixels within the rim width of a side the wall
    // stops on) and is plain further in, so it meets the plain inside piece without a step
    for (let m = 0; m < 15; m++) {
      const p = card.get(m), o = new Uint8Array(plain);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const d = Math.min(m & N ? TS : y, m & S ? TS : TS - 1 - y, m & W ? TS : x, m & E ? TS : TS - 1 - x);
        if (d < out.rim) { const i = (y * TS + x) * 4; o.set(p.px.subarray(i, i + 4), i); }
      }
      card.set(m, { px: o, from: "derived", how: `its rim${p.tile ? ` (tile ${p.tile})` : ""}, plain inside` });
    }
    card.set(15, { px: plain, from: "derived", how: `a plain inside piece in the field colour of its edge pieces (box middle, tile ${mid.tile}, kept as the inside variant)` });
  }
  return out;
}

// For an inside corner (its open diagonal, the sides beside it): the diagonal on the far side of each
// neighbour. When it is open too, that neighbour is a thin bar, not a block's edge.
const FAR = { [NE]: { h: SE, v: NW }, [SE]: { h: NE, v: SW }, [SW]: { h: NW, v: SE }, [NW]: { h: SW, v: NE } };
/**
 * The piece for a canonical mask: its side piece, with the style's rims cut in for inside corners. The
 * rim along each side of a corner is the rim of the neighbour it runs on into: a block's edge piece, or
 * the style's bar where that neighbour is a thin bar (a turn or tee of a bar), so a bar's turn carries
 * no stray bracket of the box's edge.
 */
export function piece(style, mask) {
  const c = mask & 15, base = style.card.get(c), o = new Uint8Array(base.px), r = style.rim;
  const notches = [[NE, N, E], [SE, S, E], [SW, S, W], [NW, N, W]].filter(([d, a, b]) => c & a && c & b && !(mask & d));
  for (const [d, vy, hx] of notches) {
    // the rows along side vy come from the neighbour across hx; the columns along hx from the one across vy
    const sideV = style.card.get(mask & FAR[d].h ? 15 & ~vy : E | W).px, sideH = style.card.get(mask & FAR[d].v ? 15 & ~hx : N | S).px;
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const dy = vy === N ? y : TS - 1 - y, dx = hx === E ? TS - 1 - x : x;
      if (Math.max(dx, dy) >= r) continue;
      const i = (y * TS + x) * 4;
      // the mitre: the half of the corner against side hx takes the rim running in across hx (rows of
      // sideV), the half against side vy the rim running in across vy (columns of sideH), so each rim
      // meets its neighbour on the tile's edge and they turn the corner on the diagonal
      if (dx < dy) { const sy = vy === N ? dy : TS - 1 - dy; o.set(sideV.subarray((sy * TS + x) * 4, (sy * TS + x) * 4 + 4), i); }
      else { const sx = hx === E ? TS - 1 - dx : dx; o.set(sideH.subarray((y * TS + sx) * 4, (y * TS + sx) * 4 + 4), i); }
    }
  }
  if (!notches.length) return base;
  return { px: o, from: "derived", how: `${notches.length === 1 ? "an inside corner" : `${notches.length} inside corners`} cut from its edge rims`, ...(base.tile ? { base: base.tile } : {}) };
}

// The edge piece each damage slot goes on (as in tilegen.js).
const DAMAGE_EDGE = { "span start": E | S | W | SE | SW, "span middle": E | S | W | SE | SW, "span end": E | S | W | SE | SW,
  "shot top": E | S | W | SE | SW, "shot left": N | E | S | NE | SE, "shot bottom": N | E | W | NE | NW };

/**
 * One sheet from its four styles: { rgba, tiles: [{ tile, from, source?, sourceTile?, how? }], insides }.
 * `sources` maps each file name to its RGBA; `plain[i]` says whether style i, when box-style, takes the
 * plain inside piece. insides[i]: "plain", "box middle" (box-style, plain not taken) or "as drawn".
 */
export function composeSheet(sheet, sources, plain = [true, true, true, true]) {
  if (sheet.styles.length !== SETS) throw new Error(`${sheet.id}: ${sheet.styles.length} styles, not ${SETS}`);
  const styles = sheet.styles.map((st, i) => ({ ...styleFrom(sources[st.source], st, { plain: plain[i] }), source: st.source }));
  const insides = styles.map((st) => (st.motif ? "plain" : st.boxStyle ? "box middle" : "as drawn"));
  const rgba = new Uint8Array(SHEET_W * SHEET_H * 4);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const tiles = [];
  const note = (t, p, st) => tiles.push(p.from === "moved" ? { tile: t, from: "moved", source: st.source, sourceTile: p.tile }
    : p.from === "derived" ? { tile: t, from: "derived", source: st.source, how: p.how }
    : { tile: t, from: "placeholder", how: p.how });
  for (const sl of SLOTS) {
    const w = tileWhat(sl.t), st = styles[Math.max(0, sl.set)];
    let p;
    if (w && w.mask !== undefined) p = piece(st, w.mask);
    else if (w && w.variant !== undefined && st.motif) p = { px: st.motif.px, from: "moved", tile: st.motif.tile };
    else if (sl.band === "damage") p = { ...piece(st, canon(DAMAGE_EDGE[sl.label])), from: "placeholder", how: `the plain edge piece, until the ${sl.label} is drawn` };
    else p = { ...piece(st, 255), from: "placeholder", how: w ? "the plain inside piece, until the scuff is drawn" : "the plain inside piece (spare)" };
    blit(rgba, sl.t, p.px);
    note(sl.t, p, st);
  }
  const sp = sources[sheet.specials];
  if (!sp) throw new Error(`${sheet.id}: no specials sheet ${sheet.specials}`);
  for (let t = 162; t <= 190; t++) { blit(rgba, t, tilePx(sp, t)); tiles.push({ tile: t, from: "moved", source: sheet.specials, sourceTile: t }); }
  return { rgba, tiles, insides };
}

/**
 * The join check: a random straight-walled map, one style to each quarter, auto-tiled from the sheet.
 * Across every join of two wall tiles of one style the step in brightness should stay near the steps
 * inside the tiles; a missing or mismatched rim shows as a jump. Returns { joins, broken, byStyle }
 * (byStyle[i]: the broken joins in style i's quarter).
 */
export function joinCheck(rgba, seed = 1) {
  const MW = 48, MH = 30, wall = new Uint8Array(MW * MH), rnd = rng(seed);
  for (let x = 0; x < MW; x++) wall[x] = wall[(MH - 1) * MW + x] = 1;
  for (let y = 0; y < MH; y++) wall[y * MW] = wall[y * MW + MW - 1] = 1;
  const rect = (x0, y0, w, h, v = 1) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x > 0 && y > 0 && x < MW - 1 && y < MH - 1) wall[y * MW + x] = v; };
  for (let k = 0; k < 9; k++) {
    const w = 3 + Math.floor(rnd() * 8), h = 3 + Math.floor(rnd() * 6), x = 2 + Math.floor(rnd() * (MW - w - 4)), y = 2 + Math.floor(rnd() * (MH - h - 4));
    rect(x, y, w, h); if (rnd() < 0.5) rect(x + 1, y + 1, w - 2, h - 2, 0);
  }
  for (let k = 0; k < 10; k++) { const hor = rnd() < 0.5, L = 4 + Math.floor(rnd() * 12); rect(2 + Math.floor(rnd() * (MW - 4)), 2 + Math.floor(rnd() * (MH - 4)), hor ? L : 1, hor ? 1 : L); }
  for (let k = 0; k < 6; k++) rect(2 + Math.floor(rnd() * (MW - 4)), 2 + Math.floor(rnd() * (MH - 4)), 1, 1);
  const isW = (x, y) => x < 0 || y < 0 || x >= MW || y >= MH || wall[y * MW + x] === 1;
  const PW = MW * TS, mp = new Uint8Array(PW * MH * TS * 4);
  const quarter = (x, y) => (x < MW / 2 ? 0 : 1) + (y < MH / 2 ? 0 : 2);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (isW(x, y)) {
    const px = tilePx(rgba, tileOf(quarter(x, y), nearest(canon(maskAt(isW, x, y)))));
    for (let yy = 0; yy < TS; yy++) mp.set(px.subarray(yy * TS * 4, (yy + 1) * TS * 4), ((y * TS + yy) * PW + x * TS) * 4);
  }
  const lum = (i) => 0.3 * mp[i] + 0.59 * mp[i + 1] + 0.11 * mp[i + 2], I = (x, y) => (y * PW + x) * 4;
  let joins = 0, broken = 0;
  const byStyle = [0, 0, 0, 0];
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    if (!isW(x, y) || !isW(x + dx, y + dy) || x + dx >= MW - 1 || y + dy >= MH - 1 || quarter(x, y) !== quarter(x + dx, y + dy)) continue;
    joins++;
    let across = 0, inside = 0;
    for (let k = 0; k < TS; k++) {
      const ax = dx ? (x + 1) * TS - 1 : x * TS + k, ay = dy ? (y + 1) * TS - 1 : y * TS + k;
      across += Math.abs(lum(I(ax, ay)) - lum(I(ax + dx, ay + dy)));
      inside += (Math.abs(lum(I(ax - dx, ay - dy)) - lum(I(ax, ay))) + Math.abs(lum(I(ax + dx, ay + dy)) - lum(I(ax + 2 * dx, ay + 2 * dy)))) / 2;
    }
    if (across / TS > (inside / TS) * 1.6 + 14) { broken++; byStyle[quarter(x, y)]++; }
  }
  return { joins, broken, byStyle };
}

const FILL_WEIGHT = 12; // as static/tiles/tilegen.js layout()

/** The tile layout of one composed sheet, with its `classic` record. */
/** A sheet's sources for its credit: [{ file, year, text }], styles' sheets first, then the specials'. */
export function sheetSources(sheet, sources = {}) {
  const files = [...new Set([...sheet.styles.map((st) => st.source), sheet.specials])];
  return files.map((file) => {
    const s = sources[file] || {}, text = (s.text || []).map((x) => x.text).join("; ");
    return { file, year: s.year || "?", ...(text ? { text } : {}) };
  });
}

export function sheetLayout(sheet, tiles, sources = {}, insides = null) {
  const out = layout(sheet.styles.map((s) => ({ id: s.id, name: s.name })), { name: sheet.name });
  const from = sheetSources(sheet, sources);
  // the inside piece; with the box's middle as its variant when that slot holds it (a box-style style),
  // weighted as the built-in themes weight theirs (about one inside cell in thirteen)
  const moved = new Set(tiles.filter((t) => t.from === "moved").map((t) => t.tile));
  out.sets.forEach((set, i) => {
    const v = VARIANTS.find((t) => variantOf(t).set === i && moved.has(t));
    set.pieces["255"] = v ? [...Array(FILL_WEIGHT).fill(tileOf(i, 255)), v] : tileOf(i, 255);
  });
  out.collection = CLASSIC.label;
  out.credit = shortCredit(from);
  out.notice = CLASSIC.notice;
  out.classic = {
    sources: from.map((f) => ({ ...f, sha256: (sources[f.file] || {}).sha256, ...(sources[f.file] && sources[f.file].text && sources[f.file].text.length ? { textTiles: sources[f.file].text } : {}) })),
    styles: sheet.styles.map((s, i) => ({ set: s.id, source: s.source, ...arrangement(s), ...(insides ? { inside: insides[i] } : {}) })),
    tiles,
  };
  return out;
}

/** Every file of the collection: { "<id>.bmp": bytes, "<id>.json": text, "index.json": text } and each sheet's join check. */
export function buildCollection(dir, spec) {
  const names = [...new Set(spec.sheets.flatMap((s) => [...s.styles.map((st) => st.source), s.specials]))];
  const paths = findSources(dir, names), sources = {}, sums = {};
  for (const n of names) {
    const bytes = readFileSync(paths[n]);
    sums[n] = sha256(bytes);
    sources[n] = readSheet(bytes, n);
  }
  for (const n of names) {
    const want = spec.sources && spec.sources[n];
    if (!want) throw new Error(`${n} is not in classic-styles.json's sources`);
    if (want.sha256 !== sums[n]) throw new Error(`${n} is not the sheet classic-styles.json names (SHA-256 ${sums[n]})`);
  }
  const files = {}, report = [];
  const written = (rgba, id) => { const bmp = Bmp.write(Bmp.quantize(rgba, SHEET_W, SHEET_H)); return { bmp, back: readSheet(bmp, id) }; };
  for (const s of spec.sheets) {
    // a box-style style takes the plain inside piece unless that breaks more joins in its quarter of
    // the join check than its box middle does (a rim that never quite met shows more on a plain inside)
    const none = joinCheck(written(composeSheet(s, sources, [false, false, false, false]).rgba, s.id).back, 1);
    const all = joinCheck(written(composeSheet(s, sources).rgba, s.id).back, 1);
    const plain = none.byStyle.map((n, i) => all.byStyle[i] <= n);
    const { rgba, tiles, insides } = composeSheet(s, sources, plain);
    const { bmp, back } = written(rgba, s.id);
    const lay = sheetLayout(s, tiles, spec.sources, insides), errs = checkLayout(lay);
    if (errs.length) throw new Error(`${s.id}: ${errs.join("; ")}`);
    const jc = joinCheck(back, 1);
    if (s.maxBrokenJoins !== undefined && jc.broken > s.maxBrokenJoins) throw new Error(`${s.id}: ${jc.broken} of ${jc.joins} joins break, more than ${s.maxBrokenJoins}`);
    files[`${s.id}.bmp`] = bmp;
    files[`${s.id}.json`] = JSON.stringify(lay, null, 1) + "\n";
    report.push({ id: s.id, ...jc, insides, kept: insides.map((v, i) => (v === "box middle" ? `${s.styles[i].id} (${all.byStyle[i]} joins with the plain piece, ${none.byStyle[i]} without)` : null)).filter(Boolean) });
  }
  files["index.json"] = JSON.stringify({
    collection: CLASSIC.label, notice: CLASSIC.notice,
    sheets: spec.sheets.map((s) => ({ id: s.id, name: s.name, sets: s.styles.map((st) => st.name), sources: sheetSources(s, spec.sources) })),
  }, null, 1) + "\n";
  return { files, report };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [dir, out, styles = STYLES_FILE] = process.argv.slice(2);
  if (!dir || !out) { console.error("usage: node tools/classic_tilesets.mjs <source sheets folder> <out folder> [styles.json]"); process.exit(2); }
  try {
    const { files, report } = buildCollection(dir, JSON.parse(readFileSync(styles, "utf-8")));
    mkdirSync(out, { recursive: true });
    for (const [f, data] of Object.entries(files)) writeFileSync(join(out, f), data);
    for (const r of report) console.log(`${r.id}: ${r.broken} of ${r.joins} joins break; plain inside: ${r.insides.filter((v) => v === "plain").length} of 4${r.kept.length ? `; box middle kept: ${r.kept.join(", ")}` : ""}`);
    console.log(`wrote ${report.length} classic tilesets to ${out}`);
  } catch (e) { console.error(`classic tilesets: ${e.message}`); process.exit(1); }
}
