// Ship Lab: the game's timed effects (explosions, the EMP burst, warp, repel, the rocket, exhaust),
// drawn in the browser. Each sheet is one animation played once, frames left to right and top to
// bottom; exhaust plays each row on its own (thrusters, then afterburners).
//
//   freshBurst(kind, seed, template?)            new procedural frames: a living fireball that bursts
//                                                out white-hot, cools through the row's colour and
//                                                burns out in dithered patches; electric sparks; a
//                                                swirl; a growing ring; a flash, a glow and smoke
//   burstFromPicture(kind, seed, picture, tpl?)  the same timing made from one drawing of the effect
//                                                at its fullest (a picture the user loads)
//
// With a template (a sheet of the stock size the user loads) the effect keeps its colour, and frames
// the template leaves empty stay empty; without one each effect gets a colour of its own, so nothing
// here needs the game's stock art. Recolouring a loaded sheet is graphics.js's recolor (any sheet).
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/graphics.py: new_burst,
// _burst_frame, _fireball, _burn_out, _cooling_ramp). No art is copied.
//
// Black is see-through in the game: empty pixels are transparent black and drawn pixels never pure
// black. Pictures in and out are { width, height, data } with straight RGBA bytes. Pure (no DOM).

/** Each effect sheet: its square frame side, how it moves, and its stock size (site service sheets.rs). */
export const BURSTS = {
  explode0: { side: 16, style: "spark", width: 112, height: 16 },
  explode1: { side: 48, style: "explosion", width: 288, height: 288 },
  explode2: { side: 80, style: "explosion", width: 320, height: 880 },
  empburst: { side: 80, style: "emp", width: 400, height: 160 },
  warp: { side: 48, style: "warp", width: 288, height: 144 },
  repel: { side: 96, style: "grow", width: 480, height: 192 },
  rocket: { side: 24, style: "rocket", width: 312, height: 48 },
  exhaust: { side: 16, style: "puff", width: 304, height: 32, perRow: true },
};

/** Names for the page's picker. */
export const BURST_LABELS = {
  explode0: "Bullet hit", explode1: "Explosion", explode2: "Big explosion", empburst: "EMP burst",
  warp: "Warp", repel: "Repel", rocket: "Rocket", exhaust: "Exhaust",
};

// A colour for each effect when there is no template to take one from (hue, 0..1): fire is orange,
// the EMP and warp blue, exhaust's second row (afterburners) apart from its first.
const PLAIN_HUES = { explode0: [0.12], explode1: [0.07], explode2: [0.07], empburst: [0.58], warp: [0.5], repel: [0.55], rocket: [0.08], exhaust: [0.08, 0.58] };

// Frames are drawn larger and averaged down, which smooths their edges. Dare draws at 4x; the big
// effects here at about 192 pixels a frame at most, so the whole sheet stays quick in a browser.
const MAX_DRAWN = 192;
const TAU = 2 * Math.PI;
const LUMA = [0.3, 0.59, 0.11];
// 2x2 ordered dither, as the stock sheets thin out: a checkerboard first, then single pixels
const DITHER = [[0.2, 0.6], [0.8, 0.4]];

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

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => clamp(v, 0, 1);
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

/** A colour from hue, saturation and value (each 0..1), as [r, g, b, a] bytes. */
function hsv(h, s, v, a = 255) {
  const [r, g, b] = hsvToRgb(mod1(h), clamp01(s), clamp01(v));
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), a];
}

/** Piecewise-linear interpolation of x over the points (xs ascending, ys), clamped at the ends. */
function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  const n = xs.length - 1;
  if (x >= xs[n]) return ys[n];
  let i = 1;
  while (xs[i] < x) i++;
  const u = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1);
  return ys[i - 1] + (ys[i] - ys[i - 1]) * u;
}

// ---------------------------------------------------------------- canvases (straight RGBA floats)

const blank = (w, h = w) => ({ w, h, d: new Float32Array(w * h * 4) });
const copy = (img) => ({ w: img.w, h: img.h, d: img.d.slice() });

/** Every pixel whose centre passes `hit(x, y)` set to colour (replaced, not blended, as drawing does). */
function fill(img, hit, c, box) {
  const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1]));
  const x1 = Math.min(img.w - 1, Math.ceil(box[2])), y1 = Math.min(img.h - 1, Math.ceil(box[3]));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (hit(x + 0.5, y + 0.5)) img.d.set(c, (y * img.w + x) * 4);
}

function disc(img, cx, cy, r, c) {
  if (r <= 0.5) return;
  fill(img, (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, c, [cx - r, cy - r, cx + r, cy + r]);
}

function ring(img, cx, cy, r, c, width) {
  if (r <= 0.5 || width <= 0) return;
  const w = Math.max(1, Math.floor(width)), inner = Math.max(0, r - w);
  fill(img, (x, y) => { const d2 = (x - cx) ** 2 + (y - cy) ** 2; return d2 <= r * r && d2 >= inner * inner; }, c, [cx - r, cy - r, cx + r, cy + r]);
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const u = len ? clamp01(((px - ax) * dx + (py - ay) * dy) / len) : 0;
  return Math.hypot(px - ax - u * dx, py - ay - u * dy);
}

function line(img, pts, c, width) {
  const h = Math.max(1, width) / 2;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    fill(img, (x, y) => segmentDistance(x, y, ax, ay, bx, by) <= h, c,
      [Math.min(ax, bx) - h, Math.min(ay, by) - h, Math.max(ax, bx) + h, Math.max(ay, by) + h]);
  }
}

