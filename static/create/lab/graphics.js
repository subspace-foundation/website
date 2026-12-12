// Ship Lab: new pictures for the game's weapon and item graphics (bullets, bombs, mines, shrapnel,
// prizes, the powerball, flags, shields, supers, warp points), drawn in the browser.
//
//   recolor(template, seed)        every colour of a sheet the user loaded turned to a new hue; shapes,
//                                  rows, alpha and animation kept exactly
//   fresh(kind, seed, template?)   new procedural art that follows what each row and frame means to the
//                                  game: weapon level, EMP crackle, bounce halo, thor orb, coin-like
//                                  tumble, powerball trail. With a template each row keeps its colour,
//                                  so levels and types still read apart; without one, every row gets a
//                                  colour of its own, so nothing here needs the game's stock art.
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/graphics.py, recolor and new);
// what each row means comes from the game client (oss-client view.rs). No art is copied, and the site
// ships no stock sheet: a template is a picture the user loads.
//
// Black is see-through in the game: empty pixels are transparent black and drawn pixels never pure
// black. Pictures are { width, height, data } with straight (not premultiplied) RGBA bytes.
//
// Everything here is pure (no DOM), for node tests.

/** One row of a sheet: what it is (role), its weapon level (0: not a level) and how it animates. */
const row = (role, level = 0, anim = "spin") => ({ role, level, anim });
const levels = (role, anim, n) => Array.from({ length: n }, (_, k) => row(role, k + 1, anim));

/**
 * Each sheet the game reads: frame size, frames per row, its rows in the client's order (view.rs),
 * the shape family it is drawn as, and its stock size (the site service's sheets.rs).
 */
export const SHEETS = {
  bullets: { cell: 5, frames: 4, body: "bullet",
    rows: [...levels("regular", "pulse", 4), row("burst", 0, "pulse"), ...levels("bounce", "pulse", 4), row("armed", 0, "pulse")] },
  bombs: { cell: 16, frames: 10, body: "bomb",
    rows: [...levels("regular", "spin", 4), ...levels("emp", "flicker", 4), ...levels("bounce", "spin", 4), row("thor", 0, "spin")] },
  mines: { cell: 16, frames: 10, body: "mine", rows: [...levels("regular", "tilt", 4), ...levels("emp", "flicker", 4)] },
  shrapnel: { cell: 8, frames: 10, body: "shrapnel", rows: [...levels("regular", "spin", 3), ...levels("bounce", "spin", 3)] },
  prizes: { cell: 16, frames: 10, body: "prize", rows: [row("item", 0, "tilt")] },
  powerb: { cell: 16, frames: 10, body: "ball", rows: [row("ball"), row("phased"), row("trail", 0, "fade")] },
  flag: { cell: 16, frames: 10, body: "flag", rows: [row("enemy", 0, "tilt"), row("own", 0, "tilt")] },
  shield: { cell: 16, frames: 10, body: "shield", rows: [row("item", 0, "tilt")] },
  super: { cell: 16, frames: 10, body: "super", rows: [row("item")] },
  warppnt: { cell: 16, frames: 10, body: "warppnt", rows: [row("item")] },
};
for (const s of Object.values(SHEETS)) {
  s.width = s.cell * s.frames;
  s.height = s.cell * s.rows.length;
}

/** Names for the page's picker. */
export const LABELS = {
  bullets: "Bullets", bombs: "Bombs", mines: "Mines", shrapnel: "Shrapnel", prizes: "Prizes",
  powerb: "Powerball", flag: "Flags", shield: "Shield", super: "Super", warppnt: "Warp point",
};

const STYLES = { bomb: ["orb", "crystal", "star"], mine: ["ring", "crystal", "orb"], shrapnel: ["star", "crystal"] };
const TILT_DEGREES = 16; // the tumbling axis leans this far from upright
const SUPER = 4; // shapes are drawn at 4x and averaged down, which smooths their edges
const TAU = 2 * Math.PI;

