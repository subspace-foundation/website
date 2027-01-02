// Where a design's elements sit on a screen, as boxes: what the stage's still frame outlines until
// the live client draws the real thing, and what tells you an element would leave the screen at
// some size and UI scale. It follows the runtime's placing (anchor, offset, align, groups) but
// draws nothing itself: no imitation renderer. Text without a grid font is measured roughly,
// since only the client knows its own font; those boxes say `rough`. No DOM here.

import { withDefaults } from "./bind.js";
import { madePanel } from "./design.js";

const ANCHOR = {
  "top-left": [0, 0], top: [0.5, 0], "top-right": [1, 0], left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5],
  "bottom-left": [0, 1], bottom: [0.5, 1], "bottom-right": [1, 1],
};

/** The screens the stage offers: the window's pixels and the player's UI scale. */
export const SCREENS = [
  { id: "1280x720", label: "1280 × 720 · scale 1", width: 1280, height: 720, scale: 1 },
  { id: "1920x1080", label: "1920 × 1080 · scale 1", width: 1920, height: 1080, scale: 1 },
  { id: "1280x720@2", label: "1280 × 720 · scale 2", width: 1280, height: 720, scale: 2 },
  { id: "2560x1440@2", label: "2560 × 1440 · scale 2", width: 2560, height: 1440, scale: 2 },
];

const ROUGH_CHAR = 8, ROUGH_LINE = 16;
// A token as the runtime's fill takes it ({name} or {name:format}, the name ASCII letters, digits
// and _ . -), so a { that starts none, and the } after it, are drawn as typed.
const TOKEN = /\{[A-Za-z0-9_.-]+:?[A-Za-z]*\}/g;
const NAME_TOKEN = /\{event\.[A-Za-z0-9_.-]*name:?[A-Za-z]*\}/g;

const whole = (v, lo, hi, dflt) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : dflt);

/**
 * Where a group's HUD panel (runtime 1.8.0) asks to start on a screen of width × height HUD units:
 * { x, y, w, h, fx, fy }. As the client places a panel's default: the group's anchor with its x
 * and y as the offset, then kept on screen. The client also moves a default clear of its own HUD
 * parts, which differ between clients, so that last step isn't here. `g` has its look values at
 * their defaults.
 */
export function panelRect(g, width, height) {
  const [fx, fy] = ANCHOR[g.anchor || "top-left"] || ANCHOR["top-left"];
  const w = Math.min(whole(g.panel?.w, 8, 1000, 64), Math.floor(width)), h = Math.min(whole(g.panel?.h, 8, 1000, 24), Math.floor(height));
  const dx = whole(g.x, -1000, 1000, 0), dy = whole(g.y, -1000, 1000, 0);
  const place = (f, size, room, d) => (f === 0 ? d : f === 0.5 ? Math.floor((room - size) / 2) + d : room - size + d);
  const x = Math.min(Math.max(place(fx, w, Math.floor(width), dx), 0), Math.floor(width) - w);
  const y = Math.min(Math.max(place(fy, h, Math.floor(height), dy), 0), Math.floor(height) - h);
  return { x, y, w, h, fx, fy };
}

/**
 * Boxes for every element, in HUD units for a screen of `width` × `height` HUD units:
 * [{ id, layer, kind, x, y, w, h, rough, line? }]. World and under elements are placed about the
 * middle of the screen, where your ship is. `images` maps an image path to { width, height }.
 */
// A number as the runtime reads one (tonumber): a number, or text that is one; else undefined.
const num = (v) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