/** Bilinear sample of `img` at (x, y) in pixel coordinates (centres at +0.5), premultiplied. */
function sampleInto(img, x, y, out) {
  const fx = x - 0.5, fy = y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), ux = fx - x0, uy = fy - y0;
  out[0] = out[1] = out[2] = out[3] = 0;
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      const sx = x0 + dx, sy = y0 + dy;
      if (sx < 0 || sy < 0 || sx >= img.w || sy >= img.h) continue;
      const w = (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy), k = (sy * img.w + sx) * 4, a = img.d[k + 3] * w;
      out[0] += img.d[k] * a; out[1] += img.d[k + 1] * a; out[2] += img.d[k + 2] * a; out[3] += a;
    }
}

/** A canvas the same size drawn through `from(x, y) -> [sx, sy]` (where each pixel comes from). */
function remap(img, from) {
  const out = blank(img.w, img.h), s = [0, 0, 0, 0];
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const [sx, sy] = from(x + 0.5, y + 0.5);
      sampleInto(img, sx, sy, s);
      if (s[3] <= 0) continue;
      out.d.set([s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3]], (y * img.w + x) * 4);
    }
  return out;
}

/** `img` shrunk (or grown) by k about its centre, on a canvas of the same size. */
function scaled(img, k) {
  const cx = img.w / 2, cy = img.h / 2;
  return remap(img, (x, y) => [cx + (x - cx) / k, cy + (y - cy) / k]);
}

/** `img` turned `deg` degrees counterclockwise about its centre. */
function rotate(img, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = img.w / 2, cy = img.h / 2;
  return remap(img, (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

/** `img` averaged (premultiplied, over every source pixel each output pixel covers) to w x h. */
function resize(img, w, h = w) {
  const out = blank(w, h), kx = img.w / w, ky = img.h / h;
  for (let y = 0; y < h; y++) {
    const sy0 = y * ky, sy1 = (y + 1) * ky;
    for (let x = 0; x < w; x++) {
      const sx0 = x * kx, sx1 = (x + 1) * kx;
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let sy = Math.floor(sy0); sy < Math.min(img.h, Math.ceil(sy1)); sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        for (let sx = Math.floor(sx0); sx < Math.min(img.w, Math.ceil(sx1)); sx++) {
          const wgt = wy * (Math.min(sx + 1, sx1) - Math.max(sx, sx0)), k = (sy * img.w + sx) * 4, al = img.d[k + 3] * wgt;
          r += img.d[k] * al; g += img.d[k + 1] * al; b += img.d[k + 2] * al; a += al; area += wgt;
        }
      }
      if (a > 0) out.d.set([r / a, g / a, b / a, a / area], (y * w + x) * 4);
    }
  }
  return out;
}

/** A 1D Gaussian kernel of standard deviation `sigma`. */
function kernel(sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3)), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); sum += v; }
  return k.map((v) => v / sum);
}

/** A float field (w x h) blurred by a Gaussian of `sigma`, edges clamped. */
function blurField(f, w, h, sigma) {
  if (sigma < 0.3) return f.slice();
  const k = kernel(sigma), r = (k.length - 1) / 2, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += f[y * w + clamp(x + i, 0, w - 1)] * k[i + r];
      tmp[y * w + x] = s;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += tmp[clamp(y + i, 0, h - 1) * w + x] * k[i + r];
      out[y * w + x] = s;
    }
  return out;
}

/** `img` blurred (premultiplied, so edges don't darken). */
function blur(img, sigma) {
  const n = img.w * img.h, ch = [0, 1, 2, 3].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const a = img.d[i * 4 + 3];
    ch[0][i] = img.d[i * 4] * a; ch[1][i] = img.d[i * 4 + 1] * a; ch[2][i] = img.d[i * 4 + 2] * a; ch[3][i] = a;
  }
  const [r, g, b, a] = ch.map((c) => blurField(c, img.w, img.h, sigma)), out = blank(img.w, img.h);
  for (let i = 0; i < n; i++) if (a[i] > 0.01) out.d.set([r[i] / a[i], g[i] / a[i], b[i] / a[i], a[i]], i * 4);
  return out;
}

/** `img` blended toward white by k (0..1), its outline kept: the white-hot start of a blast. */
function whiten(img, k) {
  if (k <= 0) return img;
  k = Math.min(1, k);
  const out = copy(img);
  for (let i = 0; i < out.d.length; i += 4) for (let c = 0; c < 3; c++) out.d[i + c] = out.d[i + c] * (1 - k) + 255 * k;
  return out;
}

/** `img` turned to `hue`: shifted when it has a colour (base), coloured in when it is grey. */
function tint(img, hue, base) {
  const out = copy(img);
  for (let i = 0; i < out.d.length; i += 4) {
    if (!out.d[i + 3]) continue;
    const [h, s, v] = rgbToHsv(out.d[i] / 255, out.d[i + 1] / 255, out.d[i + 2] / 255);
    out.d.set(base == null ? hsv(hue, Math.max(s, 0.55), v).slice(0, 3) : hsv(h + hue - base, s, v).slice(0, 3), i);
  }
  return out;
}

const fromPicture = (pic) => {
  const img = blank(pic.width, pic.height);
  for (let i = 0; i < pic.data.length; i += 4) {
    const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2], a = pic.data[i + 3];
    if (a && (r || g || b)) img.d.set([r, g, b, a], i);
  }
  return img;
};

