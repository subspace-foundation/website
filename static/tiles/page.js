// The Tileset tool (/create/tiles/): make a SubSpace tileset in the browser, see it on a map, and take
// it away as a .bm2, inside a .lvl, or into the map editor. The art is drawn by tilegen.js (distance-
// field shading, so every wall piece joins); tileset-file.js makes the files. Nothing is uploaded: the
// page's only requests read this site's own Classic community tilesets (classic.js) when the build has
// them, and a picture or map you pick is read here and kept here.
// Text goes in with textContent only.
import { THEMES, SETS, COLS, ROWS, TS, SHEET_W, SHEET_H, VARIANTS, WALL_LAST, SLOTS, PANEL_SLOTS, B, canon, tileOf, tileWhat, slotOf, rng, surfaceFromImage } from "./tilegen.js";
import { build, checks, intoLvl, handoffText, HANDOFF_KEY, slug, WORDS, ACCENTS, fromWords, materialList, previewMap, FLAG } from "./tileset-file.js";
import { Lvl } from "../map/lvl.js";
import { Bmp } from "../map/tiles.js";
import { CLASSIC, classicBuilt, loadIndex, sourceLine } from "./classic.js";
import { Dlg } from "../map/dialogs.js";

const $ = (id) => document.getElementById(id);
const KEYS = ["#46E0EE", "#F5B94A", "#5BD49A", "#F472B6"]; // the sets' colours in the legend, the set list and the sheet

// ---- state: the tileset being made, one undo step per change ----------------------------------------
const copy = (o) => JSON.parse(JSON.stringify(o));
let themeId = "foundry", name = THEMES.foundry.name, specs = copy(THEMES.foundry.sets), cur = 0;
let panels = false; // each set's 2 x 2 panel in four of its damage slots (website#217)
let made = null; // build(specs): { rgba, img, bmp, layout }
// A Classic community sheet (static/tiles/classic.js) in place of the generated art, used as it is:
// { id, name, bmp, layout, from: Map(tile -> where it came from), sources, credit }, or null.
let fixed = null, classicSheets = [];
const LICENCE_NOTE = "The built-in themes are CC0: use them anywhere. What you make here is yours.";
let sheetCanvas = null; // the 8-bit tileset as a canvas, black see-through
const undoStack = [], redoStack = [];
const pictures = [null, null, null, null]; // each set's last picture (64 x 64 RGBA), so Texture can redo it
let mapSeed = 1, zoom = 1, ownMap = null;

const snapshot = () => ({ themeId, name, specs: copy(specs), cur, fixed, panels });
function change(fn) {
  undoStack.push(snapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  fn();
  redraw();
}
function restore(s) { ({ themeId, name, cur, fixed } = s); panels = !!s.panels; specs = copy(s.specs); redraw(); }
const setName = (i) => (fixed ? fixed.layout.sets[i].name : specs[i].name);
function undo() { if (undoStack.length) { redoStack.push(snapshot()); restore(undoStack.pop()); } }
function redo() { if (redoStack.length) { undoStack.push(snapshot()); restore(redoStack.pop()); } }

// ---- colours ---------------------------------------------------------------------------------------
const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
const unhex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const add = (c, k) => c.map((v) => Math.max(10, Math.min(255, Math.round(v + k))));

// ---- drawing ---------------------------------------------------------------------------------------
/** The 8-bit tileset as a canvas: what the download holds, with black (index 0) see-through. */
function toCanvas(img) {
  const cv = document.createElement("canvas");
  cv.width = img.width; cv.height = img.height;
  const g = cv.getContext("2d"), im = g.createImageData(img.width, img.height);
  for (let i = 0; i < img.pixels.length; i++) {
    const p = img.pixels[i], o = i * 4;
    if (!p) continue;
    im.data[o] = img.palette[p * 3]; im.data[o + 1] = img.palette[p * 3 + 1]; im.data[o + 2] = img.palette[p * 3 + 2]; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return cv;
}
const slot = (t) => [((t - 1) % COLS) * TS, Math.floor((t - 1) / COLS) * TS];
function drawTile(g, t, x, y) {
  if (t === FLAG) { // the game draws the flag itself; show one so the base reads as a base
    g.fillStyle = "#c8c8c8"; g.fillRect(x + 4, y + 2, 2, 13);
    g.fillStyle = "#facc15"; g.fillRect(x + 6, y + 2, 7, 6);
    return;
  }
  if (t >= 1 && t <= 190) { const [sx, sy] = slot(t); g.drawImage(sheetCanvas, sx, sy, TS, TS, x, y, TS, TS); }
}
function stars(g, w, h, seed) {
  g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < (w * h) / 1300; i++) {
    const v = (40 + r() * 120) | 0;
    g.fillStyle = `rgb(${v},${v},${v + 20})`;
    g.fillRect((r() * w) | 0, (r() * h) | 0, 1, 1);
  }
}
function grid(g, w, h) {
  g.strokeStyle = "rgba(70, 224, 238, .2)"; g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= w; x += TS) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, h); }
  for (let y = 0; y <= h; y += TS) { g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); }
  g.stroke();
}

