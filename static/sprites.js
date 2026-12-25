/* One look for a graphic's picture (website#573), ported from the Dare zone's shared icon helper
   (sprites.js): a still first frame, in a square icon, that plays as the game plays it while the
   pointer is over its card or the card has keyboard focus. Pure black, see-through in SubSpace art,
   is keyed out, so the picture sits on whatever is behind it. Reduced motion keeps it still.

   How each sheet plays is Dare's table: its columns and rows, and what plays: "all" frames, "row"
   (only the first row: a weapon's rows are its levels, a flag's are the enemy's and yours), or
   "sheet" (the whole picture, still). A sheet the table doesn't list is shown whole and still.

   The Foundry draws its graphic cards with it (foundry.js). The pure parts (layoutOf, framePlan,
   fitFrame, keyBlack) take no DOM; iconCanvas, showIcon and iconFrom draw on a canvas and do
   nothing where there is none (a test's stand-in DOM). */

import { readImage } from "./sheet-preview.js";

/** Each sheet's cut: [columns, rows, what plays]. Ships: 40 headings, 10×4, frame 0 nose-up. */
export const SPRITES = Object.freeze({
  bullets: [4, 10, "row"], bombs: [10, 13, "row"], mines: [10, 8, "row"], shrapnel: [10, 6, "row"],
  repel: [5, 2, "all"], rocket: [13, 2, "all"],
  prizes: [10, 1, "all"], powerb: [10, 3, "row"], flag: [10, 2, "row"], goal: [9, 2, "row"],
  explode0: [7, 1, "all"], explode1: [6, 6, "all"], explode2: [4, 11, "all"], empburst: [5, 2, "all"],
  warp: [6, 3, "all"], warppnt: [10, 1, "all"], exhaust: [19, 2, "row"], shield: [10, 1, "all"], super: [10, 1, "all"],
  // trail, which Dare's table lacks: 16×16 frames, a row per weapon's trail
  trail: [10, 5, "row"],
  over1: [15, 2, "all"], over2: [10, 3, "all"], over3: [15, 2, "all"], over4: [5, 2, "all"], over5: [4, 6, "all"],
  wall: [10, 2, "sheet"], gradient: [1, 1, "sheet"], ship: [10, 4, "all"],
});

/** How sheet `sheet` is cut and played: ship1-ship8 as one ship; an unlisted sheet whole and still. */
export const layoutOf = (sheet) => SPRITES[/^ship[1-8]$/.test(String(sheet)) ? "ship" : sheet] || [1, 1, "sheet"];

/** Milliseconds a frame shows, as Dare plays them. */
export const FRAME_MS = 70;

/** The frames of a `width`×`height` picture of `sheet`: { fw, fh, cols, count }. */
export function framePlan(sheet, width, height) {
  const [cols, rows, mode] = layoutOf(sheet);
  if (mode === "sheet") return { fw: width, fh: height, cols: 1, count: 1 };
  return { fw: width / cols, fh: height / rows, cols, count: mode === "row" ? cols : cols * rows };
}

/** Where frame `f` of a plan is on its sheet: { sx, sy }. */
export function frameAt(plan, f) {
  const i = ((f % plan.count) + plan.count) % plan.count;
  return { sx: (i % plan.cols) * plan.fw, sy: Math.floor(i / plan.cols) * plan.fh };
}

/** A `fw`×`fh` frame drawn in a `W`×`H` icon, as Dare draws it: as large as fits, by a whole
    number when it is at least its own size; a frame 8 pixels wide or less at 0.55 of that, so a
    bullet doesn't fill a card. Returns { x, y, w, h }, centred. */
export function fitFrame(W, H, fw, fh) {
  let s = Math.min(W / fw, H / fh) * (fw <= 8 ? 0.55 : 1);
  if (s >= 1) s = Math.floor(s);
  const w = Math.round(fw * s), h = Math.round(fh * s);
  return { x: Math.floor((W - w) / 2), y: Math.floor((H - h) / 2), w, h };
}

/** RGBA pixels with pure black made see-through, in a new array. */
export function keyBlack(rgba) {
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < out.length; i += 4) if (!out[i] && !out[i + 1] && !out[i + 2]) out[i + 3] = 0;
  return out;
}

