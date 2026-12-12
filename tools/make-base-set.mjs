// Writes the org's base set (static/create/lab/base/): eight ships and the stock-size sheets the Ship
// Lab can make, drawn by the lab's own generators from fixed seeds (the map art from small drawings
// made below in code, as a user's picture would be). CC0, recorded in
// assets/PROVENANCE.json. The lab uses it as the default template when the classic graphics are
// absent from a build.
//   node tools/make-base-set.mjs
// The outputs are committed. tests/create/lab-base-set.test.mjs checks they match what this writes,
// byte for byte, so change a generator or a seed, run this, and commit both.
//
// The PNGs are written by the encoder below rather than node:zlib, so the bytes are the same on
// every Node version: deflate with the fixed Huffman codes and a plain greedy match search.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PALETTES, ship, shipSet, sheet as shipSheet } from "../static/create/lab/procgen.js";
import { SHEETS, fresh } from "../static/create/lab/graphics.js";
import { BURSTS, freshBurst } from "../static/create/lab/bursts.js";
import { MAPART } from "../static/create/lab/mapart.js";
import { freshDigits } from "../static/create/lab/digits.js";
import { fromPicture } from "../static/create/lab/looks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const BASE_DIR = join(ROOT, "static", "create", "lab", "base");

/** The seed the eight ships are made from. */
export const SHIP_SEED = 2026;
/** The seed each sheet is made from. */
export const SHEET_SEEDS = {
  bullets: 101, bombs: 102, mines: 103, shrapnel: 104, prizes: 105,
  powerb: 106, flag: 107, shield: 108, super: 109, warppnt: 110,
  explode0: 111, explode1: 112, explode2: 113, empburst: 114, warp: 115,
  repel: 116, rocket: 117, exhaust: 118, engyfont: 119,
  over1: 120, over2: 121, over3: 122, over4: 123, over5: 124, goal: 125, wall: 126,
};
/**
 * The sheets the base set leaves out: they only recolour a loaded sheet (fonts, icon sets and
 * colour tables the game cuts at fixed places), so there is nothing to draw them from.
 */
export const LEFT_OUT = ["gradient", "hlthbar", "icons", "icondoor", "tallfont", "colors"];