// ---------------------------------------------------------------- reading colours

const HUE_BINS = 24;

/** The saturation-weighted mean hue of a canvas, or null when it is grey or empty. */
function hueOf(img) {
  let sx = 0, sy = 0, wsum = 0;
  for (let i = 0; i < img.d.length; i += 4) {
    if (!img.d[i + 3]) continue;
    const [h, s, v] = rgbToHsv(img.d[i] / 255, img.d[i + 1] / 255, img.d[i + 2] / 255), w = s * v;
    sx += Math.cos(h * TAU) * w; sy += Math.sin(h * TAU) * w; wsum += w;
  }
  return wsum < 0.5 ? null : mod1(Math.atan2(sy, sx) / TAU);
}

/** The strongest hue (smoothed over its neighbours) in a band of a picture's rows, or null. */
function peakHue(pic, y0, y1) {
  const bins = new Array(HUE_BINS).fill(0);
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < pic.width; x++) {
      const k = (y * pic.width + x) * 4;
      if (!pic.data[k + 3]) continue;
      const [h, s, v] = rgbToHsv(pic.data[k] / 255, pic.data[k + 1] / 255, pic.data[k + 2] / 255);
      bins[Math.floor(h * HUE_BINS) % HUE_BINS] += s * v ** 3;
    }
  let best = -1, weight = 0;
  bins.forEach((w, i) => { if (w > weight) { best = i; weight = w; } });
  if (best < 0) return null;
  let sx = 0, sy = 0;
  for (const j of [best - 1, best, best + 1]) {
    const i = (j + HUE_BINS) % HUE_BINS, h = (i + 0.5) / HUE_BINS;
    sx += Math.cos(h * TAU) * bins[i]; sy += Math.sin(h * TAU) * bins[i];
  }
  return mod1(Math.atan2(sy, sx) / TAU);
}

// ---------------------------------------------------------------- noise

/** Smooth 3D value noise at (x, y, z), about 0..1: z is time, so a later z has churned, not slid. */
function valueNoise(x, y, z, seed) {
  const corner = (ix, iy, iz) => { const h = Math.sin(ix * 127.1 + iy * 311.7 + iz * 74.7 + seed * 13.17) * 43758.5453; return h - Math.floor(h); };
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  let out = 0;
  for (let dx = 0; dx < 2; dx++)
    for (let dy = 0; dy < 2; dy++)
      for (let dz = 0; dz < 2; dz++)
        out += (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy) * (dz ? uz : 1 - uz) * corner(x0 + dx, y0 + dy, z0 + dz);
  return out;
}

/** A smooth random field over a size x size picture, 0..1, about `cells` blobs across. */
function noise(size, cells, seed) {
  const n = Math.max(3, cells), next = rng(seed), grid = Array.from({ length: n * n }, () => next.int(256));
  const f = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const gx = clamp(((x + 0.5) * n) / size - 0.5, 0, n - 1), gy = clamp(((y + 0.5) * n) / size - 0.5, 0, n - 1);
      const x0 = Math.min(n - 2, Math.floor(gx)), y0 = Math.min(n - 2, Math.floor(gy)), ux = gx - x0, uy = gy - y0;
      const at = (i, j) => grid[j * n + i];
      f[y * size + x] = (at(x0, y0) * (1 - ux) + at(x0 + 1, y0) * ux) * (1 - uy) + (at(x0, y0 + 1) * (1 - ux) + at(x0 + 1, y0 + 1) * ux) * uy;
    }
  return normalise(blurField(f, size, size, size / (4 * n)));
}

function normalise(f) {
  let lo = Infinity, hi = -Infinity;
  for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(1e-6, hi - lo);
  return f.map((v) => (v - lo) / span);
}

// ---------------------------------------------------------------- cooling and burning out

/**
 * The picture's own colours by brightness (256 x 3: a colour per unit of luminance) and its main
 * hue (null when grey): what a pixel looks like as it cools darker. Fire runs white, yellow, orange,
 * red, dark red, as the stock explosions do; blue plasma runs white, cyan, blue.
 */
function coolingRamp(img) {
  const S = img.w, n = img.w * img.h, hue = hueOf(img);
  // the body only: a drawing's dark outline isn't what its embers look like
  const r = (Math.max(3, Math.floor(S / 40)) | 1) >> 1;
  let on = new Uint8Array(n), count = 0;
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      let all = true;
      for (let dy = -r; dy <= r && all; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= img.w || yy >= img.h || !img.d[(yy * img.w + xx) * 4 + 3]) { all = false; break; }
        }
      if (all) { on[y * img.w + x] = 1; count++; }
    }
  if (count < 16) on = Uint8Array.from({ length: n }, (_, i) => (img.d[i * 4 + 3] > 0 ? 1 : 0));
  const sums = Array.from({ length: 32 }, () => [0, 0, 0]), counts = new Array(32).fill(0);
  let any = false;
  for (let i = 0; i < n; i++) {
    if (!on[i]) continue;
    const rr = img.d[i * 4], gg = img.d[i * 4 + 1], bb = img.d[i * 4 + 2], v = rr * LUMA[0] + gg * LUMA[1] + bb * LUMA[2];
    if (v <= 8) continue;
    const bin = clamp(Math.floor(v / 8), 0, 31);
    sums[bin][0] += rr / v; sums[bin][1] += gg / v; sums[bin][2] += bb / v; counts[bin]++; any = true;
  }
  const ramp = new Float32Array(256 * 3);
  if (!any) return { ramp: ramp.fill(1), hue };
  const have = [], vals = [[], [], []];
  for (let b = 0; b < 32; b++) if (counts[b]) { have.push(b); for (let c = 0; c < 3; c++) vals[c].push(sums[b][c] / counts[b]); }
  const table = [0, 1, 2].map((c) => Array.from({ length: 32 }, (_, b) => interp(b, have, vals[c])));
  // smoothed, so neighbouring brightnesses don't band
  const k = [1, 2, 3, 2, 1].map((v) => v / 9);
  const smooth = table.map((col) => col.map((_, b) => k.reduce((s, w, j) => s + w * col[clamp(b + j - 2, 0, 31)], 0)));
  const idx = Array.from({ length: 32 }, (_, b) => b);
  for (let v = 0; v < 256; v++) for (let c = 0; c < 3; c++) ramp[v * 3 + c] = interp(v / 8, idx, smooth[c]);
  return { ramp, hue };
}