// ---------------------------------------------------------------- numbers and colours

/** A seeded generator of numbers in [0, 1) (mulberry32): the same in every browser and in node. */
function rng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.uniform = (a, b) => a + (b - a) * next();
  next.choice = (list) => list[Math.floor(next() * list.length)];
  next.int = (n) => Math.floor(next() * n);
  return next;
}

function checkSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 31) throw new RangeError("A seed is a whole number from 0 to 2147483647.");
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const mod1 = (v) => ((v % 1) + 1) % 1;

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = mod1((g - b) / d / 6);
    else if (max === g) h = (b - r) / d / 6 + 1 / 3;
    else h = (r - g) / d / 6 + 2 / 3;
  }
  return [h, max ? d / max : 0, max];
}

function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

/** A colour from hue, saturation and value (each 0..1), as straight [r, g, b, a] bytes. */
function hsv(h, s, v, a = 255) {
  const [r, g, b] = hsvToRgb(mod1(h), clamp01(s), clamp01(v));
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), a];
}

// ---------------------------------------------------------------- canvases (premultiplied floats)

function blank(w, h = w) {
  return { w, h, d: new Float32Array(w * h * 4) };
}

function copy(img) {
  return { w: img.w, h: img.h, d: img.d.slice() };
}

/** Every pixel whose centre passes `hit(x, y)` set to colour (as drawing does: replaced, not blended). */
function fill(img, hit, colour, box = [0, 0, img.w, img.h]) {
  const [r, g, b, a] = colour, k = a / 255;
  const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1]));
  const x1 = Math.min(img.w - 1, Math.ceil(box[2])), y1 = Math.min(img.h - 1, Math.ceil(box[3]));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (hit(x + 0.5, y + 0.5)) img.d.set([r * k, g * k, b * k, a], (y * img.w + x) * 4);
}

function disc(img, cx, cy, r, colour) {
  if (r <= 0) return;
  fill(img, (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, colour, [cx - r, cy - r, cx + r, cy + r]);
}

/** An ellipse outline `width` thick inside the box. */
function ring(img, [x0, y0, x1, y1], colour, width) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  const irx = rx - width, iry = ry - width;
  fill(img, (x, y) => {
    const out = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    const inn = irx > 0 && iry > 0 && ((x - cx) / irx) ** 2 + ((y - cy) / iry) ** 2 < 1;
    return out && !inn;
  }, colour, [x0, y0, x1, y1]);
}

/** Part of a ring, from `start` to `end` degrees clockwise from 3 o'clock. */
function arc(img, [x0, y0, x1, y1], start, end, colour, width) {
  while (end < start) end += 360;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = (x1 - x0) / 2;
  fill(img, (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    if (d > r || d < r - width) return false;
    let a = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    while (a < start) a += 360;
    return a <= end;
  }, colour, [x0, y0, x1, y1]);
}

function segmentDistance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function line(img, points, colour, width) {
  const r = Math.max(0.5, width / 2);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    fill(img, (x, y) => segmentDistance(x, y, a, b) <= r, colour,
      [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r]);
  }
}

function inside(px, py, points) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function polygon(img, points, colour, outline = null, width = 1) {
  const edge = (x, y) => Math.min(...points.map((p, i) => segmentDistance(x, y, p, points[(i + 1) % points.length])));
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  fill(img, (x, y) => inside(x, y, points) || edge(x, y) <= 0.5, colour, box);
  if (outline) fill(img, (x, y) => (inside(x, y, points) || edge(x, y) <= 0.5) && edge(x, y) < width, outline, box);
}

function rect(img, [x0, y0, x1, y1], colour, outline = null, width = 1) {
  fill(img, (x, y) => x >= x0 && x <= x1 + 1 && y >= y0 && y <= y1 + 1, colour, [x0, y0, x1 + 1, y1 + 1]);
  if (outline) fill(img, (x, y) => x - x0 < width || x1 + 1 - x < width || y - y0 < width || y1 + 1 - y < width, outline, [x0, y0, x1 + 1, y1 + 1]);
}