// ---------------------------------------------------------------- PNG

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Bits written least significant first, as deflate packs them. */
class Bits {
  constructor() { this.out = []; this.acc = 0; this.n = 0; }
  put(value, count) {
    for (let i = 0; i < count; i++) {
      this.acc |= ((value >>> i) & 1) << this.n;
      if (++this.n === 8) { this.out.push(this.acc); this.acc = 0; this.n = 0; }
    }
  }
  /** A Huffman code, most significant bit first. */
  code(value, count) { for (let i = count - 1; i >= 0; i--) this.put((value >>> i) & 1, 1); }
  bytes() { if (this.n) this.out.push(this.acc); return Uint8Array.from(this.out); }
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/** A literal or length symbol in the fixed code. */
function symbol(bits, s) {
  if (s < 144) bits.code(0x30 + s, 8);
  else if (s < 256) bits.code(0x190 + s - 144, 9);
  else if (s < 280) bits.code(s - 256, 7);
  else bits.code(0xc0 + s - 280, 8);
}
const lastBelow = (table, v) => { let i = table.length - 1; while (table[i] > v) i--; return i; };

/** zlib-wrapped deflate of `data`: one fixed-code block, greedy matches through a hash chain. */
export function deflate(data) {
  const bits = new Bits(), n = data.length, WINDOW = 32768, CHAIN = 64;
  const head = new Map(), prev = new Int32Array(n).fill(-1);
  const key = (i) => data[i] | (data[i + 1] << 8) | (data[i + 2] << 16);
  const insert = (i) => { if (i + 2 < n) { const k = key(i); prev[i] = head.get(k) ?? -1; head.set(k, i); } };
  bits.put(1, 1); // the last block
  bits.put(1, 2); // fixed codes
  let i = 0;
  while (i < n) {
    let best = 0, dist = 0;
    if (i + 2 < n) {
      for (let j = head.get(key(i)) ?? -1, tries = 0; j >= 0 && i - j <= WINDOW && tries < CHAIN; j = prev[j], tries++) {
        let len = 0;
        while (len < 258 && i + len < n && data[j + len] === data[i + len]) len++;
        if (len > best) { best = len; dist = i - j; if (len === 258) break; }
      }
    }
    if (best >= 3) {
      const l = lastBelow(LEN_BASE, best), d = lastBelow(DIST_BASE, dist);
      symbol(bits, 257 + l);
      bits.put(best - LEN_BASE[l], LEN_EXTRA[l]);
      bits.code(d, 5);
      bits.put(dist - DIST_BASE[d], DIST_EXTRA[d]);
      for (let k = 0; k < best; k++) insert(i + k);
      i += best;
    } else {
      symbol(bits, data[i]);
      insert(i);
      i++;
    }
  }
  symbol(bits, 256);
  let a = 1, b = 0;
  for (const v of data) { a = (a + v) % 65521; b = (b + a) % 65521; }
  const body = bits.bytes(), out = new Uint8Array(body.length + 6);
  out.set([0x78, 0x01]);
  out.set(body, 2);
  new DataView(out.buffer).setUint32(out.length - 4, ((b << 16) | a) >>> 0);
  return out;
}

/** A picture ({ width, height, data: RGBA bytes }) as an 8-bit RGBA PNG. */
export function encodePng({ width, height, data }) {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const chunk = (type, body) => {
    const out = new Uint8Array(body.length + 12), view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(body, 8);
    view.setUint32(body.length + 8, crc32(out.subarray(4, body.length + 8)));
    return out;
  };
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflate(raw)), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---------------------------------------------------------------- drawings for the map art

/** A blank N×N picture and a way to set a pixel. */
function canvas(n) {
  const data = new Uint8ClampedArray(n * n * 4);
  return { width: n, height: n, data, put: (x, y, c) => data.set([...c, 255], (y * n + x) * 4) };
}
const mix = (a, b, t) => a.map((v, i) => Math.max(8, Math.round(v + (b[i] - v) * t)));

/** A lumpy rock, lit from the top left: `tone` is its mid colour. */
function rock(tone, lumps) {
  const n = 64, c = canvas(n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - 32, dy = y + 0.5 - 32, a = Math.atan2(dy, dx);
      const r = 26 + lumps.reduce((s, [k, amp, ph]) => s + amp * Math.sin(k * a + ph), 0);
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const light = 0.5 - (dx + dy) / (2.8 * r), pit = Math.sin(x * 0.7) * Math.cos(y * 0.6) > 0.7 ? -0.25 : 0;
      c.put(x, y, d > r - 2 ? mix(tone, [20, 18, 16], 0.6) : light + pit > 0.5 ? mix(tone, [235, 225, 210], light + pit - 0.5) : mix(tone, [30, 26, 22], 0.5 - light - pit));
    }
  return c;
}

/** The station: a ring on spokes round a hub, in steel and lit windows. */
function station() {
  const n = 96, c = canvas(n), steel = [150, 158, 170], dark = [60, 66, 80], lit = [250, 220, 120];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - 48, dy = y + 0.5 - 48, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      if (d > 36 && d < 44) c.put(x, y, Math.round((a + Math.PI) * 12 / Math.PI) % 3 === 0 && d > 39 && d < 41 ? lit : d < 38 || d > 42 ? dark : steel);
      else if (d <= 36 && d > 13 && Math.abs(Math.sin(a * 2)) < 0.12) c.put(x, y, steel);
      else if (d <= 13) c.put(x, y, d > 11 ? dark : d < 5 ? lit : steel);
    }
  return c;
}

