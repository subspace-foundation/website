/* A map's tiles from a .lvl file, and a small picture of them, for My zones' arena view.

   A .lvl is an optional bitmap (the tileset: "BM", then its whole size as a little-endian u32 at
   byte 2, which also covers any eLVL data the bitmap carries) followed by one 4-byte little-endian
   entry per tile: x in bits 0-11, y in bits 12-23, the tile number in bits 24-31. The map is
   1024 × 1024 tiles; tile 0 is empty. Read only: nothing here writes a map. */

export const MAP_TILES = 1024;

/** The tiles of a .lvl's bytes as { tiles: Uint32Array of packed entries, skipped }, or null when
    the file cannot be a map (a bitmap header that runs past the end, or a ragged tail). Entries off
    the map or with tile 0 are skipped and counted. */
export function decodeLvl(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  let at = 0;
  if (bytes.length >= 6 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    at = (bytes[2] | (bytes[3] << 8) | (bytes[4] << 16) | (bytes[5] << 24)) >>> 0;
    if (at < 6 || at > bytes.length) return null;
  }
  if ((bytes.length - at) % 4 !== 0) return null;
  const out = new Uint32Array((bytes.length - at) / 4);
  let n = 0, skipped = 0;
  for (let i = at; i < bytes.length; i += 4) {
    const v = (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
    const x = v & 0xfff, y = (v >>> 12) & 0xfff, t = v >>> 24;
    if (t === 0 || x >= MAP_TILES || y >= MAP_TILES) { skipped++; continue; }
    out[n++] = v;
  }
  return { tiles: out.subarray(0, n), skipped };
}

/** What kind of tile a number is, for its colour. */
export function tileKind(t) {
  if (t >= 1 && t <= 161) return "wall";
  if (t >= 162 && t <= 169) return "door";
  if (t === 170) return "flag";
  if (t === 171) return "safe";
  if (t === 172) return "goal";
  if (t >= 173 && t <= 190) return "over";
  if (t >= 216 && t <= 220) return "object";
  return "other";
}

const COLOURS = {
  wall: [150, 160, 175], door: [230, 200, 60], flag: [240, 140, 40], safe: [60, 190, 100],
  goal: [70, 130, 230], over: [90, 95, 110], object: [190, 110, 210], other: [120, 120, 120],
};

/** Draws the tiles on a canvas, one pixel per tile, on the page's dark background. */
export function drawLvl(canvas, tiles) {
  canvas.width = MAP_TILES;
  canvas.height = MAP_TILES;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return false;
  const img = ctx.createImageData(MAP_TILES, MAP_TILES);
  const px = img.data;
  for (let i = 3; i < px.length; i += 4) px[i] = 255; // opaque black
  for (const v of tiles) {
    const x = v & 0xfff, y = (v >>> 12) & 0xfff;
    const [r, g, b] = COLOURS[tileKind(v >>> 24)];
    const o = (y * MAP_TILES + x) * 4;
    px[o] = r; px[o + 1] = g; px[o + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
  return true;
}