function drawMap() {
  const cv = $("map");
  let w, h, at;
  if (ownMap) { ({ w, h } = ownMap); at = (x, y) => ownMap.grid[(ownMap.y + y) * Lvl.N + ownMap.x + x]; }
  else { const m = previewMap(mapSeed, made.layout); ({ w, h } = m); at = (x, y) => m.tiles[y * w + x]; }
  cv.width = w * TS; cv.height = h * TS;
  const g = cv.getContext("2d");
  g.imageSmoothingEnabled = false;
  stars(g, cv.width, cv.height, 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = at(x, y); if (t) drawTile(g, t, x * TS, y * TS); }
  if ($("grid").checked) grid(g, cv.width, cv.height);
  cv.style.width = zoom === 1 ? "100%" : `${cv.width * 2}px`;
}

function drawSheet() {
  const cv = $("sheet"), g = cv.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#000"; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(sheetCanvas, 0, 0, cv.width, cv.height);
  g.strokeStyle = "rgba(255, 255, 255, .07)";
  g.beginPath();
  for (let i = 0; i <= COLS; i++) { g.moveTo(i * 32 + 0.5, 0); g.lineTo(i * 32 + 0.5, cv.height); }
  for (let j = 0; j <= ROWS; j++) { g.moveTo(0, j * 32 + 0.5); g.lineTo(cv.width, j * 32 + 0.5); }
  g.stroke();
  if (sheetAt) {
    const [sx, sy] = slot(sheetAt);
    g.strokeStyle = "#46E0EE"; g.lineWidth = 2; g.strokeRect(sx * 2 + 1, sy * 2 + 1, 30, 30); g.lineWidth = 1;
  }
  // each set's block: 6 tiles wide, 8 high, side by side
  g.lineWidth = 2;
  for (let i = 0; i < SETS; i++) { g.strokeStyle = KEYS[i]; g.globalAlpha = i === cur ? 1 : 0.55; g.strokeRect(i * 6 * 32 + 1, 1, 6 * 32 - 2, 8 * 32 - 2); }
  g.globalAlpha = 1; g.lineWidth = 1;
  if ($("key").checked) drawKey(g);
}

