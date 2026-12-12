// Ship Lab: the energy readout's digits (engyfont: ten 16×24 cells, 0 to 9) in a new number style,
// drawn in the browser.
//
//   freshDigits(seed, format?)   a number format drawn by code (LCD segments, round, square, pixel, dot
//                                matrix), shaded like the stock digits (lit edges top left, unlit
//                                segments dim, a drop shadow right and down) in a colour of its own
//
// The counter needs digits that read as numbers and stay steady as they change, so every digit of a
// set sits in the same box: same height, baseline and width, and much the same weight.
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/digits.py, new_digits). No art
// is copied: every digit is drawn from strokes, segments or a 5×7 grid defined here.
//
// Pictures are { width, height, data } with straight RGBA bytes; black is see-through in the game, so
// drawn pixels are never pure black. Pure (no DOM), for node tests.

export const CW = 16, CH = 24; // a cell
export const DIGITS_SIZE = { width: CW * 10, height: CH };
export const FORMATS = ["segment", "round", "square", "pixel", "dots"];
export const FORMAT_LABELS = { segment: "LCD segments", round: "Round", square: "Square", pixel: "Pixel", dots: "Dot matrix" };

const BOX = [1, 1, 14, 21]; // where a digit sits in its cell (its shadow goes right and down)
const Z = 8; // digits are drawn this many times larger, then brought down

const FONT5x7 = {
  0: "01110 10001 10011 10101 11001 10001 01110", 1: "00100 01100 00100 00100 00100 00100 01110",
  2: "01110 10001 00001 00010 00100 01000 11111", 3: "11111 00010 00100 00010 00001 10001 01110",
  4: "00010 00110 01010 10010 11111 00010 00010", 5: "11111 10000 11110 00001 00001 10001 01110",
  6: "00110 01000 10000 11110 10001 10001 01110", 7: "11111 00001 00010 00100 01000 01000 01000",
  8: "01110 10001 10001 01110 10001 10001 01110", 9: "01110 10001 10001 01111 00001 00010 01100",
};
// seven segments: a top, b top right, c bottom right, d bottom, e bottom left, f top left, g middle
const SEGS = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg" };

function rng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.choice = (list) => list[Math.floor(next() * list.length)];
  return next;
}

function checkSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 31) throw new RangeError("A seed is a whole number from 0 to 2147483647.");
}

const arc = (cx, cy, rx, ry, a0, a1, n = 24) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });

/** Strokes of a rounded digit in a 0..1 box (y down). */
function roundStrokes(d) {
  return {
    0: [arc(0.5, 0.5, 0.5, 0.5, 0, 360, 48)],
    1: [[[0.2, 0.22], [0.55, 0], [0.55, 1]]],
    2: [[...arc(0.5, 0.27, 0.47, 0.27, 185, 360), ...arc(0.5, 0.27, 0.47, 0.27, 0, 40, 6), [0, 1], [1, 1]]],
    3: [arc(0.48, 0.26, 0.45, 0.26, 200, 450), arc(0.48, 0.74, 0.5, 0.26, 270, 520)],
    4: [[[0.72, 1], [0.72, 0], [0, 0.7], [1, 0.7]]],
    5: [[[0.92, 0], [0.12, 0], [0.06, 0.47], ...arc(0.48, 0.7, 0.48, 0.3, 230, 490)]],
    6: [[...arc(1.05, 0.55, 1.0, 0.55, 255, 180, 12), ...arc(0.5, 0.7, 0.48, 0.3, 180, 540, 40)]],
    7: [[[0, 0], [1, 0], [0.35, 1]]],
    8: [arc(0.5, 0.24, 0.4, 0.24, 0, 360, 40), arc(0.5, 0.73, 0.5, 0.27, 0, 360, 40)],
    9: [arc(0.5, 0.3, 0.48, 0.3, 0, 360, 40), arc(-0.05, 0.45, 1.0, 0.55, 0, 78, 14)],
  }[d];
}

