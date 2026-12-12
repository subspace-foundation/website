// Writes the stock game-mode art (static/gamemode-art/): timer digits, countdowns, banners, team
// icons and the Escort beacon that a game mode can show on screen or place on the map as LVZ images. Everything is drawn
// below in code: the letters and digits from strokes defined here, the icons from small paths. No
// font, picture or other tool is read, so the output is the same on every machine. CC0, recorded in
// assets/PROVENANCE.json.
//   node tools/make-gamemode-art.mjs
// The outputs are committed. tests/gamemode/gamemode-art.test.mjs checks they match what this
// writes, byte for byte, so change a drawing, run this, and commit both.
//
// The images are smooth (gradients, rims, soft glows) on pure black, which LVZ draws as see-through,
// so nothing inside an image is pure black. They are saved as 8-bit uncompressed BMP, which every
// LVZ reader takes.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ART_DIR = join(ROOT, "static", "gamemode-art");

/* ------------------------------------------------------------------ colours */

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const RIM = hex("#13264a"); // dark navy: reads as a rim on space, never keyed out like black
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** `top` over `under` with coverage `a` (0..1). */
const over = (under, top, a) => (a <= 0 ? under : a >= 1 ? top : mixc(under, top, a));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/* ------------------------------------------------------------------ strokes */

// A glyph is a width (in em; the cap height is 1, y grows down) and strokes, each a list of
// points; a stroke of one point is a dot. Arcs are ellipse arcs cut into short lines.
function arc(cx, cy, rx, ry, a0, a1, n = 28) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + (a1 - a0) * (i / n)) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}
const ellipse = (cx, cy, rx, ry) => arc(cx, cy, rx, ry, 0, 360, 40);
const turn = (strokes, w) => strokes.map((s) => s.map(([x, y]) => [w - x, 1 - y]));

const DW = 0.56; // the digits' width: every digit the same, so a timer stays steady
function six(w) {
  return [ellipse(w / 2, 0.7, w / 2, 0.3), arc(w, 0.7, w, 0.7, 180, 256)];
}
const GLYPHS = {
  0: [DW, [ellipse(DW / 2, 0.5, DW / 2, 0.5)]],
  1: [DW, [[[DW * 0.2, 0.2], [DW * 0.55, 0], [DW * 0.55, 1]]]],
  2: [DW, [[...arc(DW / 2, 0.27, DW / 2, 0.27, 195, 375), [0, 1], [DW, 1]]]],
  3: [DW, [arc(DW / 2, 0.24, DW * 0.44, 0.24, 200, 450), arc(DW / 2, 0.74, DW / 2, 0.26, 270, 520)]],
  4: [DW, [[[DW * 0.78, 1], [DW * 0.78, 0], [0, 0.68], [DW, 0.68]]]],
  5: [DW, [[[DW * 0.94, 0], [DW * 0.1, 0], [DW * 0.04, 0.46], ...arc(DW / 2, 0.69, DW / 2, 0.31, 222, 520)]]],
  6: [DW, six(DW)],
  7: [DW, [[[0, 0], [DW, 0], [DW * 0.32, 1]]]],
  8: [DW, [ellipse(DW / 2, 0.24, DW * 0.42, 0.24), ellipse(DW / 2, 0.73, DW / 2, 0.27)]],
  9: [DW, turn(six(DW), DW)],
  ":": [0.08, [[[0.04, 0.3]], [[0.04, 0.82]]]],
  "!": [0.04, [[[0.02, 0], [0.02, 0.66]], [[0.02, 1]]]],
  " ": [0.26, []],
  A: [0.6, [[[0, 1], [0.3, 0], [0.6, 1]], [[0.11, 0.66], [0.49, 0.66]]]],
  C: [0.54, [arc(0.27, 0.5, 0.27, 0.5, -38, -322)]],
  D: [0.56, [[[0.2, 0], [0, 0], [0, 1], [0.2, 1]], arc(0.2, 0.5, 0.36, 0.5, -90, 90)]],
  E: [0.46, [[[0.46, 0], [0, 0], [0, 1], [0.46, 1]], [[0, 0.5], [0.38, 0.5]]]],
  F: [0.46, [[[0.46, 0], [0, 0], [0, 1]], [[0, 0.5], [0.38, 0.5]]]],
  G: [0.56, [[...arc(0.28, 0.5, 0.28, 0.5, -38, -340), [0.54, 0.56], [0.32, 0.56]]]],
  I: [0, [[[0, 0], [0, 1]]]],
  K: [0.52, [[[0, 0], [0, 1]], [[0.52, 0], [0, 0.62]], [[0.17, 0.42], [0.52, 1]]]],
  L: [0.44, [[[0, 0], [0, 1], [0.44, 1]]]],
  M: [0.66, [[[0, 1], [0, 0], [0.33, 0.62], [0.66, 0], [0.66, 1]]]],
  N: [0.54, [[[0, 1], [0, 0], [0.54, 1], [0.54, 0]]]],
  O: [0.58, [ellipse(0.29, 0.5, 0.29, 0.5)]],
  R: [0.52, [[[0, 1], [0, 0], [0.26, 0], ...arc(0.26, 0.26, 0.24, 0.26, -90, 90), [0, 0.52]], [[0.24, 0.52], [0.52, 1]]]],
  T: [0.52, [[[0, 0], [0.52, 0]], [[0.26, 0], [0.26, 1]]]],
  V: [0.58, [[[0, 0], [0.29, 1], [0.58, 0]]]],
  Y: [0.56, [[[0, 0], [0.28, 0.52], [0.56, 0]], [[0.28, 0.52], [0.28, 1]]]],
};
export const GLYPH_CHARS = Object.keys(GLYPHS).join("");

