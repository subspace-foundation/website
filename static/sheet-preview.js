/* Armory and Foundry files (website#145): what a file is, from its bytes, and its preview.

   What a file is follows the site service's own rules (site-service crates/site-service/src/
   sheets.rs, docs/api.md "Armory files"): a map (.lvl), a tileset (a 304×160, 8-bit BMP), a banner
   (a 12×8, 8-bit BMP) or a graphic (a BMP or PNG exactly the size of a stock sheet). The browser
   says so before anything is sent; the service checks again, and a zone or client that uses a file
   checks it once more.

   Previews are drawn here, in the browser, from the bytes: a map with its own tileset or the
   standard one, a tileset whole, a graphic whole (the Foundry plays a graphic's frames with
   sprites.js), a banner scaled up. A file that can't be drawn says so in plain words; nothing here throws. */

import { decodeLvl, MAP_TILES } from "./lvl-view.js";

/** The stock sheets a graphic can stand in for: { name, width, height, fw, fh } (as sheets.rs). */
export const SHEETS = Object.freeze([
  ["ships", 360, 1152, 36, 36],
  ["ship1", 360, 144, 36, 36], ["ship2", 360, 144, 36, 36], ["ship3", 360, 144, 36, 36], ["ship4", 360, 144, 36, 36],
  ["ship5", 360, 144, 36, 36], ["ship6", 360, 144, 36, 36], ["ship7", 360, 144, 36, 36], ["ship8", 360, 144, 36, 36],
  ["bullets", 20, 50, 5, 5], ["bombs", 160, 208, 16, 16], ["mines", 160, 128, 16, 16], ["shrapnel", 80, 48, 8, 8],
  ["prizes", 160, 16, 16, 16], ["explode0", 112, 16, 16, 16], ["explode1", 288, 288, 48, 48],
  ["explode2", 320, 880, 80, 80], ["empburst", 400, 160, 80, 80], ["warp", 288, 144, 48, 48],
  ["exhaust", 304, 32, 16, 16], ["trail", 160, 80, 16, 16], ["rocket", 312, 48, 24, 24],
  ["repel", 480, 192, 96, 96], ["shield", 160, 16, 16, 16], ["super", 160, 16, 16, 16], ["powerb", 160, 48, 16, 16],
  ["goal", 144, 32, 16, 16], ["flag", 160, 32, 16, 16], ["warppnt", 160, 16, 16, 16], ["wall", 160, 32, 16, 16],
  ["over1", 240, 32, 16, 16], ["over2", 320, 96, 32, 32], ["over3", 240, 32, 16, 16], ["over4", 480, 192, 96, 96],
  ["over5", 320, 480, 80, 80], ["gradient", 14, 8, 14, 8],
  // the screen and HUD sheets (site-service#66)
  ["engyfont", 160, 24, 16, 24], ["hlthbar", 232, 28, 116, 28], ["icons", 234, 144, 26, 24],
  ["icondoor", 132, 26, 11, 13], ["tallfont", 384, 192, 8, 12], ["colors", 128, 40, 128, 40],
].map(([name, width, height, fw, fh]) => Object.freeze({ name, width, height, fw, fh })));

export const TILESET = Object.freeze([304, 160]);
export const BANNER = Object.freeze([12, 8]);
/** Continuum's classic tiles, copied in at build time: a map with no tileset of its own uses them. */
export const STANDARD_TILESET = "/create/map/tiles.bm2";
/** Previews, a few at a time, so a long list doesn't read every file at once: the Foundry's and the
    Armory's cards, and a pilot profile's Foundry tiles (website#640). */
export function previewQueue(n = 3) {
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < n && waiting.length) {
      const job = waiting.shift();
      running++;
      Promise.resolve().then(job).catch(() => {}).finally(() => { running--; next(); });
    }
  };
  return (job) => { waiting.push(job); next(); };
}
/** The standard tileset's pixels, read once per page; null when it can't be. */
export function standardTileset(fetchImpl) {
  let p = null;
  return () => (p ||= fetchImpl(STANDARD_TILESET, { credentials: "same-origin" })
    .then(async (r) => (r.ok ? readBmpRgba(new Uint8Array(await r.arrayBuffer())) : null))
    .catch(() => null));
}
/** The kinds of file, in the order the pages show them: { id, one, many, max (bytes) }. */
export const FILE_KINDS = Object.freeze([
  { id: "map", one: "map", many: "Maps", max: 2 * 1024 * 1024 },
  { id: "tileset", one: "tileset", many: "Tilesets", max: 64 * 1024 },
  { id: "graphic", one: "graphic", many: "Graphics", max: 2 * 1024 * 1024 },
  { id: "banner", one: "banner", many: "Banners", max: 2 * 1024 },
].map((k) => Object.freeze(k)));
export const kindOf = (id) => FILE_KINDS.find((k) => k.id === id) || null;
/** Whether the Foundry has a card for shared item `x`: a game mode, or a kind of file it shows
    (kindOf). The service also keeps map objects and level files, which it has none for (website#641). */