/** Strokes of a square digit in a 0..1 box (y down). */
function squareStrokes(d) {
  return {
    0: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]], 1: [[[0.25, 0.15], [0.6, 0], [0.6, 1]]],
    2: [[[0, 0], [1, 0], [1, 0.5], [0, 0.5], [0, 1], [1, 1]]], 3: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.25, 0.5], [1, 0.5]]],
    4: [[[0, 0], [0, 0.55], [1, 0.55]], [[0.78, 0.25], [0.78, 1]]], 5: [[[1, 0], [0, 0], [0, 0.5], [1, 0.5], [1, 1], [0, 1]]],
    6: [[[1, 0], [0, 0], [0, 1], [1, 1], [1, 0.5], [0, 0.5]]], 7: [[[0, 0], [1, 0], [1, 1]]],
    8: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], [[0, 0.5], [1, 0.5]]], 9: [[[1, 0.5], [0, 0.5], [0, 0], [1, 0], [1, 1], [0, 1]]],
  }[d];
}

// ---------------------------------------------------------------- masks at Z times the cell

const W = CW * Z, H = CH * Z;
const mask = () => new Uint8Array(W * H);

function fillMask(m, hit, box) {
  const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1]));
  const x1 = Math.min(W - 1, Math.ceil(box[2])), y1 = Math.min(H - 1, Math.ceil(box[3]));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (hit(x + 0.5, y + 0.5)) m[y * W + x] = 1;
}

function rectMask(m, x0, y0, x1, y1) {
  fillMask(m, (x, y) => x >= x0 && x <= x1 + 1 && y >= y0 && y <= y1 + 1, [x0, y0, x1 + 1, y1 + 1]);
}

function insidePolygon(px, py, pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function polygonMask(m, pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  fillMask(m, (x, y) => insidePolygon(x, y, pts), [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
}

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const u = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - u * dx, py - ay - u * dy);
}

/** A stroke `width` wide through the points, with round joints (as a pen draws it). */
function strokeMask(m, pts, width) {
  const h = width / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    fillMask(m, (x, y) => segDist(x, y, a, b) <= h, [Math.min(a[0], b[0]) - h, Math.min(a[1], b[1]) - h, Math.max(a[0], b[0]) + h, Math.max(a[1], b[1]) + h]);
  }
}

/** Sheared about the middle (x moves by lean × y), so the box stays put. */
function shear(m, lean, midY) {
  const out = mask();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = Math.round(x + 0.5 + lean * (y + 0.5) - lean * midY - 0.5);
      if (sx >= 0 && sx < W && m[y * W + sx]) out[y * W + x] = 1;
    }
  return out;
}

/** A Z-times mask brought down to the cell: a pixel is on when 110/255 of it is covered. */
function down(m) {
  const out = new Uint8Array(CW * CH);
  for (let y = 0; y < CH; y++)
    for (let x = 0; x < CW; x++) {
      let n = 0;
      for (let yy = 0; yy < Z; yy++) for (let xx = 0; xx < Z; xx++) n += m[(y * Z + yy) * W + x * Z + xx];
      out[y * CW + x] = n * 255 >= 110 * Z * Z ? 1 : 0;
    }
  return out;
}

/**
 * Digit d in format fmt as two 16×24 masks: [lit, ghost], ghost being the unlit segments or dots a
 * display shows dimly (empty for the stroked formats).
 */