/**
 * `img` cooled and burnt out the way the stock explosions fade (black is see-through in the game, so
 * fading is darkening, not transparency).
 *
 * heat  1 as drawn .. toward 0: pixels darken and take the colour the picture has at that darker
 *       brightness (its cooling ramp); the puffs cool at their own rates, so the cloud keeps its
 *       detail. deepen 1: embers deepen in colour as they cool (fire); below 0 they grey (smoke).
 * thin  0 whole .. 1 gone: the cloud breaks up from its dimmest parts in patches about 1/grain of the
 *       picture across, dithered on the game's pixel grid (`pixel` drawn pixels to one game pixel);
 *       radial: in short streaks out from the middle instead (the EMP's sparks). The patches come
 *       from `seed` alone, so they grow steadily frame to frame rather than jumping about.
 */
function burnOut(img, heat, thin, seed, ramp = null, { deepen = 1, grain = 10, pixel = 4, radial = false } = {}) {
  if (heat >= 1 && thin <= 0) return img;
  const S = img.w, n = S * S, v = new Float32Array(n);
  let vmax = 1;
  for (let i = 0; i < n; i++) { v[i] = img.d[i * 4] * LUMA[0] + img.d[i * 4 + 1] * LUMA[1] + img.d[i * 4 + 2] * LUMA[2]; if (v[i] > vmax) vmax = v[i]; }
  const { ramp: table, hue: mainHue } = ramp ?? coolingRamp(img);
  const rel = v.map((x) => x / vmax);
  heat = clamp01(heat);
  let local;
  if (heat < 1) {
    // which parts stay hot longest: the drawing's bright masses, stirred with noise, in steps,
    // so they read as puffs with edges rather than an airbrush
    const mass = normalise(blurField(rel, S, S, S / 28)), stir = noise(S, 7, seed + 1);
    local = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const puff = Math.floor((0.55 * mass[i] + 0.45 * stir[i]) * 4.999) / 4;
      local[i] = clamp01(heat ** (0.8 + 0.9 * (1 - puff) + 0.6 * (1 - rel[i])));
    }
  } else local = new Float32Array(n).fill(1);
  let ember = null, warm = false;
  if (deepen > 0 && mainHue != null) {
    // embers glow in a deep, full version of the effect's own colour
    warm = mainHue < 0.2 || mainHue > 0.95;
    const e = hsv(mainHue < 0.2 ? Math.max(0, mainHue - 0.07) : mainHue, 1, 1);
    const l = Math.max(1, e[0] * LUMA[0] + e[1] * LUMA[1] + e[2] * LUMA[2]);
    ember = [e[0] / l, e[1] / l, e[2] / l];
  }
  let keep = null;
  if (thin > 0) {
    let field;
    if (radial) { // short streaks pointing out from the middle, as the stock EMP's sparks are
      field = new Float32Array(n);
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const yy = y / S - 0.5, xx = x / S - 0.5;
          field[y * S + x] = valueNoise((Math.atan2(yy, xx) + Math.PI) * 24, Math.hypot(xx, yy) * grain, 0.5, seed);
        }
    } else field = noise(S, Math.floor((S * grain) / 100), seed);
    const soft = field.map((f, i) => clamp01((0.65 * f + 0.35 * rel[i] - thin) / 0.12));
    // on the game's pixel grid: each game pixel kept, dropped or dithered as a whole
    const g = Math.floor(S / pixel);
    keep = new Uint8Array(n);
    for (let gy = 0; gy < g; gy++)
      for (let gx = 0; gx < g; gx++) {
        let m = 0;
        for (let y = gy * pixel; y < (gy + 1) * pixel; y++) for (let x = gx * pixel; x < (gx + 1) * pixel; x++) m += soft[y * S + x];
        if (m / (pixel * pixel) <= DITHER[gy % 2][gx % 2]) continue;
        for (let y = gy * pixel; y < (gy + 1) * pixel; y++) for (let x = gx * pixel; x < (gx + 1) * pixel; x++) keep[y * S + x] = 1;
      }
  }
  const out = blank(S);
  for (let i = 0; i < n; i++) {
    const a = img.d[i * 4 + 3] * (keep ? keep[i] : 1);
    if (!a) continue;
    const nv = clamp(v[i] * local[i], 0, 255), vi = Math.trunc(nv), vo = Math.trunc(clamp(v[i], 0, 255)), cool = 1 - local[i];
    const own = Math.max(v[i], 1);
    let ch = [0, 1, 2].map((c) => (img.d[i * 4 + c] / own) * (table[vi * 3 + c] / Math.max(table[vo * 3 + c], 1e-3)));
    const top = Math.max(...ch);
    if (ember) {
      const w = clamp01(1.15 * deepen * cool ** (warm ? 1 : 1.3)) * (1 - 0.4 * rel[i]);
      ch = ch.map((x, c) => x * (1 - w) + ember[c] * w);
    } else if (deepen < 0) ch = ch.map((x) => top - (top - x) * Math.max(0, 1 + deepen * cool));
    out.d.set([Math.min(255, ch[0] * nv), Math.min(255, ch[1] * nv), Math.min(255, ch[2] * nv), a], i * 4);
  }
  return out;
}