/** The icons drawn: canvas → { img, plan, f, timer }. */
const icons = new WeakMap();

/** An empty icon canvas, `size` CSS pixels square, sharp on high-density screens (`dpr`). */
export function iconCanvas(doc, size, label, dpr = globalThis.devicePixelRatio || 1) {
  const k = Math.min(3, Math.max(1, Math.round(dpr)));
  const c = doc.createElement("canvas");
  c.className = "sp-icon";
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", label);
  c.width = c.height = size * k;
  if (c.style) c.style.width = c.style.height = `${size}px`;
  return c;
}

function draw(canvas, f) {
  const p = icons.get(canvas);
  const g = p && canvas.getContext && canvas.getContext("2d");
  if (!g) return;
  const { sx, sy } = frameAt(p.plan, f);
  const at = fitFrame(canvas.width, canvas.height, p.plan.fw, p.plan.fh);
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(p.img, sx, sy, p.plan.fw, p.plan.fh, at.x, at.y, at.w, at.h);
}

/** Plays `canvas`'s frames, unless it has one or motion is reduced (`still`). */
export function play(canvas, still = false) {
  const p = icons.get(canvas);
  if (!p || p.plan.count < 2 || p.timer || still) return;
  p.timer = setInterval(() => {
    if (canvas.isConnected === false) { stop(canvas); return; }
    draw(canvas, ++p.f);
  }, FRAME_MS);
}

/** Stops `canvas` at its first frame. */
export function stop(canvas) {
  const p = icons.get(canvas);
  if (!p) return;
  clearInterval(p.timer);
  p.timer = 0;
  p.f = 0;
  draw(canvas, 0);
}

/** Stops and forgets `canvas`'s picture. */
export function forget(canvas) {
  const p = icons.get(canvas);
  if (p) clearInterval(p.timer);
  icons.delete(canvas);
}

/** Whether `canvas` holds a picture, and how many frames it plays (for tests and the zoom). */
export const iconOf = (canvas) => {
  const p = icons.get(canvas);
  return p ? { frames: p.plan.count, img: p.img } : null;
};

/** Shows sheet `sheet` from `img` (a canvas or image, black keyed out) on `canvas`: its first
    frame, playing while the pointer is on `target` (the card) or it has focus. `still`: reduced
    motion. */
export function showIcon(canvas, img, sheet, { target = canvas, still = false } = {}) {
  const was = icons.get(canvas);
  if (was) clearInterval(was.timer);
  icons.set(canvas, { img, plan: framePlan(sheet, img.width, img.height), f: 0, timer: 0 });
  draw(canvas, 0);
  if (!canvas.dataset.sprite) {
    canvas.dataset.sprite = "1";
    target.addEventListener("pointerenter", () => play(canvas, still));
    target.addEventListener("pointerleave", () => stop(canvas));
    target.addEventListener("focusin", () => play(canvas, still));
    target.addEventListener("focusout", () => stop(canvas));
  }
  return canvas;
}

/** A sheet's pixels as a canvas, black keyed out; null where there is no canvas to draw on. */
export function sheetCanvas(doc, img) {
  const c = doc.createElement("canvas");
  const g = c.getContext && c.getContext("2d");
  if (!g || !g.createImageData) return null;
  c.width = img.width;
  c.height = img.height;
  const data = g.createImageData(img.width, img.height);
  data.data.set(keyBlack(img.rgba));
  g.putImageData(data, 0, 0);
  return c;
}

/** Reads `bytes` (a BMP or PNG) and shows it on `canvas` as sheet `sheet`. Resolves to the sheet's
    canvas, or null when the picture can't be read or drawn (the canvas then says so). `opts`:
    { target, still, decodePng }. */
export async function iconFrom(doc, canvas, bytes, sheet, opts = {}) {
  try {
    const img = await readImage(bytes, opts.decodePng);
    const sc = sheetCanvas(doc, img);
    if (!sc) return null;
    showIcon(canvas, sc, sheet, opts);
    return sc;
  } catch {
    canvas.setAttribute("aria-label", `${canvas.getAttribute("aria-label") || "Picture"} (couldn't be drawn)`);
    return null;
  }
}
