// A ship skin's pixels, for the pack creator's Skins tab (spec page ship-visual, "Skins" and "Roll
// images"). A skin is drawn as one 36×36 picture of the ship pointing up, its art. From the art come:
//
//   - the sheet, 360×144: the art turned 9 degrees further clockwise in each of 40 frames, frame n
//     at column n mod 10, row n div 10 (frame 0 is the art itself);
//   - the roll image, 360×1440: the art banked at 10 roll angles, each block laid out as the sheet,
//     stacked top to bottom: left 45°, 36°, 27°, 18°, 9°, then right 9° to 45°. "Left" means the
//     ship's left wing goes down. A bank is drawn as the art squashed across its wings by the cosine
//     of the angle, the low wing shaded darker and the high one lighter.
//
// Every frame of both must pass the skin pixel rules (ships.js skinFrameProblem). The art is turned
// unscaled about its centre, so a pixel further than 18 from the centre is cut off in some frames.
//
// Also here: recolouring parts of the art, fitting a picture into it, the art's colours, and a PNG
// writer and reader for RGBA. All of it is pure (no DOM), for node tests; the PNG code uses
// CompressionStream, in browsers and node alike.

import { COLS, ROWS, FRAMES, STEP_DEGREES, SKIN_FRAME, frameAt, skinFrameProblem } from "./ships.js";
import { crc32 } from "./zip.js";

export const ART = SKIN_FRAME; // the art's side, and a frame's
export const ROLL_STEPS = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]; // the roll image's blocks, top to bottom
export const ROLL_DEGREES = 9;
const C = ART / 2; // the frame's centre, (18, 18)

/** An RGBA image { width, height, data }, clear. */
export function blank(width = ART, height = ART) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export const copyArt = (a) => ({ width: a.width, height: a.height, data: new Uint8ClampedArray(a.data) });

// Bilinear sample of `img` at (u, v) in pixel-centre coordinates, premultiplied by alpha so clear
// pixels lend no colour to an edge. Returns [r, g, b, a] premultiplied, components 0-255.
function sample(img, u, v) {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const out = [0, 0, 0, 0];
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const x = x0 + dx, y = y0 + dy;
    if (!w || x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
    const i = (y * img.width + x) * 4, a = img.data[i + 3] / 255;
    out[0] += img.data[i] * a * w;
    out[1] += img.data[i + 1] * a * w;
    out[2] += img.data[i + 2] * a * w;
    out[3] += img.data[i + 3] * w;
  }
  return out;
}

function put(img, x, y, [r, g, b, a]) {
  const i = (y * img.width + x) * 4;
  if (a <= 0) return;
  const k = 255 / a;
  img.data[i] = r * k;
  img.data[i + 1] = g * k;
  img.data[i + 2] = b * k;
  img.data[i + 3] = a;
}

/**
 * `art` turned `degrees` clockwise about its centre, unscaled, into a new ART×ART frame. Whole
 * quarter turns move pixels exactly; other angles are sampled bilinearly.
 */
