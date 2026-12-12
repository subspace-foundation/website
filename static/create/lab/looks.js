// Ship Lab: a sheet made from one picture, in the look the user chose, for every kind that has one.
//
//   LOOKS, look(mode, options?)   how a picture becomes the sheet, and which rows it goes on
//   fromPicture(kind, seed, picture, template?, look?)
//                                 the sheet for `kind` made from one picture: weapons and items (row by
//                                 row as fresh() draws them), the asteroids (turned as rocks through
//                                 every frame), the other map art (mapart.js) and the bursts (bursts.js)
//   snapSheet(kind, sheet, colours, byLight?, rows?)
//                                 a sheet kept to a palette (palettes.js), all of it or only some rows
//
// The looks:
//   game       the game's look: every row restyled as the stock rows are (EMP crackle, bounce halo,
//              thor orb, each row in its own colour)
//   clean      the picture is the design: kept whole in every row; row decorations only when asked
//              for, and light; levels told apart by turning the picture's own colours a little
//   reference  as clean (the picture was drawn over one of the user's own)
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/graphics.py: Look, new_sprites
// with a drawing, _clean_role, _clean_colour, from_picture, snap_sheet). The energy digits from a
// drawing read a picture drawn to the digits guide, so they come with the drawing service. Pictures are
// { width, height, data } with straight RGBA bytes; black is see-through in the game. Pure (no DOM).

import { SHEETS, templateProblem, parts } from "./graphics.js";
import { MAPART, mapArtFromPicture } from "./mapart.js";
import { BURSTS, burstFromPicture } from "./bursts.js";
import { snap } from "./palettes.js";
import { ROCKS, defaultTurn, turned, toPicture, putCell } from "./turn.js";

const { rng, checkSeed, blank, copy, over, scaled, shade, tint, reduce, role, animate, rowColours, plainColours,
  asTemplate, hsv, rgbToHsv, ring, bolt, mod1, STYLES, SUPER, TAU } = parts;

export const LOOKS = ["clean", "game", "reference"];
const LEVEL_TURN = 0.4; // how far a picture's levels turn round the colour wheel, against the stock rows' own turn
const LEVEL_LIGHT = 0.08; // and how much brighter each level up is

/**
 * A look: its mode, and anything not given takes the mode's default (clean: no halo, no crackle;
 * level colours on either way). `rows`: the sheet rows drawn (null: every row); the others are kept
 * from the template.
 */
export function look(mode = "game", { halo, crackle, tints, rows } = {}) {
  mode = LOOKS.includes(mode) ? mode : "game";
  const clean = mode !== "game";
  const pick = (v, d) => (typeof v === "boolean" ? v : d);
  return {
    mode, clean, halo: pick(halo, !clean), crackle: pick(crackle, !clean), tints: pick(tints, true),
    rows: rows == null ? null : [...new Set([...rows].map(Number))],
  };
}
export const GAME_LOOK = look("game");

// ---------------------------------------------------------------- colours of a picture

/** The saturation-weighted mean hue of a canvas, or null when it is grey or empty. */
function hueOf(img) {
  let sx = 0, sy = 0, ws = 0;
  for (let i = 0; i < img.d.length; i += 4) {
    const a = img.d[i + 3];
    if (!a) continue;
    const [h, s, v] = rgbToHsv(img.d[i] / a, img.d[i + 1] / a, img.d[i + 2] / a);
    const w = s * v;
    sx += Math.cos(h * TAU) * w; sy += Math.sin(h * TAU) * w; ws += w;
  }
  return ws < 0.5 ? null : mod1(Math.atan2(sy, sx) / TAU);
}

/** The mean saturation of a canvas's pixels: about 0 for a white cat, near 1 for a red gem. */
function colourful(img) {
  let total = 0, n = 0;
  for (let i = 0; i < img.d.length; i += 4) {
    const a = img.d[i + 3];
    if (!a) continue;
    total += rgbToHsv(img.d[i] / a, img.d[i + 1] / a, img.d[i + 2] / a)[1];
    n++;
  }
  return n ? total / n : 0;
}