/** A rounded square's outline, `width` thick: the mine's stock look. */
function roundedRing(img, cx, cy, half, radius, colour, width) {
  const sdf = (x, y) => {
    const qx = Math.abs(x - cx) - (half - radius), qy = Math.abs(y - cy) - (half - radius);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
  };
  fill(img, (x, y) => { const d = sdf(x, y); return d <= 0 && d > -width; }, colour, [cx - half, cy - half, cx + half, cy + half]);
}

/** `top` drawn over `img` (premultiplied "over"). */
function over(img, top) {
  for (let i = 0; i < img.d.length; i += 4) {
    const k = 1 - top.d[i + 3] / 255;
    for (let c = 0; c < 4; c++) img.d[i + c] = top.d[i + c] + img.d[i + c] * k;
  }
  return img;
}

/** Bilinear sample at (x, y) in pixel coordinates (pixel centres at +0.5); outside is clear. */
function sample(img, x, y, out, o) {
  const fx = x - 0.5, fy = y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  for (let c = 0; c < 4; c++) out[o + c] = 0;
  for (const [dx, dy, w] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
    const sx = x0 + dx, sy = y0 + dy;
    if (!w || sx < 0 || sy < 0 || sx >= img.w || sy >= img.h) continue;
    const k = (sy * img.w + sx) * 4;
    for (let c = 0; c < 4; c++) out[o + c] += img.d[k + c] * w;
  }
}

/** The picture mapped through `from(x, y) -> [sx, sy]` (an output point to where it comes from). */
function warp(img, from) {
  const out = blank(img.w, img.h);
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const [sx, sy] = from(x + 0.5, y + 0.5);
      sample(img, sx, sy, out.d, (y * img.w + x) * 4);
    }
  return out;
}

/** Turned `deg` degrees clockwise about the centre. */
function rotate(img, deg) {
  if (!deg) return copy(img);
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), c = img.w / 2;
  return warp(img, (x, y) => [c + cos * (x - c) + sin * (y - c), c - sin * (x - c) + cos * (y - c)]);
}

/** Shrunk (or grown) by kx across and ky down about the centre, on a canvas of the same size. */
function scaled(img, kx, ky = kx) {
  if (kx === 1 && ky === 1) return copy(img);
  const c = img.w / 2;
  return warp(img, (x, y) => [c + (x - c) / kx, c + (y - c) / ky]);
}

const mirror = (img) => warp(img, (x, y) => [img.w - x, y]);

/** Colours times k (brighter or darker) and alpha times `alpha`. */
function shade(img, k, alpha = 1) {
  const out = copy(img);
  for (let i = 0; i < out.d.length; i += 4) {
    const a = out.d[i + 3];
    for (let c = 0; c < 3; c++) out.d[i + c] = Math.min(a, out.d[i + c] * k) * alpha;
    out.d[i + 3] = a * alpha;
  }
  return out;
}

/** Turned to `hue`: shifted when it has a colour (`base` its hue), coloured in when it is grey. */
function tint(img, hue, base) {
  const out = copy(img);
  for (let i = 0; i < out.d.length; i += 4) {
    const a = out.d[i + 3];
    if (!a) continue;
    const [h, s, v] = rgbToHsv(out.d[i] / a, out.d[i + 1] / a, out.d[i + 2] / a);
    const [r, g, b] = base == null ? hsvToRgb(mod1(hue), Math.max(s, 0.55), v) : hsvToRgb(mod1(h + hue - base), s, v);
    out.d.set([r * a, g * a, b * a], i);
  }
  return out;
}