/** (heat, thin) for an explosion at time t: bright until about three quarters through, then cooling
 * fast and slower toward a dim red, breaking up only over the last frames, as the stock ones go. */
function fireballFade(t) {
  const w = Math.max(0, (t - 0.72) / 0.28);
  return [0.13 + 0.87 * (1 - w) ** 2, 0.6 * Math.max(0, (w - 0.15) / 0.85) ** 0.8];
}

// ---------------------------------------------------------------- the effects

/**
 * The fireball at time t (0..1), at S x S: a cluster of puffs, each a dome lit from the top left,
 * white-hot where thickest, through yellow and the row's colour to dark red at the thin edges. Puffs
 * burst out of the middle one after another, drift and swell, and their surfaces churn as they go.
 */
function fireball(S, hue, seed, debris, t) {
  const next = rng(seed + 7);
  const puffs = [[0, 0, 0.15, 0], ...debris.map(([a, sp, sz]) => [a, 0.2 * sp, 0.08 + sz, next.uniform(0, 0.2)])];
  for (let i = 0; i < 30; i++) puffs.push([next.uniform(0, TAU), next.uniform(0.14, 0.29), next.uniform(0.045, 0.09), next.uniform(0.04, 0.45)]);
  const ox = puffs.reduce((s, [a, d]) => s + Math.cos(a) * d, 0) / puffs.length;
  const oy = puffs.reduce((s, [a, d]) => s + Math.sin(a) * d, 0) / puffs.length;
  const at = (i) => ((i + 0.5) / S - 0.5) / 1.3;
  const height = new Float32Array(S * S);
  puffs.forEach(([a0, dist, rb, born], k) => {
    const age = t - born;
    if (age <= 0) return;
    const go = 1 - (1 - Math.min(1, age / 0.4)) ** 2; // rushes out, then drifts
    const reach = dist * (0.25 + 0.75 * go) * (1 + 0.25 * age);
    const a = a0 + 0.25 * age * (k % 2 ? 1 : -1); // puffs roll round a little as they go
    const size = rb * Math.min(1, 0.25 + age / 0.18) * (1 + 0.15 * age); // pops into being, then swells
    const cx = Math.cos(a) * reach - ox, cy = Math.sin(a) * reach - oy;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const dd = ((at(x) - cx) ** 2 + (at(y) - cy) ** 2) / (size * size);
        if (dd < 1) { const h = size * Math.sqrt(1 - dd); if (h > height[y * S + x]) height[y * S + x] = h; }
      }
  });
  // the surface churns: noise through time, its scale following the growing ball
  const g = 0.6 + 0.4 * Math.min(1, t / 0.4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (!height[i]) continue;
      let churn = 0;
      for (const [w, f] of [[0.6, 5], [0.3, 11], [0.1, 23]]) churn += w * valueNoise((at(x) / g) * f, (at(y) / g) * f, t * 3 + 7 * f, seed + f);
      height[i] *= 0.8 + 0.4 * churn;
    }
  const stops = [[0, [hue - 0.05, 0.9, 0.25]], [0.25, [hue - 0.035, 1, 0.55]], [0.45, [hue, 0.95, 0.88]],
    [0.65, [hue + 0.04, 0.8, 1]], [0.85, [hue + 0.07, 0.45, 1]], [1, [hue + 0.1, 0.08, 1]]];
  const xs = stops.map(([k]) => k), cols = stops.map(([, c]) => hsv(...c));
  const out = blank(S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (height[i] <= 0.004) continue;
      // each dome lit from the top left (-1, -1, 1.2); the seams between them fall into shade
      const h = (xx, yy) => height[clamp(yy, 0, S - 1) * S + clamp(xx, 0, S - 1)] * S;
      const gx = x === 0 ? h(1, y) - h(0, y) : x === S - 1 ? h(x, y) - h(x - 1, y) : (h(x + 1, y) - h(x - 1, y)) / 2;
      const gy = y === 0 ? h(x, 1) - h(x, 0) : y === S - 1 ? h(x, y) - h(x, y - 1) : (h(x, y + 1) - h(x, y - 1)) / 2;
      const lambert = clamp01((gx + gy + 1.2) / (Math.sqrt(gx * gx + gy * gy + 1) * Math.sqrt(3.44)));
      const core = clamp01(1 - Math.hypot(at(x), at(y)) / (0.42 * g));
      const flicker = valueNoise(at(x) * 19, at(y) * 19, t * 5, seed + 99);
      const temp = clamp01(0.75 * core + 0.55 * lambert + 0.02 + 0.25 * (flicker - 0.5));
      out.d.set([0, 1, 2].map((c) => interp(temp, xs, cols.map((col) => col[c]))).concat(255), i * 4);
    }
  return out;
}