/** The wormhole: a spiral of violet arms round a bright eye. */
function wormhole() {
  const n = 80, c = canvas(n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - 40, dy = y + 0.5 - 40, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      if (d > 38) continue;
      const arm = Math.cos(3 * a - d * 0.22);
      if (d < 6) c.put(x, y, [240, 230, 255]);
      else if (arm > 0.2) c.put(x, y, mix([120, 60, 200], [230, 200, 255], Math.max(0, 1 - d / 38) * arm));
    }
  return c;
}

/** The goal: a framed square with a cross. */
function goal() {
  const n = 32, c = canvas(n);
  for (let y = 2; y < 30; y++)
    for (let x = 2; x < 30; x++) {
      const edge = x < 6 || x > 25 || y < 6 || y > 25, cross = Math.abs(x - y) < 2 || Math.abs(x + y - 31) < 2;
      if (edge) c.put(x, y, [200, 200, 210]);
      else if (cross) c.put(x, y, [120, 120, 135]);
    }
  return c;
}

/** Bricks: courses of offset bricks with mortar. */
function bricks() {
  const n = 32, c = canvas(n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const course = Math.floor(y / 8), bx = (x + (course % 2) * 8) % 16;
      c.put(x, y, y % 8 === 7 || bx === 15 ? [90, 90, 96] : mix([180, 180, 190], [240, 240, 245], (y % 8) / 14));
    }
  return c;
}

/** The drawing each map art sheet is made from. */
const DRAWINGS = {
  over1: () => rock([140, 110, 80], [[3, 2.5, 0.4], [5, 1.5, 2.1], [7, 1, 0.9]]),
  over2: () => rock([120, 118, 128], [[2, 3, 1.2], [4, 2, 0.3], [9, 0.8, 2.7]]),
  over3: () => rock([150, 96, 70], [[3, 3, 2.2], [6, 1.6, 0.6], [8, 0.9, 1.4]]),
  over4: station, over5: wormhole, goal, wall: bricks,
};

/** One sheet of the base set. */
function baseSheet(kind, seed) {
  if (SHEETS[kind]) return fresh(kind, seed);
  if (BURSTS[kind]) return freshBurst(kind, seed);
  if (kind === "engyfont") return freshDigits(seed);
  if (MAPART[kind]) return fromPicture(kind, seed, DRAWINGS[kind]());
  throw new Error(`no sheet ${kind}`);
}

// ---------------------------------------------------------------- the set

/**
 * Every file of the base set: { name: Uint8Array | string }. `index.json` lists what each file is
 * and the seed it came from.
 */
export function baseSetFiles() {
  const files = {}, index = {
    licence: "CC0-1.0",
    made_by: "tools/make-base-set.mjs, from the Ship Lab's own generators (procgen.js, graphics.js)",
    ships: [], sheets: {},
  };
  // each ship in a palette of its own, so the set shows the range
  const palettes = Object.keys(PALETTES);
  for (const s of shipSet(SHIP_SEED)) {
    const name = `ship${s.slot + 1}.png`, palette = palettes[s.slot % palettes.length];
    files[name] = encodePng(shipSheet(ship(s.seed, { palette, hull: s.hull })));
    index.ships.push({ ship: s.slot + 1, name: s.name, file: name, seed: s.seed, hull: s.hull, palette });
  }
  for (const [kind, seed] of Object.entries(SHEET_SEEDS)) {
    files[`${kind}.png`] = encodePng(baseSheet(kind, seed));
    index.sheets[kind] = { file: `${kind}.png`, seed, ...(MAPART[kind] ? { from: "a drawing made in tools/make-base-set.mjs" } : {}) };
  }
  index.left_out = LEFT_OUT;
  files["index.json"] = JSON.stringify(index, null, 1) + "\n";
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(BASE_DIR, { recursive: true });
  const files = baseSetFiles();
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(BASE_DIR, name), bytes);
  console.log(`wrote ${Object.keys(files).length} files to ${BASE_DIR}`);
}
