// Ship Lab: a flat pixel drawing turned in 3D, or relit as a solid, keeping it the same drawing.
//
//   turn(pic, frames, axis, options?)   frames of the drawing making one full turn about an axis
//   relight(frames, strength?, depth?)  a ship's headings with a shine that slides across the hull
//   rotAxis(axis, angle)                the 3×3 turn about an axis
//   Relief                              the drawing as a lit solid, rendered at any turn
//
// The drawing becomes a solid (thick in the middle, rounded toward its outline; a ball if asked) with
// the same picture on the back. A frame turns it, keeps the front-most point per game pixel and lights
// it from a fixed light. Two rules keep the picture crisp:
//
// - every game pixel shows one source pixel: the one most of that pixel's samples land on;
// - it is drawn in that source pixel's own colour or a few lit or dark steps of it (snapped to another
//   of the drawing's colours when one is close), never a blend.
//
// Lighting is applied as the change from how the drawing is lit at rest, so the unturned frame is the
// source exactly.
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/relief.py), step for step. x is
// right, y down, z out of the picture. Pictures are { width, height, data } with straight RGBA bytes.
// Pure (no DOM), for node tests.

import { roundHalfEven } from "./palettes.js";

const DARK = [0.4, 0.56, 0.72, 0.86]; // darker steps: the colour times these
const LIGHT = [0.22, 0.45]; // lighter steps: this far toward white
export const LEVELS = [...DARK, 1, ...LIGHT.map((k) => 1 + 1.1 * k)];
const SNAP = 14; // a step this close (RGB distance) to a drawing colour becomes it
const LIGHT_DIR = [-0.45, -0.6, 0.66]; // up and to the left, toward the viewer
/** How strong a ship's shine is by default (0 none .. 1 strongest). */
export const SHINE = 0.6;

const f32 = (n) => new Float32Array(n);

/** Which pixels are drawn: opaque and not black. */
function maskOf(pic) {
  const m = new Uint8Array(pic.width * pic.height);
  for (let i = 0; i < m.length; i++) {
    const k = i * 4;
    m[i] = pic.data[k + 3] > 127 && Math.max(pic.data[k], pic.data[k + 1], pic.data[k + 2]) > 5 ? 1 : 0;
  }
  return m;
}

/** How many pixels in from the outline each inside pixel is (1 at the outline; 4-neighbours). */
function layers(mask, w, h) {
  const d = f32(w * h);
  let cur = mask.slice();
  let k = 0;
  for (;;) {
    let any = false;
    for (let i = 0; i < cur.length; i++) if (cur[i]) { any = true; break; }
    if (!any) return d;
    k++;
    const next = new Uint8Array(cur.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!cur[i]) continue;
        d[i] = k;
        next[i] = y > 0 && cur[i - w] && y < h - 1 && cur[i + w] && x > 0 && cur[i - 1] && x < w - 1 && cur[i + 1] ? 1 : 0;
      }
    cur = next;
  }
}