/** New look's explosion at time t: the living fireball, white-hot as it bursts out, then cooling and
 * burning out as the stock ones do. */
function explosion(S, hue, seed, debris, t, ramp) {
  const ball = fireball(S, hue, seed, debris, t);
  if (t < 0.35) return whiten(ball, 0.7 * (1 - t / 0.35));
  const [heat, thin] = fireballFade(t);
  return burnOut(ball, heat, thin, seed, ramp);
}

/** Frame at time t in [0, 1] of a procedural one-shot animation, at S x S. */
function burstFrame(style, S, hue, t, debris, seed) {
  let img = blank(S);
  const c = S / 2;
  const circle = (r, colour) => disc(img, c, c, r, colour);
  if (style === "explosion" || style === "spark") {
    // overlapping puffs: white-hot and swelling, then the row's colour, then dark embers breaking
    // up; sparks fly out the whole time
    const grow = Math.min(1, t / 0.35), heatNow = Math.max(0, 1 - t * 1.6), size = style === "explosion" ? 0.42 : 0.3;
    const big = style === "explosion" ? 1 : 0.6;
    for (const [a, speed, s] of debris) {
      const r = S * size * 0.55 * speed * grow, rr = S * (s * 2.6 + 0.12) * (0.4 + 0.6 * grow) * big;
      disc(img, c + Math.cos(a) * r, c + Math.sin(a) * r, rr, hsv(hue - 0.04 * t, 0.95, 0.3 + 0.6 * (1 - t)));
    }
    for (const [a, speed, s] of debris) { // each puff's hotter middle
      const r = S * size * 0.45 * speed * grow, rr = S * (s * 2.6 + 0.12) * (0.4 + 0.6 * grow) * big * 0.55;
      disc(img, c + Math.cos(a) * r, c + Math.sin(a) * r, rr, hsv(hue + 0.06, 0.25 + 0.65 * t, 1 - 0.55 * t));
    }
    circle(S * size * 0.55 * heatNow * (0.4 + 0.6 * grow), hsv(hue + 0.08, 0.1, 1));
    debris.forEach(([a, speed], i) => {
      if (i % 2) return;
      const r = S * 0.47 * speed * t + S * size * 0.4, k = S * 0.03 * (1 - t) + 1;
      disc(img, c + Math.cos(a + 0.3) * r, c + Math.sin(a + 0.3) * r, k, hsv(hue + 0.05, 0.4, 1));
    });
    const [heat, thin] = fireballFade(t);
    img = burnOut(img, 0.3 + 0.7 * heat, thin, seed);
  } else if (style === "emp") { // electric sparks: short streaks rushing outward in a ring
    const R = S * (0.08 + 0.4 * (1 - (1 - t) ** 1.6)), next = rng(seed);
    for (let k = 0; k < 260; k++) {
      let a = next.uniform(0, TAU);
      const u = next.uniform(0.25, 1) ** 0.6; // more of them toward the rim
      const length = R * next.uniform(0.08, 0.28), r1 = R * u, r0 = Math.max(0, r1 - length);
      a += 0.04 * Math.sin(k + t * 9); // a crackle: each spark twitches as it goes
      const bright = next.uniform(0.55, 1) * (1 - 0.35 * t), w = Math.max(1, Math.round(S * next.choice([0.008, 0.011, 0.016])));
      line(img, [[c + Math.cos(a) * r0, c + Math.sin(a) * r0], [c + Math.cos(a) * r1, c + Math.sin(a) * r1]], hsv(hue, 0.25 + 0.4 * (1 - bright), bright), w);
    }
    circle(S * 0.07 * (1 - t) ** 3, hsv(hue, 0.1, 1)); // the flash where it went off
    if (t > 0.45) { const u = (t - 0.45) / 0.55; img = burnOut(img, 1 - 0.55 * u, 0.8 * u ** 1.2, seed, null, { grain: 8, radial: true }); }
  } else if (style === "warp") { // arms swirl in, flash, and swirl out
    const R = S * 0.46 * Math.sin(Math.PI * t);
    for (let k = 0; k < 3; k++) {
      const pts = [];
      for (let i = 0; i < 12; i++) {
        const u = i / 11, a = (k * TAU) / 3 + u * 2.4 + t * 4 * Math.PI;
        pts.push([c + Math.cos(a) * R * u, c + Math.sin(a) * R * u]);
      }
      line(img, pts, hsv(hue, 0.6, 1), Math.max(1, Math.floor(S * 0.04)));
    }
    circle(S * 0.12 * Math.sin(Math.PI * t), hsv(hue, 0.1, 1));
  } else if (style === "grow") { // repel: a ring that keeps growing, glow first, then thinning out
    const R = S * (0.1 + 0.37 * t);
    for (let i = 6; i > 0; i--) circle((R * i) / 6, hsv(hue, 0.6, (0.15 + 0.1 * i) * (1 - 0.8 * t)));
    ring(img, c, c, R, hsv(hue, 0.5, 1 - 0.3 * t), S * (0.06 - 0.035 * t) + 1);
  } else if (style === "rocket" || style === "puff") { // a flash, a glowing ball that swells, then smoke
    if (t < 0.08) {
      const r = S * (0.1 + 0.6 * t), w = Math.max(1, Math.floor(S * 0.03)), white = hsv(hue, 0.15, 1);
      line(img, [[c - r * 1.6, c], [c + r * 1.6, c]], white, w);
      line(img, [[c, c - r * 1.6], [c, c + r * 1.6]], white, w);
      circle(r * 0.5, hsv(hue, 0.1, 1));
    } else if (t < 0.45) {
      const R = S * (0.14 + 0.2 * ((t - 0.08) / 0.37));
      for (let i = 6; i > 0; i--) circle((R * i) / 6, hsv(hue, 0.2 + 0.1 * i, 1 - 0.06 * i));
    } else {
      const u = (t - 0.45) / 0.55, R = S * (0.34 + 0.12 * u); // starts where the ball ended, so it only grows
      ring(img, c, c, R, hsv(hue, 0.35 * (1 - u), 0.7 - 0.3 * u), R * 0.45);
      img = burnOut(img, 1 - 0.6 * u, 0.75 * u ** 1.3, seed, null, { deepen: -0.9 });
    }
  }
  return img;
}