export const hasCard = (x) => !!x && (!x.kind || x.kind === "mode" || !!kindOf(x.kind));
/** The most any file may be: the upload route's body limit. */
export const FILE_MAX = 2 * 1024 * 1024;
const SIDE_MAX = 4096;

const u16 = (b, p) => (p + 2 <= b.length ? b[p] | (b[p + 1] << 8) : null);
const u32 = (b, p) => (p + 4 <= b.length ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0 : null);
const be32 = (b, p) => (p + 4 <= b.length ? ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0 : null);
const isPng = (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;

/** The stock sheets a `w`×`h` image fits. */
export const sheetsOf = (w, h) => SHEETS.filter((s) => s.width === w && s.height === h);
export const sheetNamed = (name) => SHEETS.find((s) => s.name === name) || null;

/** A .lvl as the service takes one: whole tiles on the 1024×1024 map, after an optional tileset. */
function isMap(b) {
  const got = decodeLvl(b);
  return !!got && got.skipped === 0;
}

/** A BMP's or PNG's header: { width, height, bits, png } or { problem }. */
function header(b) {
  if (isPng(b)) {
    const bad = { problem: "This PNG's header is broken." };
    if (be32(b, 8) !== 13 || String.fromCharCode(...b.subarray(12, 16)) !== "IHDR") return bad;
    const w = be32(b, 16), h = be32(b, 20);
    if (w === null || h === null || w < 1 || h < 1 || w > SIDE_MAX || h > SIDE_MAX) return bad;
    return { width: w, height: h, bits: 0, png: true };
  }
  const bad = { problem: "This BMP's header is broken." };
  const offset = u32(b, 10), dib = u32(b, 14), wRaw = u32(b, 18), hRaw = u32(b, 22), planes = u16(b, 26), bits = u16(b, 28), comp = u32(b, 30);
  if ([offset, dib, wRaw, hRaw, planes, bits, comp].some((v) => v === null)) return bad;
  const w = wRaw | 0, h = Math.abs(hRaw | 0);
  if (dib < 40 || planes !== 1 || ![1, 4, 8, 16, 24, 32].includes(bits) || comp > 3 || offset >= b.length || w <= 0 || w > SIDE_MAX || h === 0 || h > SIDE_MAX) return bad;
  return { width: w, height: h, bits, png: false };
}

/** What `bytes` are, as the service would find them: { kind, ext, width, height, sheets } where
    `sheets` (a graphic's) names every stock sheet its size fits, or { problem } in a sentence. */
export function detect(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!b.length) return { problem: "This file is empty." };
  if (b.length > FILE_MAX) return { problem: `This file is larger than 2 MB, the most an Armory file may be.` };
  let img;
  if (isPng(b)) img = header(b);
  else if (b[0] === 0x42 && b[1] === 0x4d) {
    const len = u32(b, 2) || 0;
    // A BMP whose own length is shorter than the file is a map's tileset, with tiles after.
    if (len >= 14 && len < b.length) return isMap(b) ? { kind: "map", ext: "lvl" } : { problem: "This map's tiles are broken: it isn't whole tiles on the map." };
    if (len > b.length) return { problem: "This BMP is cut short." };
    img = header(b);
  } else {
    return isMap(b) ? { kind: "map", ext: "lvl" } : { problem: "This is not a map, a tileset, a graphic or a banner." };
  }
  if (img.problem) return img;
  const { width: w, height: h } = img;
  const ext = img.png ? "png" : "bmp";
  const at = { width: w, height: h, ext };
  if (!img.png && w === TILESET[0] && h === TILESET[1]) {
    return img.bits === 8 ? { kind: "tileset", ...at } : { problem: `A tileset is an 8-bit BMP; this one has ${img.bits} bits per pixel.` };
  }
  if (!img.png && w === BANNER[0] && h === BANNER[1]) {
    return img.bits === 8 ? { kind: "banner", ...at } : { problem: `A banner is an 8-bit BMP; this one has ${img.bits} bits per pixel.` };
  }
  const fits = sheetsOf(w, h);
  if (fits.length) return { kind: "graphic", ...at, sheets: fits.map((s) => s.name) };
  if (img.png && w === TILESET[0] && h === TILESET[1]) return { problem: "A tileset is a BMP, not a PNG." };
  if (img.png && w === BANNER[0] && h === BANNER[1]) return { problem: "A banner is a BMP, not a PNG." };
  return { problem: `This image is ${w}×${h}, which is no stock sheet's size, nor a tileset's (304×160) or a banner's (12×8).` };
}

