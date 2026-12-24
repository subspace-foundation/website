// Ship Lab: procedural ships, drawn in the browser from a seed. Free, no account, nothing uploaded.
//
// The ship design is a rewrite of the maintainer's procedural ship from the Dare zone's ship
// generator (dare-zone ships/foundation_ships/shipgen.py, _procedural_ship), which itself started
// from the maintainer's Maigent bot. The shapes and palettes follow it; the hull kinds, the set, the
// random numbers and the drawing are new, so a seed here does not give the ship the same seed gives
// there. No art was copied.
//
// - ship(seed, {palette, hull}): a 64x64 nose-up picture of one ship (RGBA, { width, height, data }).
// - shipSet(seed, {palette, locked}): eight ships, one per game ship, sharing one palette.
// - frames(picture) / sheet(picture): the 40 rotation frames (36 px, frame 0 nose up, 9 degrees
//   clockwise each) and the 360x144 ship sheet, drawn here rather than with canvas rotation, whose
//   smoothing differs between browsers, so a seed gives the same pixels everywhere.
//
// Everything here is pure (no DOM), for node tests.

export const SIZE = 64, CELL = 36, COLS = 10, ROWS = 4, FRAMES = 40;

/** Named colour schemes: hull metal, light plating, accent. No pure black: black is see-through in game. */
export const PALETTES = {
  slate: ["#4d5269", "#a7b4d6", "#ff9853"],
  teal: ["#36555c", "#8abbad", "#80f7ff"],
  rust: ["#674953", "#cfa290", "#ffe86f"],
  violet: ["#555165", "#c2a0dd", "#8ef18c"],
  steel: ["#455669", "#a0b8bd", "#ff7272"],
  olive: ["#565841", "#b7b98e", "#8bb5ff"],
};
const OUTLINE = "#191b2a";

/** Hull kinds: the ranges each shape number is drawn from, [low, high] inclusive. */
export const HULLS = {
  fighter: { span: [20, 29], sweep: [24, 46], inner: [5, 11], nose: [3, 12], tail: [51, 59], tip: [0, 5], canopy: [19, 31] },
  interceptor: { span: [18, 23], sweep: [36, 46], inner: [5, 7], nose: [2, 6], tail: [53, 59], tip: [0, 2], canopy: [19, 25] },
  heavy: { span: [25, 29], sweep: [24, 34], inner: [9, 11], nose: [8, 12], tail: [51, 55], tip: [3, 5], canopy: [22, 31] },
  wing: { span: [27, 29], sweep: [40, 46], inner: [7, 11], nose: [6, 10], tail: [51, 54], tip: [1, 4], canopy: [20, 28] },
};

/** The eight game ships, in slot order, and the hull kind each gets in a set. */
export const SHIP_NAMES = ["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"];
const SET_HULLS = ["fighter", "interceptor", "fighter", "heavy", "wing", "interceptor", "heavy", "wing"];

/** A seeded generator of numbers in [0, 1) (mulberry32): the same in every browser and in node. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (next, [lo, hi]) => lo + Math.floor(next() * (hi - lo + 1));
const pick = (next, list) => list[Math.floor(next() * list.length)];

/** A whole number from 0 to 2^31 - 1, for a new seed. */
export function newSeed(random = Math.random) {
  return Math.floor(random() * 2 ** 31);
}

function isSeed(seed) {
  return Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31;
}

function rgba(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255, 255];
}

// ---------------------------------------------------------------- drawing

function blank(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function put(img, x, y, colour) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  img.data.set(colour, (y * img.width + x) * 4);
}

/** Distance from (px, py) to the segment a-b. */
function segmentDistance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inside(px, py, points) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** A filled polygon; with an outline, the pixels within `width` of an edge take the outline colour. */
function polygon(img, points, fill, outline = null, width = 1) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
  const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let edge = Infinity;
      for (let i = 0; i < points.length; i++) edge = Math.min(edge, segmentDistance(x, y, points[i], points[(i + 1) % points.length]));
      if (!inside(x, y, points) && edge > 0.5) continue;
      put(img, x, y, outline && edge < width ? outline : fill);
    }
  }
}

function line(img, points, colour, width) {
  const r = width / 2;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    for (let y = Math.floor(Math.min(a[1], b[1]) - r); y <= Math.ceil(Math.max(a[1], b[1]) + r); y++)
      for (let x = Math.floor(Math.min(a[0], b[0]) - r); x <= Math.ceil(Math.max(a[0], b[0]) + r); x++)
        if (segmentDistance(x, y, a, b) <= r) put(img, x, y, colour);
  }
}

// ---------------------------------------------------------------- ships

/**
 * One ship from a seed: a SIZE x SIZE nose-up picture. `palette` and `hull` name entries of
 * PALETTES and HULLS; left out, the seed picks them.
 */