/** Frame at time t in [0, 1] made from one drawing of the effect at its fullest (`img`, S x S): each
 * style moves it the way the stock animation moves. Fading is cooling and darkening, then breaking up
 * in patches, never holes punched at random. */
function burstFromDrawing(style, img, t, seed, ramp) {
  if (style === "explosion" || style === "spark") { // flash and bloom out, spread, then cool and burn out
    if (t < 0.35) { const u = t / 0.35; return whiten(scaled(img, 0.2 + 0.8 * (1 - (1 - u) ** 2)), 0.7 * (1 - u)); }
    const [heat, thin] = fireballFade(t);
    return burnOut(scaled(img, 1 + 0.2 * ((t - 0.35) / 0.65)), heat, thin, seed, ramp);
  }
  if (style === "emp") { // rushes outward, crackling (a small twitch every frame), then gone
    const out = whiten(rotate(scaled(img, 0.15 + 0.95 * t), (-1) ** Math.floor(t * 40) * 10), 0.5 * (1 - t) ** 2);
    if (t <= 0.4) return out;
    const u = (t - 0.4) / 0.6;
    return burnOut(out, 1 - 0.35 * u, 0.75 * Math.max(0, (u - 0.2) / 0.8) ** 0.9, seed, ramp, { grain: 8, radial: true });
  }
  if (style === "warp") { // swirls in from a point, flashes, and swirls out
    const k = Math.sin(Math.PI * t);
    return whiten(rotate(scaled(img, 0.1 + 0.9 * k), -t * 540), 0.5 * (1 - k));
  }
  if (style === "grow") // repel: only grows, thinning out
    return burnOut(scaled(img, 0.15 + 0.85 * t), 1 - 0.72 * t, 0.35 * Math.max(0, (t - 0.7) / 0.3), seed, ramp, { deepen: 0 });
  if (style === "rocket" || style === "puff") { // a flash, a swell, then smoke breaking up
    if (t < 0.1) return whiten(scaled(img, 0.3 + 2 * t), 0.8);
    if (t < 0.5) { const u = (t - 0.1) / 0.4; return whiten(scaled(img, 0.5 + 0.5 * u), 0.3 * (1 - u)); }
    const v = (t - 0.5) / 0.5; // smoke: dims steadily, thinning as it goes
    return burnOut(scaled(img, 1 + 0.15 * v), 0.75 - 0.6 * v, 0.75 * v ** 1.3, seed, ramp, { deepen: -0.9 });
  }
  return img;
}

// ---------------------------------------------------------------- a few colours, as the stock frames

/** A frame in a small palette of its own, as the stock frames are drawn: shades in clear steps, so
 * detail reads crisply at the game's size instead of as a smear. The colours cut (median cut) are the
 * ones the game shows, soft edges already darkened against its black, so the palette holds in the
 * game too; faint pixels (alpha under 40) are dropped and the rest made opaque. */
function fewColours(img, count = 20) {
  const n = img.w * img.h, px = [];
  for (let i = 0; i < n; i++) {
    const a = img.d[i * 4 + 3];
    if (a < 40) continue;
    const k = a / 255;
    px.push([img.d[i * 4] * k, img.d[i * 4 + 1] * k, img.d[i * 4 + 2] * k, i]);
  }
  const out = blank(img.w, img.h);
  if (!px.length) return out;
  const boxes = [px];
  while (boxes.length < count) {
    let pick = -1, span = 0, axis = 0;
    boxes.forEach((b, j) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let lo = Infinity, hi = -Infinity;
        for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
        if (hi - lo > span) { span = hi - lo; pick = j; axis = c; }
      }
    });
    if (pick < 0 || span < 1) break;
    const b = boxes[pick].sort((p, q) => p[axis] - q[axis]), mid = b.length >> 1;
    boxes.splice(pick, 1, b.slice(0, mid), b.slice(mid));
  }
  for (const b of boxes) {
    const mean = [0, 1, 2].map((c) => Math.round(b.reduce((s, p) => s + p[c], 0) / b.length));
    for (const p of b) out.d.set([...mean, 255], p[3] * 4);
  }
  return out;
}

// ---------------------------------------------------------------- the public part

/** Why a picture can't be the template for the effect `kind`, or null when it can. */
export function burstTemplateProblem(kind, pic) {
  const spec = BURSTS[kind];
  if (!spec) return `There is no effect called ${kind}.`;
  if (!pic || pic.width !== spec.width || pic.height !== spec.height)
    return `${BURST_LABELS[kind]} is ${spec.width}×${spec.height} pixels; this picture is ${pic ? `${pic.width}×${pic.height}` : "missing"}.`;
  return null;
}

