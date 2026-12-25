// Where a design's elements sit on a screen, as boxes: what the stage's still frame outlines until
// the live client draws the real thing, and what tells you an element would leave the screen at
// some size and UI scale. It follows the runtime's placing (anchor, offset, align, groups) but
// draws nothing itself: no imitation renderer. Text without a grid font is measured roughly,
// since only the client knows its own font; those boxes say `rough`. No DOM here.

import { withDefaults } from "./bind.js";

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

/**
 * Boxes for every element, in HUD units for a screen of `width` × `height` HUD units:
 * [{ id, layer, kind, x, y, w, h, rough, line? }]. World and under elements are placed about the
 * middle of the screen, where your ship is. `images` maps an image path to { width, height }.
 */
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
      const text = String(e.text ?? "").replace(/\{[^}]*\}/g, "00");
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
    } else if (e.kind === "line") {
      const x2 = baseX + (e.x2 || 0), y2 = baseY + (e.y2 || 0);
      out.push({ id: e.id, layer, kind: e.kind, x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x2 - x), h: Math.abs(y2 - y),
        rough: false, line: [x, y, x2, y2] });
      return;
    } else {
      if (e.kind === "image" && (!w || !h)) {
        const img = images[e.asset];
        const src = o.src;
        const iw = src ? src[2] : img?.width, ih = src ? src[3] : img?.height;
        if (!w) w = iw || 32;
        if (!h) h = ih || 32;
        rough = !img && !src;
      }
      left = x - fx * w;
      top = y - fy * h;
      if (s !== 1) {
        const [px, py] = o.pivot || [0.5, 0.5];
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
    if (layer === "hud") {
      const [fx, fy] = ANCHOR[e.anchor || "top-left"] || ANCHOR["top-left"];
      one(e, fx * width, fy * height, fx, fy, layer);
    } else {
      one(e, width / 2, height / 2, 0, 0, layer);
    }
  }
  return out;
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
