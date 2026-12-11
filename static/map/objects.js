// Map objects drawn as players see them. Tiles 216-220 (asteroids, the space station, the wormhole)
// are not tileset art: the client draws them as animated sprites from the zone's over1-5.bm2
// (oss-client game/view.rs). The build copies Continuum's classic ones in as /create/map/over1.png ...
// over5.png when a source has them (the .bm2 files are PNG inside); they are not this project's work
// and are not kept here. Without them the editor draws its own, made below (CC0, this project's).
// A sheet is frames of `px` x `px` pixels, left to right then top to bottom; the object's top-left
// sits on its tile and it covers `size` x `size` tiles.

/** Per object tile: the file, frame size, tiles covered, seconds per turn of the animation (view.rs). */
export const OBJECTS = {
  216: { file: "over1", px: 16, size: 1, dur: 1.5, name: "Small asteroid" },
  217: { file: "over2", px: 32, size: 2, dur: 1.5, name: "Large asteroid" },
  218: { file: "over3", px: 16, size: 1, dur: 1.5, name: "Medium asteroid" },
  219: { file: "over4", px: 96, size: 6, dur: 1.0, name: "Space station" },
  220: { file: "over5", px: 80, size: 5, dur: 2.5, name: "Wormhole" },
};
/** The largest object, in tiles: how far left and up of the view an object can start and still show. */
export const MAX_SIZE = 6;
export const isObject = (t) => t >= 216 && t <= 220;

/** The frame shown at `t` seconds: as view.rs's anim_frame, the whole sheet once every `dur` seconds. */
export function frameAt(count, dur, t) {
  if (count <= 1 || !(dur > 0)) return 0;
  const phase = ((t / dur) % 1 + 1) % 1;
  return Math.min(count - 1, Math.floor(phase * count));
}

/** How a sheet `w` x `h` pixels cuts into frames of `px`: { cols, rows, count }. */
export function framesOf(w, h, px) {
  const cols = Math.max(1, Math.floor(w / px)), rows = Math.max(1, Math.floor(h / px));
  return { cols, rows, count: cols * rows };
}

/** Where frame `i` sits in a sheet: [sx, sy]. */
export function frameRect(i, cols, px) { return [(i % cols) * px, Math.floor(i / cols) * px]; }

// ---- our own sprites, as RGBA pixels (no canvas needed, so they can be tested in node) ------------
// The same sheet layouts as the classic files, so frame counts and timing match.
export const OWN_LAYOUT = {
  216: { cols: 15, rows: 2 }, 217: { cols: 10, rows: 3 }, 218: { cols: 15, rows: 2 },
  219: { cols: 5, rows: 2 }, 220: { cols: 4, rows: 6 },
};

function sheet(px, { cols, rows }, paint) {
  const w = cols * px, h = rows * px, data = new Uint8ClampedArray(w * h * 4), count = cols * rows;
  for (let f = 0; f < count; f++) {
    const [fx, fy] = frameRect(f, cols, px), turn = f / count;
    for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
      const c = paint(x + 0.5 - px / 2, y + 0.5 - px / 2, px / 2, turn);
      if (!c) continue;
      const i = ((fy + y) * w + fx + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3] ?? 255;
    }
  }
  return { width: w, height: h, data };
}
const TAU = Math.PI * 2;

/** A lumpy rock that turns once per cycle, lit from the top left, with a few craters. */
function rock(seed, tint) {
  const k = [1, 2, 3].map((n) => 0.05 + ((seed * (n * 7 + 3)) % 11) / 160);
  const ph = [1, 2, 3].map((n) => ((seed * (n * 13 + 5)) % 97) / 97 * TAU);
  const craters = [0, 1, 2].map((n) => [((seed * (n + 3) * 29) % 100) / 100 * TAU, 0.3 + ((seed * (n + 5)) % 7) / 20, 0.16 + n * 0.03]);
  return (x, y, R, turn) => {
    const a = Math.atan2(y, x), d = Math.hypot(x, y), rot = turn * TAU;
    let edge = 0.86;
    for (let n = 0; n < 3; n++) edge += k[n] * Math.sin((n + 2) * (a - rot) + ph[n]);
    if (d > R * edge) return null;
    const r = d / (R * edge);
    let light = 0.55 + 0.45 * ((-x - y) / (R * 1.4)) - 0.35 * r * r;
    for (const [ca, cd, cr] of craters) {
      const cx = Math.cos(ca + rot) * cd * R, cy = Math.sin(ca + rot) * cd * R, e = Math.hypot(x - cx, y - cy) / (cr * R);
      if (e < 1) light -= 0.28 * (1 - e) - 0.12 * ((x - cx + y - cy) / (cr * R)) * (1 - e);
    }
    light = Math.max(0.15, Math.min(1.15, light));
    return tint.map((v) => Math.min(255, Math.round(v * light)));
  };
}