/** `str` laid out as segments in em, with its width; `hw` is the strokes' half width. */
function layout(str, hw, gap = 0.13) {
  const segs = [];
  let x = hw;
  for (const ch of str) {
    const g = GLYPHS[ch];
    if (!g) throw new Error(`no glyph for ${JSON.stringify(ch)}`);
    const [w, strokes] = g;
    for (const s of strokes) {
      if (s.length === 1) segs.push([x + s[0][0], s[0][1], x + s[0][0], s[0][1]]);
      for (let i = 1; i < s.length; i++) segs.push([x + s[i - 1][0], s[i - 1][1], x + s[i][0], s[i][1]]);
    }
    x += w + 2 * hw + gap;
  }
  return { segs, width: x - gap - hw };
}

function segDist(px, py, [x0, y0, x1, y1]) {
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp01(((px - x0) * dx + (py - y0) * dy) / l2) : 0;
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

/* ------------------------------------------------------------------ pictures */

// A picture: { w, h, px: Float64Array of RGB 0..255 } on black.
const picture = (w, h) => ({ w, h, px: new Float64Array(w * h * 3) });

/** The scale (pixels an em) at which every one of `strs` fits a w x h box. */
function fit(strs, w, h, { rim = 2, weight = 0.1, pad = 2, glow = null }) {
  const room = pad + rim + (glow ? 3 : 0);
  return Math.min(...strs.map((str) => Math.min((w - 2 * room) / (layout(str, weight).width + 2 * weight), (h - 2 * room) / (1 + 2 * weight))));
}

/**
 * Text drawn into the w x h box at x0 of `pic`, centred and as large as fits (or at `scale`, to
 * match other frames): a vertical gradient from `top` to `bottom`, a dark rim and an optional soft
 * glow.
 */
function text(pic, x0, w, str, opts) {
  const { top, bottom, glow = null, rim = 2, weight = 0.1 } = opts;
  const { segs, width } = layout(str, weight);
  const h = pic.h, emH = 1 + 2 * weight, emW = width + 2 * weight;
  const s = opts.scale || fit([str], w, h, opts);
  const ox = x0 + (w - emW * s) / 2 + weight * s, oy = (h - emH * s) / 2 + weight * s;
  const hw = weight * s, T = hex(top), B = hex(bottom), G = glow && hex(glow);
  for (let y = 0; y < h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const ex = (x + 0.5 - ox) / s, ey = (y + 0.5 - oy) / s;
      let d = Infinity;
      for (const g of segs) d = Math.min(d, segDist(ex, ey, g));
      d *= s; // in pixels from the strokes' centre lines
      const i = (y * pic.w + x) * 3;
      let c = [pic.px[i], pic.px[i + 1], pic.px[i + 2]];
      if (G) { const out = Math.max(0, d - hw - rim); c = over(c, G, 0.6 * Math.exp(-(out * out) / 8)); }
      c = over(c, RIM, clamp01(hw + rim - d + 0.5));
      c = over(c, mixc(T, B, clamp01(ey + weight) / emH), clamp01(hw - d + 0.5));
      pic.px.set(c, i);
    }
  }
}