export function layoutBoxes(design, { width, height, images = {} }) {
  // A value from the look is laid out at its default (the setting's, written beside it).
  const els = withDefaults(design).elements || [];
  const kids = new Map();
  for (const e of els) if (e.parent) (kids.get(e.parent) ?? kids.set(e.parent, []).get(e.parent)).push(e);
  const out = [];
  const one = (e, baseX, baseY, fx, fy, layer) => {
    const x = baseX + (e.x || 0), y = baseY + (e.y || 0);
    if (e.kind === "group") {
      for (const c of kids.get(e.id) || []) one(c, x, y, fx, fy, layer);
      return;
    }
    const o = e.opts || {};
    const s = o.scale ?? 1;
    let w = e.w || 0, h = e.h || 0, rough = false;
    let left, top;
    if (e.kind === "text") {
      const text = String(e.text ?? "").replace(TOKEN, "00");
      const font = o.font && images[o.font];
      let lh = ROUGH_LINE; // as the runtime lifts text: a font's line height at its scale, else 16
      if (font) {
        const cw = Math.floor(font.width / 16), ch = Math.floor(font.height / 6);
        w = [...text].length * (o.font_advance || cw) * s;
        h = lh = ch * s;
      } else {
        w = [...text].length * ROUGH_CHAR * s;
        h = ROUGH_LINE * s;
        rough = true;
      }
      const align = o.align || (fx === 0.5 ? "center" : fx === 1 ? "right" : "left");
      left = x - (align === "center" ? w / 2 : align === "right" ? w : 0);
      top = y - fy * lh;
    } else if (e.kind === "feed") {
      // Its box: its lines' height, and as wide as a line of sample names, roughly.
      const f = e.feed || {};
      const lines = Math.min(6, Math.max(1, Math.floor(f.max ?? 5)));
      const gap = Math.min(64, Math.max(8, f.gap ?? 18));
      const sample = (Array.isArray(f.line) ? f.line : []).slice(0, 3).map((p) => String(p?.text ?? "").replace(NAME_TOKEN, "Pilot").replace(TOKEN, "00")).join("");
      w = [...sample].length * (o.font_advance || ROUGH_CHAR) * s;
      h = lines * gap;
      rough = true;
      const align = o.align || (fx === 0.5 ? "center" : fx === 1 ? "right" : "left");
      left = x - (align === "center" ? w / 2 : align === "right" ? w : 0);
      top = y - fy * h;
    } else if (e.kind === "line") {
      const x2 = baseX + (e.x2 || 0), y2 = baseY + (e.y2 || 0);
      out.push({ id: e.id, layer, kind: e.kind, x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x2 - x), h: Math.abs(y2 - y),
        rough: false, line: [x, y, x2, y2] });
      return;
    } else {
      if (e.kind === "image" && (!w || !h)) {
        const img = images[e.asset];
        // A frame is a list, { x, y, w, h }; anything else is the whole image, as the runtime takes it.
        const src = Array.isArray(o.src) ? o.src : null;
        const iw = src ? num(src[2]) : img?.width, ih = src ? num(src[3]) : img?.height;
        if (!w) w = iw || 32;
        if (!h) h = ih || 32;
        // A guess, where the size comes from neither the image nor a frame's numbers.
        rough = src ? iw === undefined || ih === undefined : !img;
      }
      left = x - fx * w;
      top = y - fy * h;
      if (s !== 1) {
        // A pivot is two numbers, { px, py }; one that isn't a number (written by hand) is the
        // middle on that axis, and a pivot that isn't a list the middle on both, as the runtime takes it.
        const pivot = Array.isArray(o.pivot) ? o.pivot : [];
        const px = num(pivot[0]) ?? 0.5, py = num(pivot[1]) ?? 0.5;
        left += (w - w * s) * px;
        top += (h - h * s) * py;
        w *= s;
        h *= s;
      }
    }
    out.push({ id: e.id, layer, kind: e.kind, x: left, y: top, w, h, rough });
  };
  for (const e of els) {
    if (e.parent) continue;
    const layer = e.layer || "hud";
    if (layer === "hud" && madePanel(design, e)) {
      // A panel's group is drawn from its anchor's point of the panel, which the client keeps on screen.
      const r = panelRect(e, width, height);
      one(e, r.x + Math.floor(r.fx * r.w) - (e.x || 0), r.y + Math.floor(r.fy * r.h) - (e.y || 0), r.fx, r.fy, layer);
    } else if (layer === "hud") {
      const [fx, fy] = ANCHOR[e.anchor || "top-left"] || ANCHOR["top-left"];
      one(e, fx * width, fy * height, fx, fy, layer);
    } else {
      one(e, width / 2, height / 2, 0, 0, layer);
    }
  }
  return out;
}

