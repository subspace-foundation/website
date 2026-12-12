// Ship Lab: map art (the space station, the wormhole, the goal and bricks) made from a drawing, in
// the browser; the asteroids (over1–over3) come with the turning tools.
//
//   MAPART                               each sheet's layout (frames, rows, what each row is)
//   mapArtFromPicture(kind, picture, template?)
//                                        the sheet made from one drawing: the station and the
//                                        wormhole turn through every frame as one animation, keeping
//                                        the drawing's colours; the goal and bricks glow in place,
//                                        the drawing coloured as the enemy's half and then yours
//
// Map art has no procedural look of its own in the Dare generator either: it is recoloured (graphics.js
// recolor, any sheet), made from a drawing (here) or drawn from a description (the Ship Lab worker).
// With a template (a sheet of the stock size the user loads) the goal and bricks take its rows'
// colours and empty rows stay empty.
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/graphics.py: SHEETS over1–over5,
// goal, wall; new_sprites with a drawing). What each sheet means comes from the game client (oss-client
// view.rs): over1..over5 are drawn as asteroids, a space station and a wormhole, each one animation
// through all of its frames; the goal and bricks are the enemy's half, then your team's. No art is copied.
//
// Pictures are { width, height, data } with straight RGBA bytes; black is see-through in the game, so
// drawn pixels are never pure black. Pure (no DOM), for node tests.

/** Each map art sheet: frame size, frames per row, rows (role per row), how it moves, stock size (sheets.rs). */
export const MAPART = {
  over1: { cell: 16, frames: 15, rows: ["item", "item"], continuous: true, keepColour: true, rock: true },
  over2: { cell: 32, frames: 10, rows: ["item", "item", "item"], continuous: true, keepColour: true, rock: true },
  over3: { cell: 16, frames: 15, rows: ["item", "item"], continuous: true, keepColour: true, rock: true },
  over4: { cell: 96, frames: 5, rows: ["item", "item"], continuous: true, keepColour: true },
  over5: { cell: 80, frames: 4, rows: ["item", "item", "item", "item", "item", "item"], continuous: true, keepColour: true },
  goal: { cell: 16, frames: 9, rows: ["enemy", "own"], anim: "glow" },
  wall: { cell: 16, frames: 10, rows: ["enemy", "own"], anim: "glow", full: true },
};
for (const s of Object.values(MAPART)) {
  s.width = s.cell * s.frames;
  s.height = s.cell * s.rows.length;
  s.anim ??= "spin";
}

export const MAPART_LABELS = {
  over1: "Small asteroid", over2: "Large asteroid", over3: "Small asteroid 2", over4: "Space station",
  over5: "Wormhole", goal: "Goal", wall: "Bricks",
};

/** Kinds made from a drawing here (the asteroids tumble as solids: that comes with the turning tools). */
export const FROM_PICTURE = Object.keys(MAPART).filter((k) => !MAPART[k].rock);

// The two teams' colours when there is no template: theirs red, yours blue.
const TEAM_HUES = { enemy: 0.0, own: 0.6 };
const SUPER = 4;
const TAU = 2 * Math.PI;

// ---------------------------------------------------------------- numbers and colours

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
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

// ---------------------------------------------------------------- canvases (straight RGBA floats)

const blank = (w, h = w) => ({ w, h, d: new Float32Array(w * h * 4) });

function fromPicture(pic) {
  const img = blank(pic.width, pic.height);
  for (let i = 0; i < pic.data.length; i += 4) {
    const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2], a = pic.data[i + 3];
    if (a && (r || g || b)) img.d.set([r, g, b, a], i);
  }
  return img;
}

/** Bilinear, premultiplied sample at (x, y) (pixel centres at +0.5). */
function sample(img, x, y, out) {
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

function remap(img, from) {
  const out = blank(img.w, img.h), s = [0, 0, 0, 0];
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const [sx, sy] = from(x + 0.5, y + 0.5);
      sample(img, sx, sy, s);
      if (s[3] > 0) out.d.set([s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3]], (y * img.w + x) * 4);
    }
  return out;
}

const scaled = (img, k) => remap(img, (x, y) => [img.w / 2 + (x - img.w / 2) / k, img.h / 2 + (y - img.h / 2) / k]);