/** Drops `amount` (0..1) of the drawing in small blocks at random, as embers burning out. */
function dissolve(img, amount, seed) {
  const next = rng(seed), block = Math.max(2, Math.floor(img.w / 24)), n = Math.ceil(img.w / block);
  const keep = Array.from({ length: n * n }, () => next() >= amount);
  const out = copy(img);
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++)
      if (!keep[Math.floor(y / block) * n + Math.floor(x / block)]) out.d.fill(0, (y * img.w + x) * 4, (y * img.w + x) * 4 + 4);
  return out;
}

/** The SUPER-times picture averaged down to `side` pixels. */
function reduce(img, side) {
  const out = blank(side), f = img.w / side;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++)
      for (let sy = 0; sy < f; sy++)
        for (let sx = 0; sx < f; sx++)
          for (let c = 0; c < 4; c++) out.d[(y * side + x) * 4 + c] += img.d[((y * f + sy) * img.w + x * f + sx) * 4 + c] / (f * f);
  return out;
}

// ---------------------------------------------------------------- the shapes of each sheet's thing

function bolt(img, c, r0, r1, a, next, colour, width) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const r = r0 + ((r1 - r0) * i) / 5, aa = a + (i > 0 && i < 5 ? next.uniform(-0.45, 0.45) : 0);
    pts.push([c + Math.cos(aa) * r, c + Math.sin(aa) * r]);
  }
  line(img, pts, colour, width);
}