/** Is (x, y) inside the polygon? */
function inside(poly, x, y) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}
/** A polygon filled with `colour`, 4 x 4 samples a pixel, and optionally outlined `line` px wide. */
function fill(pic, poly, colour, line = 0) {
  const C = hex(colour), edges = poly.map((p, i) => [...p, ...poly[(i + 1) % poly.length]]);
  for (let y = 0; y < pic.h; y++) {
    for (let x = 0; x < pic.w; x++) {
      let n = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) n += inside(poly, x + (sx + 0.5) / 4, y + (sy + 0.5) / 4);
      const i = (y * pic.w + x) * 3;
      let c = over([pic.px[i], pic.px[i + 1], pic.px[i + 2]], C, n / 16);
      if (line) {
        let d = Infinity;
        for (const e of edges) d = Math.min(d, segDist(x + 0.5, y + 0.5, e));
        c = over(c, RIM, clamp01(line / 2 - d + 0.5));
      }
      pic.px.set(c, i);
    }
  }
}
/** A cubic Bézier from p0 to p3, as points (p0 left out). */
function bez(p0, p1, p2, p3, n = 12) {
  const pts = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]));
  }
  return pts;
}
const roundRect = (x0, y0, x1, y1, r) => [
  ...arc(x1 - r, y0 + r, r, r, -90, 0, 6), ...arc(x1 - r, y1 - r, r, r, 0, 90, 6),
  ...arc(x0 + r, y1 - r, r, r, 90, 180, 6), ...arc(x0 + r, y0 + r, r, r, 180, 270, 6),
];

function flagIcon(light, dark) {
  const pic = picture(24, 24);
  fill(pic, roundRect(4, 2, 6.5, 22, 1), "#c9d3e3", 1.5);
  fill(pic, [[6.5, 3], ...bez([6.5, 3], [11, 1], [14, 5], [20, 3]), [20, 13], ...bez([20, 13], [14, 15], [11, 11], [6.5, 13])], light, 1.5);
  fill(pic, [[7.5, 10], ...bez([7.5, 10], [11, 8.5], [14, 12.5], [19, 11]), [19, 12.4], ...bez([19, 12.4], [14, 14], [11, 10], [7.5, 11.8])], dark);
  return pic;
}
function shieldIcon(light, dark) {
  const pic = picture(24, 24);
  fill(pic, [[12, 2], [20.5, 5], [20.5, 11], ...bez([20.5, 11], [20.5, 16.5], [16.5, 20], [12, 22]), ...bez([12, 22], [7.5, 20], [3.5, 16.5], [3.5, 11]), [3.5, 5]], light, 1.5);
  fill(pic, [[12, 4], [12, 20], ...bez([12, 20], [15.5, 18.2], [18.6, 15.4], [18.6, 11]), [18.6, 6.3]], dark);
  return pic;
}

/**
 * One frame of the Escort beacon, `f` of `n`, in the square at x0: a glowing core in a hexagonal
 * housing, with three fins and a ring of lights turning around it once over the n frames, and the
 * glow pulsing twice.
 */