// The key over the sheet: a frame round every band of every set, and a faint label on every slot.
const BAND_COLOURS = { fold: "#94a3b8", inside: "#38bdf8", turns: "#a78bfa", tees: "#34d399", double: "#fbbf24", edges: "#2dd4bf", triple: "#f472b6", damage: "#f87171", extra: "#e2e8f0", motif: "#fb923c" };
// the sheet's slots as drawn: with Panels, each set's panel in four of its damage slots
const panelsOn = () => panels && !fixed;
const keySlots = () => (panelsOn() ? PANEL_SLOTS : SLOTS);
// a frame round each run of touching slots of one set's band (a band may sit in two places: the
// doubles under the fold and beside it, the damage in row 9 and column 19)
const framesOf = (slots) => {
  const at = new Map(slots.map((sl) => [sl.t, sl])), seen = new Set(), out = [];
  for (const sl of slots) {
    if (seen.has(sl.t)) continue;
    const f = { band: sl.band, c0: COLS, c1: -1, r0: ROWS, r1: -1 }, todo = [sl.t];
    seen.add(sl.t);
    while (todo.length) {
      const t = todo.pop(), c = (t - 1) % COLS, r = Math.floor((t - 1) / COLS);
      f.c0 = Math.min(f.c0, c); f.c1 = Math.max(f.c1, c); f.r0 = Math.min(f.r0, r); f.r1 = Math.max(f.r1, r);
      for (const n of [c > 0 ? t - 1 : 0, c < COLS - 1 ? t + 1 : 0, t - COLS, t + COLS]) {
        const o = at.get(n);
        if (o && !seen.has(n) && o.set === sl.set && o.band === sl.band) { seen.add(n); todo.push(n); }
      }
    }
    out.push(f);
  }
  return out;
};
const BAND_FRAMES = framesOf(SLOTS), PANEL_FRAMES = framesOf(PANEL_SLOTS);
function drawKey(g) {
  g.save();
  g.fillStyle = "rgba(0, 0, 0, .45)";
  for (const sl of keySlots()) g.fillRect(((sl.t - 1) % COLS) * 32, Math.floor((sl.t - 1) / COLS) * 32, 32, 32);
  g.lineWidth = 2;
  for (const f of panelsOn() ? PANEL_FRAMES : BAND_FRAMES) { g.strokeStyle = BAND_COLOURS[f.band]; g.strokeRect(f.c0 * 32 + 2, f.r0 * 32 + 2, (f.c1 - f.c0 + 1) * 32 - 4, (f.r1 - f.r0 + 1) * 32 - 4); }
  g.font = "600 8px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  for (const sl of keySlots()) {
    const x = ((sl.t - 1) % COLS) * 32 + 16, y = Math.floor((sl.t - 1) / COLS) * 32 + 16, words = sl.label.split(" ");
    g.fillStyle = "rgba(255, 255, 255, .8)";
    words.forEach((w, k) => g.fillText(w, x, y + (k - (words.length - 1) / 2) * 9));
  }
  g.restore();
}

// Every kind of join: a single tile, lines with ends, turns, T's and a cross, blocks with outside and
// inside corners.
const JOINS = [
  "...................",
  ".#..###..#...#.#.#.",
  "....#.#..#....###..",
  "....###..###...#...",
  "..............###..",
  ".#####..######.#.#.",
  ".#####..#....#.....",
  ".#####..#.##.#.###.",
  ".##.....#.##.#.###.",
  ".##.....######.###.",
  "...................",
];
function drawJoins() {
  const cv = $("joins"), g = cv.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#000"; g.fillRect(0, 0, cv.width, cv.height);
  const wall = (x, y) => y >= 0 && y < JOINS.length && x >= 0 && x < JOINS[0].length && JOINS[y][x] === "#";
  for (let y = 0; y < JOINS.length; y++) for (let x = 0; x < JOINS[0].length; x++) {
    if (!wall(x, y)) continue;
    let m = 0;
    for (const [bit, dx, dy] of [[B.n, 0, -1], [B.ne, 1, -1], [B.e, 1, 0], [B.se, 1, 1], [B.s, 0, 1], [B.sw, -1, 1], [B.w, -1, 0], [B.nw, -1, -1]]) if (wall(x + dx, y + dy)) m |= bit;
    drawTile(g, tileOf(cur, canon(m)), x * TS, y * TS);
  }
}

// ---- what a tile is, for the Tileset tab --------------------------------------------------------------
function describe(m) {
  const sides = [["N", B.n], ["E", B.e], ["S", B.s], ["W", B.w]].filter(([, b]) => m & b).map(([s]) => s).join("");
  const inside = [["NE", B.ne, B.n, B.e], ["SE", B.se, B.s, B.e], ["SW", B.sw, B.s, B.w], ["NW", B.nw, B.n, B.w]]
    .filter(([, d, a, b]) => m & a && m & b && !(m & d)).map(([s]) => s);
  return `joins ${sides || "nothing"}${inside.length ? `, inside corner ${inside.join(" ")}` : ""}`;
}
function tileFrom(t) {
  const f = fixed && fixed.from.get(t);
  if (!f) return "";
  return f.from === "moved" ? `. Moved from ${f.source}, tile ${f.sourceTile}` : f.from === "derived" ? `. Made from ${f.source}: ${f.how}` : `. For now ${f.how}`;
}
function tileInfo(t) { return tileKind(t) + tileFrom(t); }
function tileKind(t) {
  const w = t <= WALL_LAST ? tileWhat(t) : null, sl = t <= WALL_LAST ? slotOf(t, panelsOn()) : null;
  if (w && w.mask !== undefined) return `set ${w.set + 1} (${setName(w.set)}), ${sl.label}: ${describe(w.mask)}`;
  if (w) return `set ${w.set + 1} (${setName(w.set)}), inside scuff: the inside piece with a small mark`;
  if (sl && sl.band === "motif") return `set ${sl.set + 1} (${setName(sl.set)}), ${sl.label}: a quarter of the set's 2 × 2 panel, which the map editor lays on solid rock`;
  if (sl && sl.band === "damage") return `set ${sl.set + 1} (${setName(sl.set)}), ${sl.label}: damage, drawn plain for now`;
  if (sl) return "spare";
  if (t <= 165) return "door (vertical)";
  if (t <= 169) return "door (horizontal)";
  return { 170: "flag (the game draws it)", 171: "safe zone", 172: "goal" }[t] || (t <= 175 ? "fly-over" : "fly-under");
}
let sheetAt = 0;
function pointSheet(t) {
  sheetAt = t;
  $("tip").textContent = t ? `Tile ${t}: ${tileInfo(t)}` : "Point at a tile to see what it is.";
  drawSheet();
}