const hueGap = (a, b) => { const d = mod1(a - b); return Math.min(d, 1 - d); };

/** `a` and `b` mixed, `k` of the way to `b`. */
function blend(a, b, k) {
  const out = copy(a);
  for (let i = 0; i < out.d.length; i++) out.d[i] = a.d[i] * (1 - k) + b.d[i] * k;
  return out;
}

/**
 * A picture's level colours: its own palette kept and varied, never replaced. The first row drawn
 * stays as drawn; the others turn round the colour wheel a part (LEVEL_TURN) of the way this row's
 * colour is from the first's, and each level up (`step`) is a touch brighter. A grey picture can't
 * turn, so it takes a light wash (`k`) of the row's colour instead.
 */
function cleanColour(drawn, baseHue, hue, origin, step = 0, k = 0.4) {
  if (origin == null || (hueGap(hue, origin) < 0.02 && !step)) return drawn;
  const turnBy = (mod1(hue - origin + 0.5) - 0.5) * LEVEL_TURN;
  let out = baseHue == null ? drawn : tint(drawn, baseHue + turnBy, baseHue);
  if (baseHue == null || colourful(drawn) < 0.2) out = blend(out, tint(drawn, hue, null), k);
  if (step) out = shade(out, 1 + LEVEL_LIGHT * step);
  return out;
}

// ---------------------------------------------------------------- what a row does to the picture

/** Clean's EMP crackle: a few thin, half see-through arcs at the edge, new every frame. */
function faintArcs(S, hue, level, frame, seed) {
  const out = blank(S), c = S / 2, next = rng((seed * 131 + level * 17 + frame) >>> 0), w = Math.max(1, Math.floor(S / 22));
  for (let i = 0; i < 2 + Math.floor(level / 2); i++)
    bolt(out, c, S * next.uniform(0.3, 0.36), S * next.uniform(0.44, 0.49), next.uniform(0, TAU), next, hsv(hue, 0.2, 1, 210), w);
  return out;
}

/** Clean: the picture as this row's thing, kept whole; the ring and crackle only when asked for. */
function cleanRole(body, spec, hue, frame, frames, seed, lk) {
  const S = body.w, c = S / 2, level = Math.max(1, spec.level), size = 0.84 + 0.055 * (level - 1);
  if (spec.role === "emp") {
    const out = scaled(body, size);
    return lk.crackle ? over(out, faintArcs(S, hue, level, frame, seed)) : out;
  }
  if (spec.role === "bounce") {
    const out = blank(S);
    if (!lk.halo) return over(out, scaled(body, size));
    const R = S * 0.47; // a thin light ring, nothing filled in
    ring(out, [c - R, c - R, c + R, c + R], hsv(hue, 0.3, 1, 200), Math.max(1, Math.floor(S / 16)));
    return over(out, scaled(body, size * 0.88));
  }
  if (spec.role === "thor") return body; // the picture itself, not the stock orb
  if (["burst", "armed", "phased"].includes(spec.role)) return role(body, spec, hue, null, frame, frames, seed);
  return spec.level ? scaled(body, size) : body;
}