export function turned(art, degrees) {
  const out = blank();
  const quarter = ((Math.round(degrees) % 360) + 360) % 360;
  if (degrees === Math.round(degrees) && quarter % 90 === 0) {
    for (let y = 0; y < ART; y++)
      for (let x = 0; x < ART; x++) {
        // The source pixel that lands at (x, y) after the clockwise turn.
        const [sx, sy] = quarter === 0 ? [x, y] : quarter === 90 ? [y, ART - 1 - x] : quarter === 180 ? [ART - 1 - x, ART - 1 - y] : [ART - 1 - y, x];
        const from = (sy * ART + sx) * 4, to = (y * ART + x) * 4;
        out.data.set(art.data.subarray(from, from + 4), to);
      }
    return out;
  }
  const t = (degrees * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  for (let y = 0; y < ART; y++)
    for (let x = 0; x < ART; x++) {
      // Back from the frame to the art: a clockwise turn on screen (y down), undone.
      const dx = x + 0.5 - C, dy = y + 0.5 - C;
      const u = C + dx * cos + dy * sin - 0.5, v = C - dx * sin + dy * cos - 0.5;
      put(out, x, y, sample(art, u, v));
    }
  return out;
}

/** Copies frame `f` (ART×ART) into `sheet` at column f mod 10, row f div 10 of a block at row `top`. */
function place(sheet, frame, f, top = 0) {
  const { x, y } = frameAt(f, ART, ART);
  for (let r = 0; r < ART; r++)
    sheet.data.set(frame.data.subarray(r * ART * 4, (r + 1) * ART * 4), ((top + y + r) * sheet.width + x) * 4);
}

/** The skin's sheet, 360×144: frame n is the art turned n × 9 degrees clockwise. */
export function sheetOf(art) {
  const sheet = blank(ART * COLS, ART * ROWS);
  for (let f = 0; f < FRAMES; f++) place(sheet, turned(art, f * STEP_DEGREES), f);
  return sheet;
}

/** Frame `f` (0-39) of a 360-wide sheet, or of roll block `block` (0-9) of a roll image. */
export function frameOf(sheet, f, block = 0) {
  const out = blank();
  const { x, y } = frameAt(f, ART, ART);
  const top = block * ART * ROWS;
  for (let r = 0; r < ART; r++) {
    const at = ((top + y + r) * sheet.width + x) * 4;
    out.data.set(sheet.data.subarray(at, at + ART * 4), r * ART * 4);
  }
  return out;
}

/** The roll image's block for roll step r (−5 … 5, not 0): r + 5 when negative, r + 4 when positive. */
export const rollBlock = (r) => (r < 0 ? r + 5 : r + 4);

/**
 * The art banked at roll step `r` (−5 left 45° … 5 right 45°; 0 is the art): squashed across its
 * wings by cos(9|r|°) about the centre, the low wing (the left one for a left roll) shaded darker
 * and the high one lighter, more the further from the centre and the steeper the bank.
 */
export function banked(art, r) {
  if (!r) return copyArt(art);
  const t = (Math.abs(r) * ROLL_DEGREES * Math.PI) / 180, squash = Math.cos(t), tilt = Math.sin(t);
  const out = blank();
  for (let y = 0; y < ART; y++)
    for (let x = 0; x < ART; x++) {
      const dx = x + 0.5 - C;
      const px = sample(art, C + dx / squash - 0.5, y);
      if (px[3] <= 0) continue;
      // How far towards the low wing, −1 at its tip, to 1 at the high wing's: the left wing is the
      // low one when r < 0.
      const side = Math.max(-1, Math.min(1, dx / C)) * (r < 0 ? 1 : -1);
      const shade = side < 0 ? 1 + 0.45 * tilt * side : 1 + 0.2 * tilt * side;
      put(out, x, y, [px[0] * shade, px[1] * shade, px[2] * shade, px[3]]);
    }
  return out;
}

/** The skin's roll image, 360×1440: for each roll step, top to bottom, the banked art's 40 frames. */
export function rollOf(art) {
  const roll = blank(ART * COLS, ART * ROWS * ROLL_STEPS.length);
  ROLL_STEPS.forEach((r, block) => {
    const bank = banked(art, r);
    for (let f = 0; f < FRAMES; f++) place(roll, turned(bank, f * STEP_DEGREES), f, block * ART * ROWS);
  });
  return roll;
}

/** Words for roll block `block`: "left 45°" … "right 45°". */
export function rollWords(block) {
  const r = ROLL_STEPS[block];
  return `${r < 0 ? "left" : "right"} ${Math.abs(r) * ROLL_DEGREES}°`;
}

/**
 * A roll image's problems with the skin rules: null when it is a 360×1440 image whose 400 frames
 * each pass the pixel rules; otherwise { message, bad } with the frames that fail ([{ block, f }])
 * and the first one's reason.
 */
export function rollProblem({ width, height, data }) {
  if (width !== ART * COLS || height !== ART * ROWS * ROLL_STEPS.length)
    return { message: `A skin's roll image is 360×1440: 10 blocks of 40 frames of 36×36. This one is ${width}×${height}.`, bad: [] };
  const bad = [];
  let first = null;
  for (let block = 0; block < ROLL_STEPS.length; block++)
    for (let f = 0; f < FRAMES; f++) {
      const { x, y } = frameAt(f, ART, ART);
      const p = skinFrameProblem(data, width, x, block * ART * ROWS + y, `Frame ${f} rolled ${rollWords(block)}`);
      if (p) { bad.push({ block, f }); first ??= p; }
    }
  return bad.length ? { message: first, bad } : null;
}

/** Opaque pixels (alpha 128 or more) of the art further than 18 from its centre: cut off as it turns. */
export function outsideCircle(art) {
  let n = 0;
  for (let y = 0; y < ART; y++)
    for (let x = 0; x < ART; x++)
      if (art.data[(y * ART + x) * 4 + 3] >= 128 && Math.hypot(x + 0.5 - C, y + 0.5 - C) > C) n++;
  return n;
}

// ---- colours --------------------------------------------------------------------------------------

export const hex = ([r, g, b]) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
export function fromHex(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const near = (a, b, tolerance) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tolerance;

/**
 * The art's colours, most used first: [{ colour: "#rrggbb", count }], opaque pixels only, colours
 * within `tolerance` of a more used one counted with it. At most `max`.
 */
export function artColours(art, { tolerance = 24, max = 12 } = {}) {
  const exact = new Map();
  for (let i = 0; i < art.data.length; i += 4) {
    if (art.data[i + 3] < 128) continue;
    const k = hex([art.data[i], art.data[i + 1], art.data[i + 2]]);
    exact.set(k, (exact.get(k) ?? 0) + 1);
  }
  const groups = [];
  for (const [k, count] of [...exact].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const c = fromHex(k);
    const g = groups.find((x) => near(x.rgb, c, tolerance));
    if (g) g.count += count;
    else groups.push({ rgb: c, colour: k, count });
  }
  return groups.sort((a, b) => b.count - a.count).slice(0, max).map(({ colour, count }) => ({ colour, count }));
}

/** How many opaque pixels of the art are within `tolerance` of `from` ("#rrggbb"). */
export function pickedCount(art, from, tolerance) {
  const f = fromHex(from);
  let n = 0;
  for (let i = 0; i < art.data.length; i += 4)
    if (art.data[i + 3] >= 128 && near([art.data[i], art.data[i + 1], art.data[i + 2]], f, tolerance)) n++;
  return n;
}

/**
 * The art with the part coloured `from` (every pixel within `tolerance` of it) made `to`, keeping
 * its shading: each pixel becomes `to` scaled by how light it was next to `from`. Alpha is kept.
 */
export function recoloured(art, from, to, tolerance) {
  const f = fromHex(from), t = fromHex(to);
  if (!f || !t) return copyArt(art);
  const out = copyArt(art);
  const base = Math.max(1, lum(f));
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue;
    const c = [out.data[i], out.data[i + 1], out.data[i + 2]];
    if (!near(c, f, tolerance)) continue;
    const k = lum(c) / base;
    out.data[i] = t[0] * k;
    out.data[i + 1] = t[1] * k;
    out.data[i + 2] = t[2] * k;
  }
  return out;
}

// ---- pictures -------------------------------------------------------------------------------------

/**
 * A picture of the ship pointing up (RGBA of any size) fitted into the art: a picture with no
 * transparency has its pure black made clear (as the game draws it); then its opaque part (alpha
 * 128 or more) is centred on its middle and scaled so every opaque pixel is within the circle the
 * art turns in. Returns { art, scale } or { problem }.
 */
export function fitPicture(pic) {
  const src = copyArt(pic);
  const d = src.data;
  let hasAlpha = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) { hasAlpha = true; break; }
  if (!hasAlpha) for (let i = 0; i < d.length; i += 4) if (!d[i] && !d[i + 1] && !d[i + 2]) d[i + 3] = 0;
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++)
      if (d[(y * src.width + x) * 4 + 3] >= 128) { n++; sx += x + 0.5; sy += y + 0.5; }
  if (!n) return { problem: "The picture has nothing solid in it: it's clear (or black, with no transparency) all over." };
  const cx = sx / n, cy = sy / n;
  let reach = 0;
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++)
      if (d[(y * src.width + x) * 4 + 3] >= 128) reach = Math.max(reach, Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + Math.SQRT1_2);
  const scale = (C - 0.5) / reach;
  const art = blank();
  // Each art pixel averages a grid of samples, so a large picture is shrunk smoothly.
  const k = Math.max(1, Math.min(8, Math.ceil(1 / scale)));
  for (let y = 0; y < ART; y++)
    for (let x = 0; x < ART; x++) {
      const acc = [0, 0, 0, 0];
      for (let j = 0; j < k; j++)
        for (let i = 0; i < k; i++) {
          const ax = x + (i + 0.5) / k - C, ay = y + (j + 0.5) / k - C;
          const s = sample(src, cx + ax / scale - 0.5, cy + ay / scale - 0.5);
          for (let c = 0; c < 4; c++) acc[c] += s[c] / (k * k);
        }
      put(art, x, y, acc);
    }
  return { art, scale };
}