/**
 * The panels of the groups the player can move, where they ask to start (panelRect):
 * [{ id, x, y, w, h, outside }], `outside` the ids of the group's elements that go past the panel's
 * edge (they would hang off it wherever the player moves it).
 */
export function panelBoxes(design, { width, height, images = {} }) {
  const els = withDefaults(design).elements || [];
  const boxes = layoutBoxes(design, { width, height, images });
  const parent = new Map(els.map((e) => [e.id, e.parent]));
  const under = (id, top) => {
    for (let p = parent.get(id), n = 0; p && n < 64; p = parent.get(p), n++) if (p === top) return true;
    return false;
  };
  return els.filter((g) => madePanel(design, g)).map((g) => {
    const r = panelRect(g, width, height);
    const outside = boxes.filter((b) => b.layer === "hud" && under(b.id, g.id) &&
      (b.x < r.x - 0.5 || b.y < r.y - 0.5 || b.x + b.w > r.x + r.w + 0.5 || b.y + b.h > r.y + r.h + 0.5)).map((b) => b.id);
    return { id: g.id, x: r.x, y: r.y, w: r.w, h: r.h, outside };
  });
}

/**
 * A new panel's size for the group `id` (at the top of the HUD): big enough that what's in it, laid
 * out from the group's anchor point as the panel's own point, sits inside with 4 units to spare
 * (8 to 1000 each way), or 96 × 24 when nothing in it has a box.
 */
export function panelSize(design, id, { width, height, images = {} }) {
  const inside = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const x of design.elements || []) if (inside.has(x.parent) && !inside.has(x.id)) { inside.add(x.id); grew = true; }
  }
  const bs = layoutBoxes(design, { width, height, images }).filter((b) => b.id !== id && inside.has(b.id));
  if (!bs.length) return { w: 96, h: 24 };
  const g = (withDefaults(design).elements || []).find((e) => e.id === id) || {};
  const [fx, fy] = ANCHOR[g.anchor || "top-left"] || ANCHOR["top-left"];
  // The panel spans its point less f of its size to its point plus the rest, so each side needs room
  // for what's past the point that way.
  const fit = (f, point, lo, hi) => {
    const before = f > 0 ? (point - lo + 4) / f : 0, after = f < 1 ? (hi - point + 4) / (1 - f) : 0;
    return Math.min(1000, Math.max(8, Math.ceil(Math.max(before, after))));
  };
  return { w: fit(fx, fx * width + (g.x || 0), Math.min(...bs.map((b) => b.x)), Math.max(...bs.map((b) => b.x + b.w))),
    h: fit(fy, fy * height + (g.y || 0), Math.min(...bs.map((b) => b.y)), Math.max(...bs.map((b) => b.y + b.h))) };
}

/** HUD boxes that go past the screen's edge: [{ id, by }] with how far, in HUD units. */
export function offScreen(boxes, width, height) {
  const out = [];
  for (const b of boxes) {
    if (b.layer !== "hud") continue;
    const by = Math.max(0 - b.x, 0 - b.y, b.x + b.w - width, b.y + b.h - height);
    if (by > 0.5) out.push({ id: b.id, by: Math.round(by) });
  }
  return out;
}

/** Elements that leave the screen on any of the stage's screens: { id: [screen labels] }. */
export function offScreenAnywhere(design, images = {}) {
  const out = {};
  for (const sc of SCREENS) {
    const w = sc.width / sc.scale, h = sc.height / sc.scale;
    for (const o of offScreen(layoutBoxes(design, { width: w, height: h, images }), w, h))
      (out[o.id] ??= []).push(sc.label);
  }
  return out;
}