// ---- the side panel ----------------------------------------------------------------------------------
function renderThemes() {
  const box = $("themes");
  box.replaceChildren();
  for (const [id, t] of Object.entries(THEMES)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = t.name;
    b.setAttribute("aria-pressed", String(!fixed && id === themeId));
    b.addEventListener("click", () => change(() => { fixed = null; themeId = id; name = t.name; specs = copy(t.sets); cur = 0; pictures.fill(null); }));
    box.append(b);
  }
  const cbox = $("classicthemes");
  cbox.replaceChildren();
  for (const c of classicSheets) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = c.name; b.title = `From ${sourceLine(c)}`;
    b.setAttribute("aria-pressed", String(!!fixed && fixed.id === c.id));
    b.addEventListener("click", () => openClassic(c));
    cbox.append(b);
  }
  const src = $("classicsource");
  src.hidden = !fixed;
  if (fixed) src.textContent = `${fixed.name}: from ${sourceLine(fixed)}.`;
}
const classicCache = new Map();
async function openClassic(c) {
  let sheet = classicCache.get(c.id);
  if (!sheet) {
    try {
      const [b, j] = await Promise.all([fetch(c.bmp), fetch(c.layout)]);
      if (!b.ok || !j.ok) throw new Error("missing");
      const bmp = new Uint8Array(await b.arrayBuffer()), layout = await j.json();
      const img = Bmp.read(bmp);
      if (img.width !== SHEET_W || img.height !== SHEET_H || !Array.isArray(layout.sets)) throw new Error("shape");
      if (layout.sets.length !== SETS) { say(`${c.name} has ${layout.sets.length} wall styles; the Tileset tool takes sheets of ${SETS}. This site's Classic community tilesets are from before sheets held ${SETS}, so this one can't be shown here. The map editor still shows it.`, false); return; }
      const from = new Map(((layout.classic && layout.classic.tiles) || []).map((x) => [x.tile, x]));
      sheet = { id: c.id, name: c.name, bmp, layout, from, sources: c.sources, credit: c.credit || layout.credit || "" };
      classicCache.set(c.id, sheet);
    } catch { say(`${c.name} couldn't be loaded. Try again in a moment.`, false); return; }
  }
  change(() => { fixed = sheet; themeId = `classic:${c.id}`; name = c.name; cur = 0; });
  say(`${c.name}: ${CLASSIC.label}. Used as it is; pick a built-in theme to change colours.`);
}
function renderSets() {
  const box = $("sets");
  box.replaceChildren();
  specs.forEach((s, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "set"; b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(i === cur)); b.tabIndex = i === cur ? 0 : -1;
    const dot = document.createElement("span");
    dot.className = `dot k${i + 1}`;
    const label = document.createElement("span");
    label.className = "setname"; label.textContent = setName(i);
    const cv = document.createElement("canvas");
    cv.width = 48; cv.height = 16; cv.className = "px";
    const g = cv.getContext("2d");
    [B.s | B.e | B.w | B.n, B.e | B.s | B.se, 255].forEach((m, j) => drawTile(g, tileOf(i, canon(m)), j * TS, 0));
    b.append(dot, label, cv);
    b.addEventListener("click", () => { cur = i; redraw(); });
    b.addEventListener("keydown", (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); cur = (cur + d + SETS) % SETS; redraw(); box.children[cur].focus();
    });
    box.append(b);
  });
}
const EDITS = ["material", "c-base", "c-hi", "c-lo", "c-accent", "noise", "wordsgo", "words", "imagefile", "imageamount", "reseed"];
function syncControls() {
  for (const id of EDITS) $(id).disabled = !!fixed;
  $("panels").disabled = !!fixed; $("panels").checked = panelsOn();
  $("fixednote").hidden = !fixed;
  $("licencenote").textContent = fixed ? `${fixed.name} is from the ${CLASSIC.label}. ${fixed.credit}` : LICENCE_NOTE;
  if (fixed) { $("surfacenote").hidden = true; return; }
  const s = specs[cur];
  $("material").value = s.material;
  $("c-base").value = hex(s.base); $("c-hi").value = hex(s.hi); $("c-lo").value = hex(s.lo); $("c-accent").value = hex(s.accent || [0, 0, 0]);
  $("noise").value = s.noise ?? 8;
  $("noise").disabled = !!s.surface;
  $("surfacenote").hidden = !s.surface;
}
function renderChecks() {
  const dl = $("checks");
  dl.replaceChildren();
  for (let c of checks(made)) {
    // classic art draws black in its walls, as the game shows it: see-through there, as it always was
    if (fixed && c.id === "black" && !c.ok) c = { ...c, value: "where the classic art is black", ok: true };
    const row = document.createElement("div");
    row.className = "stat";
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = c.label;
    dd.textContent = `${c.value} `;
    const mark = document.createElement("span");
    mark.className = c.ok ? "ok" : "bad"; mark.textContent = c.ok ? "✓" : "✗";
    mark.setAttribute("aria-label", c.ok ? "passes" : "fails");
    dd.append(mark);
    row.append(dt, dd);
    dl.append(row);
  }
}