/** A ring station with four spokes and lights, turning slowly. */
function station(x, y, R, turn) {
  const d = Math.hypot(x, y) / R, a = Math.atan2(y, x) - turn * TAU / 4;
  if (d > 0.95) return null;
  if (d > 0.78) { const lit = Math.cos(Math.atan2(y, x) + 2.4) * 0.25; return [128, 140, 156].map((v) => Math.round(v * (0.85 + lit))); }
  const spoke = Math.abs(Math.sin(2 * a)) < 0.09 / Math.max(d, 0.1);
  if (d < 0.26) { const g = 1 - d * 1.8; return [Math.round(110 + 120 * g), Math.round(120 + 115 * g), Math.round(140 + 105 * g)]; }
  if (spoke) return [92, 104, 120];
  if (d > 0.7 && d < 0.76 && Math.abs(Math.sin(4 * a)) > 0.97) return Math.sin(2 * a) > 0 ? [103, 232, 249] : [250, 204, 21];
  return null;
}

/** A turning swirl, bright in the middle and fading to nothing at the rim. */
function wormhole(x, y, R, turn) {
  const d = Math.hypot(x, y) / R;
  if (d > 1) return null;
  const a = Math.atan2(y, x), arms = 0.5 + 0.5 * Math.sin(3 * (a + turn * TAU / 3) + d * 9); // three arms: a third of a turn loops
  const glow = Math.max(0, 1 - d), alpha = Math.round(255 * Math.min(1, glow * (0.5 + arms * 0.9)));
  if (alpha < 8) return null;
  const hot = Math.max(0, 1 - d * 3);
  return [Math.round(150 + 105 * hot + 60 * arms * glow), Math.round(50 + 205 * hot), Math.round(170 + 85 * hot), alpha];
}

/** Our own sheets as RGBA images: { [tile]: { width, height, data } }. */
export function ownImages() {
  return {
    216: sheet(16, OWN_LAYOUT[216], rock(5, [150, 158, 170])),
    217: sheet(32, OWN_LAYOUT[217], rock(11, [150, 138, 128])),
    218: sheet(16, OWN_LAYOUT[218], rock(17, [168, 150, 132])),
    219: sheet(96, OWN_LAYOUT[219], station),
    220: sheet(80, OWN_LAYOUT[220], wormhole),
  };
}

// ---- in the page -----------------------------------------------------------------------------------
/** A sheet ready to draw: { img (canvas or image), px, cols, count }. */
function sheetOf(img, px) { const f = framesOf(img.width, img.height, px); return { img, px, cols: f.cols, count: f.count }; }

/**
 * The sheets to draw with: the build's classic ones from `base` where present, our own otherwise.
 * Resolves to { sheets: { [tile]: sheet }, classic: number of classic sheets loaded }.
 */
export async function loadSheets(base = "/create/map/") {
  const out = {};
  for (const [t, img] of Object.entries(ownImages())) {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    c.getContext("2d").putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
    out[t] = sheetOf(c, OBJECTS[t].px);
  }
  let classic = 0;
  await Promise.all(Object.entries(OBJECTS).map(([t, o]) => new Promise((done) => {
    const img = new Image();
    img.onload = () => { if (img.width >= o.px && img.height >= o.px) { out[t] = sheetOf(img, o.px); classic++; } done(); };
    img.onerror = () => done();
    img.src = `${base}${o.file}.png`;
  })));
  return { sheets: out, classic };
}

/** Draws object `tile` with its top-left at (x, y), `s` pixels per tile, at `t` seconds (null: still). */
export function drawObject(ctx, sheets, tile, x, y, s, t) {
  const o = OBJECTS[tile], sh = sheets && sheets[tile];
  if (!o || !sh) return false;
  const [sx, sy] = frameRect(t == null ? 0 : frameAt(sh.count, o.dur, t), sh.cols, sh.px);
  ctx.drawImage(sh.img, sx, sy, sh.px, sh.px, x, y, o.size * s, o.size * s);
  return true;
}