export function ship(seed, { palette, hull } = {}) {
  if (!isSeed(seed)) throw new RangeError("A seed is a whole number from 0 to 2147483647.");
  if (palette !== undefined && !PALETTES[palette]) throw new RangeError(`No palette called ${palette}.`);
  if (hull !== undefined && !HULLS[hull]) throw new RangeError(`No hull called ${hull}.`);
  const next = rng(seed);
  // Both choices draw from the generator either way, so naming one doesn't change the other.
  const seededPalette = pick(next, Object.keys(PALETTES)), seededHull = pick(next, Object.keys(HULLS));
  const [metal, light, accent] = PALETTES[palette ?? seededPalette].map(rgba);
  const ranges = HULLS[hull ?? seededHull];
  const outline = rgba(OUTLINE);
  const n = {};
  for (const key of ["span", "sweep", "inner", "nose", "tail", "tip", "canopy"]) n[key] = between(next, ranges[key]);
  const { span, sweep, inner, nose, tail, tip, canopy } = n;

  const img = blank(SIZE, SIZE);
  const mid = SIZE / 2;
  for (const side of [-1, 1]) {
    const at = (pts) => pts.map(([x, y]) => [mid + side * x, y]);
    polygon(img, at([[inner, 23], [span - 5, sweep - 9], [span, sweep], [span - 3, sweep + 7], [inner, tail - 3]]), metal, outline, 2);
    line(img, at([[inner, 25], [span - 6, sweep - 7]]), light, 2);
    polygon(img, at([[span - 8, sweep - 10], [span - 5, sweep - 12], [span - 3, sweep + 2], [span - 7, sweep + 5]]), accent, outline, 1);
    polygon(img, at([[inner - 2, tail - 14], [inner + 5, tail - 13], [inner + 5, tail + 2], [inner - 2, tail + 2]]), outline);
    line(img, at([[inner, tail], [inner + 3, tail]]), accent, 2);
  }
  polygon(img, [[mid - tip, nose], [mid + tip, nose], [mid + inner, 26], [mid + 8, 46], [mid + 5, tail], [mid - 5, tail],
    [mid - 8, 46], [mid - inner, 26]], light, outline, 2);
  polygon(img, [[mid, canopy - 5], [mid + 5, canopy + 6], [mid + 3, canopy + 13], [mid - 3, canopy + 13], [mid - 5, canopy + 6]], outline);
  line(img, [[mid, canopy], [mid, canopy + 7]], accent, 2);
  line(img, [[mid - 3, tail - 7], [mid + 3, tail - 7]], metal, 3);
  // The design is symmetric about x = mid; copy the left half over the right so edge rounding
  // can't make the two sides differ by a pixel.
  for (let y = 0; y < SIZE; y++)
    for (let x = 1; x < mid; x++) img.data.copyWithin((y * SIZE + SIZE - x) * 4, (y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4);
  return img;
}

/** The seed of slot `slot` (0-7) in the set made from `seed`. */
export function slotSeed(seed, slot) {
  const next = rng((seed ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0);
  return Math.floor(next() * 2 ** 31);
}

/**
 * A ship set: eight ships, one per game ship (SHIP_NAMES), sharing one palette, with the hull kinds
 * mixed. `locked` maps a slot (0-7) to the seed it keeps, so "reroll the rest" leaves it as it is.
 * Returns [{ slot, name, seed, hull, palette, picture }].
 */
export function shipSet(seed, { palette, locked = {} } = {}) {
  if (!isSeed(seed)) throw new RangeError("A seed is a whole number from 0 to 2147483647.");
  const chosen = palette ?? pick(rng(seed), Object.keys(PALETTES));
  if (!PALETTES[chosen]) throw new RangeError(`No palette called ${chosen}.`);
  return SHIP_NAMES.map((name, slot) => {
    const own = locked[slot];
    if (own !== undefined && !isSeed(own)) throw new RangeError(`Slot ${slot} is locked to a bad seed.`);
    const s = own ?? slotSeed(seed, slot);
    const hull = SET_HULLS[slot];
    return { slot, name, seed: s, hull, palette: chosen, picture: ship(s, { palette: chosen, hull }) };
  });
}

// ---------------------------------------------------------------- rotation

/**
 * The 40 frames of a nose-up picture, CELL x CELL each, frame i turned i * 9 degrees clockwise.
 * As the Dare generator does: the drawn pixels are fitted in the turning circle once, with one
 * scale and pivot for every frame, so the ship keeps its size as it turns; pixels are sampled, not
 * blended, so the art stays crisp.
 */
export function frames(picture) {
  const { width, height, data } = picture;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if (x1 < 0) throw new RangeError("The picture is empty.");
  // The pivot is the centre of the opaque pixels (alpha 128 or more), not of their box: a skin
  // sheet's frames must each keep that centre within 5 pixels of the frame's (ship-visual, "Skins").
  let n = 0, sx = 0, sy = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (data[(y * width + x) * 4 + 3] >= 128) { n++; sx += x + 0.5; sy += y + 0.5; }
  const cx = n ? sx / n : (x0 + x1 + 1) / 2, cy = n ? sy / n : (y0 + y1 + 1) / 2;
  let radius = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (data[(y * width + x) * 4 + 3])
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) radius = Math.max(radius, Math.hypot(x + dx - cx, y + dy - cy));
  const scale = Math.min(1, (CELL / 2 - 1) / radius);
  const out = [];
  for (let i = 0; i < FRAMES; i++) {
    const a = (i * 9 * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    const f = blank(CELL, CELL);
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        // Turn the frame pixel's centre back (anticlockwise) into the picture.
        const u = x + 0.5 - CELL / 2, v = y + 0.5 - CELL / 2;
        const sx = Math.floor((cos * u + sin * v) / scale + cx), sy = Math.floor((-sin * u + cos * v) / scale + cy);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const k = (sy * width + sx) * 4;
        if (data[k + 3]) f.data.set(data.subarray(k, k + 4), (y * CELL + x) * 4);
      }
    }
    out.push(f);
  }
  return out;
}

/** The 360x144 ship sheet: the 40 frames in 10 columns and 4 rows. */
export function sheet(picture) {
  const s = blank(CELL * COLS, CELL * ROWS);
  frames(picture).forEach((f, i) => {
    const ox = (i % COLS) * CELL, oy = Math.floor(i / COLS) * CELL;
    for (let y = 0; y < CELL; y++) s.data.set(f.data.subarray(y * CELL * 4, (y + 1) * CELL * 4), ((oy + y) * s.width + ox) * 4);
  });
  return s;
}