function beaconFrame(pic, x0, side, f, n) {
  const c = side / 2, turnBy = (2 * Math.PI * f) / n, pulse = 0.5 + 0.5 * Math.cos(2 * turnBy);
  const CORE = hex("#fff4c2"), HOT = hex("#ffb52e"), GLOW = hex("#ff8a1f");
  const at = (r, a) => [x0 + c + r * Math.cos(a), c + r * Math.sin(a)];
  // the glow behind it all
  for (let y = 0; y < side; y++) {
    for (let x = x0; x < x0 + side; x++) {
      const d = Math.hypot(x + 0.5 - x0 - c, y + 0.5 - c) / c;
      const i = (y * pic.w + x) * 3;
      pic.px.set(over([pic.px[i], pic.px[i + 1], pic.px[i + 2]], GLOW, (0.35 + 0.25 * pulse) * Math.exp(-((d / 0.55) ** 2))), i);
    }
  }
  const sub = { w: pic.w, h: pic.h, px: pic.px };
  // three fins, turning
  for (let k = 0; k < 3; k++) {
    const a = turnBy + (k * 2 * Math.PI) / 3;
    fill(sub, [at(0.3 * c, a - 0.32), at(0.78 * c, a - 0.08), at(0.78 * c, a + 0.08), at(0.3 * c, a + 0.32)], "#5d7396", 1.5);
  }
  // the housing: a hexagon, the other way round, slower
  const hexa = [...Array(6)].map((_, k) => at(0.42 * c, -turnBy / 2 + (k * Math.PI) / 3));
  fill(sub, hexa, "#8fa3c2", 1.5);
  fill(sub, [...Array(6)].map((_, k) => at(0.32 * c, -turnBy / 2 + (k * Math.PI) / 3)), "#41536f");
  // the core: hot at the centre, brighter at the pulse
  for (let y = 0; y < side; y++) {
    for (let x = x0; x < x0 + side; x++) {
      const d = Math.hypot(x + 0.5 - x0 - c, y + 0.5 - c), r = 0.24 * c;
      if (d > r + 1) continue;
      const i = (y * pic.w + x) * 3;
      const col = mixc(CORE, HOT, clamp01(d / r) ** (1.2 - 0.5 * pulse));
      pic.px.set(over([pic.px[i], pic.px[i + 1], pic.px[i + 2]], col, clamp01(r - d + 0.5)), i);
    }
  }
  // a ring of six lights, one lit brighter as it goes round
  for (let k = 0; k < 6; k++) {
    const a = turnBy + (k * Math.PI) / 3 + Math.PI / 6, [lx, ly] = at(0.88 * c, a);
    const lit = k === 0 ? 1 : 0.45;
    for (let y = Math.floor(ly - 4); y <= ly + 4; y++) {
      for (let x = Math.floor(lx - 4); x <= lx + 4; x++) {
        if (x < x0 || x >= x0 + side || y < 0 || y >= side) continue;
        const d = Math.hypot(x + 0.5 - lx, y + 0.5 - ly), i = (y * pic.w + x) * 3;
        let col = [pic.px[i], pic.px[i + 1], pic.px[i + 2]];
        col = over(col, RIM, clamp01(0.065 * c + 1 - d + 0.5));
        col = over(col, mixc(HOT, CORE, lit), lit * clamp01(0.065 * c - d + 0.5));
        pic.px.set(col, i);
      }
    }
  }
}

/* ------------------------------------------------------------------ 8-bit BMP */

/** RGB bytes: near-black (every channel below 6) becomes pure black, the see-through colour. */
function bytes(pic) {
  const out = new Uint8Array(pic.w * pic.h * 3);
  for (let i = 0; i < out.length; i += 3) {
    const c = [0, 1, 2].map((k) => Math.round(pic.px[i + k]));
    if (Math.max(...c) >= 6) out.set(c, i);
  }
  return out;
}