/** The picture as this row's thing in the look: level size, EMP crackle, bounce halo, thor... */
function lookRole(body, spec, hue, accent, frame, frames, seed, lk) {
  if (lk.clean) return cleanRole(body, spec, hue, frame, frames, seed, lk);
  const S = body.w, level = Math.max(1, spec.level), size = 0.84 + 0.055 * (level - 1);
  if (spec.role === "thor") { // the picture, a spark circling it as the stock thor's does
    const out = scaled(body, 0.9), a = (TAU * frame) / Math.max(1, frames);
    const spark = blank(S);
    const x = S / 2 + Math.cos(a) * S * 0.38, y = S / 2 + Math.sin(a) * S * 0.38, r = S * 0.07, col = hsv(hue + 0.08, 0.3, 1);
    for (let yy = 0; yy < S; yy++)
      for (let xx = 0; xx < S; xx++)
        if ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 <= r * r) spark.d.set([col[0], col[1], col[2], 255], (yy * S + xx) * 4);
    return over(out, spark);
  }
  if (spec.role === "emp" && !lk.crackle) return shade(scaled(body, size * 0.8), 0.9);
  if (spec.role === "bounce" && !lk.halo) return scaled(body, size);
  return role(body, spec, hue, accent, frame, frames, seed);
}

// ---------------------------------------------------------------- pictures in and out

/** A picture resized onto an S×S canvas (premultiplied), averaging 4×4 samples per pixel. */
function fitted(pic, S) {
  const img = blank(S), n = 4;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++)
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const sx = Math.min(pic.width - 1, Math.floor(((x + (i + 0.5) / n) / S) * pic.width));
          const sy = Math.min(pic.height - 1, Math.floor(((y + (j + 0.5) / n) / S) * pic.height));
          const k = (sy * pic.width + sx) * 4, a = pic.data[k + 3] / 255, o = (y * S + x) * 4;
          img.d[o] += (pic.data[k] * a) / (n * n);
          img.d[o + 1] += (pic.data[k + 1] * a) / (n * n);
          img.d[o + 2] += (pic.data[k + 2] * a) / (n * n);
          img.d[o + 3] += pic.data[k + 3] / (n * n);
        }
  return img;
}

/** A canvas brought down to a game cell, hard-edged, as the game draws it. */
const toCell = (img, side) => toPicture(reduce(img, side));

function checkPicture(picture) {
  if (!picture || !(picture.width > 0) || !(picture.height > 0) || picture.data?.length !== picture.width * picture.height * 4)
    throw new RangeError("Load a picture to make the sheet from.");
}

const blankSheet = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });

/** Clears rows of a sheet (to be drawn again). */
function clearRows(sheet, rows, cell) {
  for (const r of rows) if ((r + 1) * cell <= sheet.height) sheet.data.fill(0, r * cell * sheet.width * 4, (r + 1) * cell * sheet.width * 4);
}

// ---------------------------------------------------------------- the sheets

/** Weapons and items: every row drawn as what it means, from the picture, in the look. */
function spritesFromPicture(kind, seed, picture, template, lk) {
  const sheet = SHEETS[kind], side = sheet.cell, S = side * SUPER, cols = sheet.frames;
  const out = template && lk.rows ? { ...template, data: new Uint8ClampedArray(template.data) } : blankSheet(sheet.width, sheet.height);
  if (template && lk.rows) clearRows(out, lk.rows, side);
  const next = rng(seed);
  next.choice(STYLES[sheet.body] ?? [""]); // as fresh() does, so a seed reads the same numbers
  const animSeed = next.int(1_000_000);
  let drawn = fitted(picture, S);
  const baseHue = hueOf(drawn);
  drawn = scaled(drawn, 0.92);
  const colours = template ? rowColours(asTemplate(template), side, sheet.rows.length, next) : plainColours(sheet, next);
  const drawing = sheet.rows.map((_, r) => r).filter((r) => colours[r] && (!lk.rows || lk.rows.includes(r)));
  // the first row drawn keeps the picture's own colours; the rest move from it
  const origin = drawing.length ? colours[drawing[0]][0] : null;
  for (const r of drawing) {
    let [hue, accent] = colours[r];
    const spec = sheet.rows[r];
    let body;
    if (!lk.clean && (spec.role === "enemy" || spec.role === "own")) body = tint(drawn, hue, baseHue); // teams keep their colours
    else {
      const step = spec.level ? Math.max(0, spec.level - sheet.rows[drawing[0]].level) : 0;
      body = lk.tints ? cleanColour(drawn, baseHue, hue, origin, step) : drawn;
    }
    // the row's decorations (EMP arcs, bounce ring, thor spark) in the picture's colour, not the row's
    hue = hueOf(body) ?? hue;
    accent = null;
    if (sheet.body === "bullet" && !lk.clean) body = shade(body, 1.2);
    if (spec.anim === "tilt") { // tumbles as a solid on a tilted axis, as the stock items do
      const still = toCell(lookRole(body, spec, hue, accent, 0, cols, animSeed, lk), side);
      turned(kind, still, cols, defaultTurn(kind)).forEach((f, c) => putCell(out, f, c, r));
      continue;
    }
    for (let c = 0; c < cols; c++)
      putCell(out, toCell(animate(lookRole(body, spec, hue, accent, c, cols, animSeed, lk), spec.anim, c / cols, c, animSeed), side), c, r);
  }
  return out;
}