/** The plain look of a sheet's thing, unanimated, S pixels square, in `hue`. */
function body(family, style, S, hue) {
  const img = blank(S), c = S / 2;
  const glowOrb = (R) => { for (let i = 8; i > 0; i--) disc(img, c, c, (R * i) / 8, hsv(hue, 0.25 + 0.09 * i, 0.55 + 0.05 * (8 - i))); };
  if (family === "bullet") {
    glowOrb(S * 0.3);
    const w = Math.max(2, Math.floor(S / 5));
    line(img, [[c, S * 0.08], [c, S * 0.92]], hsv(hue, 0.5, 1), w);
    line(img, [[S * 0.08, c], [S * 0.92, c]], hsv(hue, 0.5, 1), w);
    disc(img, c, c, S * 0.12, hsv(hue, 0.1, 1));
  } else if (family === "bomb" || family === "mine" || family === "shrapnel") {
    if (style === "orb") {
      glowOrb(S * 0.38);
      for (let k = 0; k < 3; k++) { // sparks around it, so a spin shows
        const a = (k * TAU) / 3;
        disc(img, c + Math.cos(a) * S * 0.38, c + Math.sin(a) * S * 0.38, S * 0.06, hsv(hue + 0.05, 0.4, 1));
      }
    } else if (style === "crystal") {
      const R = S * 0.44;
      const pts = [0, 1, 2, 3].map((k) => [c + Math.cos((k * Math.PI) / 2) * R * (k % 2 ? 0.5 : 1), c + Math.sin((k * Math.PI) / 2) * R * (k % 2 ? 0.5 : 1)]);
      polygon(img, pts, hsv(hue, 0.8, 0.75), hsv(hue, 0.35, 1));
      disc(img, c, c, S * 0.1, hsv(hue, 0.2, 1));
    } else if (style === "star") {
      const n = family === "shrapnel" ? 3 : 5, pts = [];
      for (let k = 0; k < n * 2; k++) {
        const a = (k * Math.PI) / n - Math.PI / 2, rr = k % 2 ? S * 0.17 : S * 0.46;
        pts.push([c + Math.cos(a) * rr, c + Math.sin(a) * rr]);
      }
      polygon(img, pts, hsv(hue, 0.75, 0.9), hsv(hue, 0.3, 1));
      disc(img, c, c, S * 0.1, hsv(hue, 0.15, 1));
    } else { // ring: a rim with a hub
      const R = S * 0.38, w = Math.max(2, Math.floor(S * 0.11));
      roundedRing(img, c, c, R, R * 0.45, hsv(hue, 0.75, 1), w);
      disc(img, c, c, S * 0.12, hsv(hue + 0.06, 0.45, 0.85));
      line(img, [[c, c], [c + R * 0.8, c]], hsv(hue, 0.3, 1), Math.max(1, Math.floor(w / 2)));
    }
  } else if (family === "prize") { // a box with a lit face and a mark
    const h = S * 0.38;
    rect(img, [c - h, c - h, c + h, c + h], hsv(hue, 0.75, 0.55), hsv(hue, 0.4, 1), Math.max(2, Math.floor(S / 16)));
    rect(img, [c - h * 0.45, c - h * 0.45, c + h * 0.45, c + h * 0.45], hsv(hue, 0.3, 1));
    line(img, [[c - h * 0.6, c - h * 0.6], [c - h * 0.1, c - h * 0.6]], hsv(hue, 0.1, 1), Math.max(2, Math.floor(S / 20)));
  } else if (family === "ball") {
    glowOrb(S * 0.42);
    disc(img, c, c, S * 0.13, hsv(hue, 0.1, 1));
    disc(img, c + S * 0.18, c - S * 0.13, S * 0.07, hsv(hue, 0.15, 1));
  } else if (family === "flag") { // a pennant on a pole
    const pole = Math.max(2, Math.floor(S / 14));
    rect(img, [c - S * 0.28, S * 0.1, c - S * 0.28 + pole, S * 0.9], hsv(hue, 0.15, 0.8));
    polygon(img, [[c - S * 0.26, S * 0.12], [c + S * 0.38, S * 0.3], [c - S * 0.26, S * 0.52]], hsv(hue, 0.8, 0.95), hsv(hue, 0.35, 1));
  } else if (family === "shield") { // a globe with meridians
    const R = S * 0.42, w = Math.max(1, Math.floor(S / 24));
    disc(img, c, c, R, hsv(hue, 0.7, 0.45));
    for (const k of [0.35, 0.75]) ring(img, [c - R * k, c - R, c + R * k, c + R], hsv(hue, 0.5, 1), w);
    line(img, [[c - R, c], [c + R, c]], hsv(hue, 0.5, 1), w);
    ring(img, [c - R, c - R, c + R, c + R], hsv(hue, 0.35, 1), w * 2);
  } else if (family === "super") { // an open ring with a hot spot: spinning shows clearly
    const R = S * 0.4, w = Math.max(2, Math.floor(S * 0.12));
    arc(img, [c - R, c - R, c + R, c + R], 20, 300, hsv(hue, 0.85, 1), w);
    arc(img, [c - R * 0.6, c - R * 0.6, c + R * 0.6, c + R * 0.6], 200, 120, hsv(hue + 0.15, 0.7, 1), Math.floor(w / 2) + 1);
    disc(img, c, c, S * 0.08, hsv(hue, 0.1, 1));
  } else if (family === "warppnt") {
    const R = S * 0.42, w = Math.max(2, Math.floor(S / 16));
    ring(img, [c - R, c - R, c + R, c + R], hsv(hue, 0.35, 0.85), w);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      line(img, [[c + Math.cos(a) * R * 0.55, c + Math.sin(a) * R * 0.55], [c + Math.cos(a) * R, c + Math.sin(a) * R]], hsv(hue, 0.25, 1), w);
    }
    disc(img, c, c, S * 0.15, hsv(hue, 0.85, 0.9));
  }
  return img;
}