/** Turned `deg` degrees clockwise about the centre (as the game's frames turn). */
function rotate(img, deg) {
  const a = (-deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = img.w / 2, cy = img.h / 2;
  return remap(img, (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

/** Averaged (premultiplied) to w x h, covering every source pixel. */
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

function shade(img, k) {
  const out = { w: img.w, h: img.h, d: img.d.slice() };
  for (let i = 0; i < out.d.length; i += 4) for (let c = 0; c < 3; c++) out.d[i + c] = Math.min(255, out.d[i + c] * k);
  return out;
}

/** Turned to `hue`: shifted when it has a colour (base), coloured in when it is grey. */
function tint(img, hue, base) {
  const out = { w: img.w, h: img.h, d: img.d.slice() };
  for (let i = 0; i < out.d.length; i += 4) {
    if (!out.d[i + 3]) continue;
    const [h, s, v] = rgbToHsv(out.d[i] / 255, out.d[i + 1] / 255, out.d[i + 2] / 255);
    const rgb = base == null ? hsvToRgb(mod1(hue), clamp01(Math.max(s, 0.55)), v) : hsvToRgb(mod1(h + hue - base), s, v);
    out.d.set(rgb.map((c) => c * 255), i);
  }
  return out;
}

function hueOf(img) {
  let sx = 0, sy = 0, wsum = 0;
  for (let i = 0; i < img.d.length; i += 4) {
    if (!img.d[i + 3]) continue;
    const [h, s, v] = rgbToHsv(img.d[i] / 255, img.d[i + 1] / 255, img.d[i + 2] / 255), w = s * v;
    sx += Math.cos(h * TAU) * w; sy += Math.sin(h * TAU) * w; wsum += w;
  }
  return wsum < 0.5 ? null : mod1(Math.atan2(sy, sx) / TAU);
}

/** The main hue of a band of a picture's rows, or null when grey; undefined when the band is empty. */
function bandHue(pic, y0, y1) {
  let sx = 0, sy = 0, wsum = 0, any = false;
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < pic.width; x++) {
      const k = (y * pic.width + x) * 4;
      if (!pic.data[k + 3]) continue;
      any = true;
      const [h, s, v] = rgbToHsv(pic.data[k] / 255, pic.data[k + 1] / 255, pic.data[k + 2] / 255), w = s * v ** 3;
      sx += Math.cos(h * TAU) * w; sy += Math.sin(h * TAU) * w; wsum += w;
    }
  if (!any) return undefined;
  return wsum < 0.05 ? null : mod1(Math.atan2(sy, sx) / TAU);
}

// ---------------------------------------------------------------- the public part

/** Why a picture can't be the template for the map art `kind`, or null when it can. */
export function mapArtTemplateProblem(kind, pic) {
  const spec = MAPART[kind];
  if (!spec) return `There is no map art called ${kind}.`;
  if (!pic || pic.width !== spec.width || pic.height !== spec.height)
    return `${MAPART_LABELS[kind]} is ${spec.width}×${spec.height} pixels; this picture is ${pic ? `${pic.width}×${pic.height}` : "missing"}.`;
  return null;
}

function asTemplate(pic) {
  const data = new Uint8ClampedArray(pic.data);
  for (let i = 0; i < data.length; i += 4) if (!data[i + 3] || (!data[i] && !data[i + 1] && !data[i + 2])) data.fill(0, i, i + 4);
  return { width: pic.width, height: pic.height, data };
}

/**
 * The sheet for the map art `kind` made from `picture` (any size: one drawing of it). The station and
 * the wormhole keep the drawing's colours and turn through every frame as one animation; the goal and
 * bricks glow in place, coloured as each team's half (from the template's rows when there is one).
 */
export function mapArtFromPicture(kind, picture, template = null) {
  const spec = MAPART[kind];
  if (!spec) throw new RangeError(`There is no map art called ${kind}.`);
  if (spec.rock) throw new RangeError(`${MAPART_LABELS[kind]} tumbles as a solid rock: make it with the turning tools.`);
  if (!picture || !(picture.width > 0) || picture.data?.length !== picture.width * picture.height * 4) throw new RangeError("Load a picture of it.");
  if (template) {
    const problem = mapArtTemplateProblem(kind, template);
    if (problem) throw new RangeError(problem);
    template = asTemplate(template);
  }
  const side = spec.cell, S = Math.min(side * SUPER, 192 - (192 % side) || side);
  let drawn = resize(fromPicture(picture), S);
  if (!spec.full) drawn = scaled(drawn, 0.92);
  const base = hueOf(drawn);
  const out = blank(spec.width, spec.height), rows = spec.rows.length;
  spec.rows.forEach((role, r) => {
    let hue = TEAM_HUES[role];
    if (template) {
      const h = bandHue(template, r * side, (r + 1) * side);
      if (h === undefined) return; // an empty template row stays empty
      if (h !== null) hue = h;
    }
    const body = spec.keepColour ? drawn : tint(drawn, hue, base);
    for (let col = 0; col < spec.frames; col++) {
      const t = spec.continuous ? (r * spec.frames + col) / (rows * spec.frames) : col / spec.frames;
      const frame = spec.anim === "glow" ? shade(body, 0.8 + 0.2 * Math.sin(t * TAU)) : rotate(body, t * 360);
      const small = resize(frame, side);
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const k = (y * side + x) * 4;
          out.d.set(small.d.subarray(k, k + 4), ((r * side + y) * spec.width + col * side + x) * 4);
        }
    }
  });
  return encode(out);
}

/** As the game reads it: faint pixels dropped, the rest premultiplied against black, opaque, never pure black. */
function encode(img) {
  const data = new Uint8ClampedArray(img.w * img.h * 4);
  for (let i = 0; i < data.length; i += 4) {
    const a = img.d[i + 3];
    if (a < 40) continue;
    const k = a / 255, rgb = [0, 1, 2].map((c) => Math.round(Math.min(255, img.d[i + c]) * k));
    data.set(rgb.some(Boolean) ? rgb : [1, 1, 1], i);
    data[i + 3] = 255;
  }
  return { width: img.w, height: img.h, data };
}