/** Up to 255 colours for `rgb`'s non-black pixels by median cut; black is entry 0. */
function palette(rgb) {
  const seen = new Map();
  for (let i = 0; i < rgb.length; i += 3) {
    const k = (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
    if (k) seen.set(k, (seen.get(k) || 0) + 1);
  }
  const colours = [...seen].map(([k, n]) => [k >> 16, (k >> 8) & 255, k & 255, n]).sort((a, b) => (a[0] << 16 | a[1] << 8 | a[2]) - (b[0] << 16 | b[1] << 8 | b[2]));
  let boxes = colours.length ? [colours] : [];
  const spread = (b) => [0, 1, 2].map((k) => Math.max(...b.map((c) => c[k])) - Math.min(...b.map((c) => c[k])));
  while (boxes.length < 255) {
    let best = -1, bestSpan = 0;
    boxes.forEach((b, i) => { const s = Math.max(...spread(b)); if (b.length > 1 && s > bestSpan) { best = i; bestSpan = s; } });
    if (best < 0) break;
    const b = boxes[best], sp = spread(b), k = sp.indexOf(Math.max(...sp));
    const sorted = [...b].sort((p, q) => p[k] - q[k]);
    const half = Math.floor(sorted.length / 2);
    boxes.splice(best, 1, sorted.slice(0, half), sorted.slice(half));
  }
  const pal = boxes.map((b) => {
    const n = b.reduce((t, c) => t + c[3], 0);
    const avg = [0, 1, 2].map((k) => Math.round(b.reduce((t, c) => t + c[k] * c[3], 0) / n));
    return Math.max(...avg) < 6 ? avg.map((v) => Math.max(v, 6)) : avg; // never black: that is see-through
  });
  return [[0, 0, 0], ...pal];
}

/** An uncompressed 8-bit BMP (BITMAPINFOHEADER, 256-entry palette, rows bottom up). */
export function encodeBmp(pic) {
  const rgb = bytes(pic), pal = palette(rgb);
  const cache = new Map();
  const index = (r, g, b) => {
    if (!(r | g | b)) return 0;
    const k = (r << 16) | (g << 8) | b;
    if (cache.has(k)) return cache.get(k);
    let best = 1, bd = Infinity;
    for (let i = 1; i < pal.length; i++) {
      const d = (pal[i][0] - r) ** 2 + (pal[i][1] - g) ** 2 + (pal[i][2] - b) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    cache.set(k, best);
    return best;
  };
  const row = (pic.w + 3) & ~3, size = 54 + 1024 + row * pic.h;
  const out = Buffer.alloc(size);
  out.write("BM", 0, "latin1");
  out.writeUInt32LE(size, 2);
  out.writeUInt32LE(54 + 1024, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(pic.w, 18);
  out.writeInt32LE(pic.h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(8, 28);
  out.writeUInt32LE(row * pic.h, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  out.writeUInt32LE(256, 46);
  pal.forEach(([r, g, b], i) => { out[54 + i * 4] = b; out[55 + i * 4] = g; out[56 + i * 4] = r; });
  for (let y = 0; y < pic.h; y++) {
    const at = 54 + 1024 + (pic.h - 1 - y) * row;
    for (let x = 0; x < pic.w; x++) {
      const i = (y * pic.w + x) * 3;
      out[at + x] = index(rgb[i], rgb[i + 1], rgb[i + 2]);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ the set */

const DIGIT = { top: "#ffffff", bottom: "#7cc4ff" };
export const TEAMS = [["red", "#ff5a5a", "#a31d1d"], ["blue", "#5aa8ff", "#1d4fa3"], ["yellow", "#ffd84a", "#a37e0f"], ["green", "#58dc86", "#1d8a45"]];
export const BANNERS = [
  ["go", "GO!", "#d8ffe6", "#2fe07a", "#1f9d55"],
  ["victory", "VICTORY", "#fff6c8", "#ffb000", "#c77d00"],
  ["defeat", "DEFEAT", "#ffe0e0", "#ff3d3d", "#a81e1e"],
  ["overtime", "OVERTIME", "#ffe9cc", "#ff8a1f", "#b35400"],
  ["flag-taken", "FLAG TAKEN", "#e2fbff", "#33d6ff", "#167a99"],
  ["goal", "GOAL!", "#ffffff", "#9fd2ff", "#2f7fd8"],
];

/** Every image: [{ item (its index entry), pic }]. */
export function drawAll() {
  const out = [];
  const add = (item, pic) => out.push({ item: { file: item.file, w: pic.w, h: pic.h, ...item }, pic });
  // ---- timer digits, small and large
  for (const [font, w, h, rim, label] of [["s", 16, 24, 1, "small"], ["l", 32, 48, 2, "large"]]) {
    for (const ch of "0123456789:") {
      const id = ch === ":" ? "colon" : ch, pic = picture(w, h);
      text(pic, 0, w, ch, { ...DIGIT, rim, weight: 0.1, pad: 1 });
      add({ file: `digit-${font}-${id}.bmp`, kind: "digit", label: `${ch === ":" ? "Colon" : ch} (${label})`, glyph: ch, font, use: "screen" }, pic);
    }
  }
  // ---- countdowns: one frame a second, so one object shown for the whole time plays it
  const countdown = (name, label, frames, fw, fh, bottom) => {
    const pic = picture(fw * frames.length, fh);
    const look = { top: "#ffffff", glow: "#2f7fd8", rim: 2.5, weight: 0.11 };
    const scale = fit(frames, fw, fh, look); // every frame the same size
    frames.forEach((f, i) => text(pic, i * fw, fw, f, { ...look, bottom: bottom(f), scale }));
    add({ file: `${name}.bmp`, frames: frames.length, frameW: fw, frameMs: 1000, kind: "countdown", label, use: "screen" }, pic);
  };
  countdown("countdown-10", "Countdown 10 to 0", ["10", "9", "8", "7", "6", "5", "4", "3", "2", "1", "0"], 64, 64, () => "#7cc4ff");
  countdown("countdown-5", "Countdown 5 to 0", ["5", "4", "3", "2", "1", "0"], 64, 64, () => "#7cc4ff");
  countdown("countdown-go", "3, 2, 1, GO!", ["3", "2", "1", "GO!"], 128, 72, (f) => (f === "GO!" ? "#5cff9d" : "#7cc4ff"));
  // ---- banners
  for (const [id, words, top, bottom, glow] of BANNERS) {
    const pic = picture(256, 56);
    text(pic, 0, 256, words, { top, bottom, glow, rim: 2.5, weight: 0.1 });
    add({ file: `banner-${id}.bmp`, kind: "banner", label: words, use: "screen" }, pic);
  }
  // ---- team icons: a flag and a shield in each team's colour
  for (const [team, [name, light, dark]] of TEAMS.entries()) {
    const Name = `${name[0].toUpperCase()}${name.slice(1)}`;
    add({ file: `flag-${name}.bmp`, kind: "icon", label: `${Name} flag`, team, use: "both" }, flagIcon(light, dark));
    add({ file: `shield-${name}.bmp`, kind: "icon", label: `${Name} shield`, team, use: "both" }, shieldIcon(light, dark));
  }
  // ---- map objects: the Escort beacon, turning (frames side by side, 0.1 s each)
  {
    const side = 64, frames = 20, pic = picture(side * frames, side);
    for (let f = 0; f < frames; f++) beaconFrame(pic, f * side, side, f, frames);
    add({ file: "escort-beacon.bmp", kind: "object", label: "Escort beacon", use: "map", frames, frameW: side, frameMs: 100 }, pic);
  }
  return out;
}

/** The index module the site imports (static/gamemode-art/index.js). */
export function indexModule(items) {
  return `// The stock game-mode art: written by tools/make-gamemode-art.mjs (do not edit by hand). CC0.
// Files are served at /static/gamemode-art/<file>: 8-bit BMP on pure black (LVZ draws black as
// see-through). Each: file, w, h (the whole image), kind (digit, countdown, banner, icon, object: a
// map object), label,
// use (screen, map or both); animations add frames (side by side), frameW and frameMs; digits add
// glyph and font (s or l); icons add team (0 red, 1 blue, 2 yellow, 3 green).
export const BASE = "/static/gamemode-art/";
export const ITEMS = Object.freeze(${JSON.stringify(items, null, 2)}.map(Object.freeze));
/** The image's address. */
export const url = (item) => BASE + item.file;
/** The image as an LVZ image definition: frames side by side, the whole strip's time in 1/100 s
    (0 for a still). */
export const lvzImage = (item) => ({ file: item.file, cols: item.frames || 1, rows: 1, time: item.frames ? Math.round((item.frames * item.frameMs) / 10) : 0 });
`;
}

/** Every file the folder holds but the README: { name: bytes or text }. */
export function artFiles() {
  const all = drawAll(), files = {};
  for (const { item, pic } of all) files[item.file] = encodeBmp(pic);
  files["index.js"] = indexModule(all.map((a) => a.item));
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = artFiles();
  mkdirSync(ART_DIR, { recursive: true });
  for (const f of readdirSync(ART_DIR)) if (f !== "README.md") rmSync(join(ART_DIR, f));
  for (const [name, data] of Object.entries(files)) writeFileSync(join(ART_DIR, name), data);
  console.log(`${Object.keys(files).length - 1} images in ${ART_DIR}`);
}