/** What is wrong with keeping `bytes` (detected as `got`) as a file of its kind, or "". */
export function sizeProblem(got, size) {
  const k = got && got.kind ? kindOf(got.kind) : null;
  if (!k) return "";
  return size > k.max ? `A ${k.one} may be at most ${bytesWords(k.max)}; this one is ${bytesWords(size)}.` : "";
}

/** A size in words: "1,174 bytes", "52 KB", "1.4 MB". */
export function bytesWords(n) {
  if (n < 1024) return `${n.toLocaleString("en")} bytes`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
}

/** A sheet's frames: { fw, fh, cols, count }. */
export function framesOf(sheet) {
  const s = typeof sheet === "string" ? sheetNamed(sheet) : sheet;
  if (!s) return null;
  const cols = Math.max(1, Math.floor(s.width / s.fw));
  return { fw: s.fw, fh: s.fh, cols, count: cols * Math.max(1, Math.floor(s.height / s.fh)) };
}

/* ------------------------------------------------------------------ images */

/** A BMP's pixels as { width, height, rgba }, top row first. Throws on what it can't read. */
export function readBmpRgba(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const h0 = header(b);
  if (h0.problem || h0.png) throw new Error("not a BMP");
  const { width: w, height: h, bits } = h0;
  const off = u32(b, 10), dib = u32(b, 14), comp = u32(b, 30), hRaw = u32(b, 22) | 0;
  const rowOf = (y) => (hRaw > 0 ? h - 1 - y : y); // file row → image row
  const rgba = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, r, g, bl) => { const o = (rowOf(y) * w + x) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = bl; rgba[o + 3] = 255; };
  if (bits <= 8) {
    const n = Math.min(256, u32(b, 46) || (1 << bits));
    const pal = [];
    for (let i = 0; i < n; i++) { const p = 14 + dib + i * 4; pal.push(p + 2 < b.length ? [b[p + 2], b[p + 1], b[p]] : [0, 0, 0]); }
    const col = (i) => pal[i] || [0, 0, 0];
    if (comp === 1 && bits === 8) {
      let p = off, x = 0, y = 0;
      const set = (v) => { if (x < w && y < h) { const [r, g, bl] = col(v); put(x, y, r, g, bl); } x++; };
      while (p + 1 < b.length) {
        const a = b[p++], c = b[p++];
        if (a > 0) { for (let i = 0; i < a; i++) set(c); continue; }
        if (c === 0) { x = 0; y++; } else if (c === 1) break;
        else if (c === 2) { x += b[p++] || 0; y += b[p++] || 0; }
        else { for (let i = 0; i < c; i++) set(b[p++]); if (c & 1) p++; }
      }
      return { width: w, height: h, rgba };
    }
    if (comp !== 0) throw new Error("compressed BMP");
    const stride = Math.ceil((w * bits) / 32) * 4;
    for (let y = 0; y < h; y++) {
      const row = off + y * stride;
      for (let x = 0; x < w; x++) {
        const bit = x * bits, byte = b[row + (bit >> 3)];
        if (byte === undefined) throw new Error("cut short");
        const v = bits === 8 ? byte : (byte >> (8 - bits - (bit & 7))) & ((1 << bits) - 1);
        const [r, g, bl] = col(v);
        put(x, y, r, g, bl);
      }
    }
    return { width: w, height: h, rgba };
  }
  if (comp !== 0 && comp !== 3) throw new Error("compressed BMP");
  const masks = comp === 3 ? [u32(b, 54), u32(b, 58), u32(b, 62)]
    : bits === 16 ? [0x7c00, 0x03e0, 0x001f] : [0xff0000, 0x00ff00, 0x0000ff];
  const chan = (v, m) => {
    if (!m) return 0;
    let s = 0;
    while (!((m >>> s) & 1)) s++;
    const max = m >>> s;
    return Math.round((((v & m) >>> s) * 255) / max);
  };
  const by = bits / 8, stride = Math.ceil((w * bits) / 32) * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = off + y * stride + x * by;
      if (p + by > b.length) throw new Error("cut short");
      const v = by === 2 ? b[p] | (b[p + 1] << 8) : by === 3 ? b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) : (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
      put(x, y, chan(v, masks[0]), chan(v, masks[1]), chan(v, masks[2]));
    }
  }
  return { width: w, height: h, rgba };
}

/** An image's pixels from its bytes: a BMP here, a PNG through `decodePng(bytes)` (the browser's
    own decoder: createImageBitmap). Resolves to { width, height, rgba } or rejects. */
export async function readImage(bytes, decodePng = browserPng) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (isPng(b)) return decodePng(b);
  return readBmpRgba(b);
}