export function shape(fmt, d, lean = 0) {
  const [x0, y0, x1, y1] = BOX.map((v) => v * Z);
  let lit = mask(), ghost = mask();
  const gw = x1 - x0, gh = y1 - y0;
  const pen = ({ segment: 0.2, round: 0.24, square: 0.24 }[fmt] ?? 0.2) * gw;
  if (fmt === "pixel" || fmt === "dots") {
    const step = 3 * Z; // on the game's own pixel grid: 3 pixels a dot
    FONT5x7[d].split(" ").forEach((row, r) => [...row].forEach((bit, c) => {
      const bx = c * step, by = r * step, m = bit === "1" ? lit : ghost;
      if (fmt === "pixel") rectMask(m, bx, by, bx + step - (c === 4 ? Z : 0), by + step);
      else rectMask(m, bx, by, bx + 2 * Z, by + 2 * Z);
    }));
  } else if (fmt === "segment") {
    const t = pen * 1.05, g = t * 0.3, my = y0 + gh / 2;
    const bar = (ax, ay, bx, by) => (ax === bx // upright
      ? [[ax, ay + g], [ax + t / 2, ay + g + t / 2], [ax + t / 2, by - g - t / 2], [ax, by - g], [ax - t / 2, by - g - t / 2], [ax - t / 2, ay + g + t / 2]]
      : [[ax + g, ay], [ax + g + t / 2, ay - t / 2], [bx - g - t / 2, ay - t / 2], [bx - g, ay], [bx - g - t / 2, ay + t / 2], [ax + g + t / 2, ay + t / 2]]);
    const L = x0 + t / 2, R = x1 - t / 2, T = y0 + t / 2, B = y1 - t / 2;
    const bars = { a: bar(L, T, R, T), b: bar(R, T, R, my), c: bar(R, my, R, B), d: bar(L, B, R, B), e: bar(L, my, L, B), f: bar(L, T, L, my), g: bar(L, my, R, my) };
    for (const [s, pts] of Object.entries(bars)) polygonMask(SEGS[d].includes(s) ? lit : ghost, pts);
  } else if (fmt === "round" || fmt === "square") {
    const inset = pen / 2, sx = gw - pen, sy = gh - pen;
    for (const strokes of fmt === "round" ? roundStrokes(d) : squareStrokes(d)) {
      const pts = strokes.map(([px, py]) => [x0 + inset + px * sx, y0 + inset + py * sy]);
      strokeMask(lit, pts, Math.max(1, Math.round(pen)));
      for (const [px, py] of [pts[0], pts.at(-1)]) { // round or square ends
        if (fmt === "round") fillMask(lit, (x, y) => (x - px) ** 2 + (y - py) ** 2 <= (pen / 2) ** 2, [px - pen / 2, py - pen / 2, px + pen / 2, py + pen / 2]);
        else rectMask(lit, px - pen / 2, py - pen / 2, px + pen / 2, py + pen / 2);
      }
    }
  } else throw new RangeError(`There is no number format called ${fmt}.`);
  if (lean) { lit = shear(lit, lean, y0 + gh / 2); ghost = shear(ghost, lean, y0 + gh / 2); }
  const l = down(lit), g = down(ghost);
  return [l, g.map((v, i) => (l[i] ? 0 : v))];
}

// ---------------------------------------------------------------- colour

function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6].map((k) => Math.round(k * 255));
}

/** The four shades of a digit set in `hue`: base, lit edge, unlit segment, shadow. */
export function digitColours(hue) {
  const c = (s, v) => hsvToRgb(((hue % 1) + 1) % 1, s, v);
  return { base: c(0.52, 0.81), light: c(0.29, 1), dim: c(1, 0.3), shadow: [82, 82, 82] };
}

/** One digit shaded as the stock digits are, into the sheet at cell `d`. */
function shadeInto(out, d, lit, ghost, { base, light, dim, shadow }) {
  const on = (x, y) => x >= 0 && x < CW && y >= 0 && y < CH && lit[y * CW + x];
  for (let y = 0; y < CH; y++)
    for (let x = 0; x < CW; x++) {
      let c = null;
      if (lit[y * CW + x]) c = !on(x - 1, y) || !on(x, y - 1) ? light : base;
      else if (ghost[y * CW + x]) c = dim;
      else if (on(x - 1, y - 1) || on(x - 1, y) || on(x, y - 1)) c = shadow;
      if (c) out.data.set([...c.map((v) => Math.max(1, v)), 255], (y * out.width + d * CW + x) * 4);
    }
}

/**
 * A sheet of the digits 0 to 9 (160×24) in a number format drawn by code, in a colour of its own.
 * `format` (one of FORMATS) picks the format; otherwise the seed does.
 */
export function freshDigits(seed, format = null) {
  checkSeed(seed);
  if (format != null && !FORMATS.includes(format)) throw new RangeError(`There is no number format called ${format}.`);
  const next = rng(seed);
  const fmt = format ?? next.choice(FORMATS);
  const lean = ["segment", "round", "square"].includes(fmt) ? next.choice([0, 0.18]) : 0;
  const colours = digitColours(next());
  const out = { width: DIGITS_SIZE.width, height: DIGITS_SIZE.height, data: new Uint8ClampedArray(DIGITS_SIZE.width * DIGITS_SIZE.height * 4) };
  for (let d = 0; d < 10; d++) {
    const [lit, ghost] = shape(fmt, d, lean);
    shadeInto(out, d, lit, fmt === "segment" || fmt === "dots" ? ghost : new Uint8Array(CW * CH), colours);
  }
  return out;
}