/** `n` passes of a small blur (centre twice, four neighbours once), edges repeated. */
function blur(a, w, h, n) {
  for (let p = 0; p < n; p++) {
    const out = f32(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const at = (yy, xx) => a[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
        out[y * w + x] = (at(y - 1, x) + at(y + 1, x) + at(y, x - 1) + at(y, x + 1) + 2 * a[y * w + x]) / 6;
      }
    a = out;
  }
  return a;
}

/** Bilinear upscale by `s` (pixel centres aligned, edges held), as a picture resize does. */
function up(a, w, h, s) {
  const W = w * s, H = h * s, out = f32(W * H);
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.min(h - 1, Math.max(0, (Y + 0.5) / s - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let X = 0; X < W; X++) {
      const fx = Math.min(w - 1, Math.max(0, (X + 0.5) / s - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      out[Y * W + X] = (a[y0 * w + x0] * (1 - tx) + a[y0 * w + x1] * tx) * (1 - ty) + (a[y1 * w + x0] * (1 - tx) + a[y1 * w + x1] * tx) * ty;
    }
  }
  return out;
}

/** [d/dy, d/dx]: central differences inside, one-sided at the edges. */
function gradient(a, w, h) {
  const gy = f32(w * h), gx = f32(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      gy[i] = h < 2 ? 0 : y === 0 ? a[i + w] - a[i] : y === h - 1 ? a[i] - a[i - w] : (a[i + w] - a[i - w]) / 2;
      gx[i] = w < 2 ? 0 : x === 0 ? a[i + 1] - a[i] : x === w - 1 ? a[i] - a[i - 1] : (a[i + 1] - a[i - 1]) / 2;
    }
  return [gy, gx];
}

const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function lights() {
  const L = norm3(LIGHT_DIR), V = [0, 0, 1];
  return [L, norm3([L[0] + V[0], L[1] + V[1], L[2] + V[2]]), V];
}
const [LL, LH, LV] = lights();

/** How brightly a surface facing `n` is lit: diffuse, a highlight and a sky band. */
function shadeOf(n, metal, shine = 0.6) {
  const diffuse = Math.min(1, Math.max(0, dot(n, LL)));
  const spec = Math.min(1, Math.max(0, dot(n, LH))) ** 24;
  const nv = dot(n, LV), rx = 2 * nv * n[0] - LV[0], ry = 2 * nv * n[1] - LV[1];
  const sky = Math.min(1, Math.max(0, 1 - Math.abs(ry + 0.35 + 0.25 * rx) * 2.2)) ** 2;
  return 0.75 * diffuse + shine * spec + metal * sky;
}

/**
 * Each pixel's colour at each of LEVELS (pixel × step × rgb, flat), snapped to `palette` (the
 * drawing's own colours) where a step comes close to one.
 */
export function ramps(pic, palette = null) {
  const n = pic.width * pic.height, steps = LEVELS.length, out = new Uint8Array(n * steps * 3);
  if (!palette) {
    const m = maskOf(pic), seen = new Map();
    for (let i = 0; i < n; i++) if (m[i]) {
      const c = [pic.data[i * 4], pic.data[i * 4 + 1], pic.data[i * 4 + 2]];
      seen.set((c[0] << 16) | (c[1] << 8) | c[2], c);
    }
    palette = [...seen.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  }
  const step = new Float32Array(3);
  for (let i = 0; i < n; i++) {
    const c = [pic.data[i * 4], pic.data[i * 4 + 1], pic.data[i * 4 + 2]];
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < 3; k++) step[k] = s < 4 ? c[k] * DARK[s] : s === 4 ? c[k] : c[k] + (255 - c[k]) * LIGHT[s - 5];
      let best = -1, bd = Infinity;
      palette.forEach((p, j) => {
        const d = Math.hypot(step[0] - p[0], step[1] - p[1], step[2] - p[2]);
        if (d < bd) { bd = d; best = j; }
      });
      for (let k = 0; k < 3; k++) {
        const v = best >= 0 && bd < SNAP ? palette[best][k] : step[k];
        out[(i * steps + s) * 3 + k] = Math.max(0, Math.min(255, roundHalfEven(v)));
      }
    }
  }
  return out;
}

const stepOf = (level) => {
  let best = 0, bd = Infinity;
  LEVELS.forEach((l, i) => { const d = Math.abs(level - l); if (d < bd) { bd = d; best = i; } });
  return best;
};

/** The 3×3 matrix turning `angle` radians about `axis` (right-handed, x right, y down, z out). */
export function rotAxis(axis, angle) {
  const [x, y, z] = norm3(axis), c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/** A drawing as a lit solid. `depth` is its thickness as a share of its size. */
export class Relief {
  /**
   * `back` "x" or "y": the back shows the drawing flipped about that axis, so after half a turn about
   * it the picture reads upright and lit as drawn (otherwise the back is the drawing seen through).
   */
  constructor(pic, { scale = 4, depth = 0.3, sphere = false, back = null } = {}) {
    const w = pic.width, h = pic.height, s = scale;
    this.w = w; this.h = h; this.s = s;
    this.src = pic; this.rim = null;
    let mask = maskOf(pic);
    if (sphere) { // a rock's dark outline belongs to its silhouette: turn the inside, redraw the outline
      const lay = layers(mask, w, h), rim = mask.map((m, i) => (m && lay[i] <= 1 ? 1 : 0));
      let inner = 0;
      mask.forEach((m, i) => { if (m && !rim[i]) inner++; });
      if (inner >= 4) {
        this.rim = rim;
        const chans = [[], [], []];
        rim.forEach((r, i) => { if (r) for (let k = 0; k < 3; k++) chans[k].push(pic.data[i * 4 + k]); });
        this.rimColour = chans.map((v) => {
          v.sort((a, b) => a - b);
          const m = v.length >> 1;
          return Math.floor(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2);
        });
        mask = mask.map((m, i) => (m && !rim[i] ? 1 : 0));
      }
    }
    const d = layers(mask, w, h);
    let dmax = 0;
    for (const v of d) if (v > dmax) dmax = v;
    const big = (depth * Math.max(h, w)) / 2;
    let height = f32(w * h);
    for (let i = 0; i < w * h; i++) {
      const u = d[i] / Math.max(1, dmax);
      height[i] = (sphere ? big * Math.min(1, Math.max(0, 1 - (1 - u) ** 2)) ** 0.75 : big * Math.sqrt(u)) * mask[i];
    }
    height = blur(height, w, h, 2);
    for (let i = 0; i < w * h; i++) height[i] = Math.max(height[i], 0.5) * mask[i];
    const W = w * s, Hh = h * s;
    const M = new Uint8Array(W * Hh), Mf = f32(W * Hh);
    for (let Y = 0; Y < Hh; Y++) for (let X = 0; X < W; X++) Mf[Y * W + X] = M[Y * W + X] = mask[((Y / s) | 0) * w + ((X / s) | 0)];
    const U = up(height, w, h, s), H = f32(W * Hh);
    for (let i = 0; i < W * Hh; i++) H[i] = Math.max(U[i] * s, 0.5) * M[i];
    const [gy, gx] = gradient(blur(H, W, Hh, 2), W, Hh);
    const [my, mx] = gradient(blur(Mf, W, Hh, 3), W, Hh);
    const lay = layers(mask, w, h);
    const P = [], N = [], ids = [], rest = [], bias = [];
    const push = (p, n, id, r, b) => { P.push(p); N.push(n); ids.push(id); rest.push(r); bias.push(b); };
    const samples = [];
    for (let Y = 0; Y < Hh; Y++) for (let X = 0; X < W; X++) if (M[Y * W + X]) samples.push(Y * W + X);
    const info = samples.map((I) => {
      const sy = (I / W) | 0, sx = I % W, sid = ((sy / s) | 0) * w + ((sx / s) | 0);
      const nf = norm3([-gx[I], -gy[I], 1]);
      return { I, sy, sx, sid, px: sx - (W - 1) / 2, py: sy - (Hh - 1) / 2, hz: H[I], nf, nb: [nf[0], nf[1], -nf[2]] };
    });
    for (const q of info) push([q.px, q.py, q.hz], q.nf, q.sid, q.nf, 0);
    for (const q of info) {
      let bid = q.sid, brest = q.nf;
      if (back === "x" || back === "y") {
        const fy = back === "x" ? h - 1 - ((q.sy / s) | 0) : (q.sy / s) | 0;
        const fx = back === "x" ? (q.sx / s) | 0 : w - 1 - ((q.sx / s) | 0);
        if (mask[fy * w + fx]) bid = fy * w + fx;
        brest = back === "x" ? [q.nf[0], -q.nf[1], q.nf[2]] : [-q.nf[0], q.nf[1], q.nf[2]];
      }
      push([q.px, q.py, -q.hz], q.nb, bid, brest, 0);
    }
    const onRim = (q) => lay[((q.sy / s) | 0) * w + ((q.sx / s) | 0)] <= 1;
    if (!sphere) // a wall from back to front along the outline
      for (const q of info) {
        if (!onRim(q)) continue;
        const k = Math.max(1, Math.ceil((2 * q.hz) / 0.75));
        let sn = [-mx[q.I], -my[q.I], 0];
        const ln = Math.hypot(sn[0], sn[1]);
        sn = ln > 1e-6 ? [sn[0] / ln, sn[1] / ln, 0] : [0, 0, 1];
        for (let o = 0; o < k; o++) push([q.px, q.py, -q.hz + (o + 0.5) * ((2 * q.hz) / k)], sn, q.sid, q.nf, -0.12);
      }
    // walls where the surface drops steeply, so a turned view never sees through it
    const steepRuns = [];
    for (const q of info) {
      const at = (Y, X) => (Y < 0 || X < 0 || Y >= Hh || X >= W ? 0 : H[Y * W + X]);
      const low = Math.min(at(q.sy - 1, q.sx), at(q.sy + 1, q.sx), at(q.sy, q.sx - 1), at(q.sy, q.sx + 1));
      if (!(q.hz - low > 1 && (sphere || !onRim(q)))) continue; // a slab's rim has its wall
      const k = Math.ceil((q.hz - low) / 0.75);
      for (let o = 0; o < k; o++) {
        const z = low + (o + 0.5) * ((q.hz - low) / k);
        // down the wall the texture carries on outward (as a rock's side would), not one pixel smeared
        const ln = Math.max(Math.hypot(q.nf[0], q.nf[1]), 1e-6), step = (q.hz - z) / s;
        const qx = Math.min(w - 1, Math.max(0, roundHalfEven(q.sx / s + (q.nf[0] / ln) * step)));
        const qy = Math.min(h - 1, Math.max(0, roundHalfEven(q.sy / s + (q.nf[1] / ln) * step)));
        steepRuns.push([q, z, mask[qy * w + qx] ? qy * w + qx : q.sid]);
      }
    }
    for (const [q, z, wid] of steepRuns) push([q.px, q.py, z], q.nf, wid, q.nf, 0);
    for (const [q, z, wid] of steepRuns) push([q.px, q.py, -z], q.nb, wid, q.nf, 0);
    this.pts = P; this.nrm = N; this.ids = ids; this.rest = rest; this.bias = bias;
    this.ramps = ramps(pic);
  }

  /** The solid turned by `rot` (3×3), lit, as a picture the drawing's size. */
  render(rot, { metal = 0.35, gain = 0.6, shine = 0.6, brightest = 9 } = {}) {
    const { s, w, h } = this, W = w * s, H = h * s, n = this.pts.length;
    const mul = (v) => [dot(rot[0], v), dot(rot[1], v), dot(rot[2], v)];
    const X = new Int32Array(n), Y = new Int32Array(n), Z = f32(n), lv = f32(n);
    for (let i = 0; i < n; i++) {
      const p = mul(this.pts[i]), nn = mul(this.nrm[i]);
      lv[i] = Math.min(1 + gain * (shadeOf(nn, metal, shine) - shadeOf(this.rest[i], metal, shine)), brightest) + this.bias[i];
      X[i] = roundHalfEven(p[0] + (W - 1) / 2);
      Y[i] = roundHalfEven(p[1] + (H - 1) / 2);
      Z[i] = p[2];
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Z[a] - Z[b] || a - b); // far first: the near one wins
    const idb = new Int32Array(W * H).fill(-1), lvb = f32(W * H);
    // each point where it lands, then the holes a turn opens filled from neighbours
    for (const [dy, dx, holes] of [[0, 0, false], [0, 1, true], [1, 0, true], [1, 1, true]]) {
      const empty = holes ? idb.map((v) => (v < 0 ? 1 : 0)) : null;
      for (const o of order) {
        const xx = X[o] + dx, yy = Y[o] + dy;
        if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
        const k = yy * W + xx;
        if (holes && !empty[k]) continue;
        idb[k] = this.ids[o];
        lvb[k] = lv[o];
      }
    }
    const identity = rot.every((r, i) => r.every((v, j) => Math.abs(v - (i === j ? 1 : 0)) <= 1e-6));
    const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    const steps = LEVELS.length, ss = s * s, blk = new Int32Array(ss), lvk = f32(ss);
    // one source pixel per game pixel: the one most of its samples show
    for (let gy = 0; gy < h; gy++)
      for (let gx = 0; gx < w; gx++) {
        let valid = 0;
        for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) {
          const k = (gy * s + a) * W + gx * s + b;
          blk[a * s + b] = idb[k]; lvk[a * s + b] = lvb[k];
          if (idb[k] >= 0) valid++;
        }
        let bestAt = 0, bestCount = -1;
        for (let i = 0; i < ss; i++) {
          let c = 0;
          if (blk[i] >= 0) for (let j = 0; j < ss; j++) if (blk[j] === blk[i]) c++;
          if (c > bestCount) { bestCount = c; bestAt = i; }
        }
        const win = blk[bestAt];
        if (!(valid * 2 >= ss && win >= 0)) continue;
        let sum = 0, cnt = 0;
        for (let i = 0; i < ss; i++) if (blk[i] === win) { sum += lvk[i]; cnt++; }
        const st = stepOf(sum / Math.max(1, cnt)), o = (gy * w + gx) * 4, r = (win * steps + st) * 3;
        out.data.set([this.ramps[r], this.ramps[r + 1], this.ramps[r + 2], 255], o);
      }
    if (identity) { // unturned is the source
      if (this.rim) return { width: w, height: h, data: new Uint8ClampedArray(this.src.data) };
      return out;
    }
    // pinholes (a steep part turned toward the viewer gets few samples): a gap with opaque pixels on
    // most sides takes the colour of one of them
    const nbrs = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dy || dx) nbrs.push([dy, dx]);
    for (let pass = 0; pass < 2; pass++) {
      const snap = new Uint8ClampedArray(out.data), opaque = (y, x) => y >= 0 && x >= 0 && y < h && x < w && snap[(y * w + x) * 4 + 3] > 0;
      let any = false;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (opaque(y, x)) continue;
          if (nbrs.filter(([dy, dx]) => opaque(y + dy, x + dx)).length < 6) continue;
          any = true;
          const [dy, dx] = nbrs.find(([dy, dx]) => opaque(y + dy, x + dx));
          const k = ((y + dy) * w + x + dx) * 4;
          out.data.set(snap.subarray(k, k + 4), (y * w + x) * 4);
        }
      if (!any) break;
    }
    if (this.rim) { // the outline around this frame's silhouette, in the drawing's rim colours
      const a = (y, x) => y >= 0 && x >= 0 && y < h && x < w && out.data[(y * w + x) * 4 + 3] > 0;
      const ring = [];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (!a(y, x) && nbrs.some(([dy, dx]) => a(y + dy, x + dx))) ring.push(y * w + x);
      for (const i of ring) {
        if (this.rim[i]) out.data.set(this.src.data.subarray(i * 4, i * 4 + 4), i * 4); // its own outline pixel
        else out.data.set([...this.rimColour, 255], i * 4);
      }
    }
    return out;
  }
}