async function browserPng(b) {
  const bmp = await createImageBitmap(new Blob([b], { type: "image/png" }));
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(bmp, 0, 0);
  return { width: bmp.width, height: bmp.height, rgba: ctx.getImageData(0, 0, bmp.width, bmp.height).data };
}

/** The average colour of each of a tileset's 190 slots (19×10 tiles of 16 pixels), by tile
    number (1-190), from its pixels; a slot that is all black stays black. */
export function tileColours(img) {
  const out = new Array(191).fill(null).map(() => [0, 0, 0]);
  for (let t = 1; t <= 190; t++) {
    const sx = ((t - 1) % 19) * 16, sy = Math.floor((t - 1) / 19) * 16;
    let r = 0, g = 0, bl = 0, n = 0;
    for (let y = sy; y < sy + 16 && y < img.height; y++) {
      for (let x = sx; x < sx + 16 && x < img.width; x++) {
        const o = (y * img.width + x) * 4;
        if (img.rgba[o] + img.rgba[o + 1] + img.rgba[o + 2] === 0) continue; // see-through
        r += img.rgba[o]; g += img.rgba[o + 1]; bl += img.rgba[o + 2]; n++;
      }
    }
    if (n) out[t] = [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
  }
  return out;
}

/** Colours for tiles the tileset doesn't draw (the flag, the goal, asteroids, stations, wormholes). */
const OTHER = { 170: [240, 140, 40], 172: [70, 130, 230], 216: [150, 130, 110], 217: [150, 130, 110], 218: [150, 130, 110], 219: [200, 200, 220], 220: [190, 110, 210] };

/** A map's picture: { width, height, rgba }, one pixel per tile, cropped to where its tiles are
    (with a margin), each tile in its tileset slot's average colour. `tileset`: the standard
    tileset's pixels, for a map with none of its own. Null for a map with no tiles. */
export function mapPicture(bytes, tileset = null) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const got = decodeLvl(b);
  if (!got) throw new Error("not a map");
  let own = null;
  if (b[0] === 0x42 && b[1] === 0x4d) {
    const len = u32(b, 2);
    try { own = readBmpRgba(b.subarray(0, len)); } catch { own = null; }
  }
  const colours = own || tileset ? tileColours(own || tileset) : null;
  let x0 = MAP_TILES, y0 = MAP_TILES, x1 = -1, y1 = -1;
  for (const v of got.tiles) {
    const x = v & 0xfff, y = (v >>> 12) & 0xfff;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const pad = 8;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(MAP_TILES - 1, x1 + pad); y1 = Math.min(MAP_TILES - 1, y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  for (const v of got.tiles) {
    const x = (v & 0xfff) - x0, y = ((v >>> 12) & 0xfff) - y0, t = v >>> 24;
    const c = OTHER[t] || (colours && t <= 190 ? colours[t] : null) || [150, 160, 175];
    const o = (y * w + x) * 4;
    rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2];
  }
  return { width: w, height: h, rgba };
}

/* ------------------------------------------------------------------ previews */

/** A preview of a file, as an element: a canvas for what can be drawn, else a line saying it
    can't be. `kind`: map, tileset, graphic or banner.
    `opts.tileset`: the standard tileset's pixels, for maps; `opts.decodePng`: for tests. Never
    rejects. A graphic is drawn whole: the Foundry and the Armory's picture sections draw graphics
    their own way (sprites.js, armory/armory-kit.js), so nothing here plays frames (website#574). */
export async function preview(doc, kind, bytes, { tileset = null, decodePng, label = "" } = {}) {
  const none = (why = "Can't preview this file.") => {
    const p = doc.createElement("p");
    p.className = "pv-none";
    p.textContent = why;
    return p;
  };
  try {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    let img;
    if (kind === "map") {
      img = mapPicture(b, tileset);
      if (!img) return none("An empty map: no tiles yet.");
    } else {
      img = await readImage(b, decodePng);
    }
    const wrap = doc.createElement("div");
    wrap.className = `pv pv-${kind}`;
    const c = doc.createElement("canvas");
    const ctx = c.getContext && c.getContext("2d");
    if (!ctx || !ctx.createImageData) return none();
    if (label) { c.setAttribute("role", "img"); c.setAttribute("aria-label", label); }
    const blit = (sx, sy, w, h) => {
      c.width = w; c.height = h;
      const out = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const from = ((sy + y) * img.width + sx) * 4;
        out.data.set(img.rgba.subarray(from, from + w * 4), y * w * 4);
      }
      ctx.putImageData(out, 0, 0);
    };
    blit(0, 0, img.width, img.height);
    wrap.append(c);
    return wrap;
  } catch {
    return none();
  }
}