/** The body as one row's thing: level size, EMP crackle, bounce halo, thor orb, burst... */
function role(img, spec, hue, accent, frame, frames, seed) {
  const S = img.w, c = S / 2, level = Math.max(1, spec.level);
  const size = 0.84 + 0.055 * (level - 1); // higher levels a touch bigger; colour carries the rest
  switch (spec.role) {
    case "regular": case "item": case "ball": case "enemy": case "own":
      return spec.level ? scaled(img, size) : img;
    case "emp": { // a smaller, dimmer core inside crackling arcs that change every frame
      const out = shade(scaled(img, size * 0.62), 0.8);
      const next = rng((seed * 131 + level * 17 + frame) >>> 0), w = Math.max(1, Math.floor(S / 22));
      for (let i = 0; i < 5 + level; i++) bolt(out, c, S * 0.12, S * next.uniform(0.36, 0.48), next.uniform(0, TAU), next, hsv(hue, 0.3, 1), w);
      for (let i = 0; i < 6; i++) {
        const a = next.uniform(0, TAU), r = S * next.uniform(0.3, 0.47);
        disc(out, c + Math.cos(a) * r, c + Math.sin(a) * r, w, hsv(hue, 0.55, 1));
      }
      return out;
    }
    case "bounce": { // a dark halo with a bright rim, in the row's second colour when it has one
      const out = blank(S), R = S * 0.47, rim = accent ?? hue;
      disc(out, c, c, R, hsv(rim, 0.6, 0.28));
      ring(out, [c - R, c - R, c + R, c + R], hsv(rim, 0.3, 1), Math.max(1, Math.floor(S / 20)));
      return over(out, scaled(img, size * 0.8));
    }
    case "thor": { // its own item: a heavy orb with a spark circling it
      const out = blank(S), R = S * 0.36;
      for (let i = 8; i > 0; i--) disc(out, c, c, (R * i) / 8, hsv(hue, 0.2 + 0.08 * i, 0.5 + 0.06 * (8 - i)));
      const a = (TAU * frame) / Math.max(1, frames);
      disc(out, c + Math.cos(a) * S * 0.36, c + Math.sin(a) * S * 0.36, S * 0.08, hsv(hue + 0.08, 0.3, 1));
      return out;
    }
    case "burst": return shade(scaled(img, 0.62), 0.65); // the burst item before it goes off
    case "armed": return tint(img, hue + frame / Math.max(1, frames), hue); // going off: a colour cycle
    case "phased": { // a ghost of the ball: dim, with every other band faded
      const out = shade(img, 0.6, 0.85), band = Math.max(1, Math.floor(S / 16));
      for (let y = 0; y < S; y++)
        if (Math.floor(y / band) % 2) for (let i = y * S * 4; i < (y + 1) * S * 4; i++) out.d[i] /= 3;
      return out;
    }
    default: return img; // trail: its "fade" animation does the work
  }
}

/** A coin-like tumble about an axis leaning TILT_DEGREES from upright: the picture narrows to an
 * edge and darkens mid-turn, then shows its mirrored back. t is 0..1 through the turn. */
function tilt(img, t) {
  const k = Math.cos(t * TAU);
  let face = rotate(k < 0 ? mirror(img) : img, -TILT_DEGREES);
  face = scaled(face, Math.max(0.12, Math.abs(k)), 0.92);
  face = shade(face, (0.55 + 0.45 * Math.abs(k)) * (k >= 0 ? 1 : 0.8));
  return rotate(face, TILT_DEGREES);
}

function animate(img, anim, t, frame, seed) {
  if (anim === "spin") return rotate(img, t * 360);
  if (anim === "tilt") return tilt(img, t);
  if (anim === "pulse") {
    const s = Math.sin(t * TAU);
    return shade(scaled(img, 0.88 + 0.12 * s), 0.85 + 0.15 * s);
  }
  if (anim === "flicker") return rotate(img, (frame % 2) * 12);
  if (anim === "fade") { // trail: shrinks, dims and breaks up over its frames
    const out = shade(scaled(img, 1 - 0.6 * t), 1 - 0.45 * t, 1 - 0.5 * t);
    return dissolve(out, Math.min(0.92, 0.15 + 0.85 * t), seed + frame);
  }
  return img;
}

// ---------------------------------------------------------------- reading a template's colours

const HUE_BINS = 24;
const hueGap = (a, b) => { const d = mod1(a - b); return Math.min(d, 1 - d); };