/** The four-way flood of pixels equal to the one at (x, y), set to `rgba`. */
export function filled(art, x, y, rgba) {
  const out = copyArt(art);
  const at = (px, py) => (py * art.width + px) * 4;
  const seed = [...art.data.subarray(at(x, y), at(x, y) + 4)];
  const same = (i) => (seed[3] === 0 ? art.data[i + 3] === 0 : seed.every((v, c) => art.data[i + c] === v));
  if (seed.every((v, c) => v === rgba[c])) return out;
  const seen = new Uint8Array(art.width * art.height);
  const stack = [[x, y]];
  while (stack.length) {
    const [px, py] = stack.pop();
    if (px < 0 || py < 0 || px >= art.width || py >= art.height || seen[py * art.width + px]) continue;
    seen[py * art.width + px] = 1;
    if (!same(at(px, py))) continue;
    out.data.set(rgba, at(px, py));
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }
  return out;
}

// ---- PNG ----------------------------------------------------------------------------------------

async function streamed(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

function chunk(type, body) {
  const out = new Uint8Array(12 + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/** An RGBA image as PNG bytes: 8-bit RGBA, no filter, zlib by CompressionStream("deflate"). */
export async function encodePng({ width, height, data }) {
  const raw = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", ihdr),
    chunk("IDAT", await streamed(raw, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/**
 * PNG bytes as RGBA, for the 8-bit RGB and RGBA PNGs that aren't interlaced (what this page and
 * most tools write); null for any other kind, which the page decodes with the browser instead.
 */
export async function decodePng(bytes) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || sig.some((b, i) => bytes[i] !== b)) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8, width = 0, height = 0, type = -1, idat = [];
  while (at + 8 <= bytes.length) {
    const len = v.getUint32(at), name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + len);
    if (name === "IHDR") {
      width = v.getUint32(at + 8);
      height = v.getUint32(at + 12);
      const depth = body[8], interlace = body[12];
      type = body[9];
      if (depth !== 8 || interlace !== 0 || (type !== 2 && type !== 6)) return null;
    } else if (name === "IDAT") idat.push(body);
    else if (name === "IEND") break;
    at += 12 + len;
  }
  if (!width || !height || !idat.length) return null;
  const joined = new Uint8Array(idat.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of idat) { joined.set(p, o); o += p.length; }
  let raw;
  try { raw = await streamed(joined, new DecompressionStream("deflate")); } catch { return null; }
  const bpp = type === 6 ? 4 : 3, stride = width * bpp;
  if (raw.length < height * (stride + 1)) return null;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[y * stride + x - bpp] : 0, b = y ? rows[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y ? rows[(y - 1) * stride + x - bpp] : 0;
      let p;
      if (f === 0) p = 0;
      else if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) {
        const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else return null;
      rows[y * stride + x] = (line[x] + p) & 255;
    }
  }
  const img = blank(width, height);
  for (let i = 0, j = 0; i < width * height; i++, j += bpp) {
    img.data[i * 4] = rows[j];
    img.data[i * 4 + 1] = rows[j + 1];
    img.data[i * 4 + 2] = rows[j + 2];
    img.data[i * 4 + 3] = bpp === 4 ? rows[j + 3] : 255;
  }
  return img;
}

// ---- the art as design data -----------------------------------------------------------------------

/** The art as design data: 36 rows, each its 36 pixels' RGBA bytes in base64 (192 characters). */
export function artRows(art) {
  const rows = [];
  for (let y = 0; y < ART; y++) {
    let s = "";
    for (const b of art.data.subarray(y * ART * 4, (y + 1) * ART * 4)) s += String.fromCharCode(b);
    rows.push(btoa(s));
  }
  return rows;
}

/** The art from its rows (artRows), or null when they aren't 36 rows of 36 RGBA pixels. */
export function artFromRows(rows) {
  if (!Array.isArray(rows) || rows.length !== ART) return null;
  const art = blank();
  for (let y = 0; y < ART; y++) {
    let s;
    try { s = typeof rows[y] === "string" ? atob(rows[y]) : ""; } catch { return null; }
    if (s.length !== ART * 4) return null;
    for (let i = 0; i < s.length; i++) art.data[y * ART * 4 + i] = s.charCodeAt(i);
  }
  return art;
}