/**
 * `frames` pictures of `pic` making one full turn about `axis` (x right, y down, z out), as a solid
 * `depth` of its size thick in the middle and rounded toward its outline (or a ball).
 */
export function turn(pic, frames, axis, { depth = 0.3, metal = 0.5, gain = 0.6, sphere = false, shine = 0.6, brightest = 9 } = {}) {
  const back = sphere ? (Math.abs(axis[1]) >= Math.abs(axis[0]) ? "y" : "x") : null; // rocks: the far side reads upright
  const rel = new Relief(pic, { depth, sphere, back });
  return Array.from({ length: frames }, (_, f) => rel.render(rotAxis(axis, (2 * Math.PI * f) / frames), { metal, gain, shine, brightest }));
}

/**
 * A ship's headings (frame i turned i/len clockwise) with a shine: a small, bright highlight from a
 * light that stays put, so it slides across the hull as the ship turns. Only the pixels the highlight
 * falls on change, in their own colour: brighter and more vivid in its hue, near white only at the
 * very brightest point. `strength` (0..1) sets how big and bright it is; 0 is none.
 */
export function relight(frames, strength = SHINE, depth = 0.3) {
  strength = Math.min(1, Math.max(0, Number(strength)));
  const power = 150 - 90 * strength; // a stronger shine spreads a little wider
  return frames.map((pic) => {
    const w = pic.width, h = pic.height, n = w * h, res = new Uint8ClampedArray(pic.data);
    const mask = maskOf(pic);
    if (!mask.some(Boolean) || strength <= 0) return { width: w, height: h, data: res };
    const d = layers(mask, w, h);
    let dmax = 0, lumSum = 0, cnt = 0;
    const lum = f32(n);
    for (let i = 0; i < n; i++) {
      if (d[i] > dmax) dmax = d[i];
      lum[i] = (pic.data[i * 4] + pic.data[i * 4 + 1] + pic.data[i * 4 + 2]) / 3 / 255;
      if (mask[i]) { lumSum += lum[i]; cnt++; }
    }
    const mean = lumSum / cnt;
    // the hull: thick along its middle, plus a little from the drawing's own light and dark panels so
    // raised plates catch the light first
    let height = f32(n);
    for (let i = 0; i < n; i++) height[i] = ((depth * Math.max(w, h)) / 2 * Math.sqrt(d[i] / dmax) + 0.8 * (lum[i] - mean)) * mask[i];
    height = blur(height, w, h, 2);
    for (let i = 0; i < n; i++) height[i] *= mask[i];
    const [gy, gx] = gradient(height, w, h);
    for (let i = 0; i < n; i++) {
      const c = [pic.data[i * 4], pic.data[i * 4 + 1], pic.data[i * 4 + 2]], top = Math.max(c[0], c[1], c[2], 1);
      if (!mask[i] || top < 60) continue; // dark outlines and gaps don't shine
      const spec = Math.min(1, Math.max(0, dot(norm3([-gx[i], -gy[i], 1]), LH))) ** power;
      // the pixel's own colour made brighter, but never more than so much
      const lit = c.map((v) => v * Math.min(255 / top, 1.25 + 0.5 * strength));
      const hot = lit.map((v) => v + (255 - v) * (0.15 + 0.45 * strength));
      const col = spec >= 0.75 ? hot : spec >= 0.3 ? lit : null;
      if (col) for (let k = 0; k < 3; k++) res[i * 4 + k] = Math.max(0, Math.min(255, roundHalfEven(col[k])));
    }
    return { width: w, height: h, data: res };
  });
}