function redraw() {
  made = fixed ? { img: Bmp.read(fixed.bmp), bmp: fixed.bmp, layout: fixed.layout } : build(specs, name, { panels });
  sheetCanvas = toCanvas(made.img);
  const n = new Set(made.img.pixels).size - (made.img.pixels.includes(0) ? 1 : 0);
  $("colours").textContent = `${n} colours`;
  $("fname").textContent = `${slug(name)}.bm2`;
  $("undo").disabled = !undoStack.length; $("redo").disabled = !redoStack.length;
  renderThemes(); renderSets(); syncControls(); renderChecks();
  drawMap(); drawSheet(); drawJoins();
}

// ---- messages and files ------------------------------------------------------------------------------
function say(text, ok = true) { const m = $("msg"); m.textContent = text; m.className = `msg ${ok ? "ok" : "bad"}`; }
function download(bytes, file, type = "application/octet-stream") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = file; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const readFile = (input) => {
  const f = input.files && input.files[0];
  input.value = "";
  return f || null;
};

/** Before a Classic community sheet leaves the page: its credit, to confirm. */
const creditOk = (verb) => (fixed ? Dlg.confirm(`${fixed.name} is from the ${CLASSIC.label}. ${fixed.credit}`, { title: `${verb} a classic community tileset?`, ok: verb }) : Promise.resolve(true));
async function downloadBmp() { if (!(await creditOk("Download"))) return; download(made.bmp, `${slug(name)}.bm2`); say(`Saved ${slug(name)}.bm2: put it next to your map, or inside it with Put it in a .lvl.`); }

// ---- tabs (Start from, and the preview) ----------------------------------------------------------------
function tabs(selector, onPick) {
  const list = [...document.querySelectorAll(selector)];
  const pick = (b, focus) => {
    for (const x of list) {
      const on = x === b;
      x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1;
      $(x.getAttribute("aria-controls")).hidden = !on;
    }
    if (focus) b.focus();
    onPick && onPick(b);
  };
  list.forEach((b, i) => {
    b.addEventListener("click", () => pick(b));
    b.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); pick(list[(i + d + list.length) % list.length], true); }
    });
  });
}

// ---- wiring --------------------------------------------------------------------------------------------
for (const [id, label] of materialList()) $("material").append(new Option(label, id));
{
  const body = $("wordtable").tBodies[0];
  for (const w of WORDS) {
    const tr = body.insertRow();
    tr.insertCell().textContent = w.words.join(", ");
    tr.insertCell().textContent = w.set.material.replace(/^./, (c) => c.toUpperCase());
  }
  const tr = body.insertRow();
  tr.insertCell().textContent = ACCENTS.map((a) => a.words[0]).join(", ");
  tr.insertCell().textContent = "Accent colour";
}