/** How much of each hue a band of rows shows, bright saturated pixels counting most. */
function hueBins(pic, y0, y1) {
  const bins = new Array(HUE_BINS).fill(0);
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < pic.width; x++) {
      const k = (y * pic.width + x) * 4;
      if (!pic.data[k + 3]) continue;
      const [h, s, v] = rgbToHsv(pic.data[k] / 255, pic.data[k + 1] / 255, pic.data[k + 2] / 255);
      bins[Math.floor(h * HUE_BINS) % HUE_BINS] += s * v ** 3;
    }
  return bins;
}

/** The strongest hue (smoothed over its neighbours) and its weight, away from `skip`. */
function peakHue(bins, skip = null) {
  let best = null, weight = 0;
  bins.forEach((w, i) => {
    if (skip != null && hueGap((i + 0.5) / HUE_BINS, skip) < 0.12) return;
    if (w > weight) { best = i; weight = w; }
  });
  if (best == null) return [null, 0];
  let sx = 0, sy = 0;
  for (const j of [best - 1, best, best + 1]) {
    const i = (j + HUE_BINS) % HUE_BINS, h = (i + 0.5) / HUE_BINS;
    sx += Math.cos(h * TAU) * bins[i];
    sy += Math.sin(h * TAU) * bins[i];
  }
  return [mod1(Math.atan2(sy, sx) / TAU), weight];
}

/** Each row's [colour, second colour or null], or null for an empty row; grey rows get a random
 * colour. Hues every row shares (a mine's hub) are set aside first, so the colour that tells one
 * level or type from another is the one kept. */
function rowColours(pic, cell, count, next) {
  const rows = [];
  for (let r = 0; r < count; r++) {
    let any = false;
    for (let y = r * cell; y < (r + 1) * cell && !any; y++)
      for (let x = 0; x < pic.width; x++) if (pic.data[(y * pic.width + x) * 4 + 3]) { any = true; break; }
    rows.push(any ? hueBins(pic, r * cell, (r + 1) * cell) : null);
  }
  const live = rows.filter(Boolean);
  const shared = live.length > 2 ? Array.from({ length: HUE_BINS }, (_, i) => Math.min(...live.map((b) => b[i]))) : new Array(HUE_BINS).fill(0);
  return rows.map((bins) => {
    if (!bins) return null;
    const own = bins.map((w, i) => Math.max(0, w - shared[i]));
    let [hue, weight] = peakHue(own);
    if (hue == null || weight < 0.2 * Math.max(...bins)) [hue, weight] = peakHue(bins);
    if (hue == null || weight < 0.05) return [next(), null];
    const [accent, aw] = peakHue(own, hue);
    return [hue, accent != null && aw >= 0.25 * weight ? accent : null];
  });
}

/** Colours with no template: one base hue, each level a step round the wheel, each type its own. */
const ROLE_HUE = { regular: 0, item: 0, ball: 0, phased: 0, trail: 0, burst: 0, armed: 0, enemy: 0, own: 0.33, emp: 0.5, bounce: 0.25, thor: 0.08 };
function plainColours(sheet, next) {
  const base = next();
  return sheet.rows.map((r) => [mod1(base + 0.17 * Math.max(0, r.level - 1) + ROLE_HUE[r.role]), null]);
}

// ---------------------------------------------------------------- the public part

/** Why a picture can't be the template for `kind`, or null when it can. */
export function templateProblem(kind, pic) {
  const sheet = SHEETS[kind];
  if (!sheet) return `There is no graphic called ${kind}.`;
  if (!pic || pic.width !== sheet.width || pic.height !== sheet.height)
    return `${LABELS[kind]} is ${sheet.width}×${sheet.height} pixels; this picture is ${pic ? `${pic.width}×${pic.height}` : "missing"}.`;
  return null;
}

