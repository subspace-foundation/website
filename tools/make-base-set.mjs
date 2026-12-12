// Writes the org's base set (static/create/lab/base/): eight ships and the stock-size sheets the Ship
// Lab can make, drawn by the lab's own generators from fixed seeds. CC0, recorded in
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
import { shipSet, sheet as shipSheet } from "../static/create/lab/procgen.js";
import { SHEETS, fresh } from "../static/create/lab/graphics.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const BASE_DIR = join(ROOT, "static", "create", "lab", "base");

/** The seed the eight ships are made from. */
export const SHIP_SEED = 2026;
/** The seed each sheet is made from. */
export const SHEET_SEEDS = {
  bullets: 101, bombs: 102, mines: 103, shrapnel: 104, prizes: 105,
  powerb: 106, flag: 107, shield: 108, super: 109, warppnt: 110,
};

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
  for (const s of shipSet(SHIP_SEED)) {
    const name = `ship${s.slot + 1}.png`;
    files[name] = encodePng(shipSheet(s.picture));
    index.ships.push({ ship: s.slot + 1, name: s.name, file: name, seed: s.seed, hull: s.hull, palette: s.palette });
  }
  for (const [kind, seed] of Object.entries(SHEET_SEEDS)) {
    if (!SHEETS[kind]) throw new Error(`no sheet ${kind}`);
    files[`${kind}.png`] = encodePng(fresh(kind, seed));
    index.sheets[kind] = { file: `${kind}.png`, seed };
  }
  files["index.json"] = JSON.stringify(index, null, 1) + "\n";
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(BASE_DIR, { recursive: true });
  const files = baseSetFiles();
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(BASE_DIR, name), bytes);
  console.log(`wrote ${Object.keys(files).length} files to ${BASE_DIR}`);
}