tabs('[role="tab"][data-src]');
tabs('[role="tab"][data-view]');

$("material").addEventListener("change", (e) => change(() => {
  const s = specs[cur];
  s.material = e.target.value;
  s.name = e.target.selectedOptions[0].textContent.split(" (")[0];
}));
for (const [id, key] of [["c-base", "base"], ["c-hi", "hi"], ["c-lo", "lo"], ["c-accent", "accent"]]) {
  // one undo step per colour picked, not per drag of the picker
  $(id).addEventListener("input", (e) => { specs[cur][key] = unhex(e.target.value); redraw(); });
  $(id).addEventListener("focus", () => { $(id).dataset.before = JSON.stringify(snapshot()); });
  $(id).addEventListener("change", () => {
    const before = $(id).dataset.before && JSON.parse($(id).dataset.before);
    if (before && JSON.stringify(before.specs) !== JSON.stringify(specs)) { undoStack.push(before); redoStack.length = 0; $(id).dataset.before = JSON.stringify(snapshot()); }
    redraw();
  });
}
$("noise").addEventListener("change", (e) => change(() => { specs[cur].noise = Number(e.target.value); }));
$("dropsurface").addEventListener("click", () => change(() => { delete specs[cur].surface; pictures[cur] = null; }));
$("reseed").addEventListener("click", () => change(() => { specs[cur].seed = (specs[cur].seed * 31 + 7 + undoStack.length) % 100000; }));
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
  if (e.target.closest && e.target.closest("textarea, input[type=text]")) return;
  e.preventDefault();
  (e.shiftKey ? redo : undo)();
});

$("wordsgo").addEventListener("click", () => {
  const { set, matched } = fromWords($("words").value, specs[cur]);
  if (!matched.length) { say("None of those words are in the table: try one of the words listed.", false); return; }
  change(() => { specs[cur] = set; pictures[cur] = null; });
  say(`Set ${cur + 1} now follows "${matched.join('", "')}".`);
});

async function usePicture(rgba) {
  const amount = Number($("imageamount").value);
  const { surface, base } = surfaceFromImage(rgba, 64, 64, amount);
  change(() => {
    const s = specs[cur];
    s.surface = surface; s.base = base; s.hi = add(base, 90); s.lo = add(base, -80);
  });
}
$("imagefile").addEventListener("change", async (e) => {
  const f = readFile(e.target);
  if (!f) return;
  try {
    const bm = await createImageBitmap(f);
    const cv = document.createElement("canvas");
    cv.width = 64; cv.height = 64;
    const g = cv.getContext("2d");
    g.drawImage(bm, 0, 0, 64, 64);
    pictures[cur] = g.getImageData(0, 0, 64, 64).data;
    specs[cur].name = `From ${f.name.replace(/\.[^.]+$/, "").slice(0, 24)}`;
    await usePicture(pictures[cur]);
    say(`Set ${cur + 1}'s surface now comes from ${f.name}. The picture stays on your computer.`);
  } catch { say("That picture couldn't be read: try a PNG or JPEG.", false); }
});
$("imageamount").addEventListener("change", () => { if (pictures[cur]) usePicture(pictures[cur]); });