/** A loaded picture as a template: pure black and clear pixels both made clear, as the game sees them. */
function asTemplate(pic) {
  const data = new Uint8ClampedArray(pic.data);
  for (let i = 0; i < data.length; i += 4) if (!data[i + 3] || (!data[i] && !data[i + 1] && !data[i + 2])) data.fill(0, i, i + 4);
  return { width: pic.width, height: pic.height, data };
}

function cellUsed(pic, x0, y0, side) {
  for (let y = y0; y < y0 + side; y++) for (let x = x0; x < x0 + side; x++) if (pic.data[(y * pic.width + x) * 4 + 3]) return true;
  return false;
}

function isPicture(p) {
  return p && p.width > 0 && p.height > 0 && p.data?.length === p.width * p.height * 4;
}

function make(kind, seed, picture, template) {
  checkSeed(seed);
  const spec = BURSTS[kind];
  if (!spec) throw new RangeError(`There is no effect called ${kind}.`);
  if (template) {
    const problem = burstTemplateProblem(kind, template);
    if (problem) throw new RangeError(problem);
    template = asTemplate(template);
  }
  const { side, style } = spec, cols = spec.width / side, rows = spec.height / side;
  const next = rng(seed);
  const animSeed = next.int(1_000_000);
  const debris = Array.from({ length: 14 }, () => [next.uniform(0, TAU), next.uniform(0.5, 1), next.uniform(0.04, 0.09)]);
  // each row its own animation (exhaust), in that row's colour; or one through every frame
  const runs = spec.perRow
    ? Array.from({ length: rows }, (_, r) => [Array.from({ length: cols }, (__, i) => r * cols + i), template ? peakHue(template, r * side, (r + 1) * side) : PLAIN_HUES[kind][r]])
    : [[Array.from({ length: cols * rows }, (_, i) => i), template ? peakHue(template, 0, spec.height) : PLAIN_HUES[kind][0]]];
  const shift = style === "explosion" ? next.uniform(-0.03, 0.03) : next.uniform(-0.08, 0.08); // fire stays fire
  const S = Math.min(side * 4, Math.max(side, MAX_DRAWN - (MAX_DRAWN % side)));
  const drawn = picture ? scaled(resize(fromPicture(picture), S), 0.92) : null;
  const baseHue = drawn ? hueOf(drawn) : null, firstHue = runs[0][1];
  const sheet = blank(spec.width, spec.height);
  for (let [frames, hue] of runs) {
    let look = drawn;
    // A drawing keeps its own colours; a later row (afterburners) moves as far round the colour
    // wheel from the first as the template's rows do, so the two still read apart.
    if (drawn && baseHue != null && hue != null && firstHue != null && hue !== firstHue) look = tint(drawn, baseHue + hue - firstHue, baseHue);
    hue = hue == null ? next() : hue + shift;
    const live = frames.filter((f) => !template || cellUsed(template, (f % cols) * side, Math.floor(f / cols) * side, side));
    const fire = !look && style === "explosion";
    const ramp = fire ? coolingRamp(fireball(S, hue, animSeed, debris, 0.6)) : look ? coolingRamp(look) : null;
    live.forEach((f, i) => {
      const t = i / Math.max(1, live.length - 1);
      let frame = look ? burstFromDrawing(style, look, t, animSeed, ramp)
        : fire ? explosion(S, hue, animSeed, debris, t, ramp)
        : burstFrame(style, S, hue, t, debris, animSeed);
      if (!look && !fire && style !== "emp") frame = blur(frame, S / 80); // smooth procedural shapes (not sparks)
      frame = fewColours(resize(frame, side));
      const x0 = (f % cols) * side, y0 = Math.floor(f / cols) * side;
      for (let y = 0; y < side; y++) sheet.d.set(frame.d.subarray(y * side * 4, (y + 1) * side * 4), ((y0 + y) * spec.width + x0) * 4);
    });
  }
  return encode(sheet);
}

/** The canvas as the game reads it: faint pixels dropped, the rest premultiplied against black and
 * opaque, and never pure black. */
function encode(img) {
  const data = new Uint8ClampedArray(img.w * img.h * 4);
  for (let i = 0; i < data.length; i += 4) {
    const a = img.d[i + 3];
    if (a < 40) continue;
    const k = a / 255, rgb = [0, 1, 2].map((c) => Math.round(clamp(img.d[i + c], 0, 255) * k));
    data.set(rgb.some(Boolean) ? rgb : [1, 1, 1], i);
    data[i + 3] = 255;
  }
  return { width: img.w, height: img.h, data };
}

/**
 * New procedural frames for the effect `kind` (a key of BURSTS) at its stock size. With a `template`
 * (the stock size; see burstTemplateProblem) the effect takes the template's colour and plays over
 * only the frames the template uses.
 */
export function freshBurst(kind, seed, template = null) {
  return make(kind, seed, null, template);
}

/**
 * The effect `kind` made from `picture` (any size: one drawing of the effect at its fullest), timed
 * the way the stock animation moves. A template works as for freshBurst.
 */
export function burstFromPicture(kind, seed, picture, template = null) {
  if (!isPicture(picture)) throw new RangeError("Load a picture of the effect.");
  return make(kind, seed, picture, template);
}