/** A loaded picture as a template: pure black and clear pixels both made clear, as the game sees them. */
function asTemplate(pic) {
  const data = new Uint8ClampedArray(pic.data);
  for (let i = 0; i < data.length; i += 4) if (!data[i + 3] || (!data[i] && !data[i + 1] && !data[i + 2])) data.fill(0, i, i + 4);
  return { width: pic.width, height: pic.height, data };
}

/**
 * Every colour of `template` turned to a new hue by the same amount (so rows stay as far apart as
 * they were), saturation nudged; alpha and shapes untouched. Works on any sheet the game reads.
 */
export function recolor(template, seed) {
  checkSeed(seed);
  if (!template || !(template.width > 0) || !(template.height > 0) || template.data?.length !== template.width * template.height * 4)
    throw new RangeError("Load a picture to recolour.");
  const next = rng(seed), shift = next.uniform(0.15, 0.85), sat = next.uniform(0.85, 1.3);
  const pic = asTemplate(template);
  for (let i = 0; i < pic.data.length; i += 4) {
    if (!pic.data[i + 3]) continue;
    const [h, s, v] = rgbToHsv(pic.data[i] / 255, pic.data[i + 1] / 255, pic.data[i + 2] / 255);
    const [r, g, b] = hsv(h + shift, s * sat, v);
    // A turned colour keeps its brightest channel, so it never becomes pure black.
    pic.data.set([r, g, b].every((x) => !x) ? [1, 1, 1] : [r, g, b], i);
  }
  return pic;
}

/**
 * A new sheet for `kind` (a key of SHEETS) at its stock size: every row drawn as what it means.
 * With a `template` (the stock size; see templateProblem) each row keeps that row's colour and an
 * empty row stays empty.
 */
export function fresh(kind, seed, template = null) {
  checkSeed(seed);
  const sheet = SHEETS[kind];
  if (!sheet) throw new RangeError(`There is no graphic called ${kind}.`);
  if (template) {
    const problem = templateProblem(kind, template);
    if (problem) throw new RangeError(problem);
  }
  const next = rng(seed);
  const style = next.choice(STYLES[sheet.body] ?? [""]);
  const animSeed = next.int(1_000_000);
  const colours = template ? rowColours(asTemplate(template), sheet.cell, sheet.rows.length, next) : plainColours(sheet, next);
  const side = sheet.cell, S = side * SUPER;
  const out = { width: sheet.width, height: sheet.height, data: new Uint8ClampedArray(sheet.width * sheet.height * 4) };
  sheet.rows.forEach((spec, r) => {
    if (!colours[r]) return;
    const [hue, accent] = colours[r];
    let shape = body(sheet.body, style, S, hue);
    if (sheet.body === "bullet") shape = shade(shape, 1.2);
    for (let col = 0; col < sheet.frames; col++) {
      const t = col / sheet.frames;
      const frame = reduce(animate(role(shape, spec, hue, accent, col, sheet.frames, animSeed), spec.anim, t, col, animSeed), side);
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const k = (y * side + x) * 4, a = frame.d[k + 3];
          if (a < 40) continue; // faint edges dropped: the game has no partial transparency
          const o = ((r * side + y) * sheet.width + col * side + x) * 4;
          // Premultiplied against the black the game sees through, never pure black.
          out.data.set([Math.max(1, Math.round(frame.d[k])), Math.max(1, Math.round(frame.d[k + 1])), Math.max(1, Math.round(frame.d[k + 2])), 255], o);
        }
    }
  });
  return out;
}

/**
 * The drawing parts the other Ship Lab modules build on (looks.js, turn.js), so a sheet made from a
 * picture is drawn row by row exactly as fresh() draws one. Not for pages.
 */
export const parts = {
  rng, checkSeed, blank, copy, over, rotate, scaled, shade, tint, mirror, reduce, role, animate, tilt,
  rowColours, plainColours, asTemplate, hsv, rgbToHsv, ring, bolt, mod1, STYLES, SUPER, TAU,
};