$("newmap").addEventListener("click", () => { ownMap = null; mapSeed++; $("mapnote").textContent = ""; drawMap(); });
$("zoom").addEventListener("click", () => {
  zoom = zoom === 1 ? 2 : 1;
  $("zoom").setAttribute("aria-pressed", String(zoom === 2));
  $("zoom").textContent = zoom === 1 ? "Zoom 2×" : "Zoom 1×";
  drawMap();
});
$("grid").addEventListener("change", drawMap);
$("key").addEventListener("change", drawSheet);
$("previewlvl").addEventListener("change", async (e) => {
  const f = readFile(e.target);
  if (!f) return;
  let p;
  try { p = Lvl.parse(new Uint8Array(await f.arrayBuffer())); } catch { p = null; }
  if (!p || !p.count) { say(`${f.name} has no tiles to show.`, false); return; }
  let x0 = Lvl.N, y0 = Lvl.N, x1 = -1, y1 = -1;
  for (let i = 0; i < p.grid.length; i++) if (p.grid[i]) { const x = i % Lvl.N, y = (i / Lvl.N) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const MAX = 160, cx = (x0 + x1) >> 1, cy = (y0 + y1) >> 1;
  const w = Math.min(MAX, x1 - x0 + 1), h = Math.min(MAX, y1 - y0 + 1);
  ownMap = { grid: p.grid, x: Math.max(0, Math.min(Lvl.N - w, cx - (w >> 1))), y: Math.max(0, Math.min(Lvl.N - h, cy - (h >> 1))), w, h };
  $("mapnote").textContent = `${f.name}, drawn with this tileset${w < x1 - x0 + 1 || h < y1 - y0 + 1 ? ` (the middle ${w} × ${h} tiles)` : ""}. Its walls keep the tiles they have: auto tile them in the map editor. The file stays on your computer.`;
  drawMap();
});

$("sheet").addEventListener("mousemove", (e) => {
  const r = e.target.getBoundingClientRect();
  const x = Math.min(COLS - 1, Math.floor(((e.clientX - r.left) / r.width) * COLS)), y = Math.min(ROWS - 1, Math.floor(((e.clientY - r.top) / r.height) * ROWS));
  const t = y * COLS + x + 1;
  if (t !== sheetAt) pointSheet(t);
});
$("sheet").addEventListener("mouseleave", () => pointSheet(0));
$("sheet").addEventListener("keydown", (e) => {
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
  if (!d) return;
  e.preventDefault();
  pointSheet(Math.max(1, Math.min(COLS * ROWS, (sheetAt || 1 - d) + d)));
});
$("sheet").addEventListener("focus", () => { if (!sheetAt) pointSheet(1); });

$("panels").addEventListener("change", (e) => change(() => { panels = e.target.checked; }));
$("download").addEventListener("click", downloadBmp);
$("download2").addEventListener("click", downloadBmp);
$("layoutjson").addEventListener("click", async () => {
  if (!(await creditOk("Download"))) return;
  download(JSON.stringify(made.layout, null, 1) + "\n", `${slug(name)}.json`, "application/json");
  say(`Saved ${slug(name)}.json: the tile layout (docs/tile-layout.md) that says which tile is which wall piece.`);
});
$("intolvl").addEventListener("change", async (e) => {
  const f = readFile(e.target);
  if (!f) return;
  if (!(await creditOk("Save"))) return;
  try {
    const out = intoLvl(new Uint8Array(await f.arrayBuffer()), made.bmp);
    download(out, f.name.replace(/\.lvl$/i, "") + ".lvl");
    say(`Saved ${f.name} with ${name} inside. Its tiles and map data are kept exactly as they were.`);
  } catch { say(`${f.name} couldn't be read as a .lvl.`, false); }
});
$("handoff").addEventListener("click", async () => {
  if (!(await creditOk("Open"))) return;
  try { localStorage.setItem(HANDOFF_KEY, handoffText(name, made.bmp, made.layout)); }
  catch { say("Your browser wouldn't keep the tileset for the map editor (storage is full or off). Download the .bm2 and open it there instead.", false); return; }
  location.assign("/create/map/?tileset=handoff");
});

// the sizes the drawing needs, checked once
if (SHEET_W !== 304 || SHEET_H !== 160 || VARIANTS.length !== SETS || SLOTS.length !== WALL_LAST) throw new Error("tileset size");
redraw();
// the Classic community tilesets, when the build has them
if (classicBuilt($("classicgroup"))) {
  loadIndex().then((list) => {
    classicSheets = list;
    if (!list.length) return;
    $("classiclabel").textContent = CLASSIC.label;
    $("classicnotice").textContent = CLASSIC.notice;
    $("classicgroup").hidden = false;
    renderThemes();
  });
}

// Tile Studio (studio.js): draw the tileset by hand below the generator. It opens what the generator
// made, and again whenever "Edit the pixels" is chosen.
const studioRoot = document.querySelector("[data-studio]");
if (studioRoot) {
  import("./studio.js").then(({ mount }) => {
    const studio = mount(studioRoot, {
      classic: classicBuilt($("classicgroup")),
      made: () => ({ name: fixed ? fixed.name : name, img: made.img, layout: made.layout, credit: fixed ? fixed.credit : "" }),
    });
    studio.ready.then(() => { if (!studio.dirty()) studio.open("made:"); });
    $("tostudio").addEventListener("click", async () => {
      if (studio.dirty() && !(await Dlg.confirm("Tile Studio has changes not saved. Open the tileset made here in their place?", { ok: "Open", danger: true }))) return;
      await studio.open("made:");
      studioRoot.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}