/** An asteroid: the picture turned as a rock through every frame of every drawn row. */
function rockFromPicture(kind, picture, template) {
  const m = MAPART[kind], side = m.cell, out = blankSheet(m.width, m.height);
  const live = m.rows.map((_, r) => {
    if (!template) return true;
    for (let y = r * side; y < (r + 1) * side; y++)
      for (let x = 0; x < m.width; x++) if (template.data[(y * m.width + x) * 4 + 3]) return true;
    return false;
  });
  const cells = [];
  live.forEach((on, r) => { if (on) for (let c = 0; c < m.frames; c++) cells.push([c, r]); });
  if (!cells.length) return out;
  const still = toCell(fitted(picture, side * SUPER), side);
  turned(kind, still, cells.length, ROCKS[kind]).forEach((f, i) => putCell(out, f, ...cells[i]));
  return out;
}

/** Why a picture can't be the template for `kind`, or null when it can (any kind fromPicture makes). */
export function lookTemplateProblem(kind, pic) {
  if (SHEETS[kind]) return templateProblem(kind, pic);
  const m = MAPART[kind] ?? BURSTS[kind];
  if (!m) return `There is no graphic called ${kind}.`;
  if (!pic || pic.width !== m.width || pic.height !== m.height)
    return `That graphic is ${m.width}×${m.height} pixels; this picture is ${pic ? `${pic.width}×${pic.height}` : "missing"}.`;
  return null;
}

/**
 * The sheet for `kind` made from one picture, at the stock size and frame layout. With a `template`
 * (a sheet of the stock size) rows keep its colours and empty rows stay empty; with `look.rows`, only
 * those rows are drawn and the rest are the template's.
 */
export function fromPicture(kind, seed, picture, template = null, lk = GAME_LOOK) {
  checkSeed(seed);
  checkPicture(picture);
  if (template) {
    const problem = lookTemplateProblem(kind, template);
    if (problem) throw new RangeError(problem);
  }
  if (SHEETS[kind]) return spritesFromPicture(kind, seed, picture, template, lk);
  if (ROCKS[kind]) return rockFromPicture(kind, picture, template);
  if (MAPART[kind]) return mapArtFromPicture(kind, picture, template);
  if (BURSTS[kind]) return burstFromPicture(kind, seed, picture, template);
  throw new RangeError(`There is no graphic called ${kind} that can be made from a picture.`);
}

/** A sheet kept to `colours` (palettes.snap); with `rows`, only those rows (the others left as they are). */
export function snapSheet(kind, sheet, colours, byLight = false, rows = null) {
  const out = snap(sheet, colours, byLight);
  const cell = SHEETS[kind]?.cell ?? MAPART[kind]?.cell;
  if (rows && cell)
    for (let r = 0; r * cell < sheet.height; r++)
      if (!rows.includes(r)) out.data.set(sheet.data.subarray(r * cell * sheet.width * 4, (r + 1) * cell * sheet.width * 4), r * cell * sheet.width * 4);
  return out;
}
