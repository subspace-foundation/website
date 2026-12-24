// The Ship Lab page (/create/lab/): a random ship or a set of eight (procgen.js), its sheet, a
// turning and rolling preview and Watch it fly (fly.js), then a ship pack to download (the pack
// creator's own buildPack) or the sheet kept in the account's Armory. Its Graphics mode makes any of
// the game's other sheets at its stock size (modes.js: drawn new, recoloured, made from a picture,
// turned and kept to a palette), shows every type and plays it, for a PNG download or the Armory.
// Its From a 3D model mode sends a signed-in player's .glb, .gltf or .obj to the site's Ship Lab
// worker to render (a mode-model.js job the page polls), with front, tilt, palette and outline
// tweaks; it shows only when /api/shiplab/status says the site renders. The modes down the side are
// modes.js's MODES.
//
// The functions down to the DOM section are pure, for node tests; the page starts only in a browser.

import { ship, shipSet, sheet as sheetOf, newSeed, PALETTES, HULLS, SHIP_NAMES, CELL, COLS, FRAMES } from "./procgen.js";
import { KINDS, GROUPS, MODES, PALETTES as SHEET_PALETTES, LOOKS, TYPES, howsOf, howLabel, kindsIn, gridOf, strips,
  sheetProblem, make, finish, flies, turnsOf, rowLabel, lower, mode as modeNamed } from "./modes.js";
import { look } from "./looks.js";
import { startFly, shots, FLY_KEYS } from "./fly.js";
import { rebasedFrom, skinProblem } from "../ships.js";
import { buildPack } from "../core.js";
import { armory, armoryMessage } from "../../armory-api.js";
import { api } from "../../account.js";
import { shiplab, modelProblem, progress, renderJob, pollJob, startRender, modelAvailable, modelCredit, modelFile, keepRender,
  PALETTES as MODEL_PALETTES } from "./mode-model.js";

/** A pack id from the pack's name: ships.<words>, as the pack format allows (at most 64). */
export function packIdFor(name) {
  const slug = String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 57).replace(/-+$/, "");
  return `ships.${slug || "lab"}`;
}

/** What the pack's description says about where its ships came from. */
export function creditNote({ seeds, palette, date }) {
  const what = seeds.length === 1 ? `seed ${seeds[0]}` : `seeds ${seeds.join(", ")}`;
  return `Made with the Ship Lab's procedural generator (${palette} colours, ${what}) on ${date}.`;
}

/** The [ShipVisual] lines that give each game ship its sheet from the pack. `ships` is [{ slot, id }]. */
export function shipVisual(packId, ships) {
  return ["[ShipVisual]", ...ships.map(({ slot, id }) => `${SHIP_NAMES[slot]}Sheet = ${packId}:${id}`)].join("\n");
}

/**
 * The pack builder's input for a ship pack: { meta, files, sheets }. `ships` is [{ slot, id, png }]:
 * the game ship (0-7) each sheet is for, its id and its PNG bytes, stored as assets/ship-<id>.png.
 * Each sheet is a skin for its ship (`skin_ships`): at the stock size, a client draws a sheet only
 * as a skin that lists the ship (ship-visual, "Drawing a skin").
 */
export function labPack({ name, author = "", packId = packIdFor(name), version = "1.0.0", description, ships }) {
  const files = ships.map(({ id, png }) => ({ path: `assets/ship-${id}.png`, data: png }));
  return {
    meta: {
      pack_id: packId, version, name: String(name ?? "").trim(), description,
      authors: author.trim() ? [author.trim()] : [], license: "", homepage: "",
    },
    files,
    sheets: ships.map(({ slot, id }) => ({ id, asset: `assets/ship-${id}.png`, skin_ships: [slot] })),
  };
}

/** Why the ships ([{ slot, sheet }], RGBA sheets) can't go in a pack as skins, or null. */
export function skinsProblem(ships) {
  for (const { slot, sheet } of ships) {
    const problem = skinProblem(sheet);
    if (problem) return `The ${SHIP_NAMES[slot]} can't be a skin: ${problem} Make it again.`;
  }
  return null;
}

/** The sheet (RGBA { width, height, data }) with frame `front` as frame 0, clockwise order kept. */
export function rebaseSheet(sheet, front) {
  const out = { width: sheet.width, height: sheet.height, data: new Uint8ClampedArray(sheet.data.length) };
  const cell = sheet.width / COLS;
  for (let i = 0; i < FRAMES; i++) {
    const from = rebasedFrom(i, front);
    const fx = (from % COLS) * cell, fy = Math.floor(from / COLS) * cell, tx = (i % COLS) * cell, ty = Math.floor(i / COLS) * cell;
    for (let y = 0; y < cell; y++)
      out.data.set(sheet.data.subarray(((fy + y) * sheet.width + fx) * 4, ((fy + y) * sheet.width + fx + cell) * 4), ((ty + y) * sheet.width + tx) * 4);
  }
  return out;
}

/** Frame n of a sheet, as its own picture. */
export function frameOf(sheet, n) {
  const cell = sheet.width / COLS, f = { width: cell, height: cell, data: new Uint8ClampedArray(cell * cell * 4) };
  const ox = (n % COLS) * cell, oy = Math.floor(n / COLS) * cell;
  for (let y = 0; y < cell; y++) f.data.set(sheet.data.subarray(((oy + y) * sheet.width + ox) * 4, ((oy + y) * sheet.width + ox + cell) * 4), y * cell * 4);
  return f;
}

/**
 * An approximate roll of a nose-up frame by `degrees` (right wing down for positive): the picture
 * squeezed across by the cosine and the lower wing shaded darker. Blender's roll sheet replaces it
 * for 3D models later.
 */
export function rollFrame(frame, degrees) {
  const { width, height, data } = frame, out = new Uint8ClampedArray(data.length);
  const k = Math.max(0.15, Math.abs(Math.cos((degrees * Math.PI) / 180))), c = width / 2, tilt = Math.sin((degrees * Math.PI) / 180);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sx = Math.floor((x + 0.5 - c) / k + c);
      if (sx < 0 || sx >= width) continue;
      const s = (y * width + sx) * 4;
      if (!data[s + 3]) continue;
      const side = (x + 0.5 - c) / c; // -1 left wing .. 1 right wing
      const light = Math.max(0.35, Math.min(1.15, 1 - 0.55 * side * tilt));
      const o = (y * width + x) * 4;
      for (let i = 0; i < 3; i++) out[o + i] = Math.max(1, Math.min(255, Math.round(data[s + i] * light)));
      out[o + 3] = data[s + 3];
    }
  return { width, height, data: out };
}

/** The Armory button's label in a lab mode. */
export const addLabel = (mode) => (mode === "set" ? "Add all eight to armory" : "Add to armory");

/** What the lab says once `n` sheets are in the Armory. */
export const addedWords = (n) => (n === 1 ? "Added to your armory." : `Added all ${n} to your armory.`);

/** What the lab says when the Armory refused a sheet: the Armory page's words, and where the site takes
    no files, that the PNG can still be downloaded. */
export function notAdded(r) {
  const words = armoryMessage({ ...r, file: true });
  return r?.error?.code === "not_found" ? `${words} Download the PNG instead.` : words;
}

/** Keeps a sheet in the account's Armory as a graphic for game ship `slot` (0-7). */
export function keep(client, { png, name, madeBy, slot }) {
  return client.uploadFile("graphic", png, { name, madeBy, sheet: `ship${slot + 1}` });
}

export const today = (now = new Date()) => now.toISOString().slice(0, 10);

// ---------------------------------------------------------------- graphics

/** Every sheet the Graphics mode makes, in the picker's order (modes.js KINDS). */
export const GRAPHIC_KINDS = Object.keys(KINDS);

/**
 * A sheet: { picture } at the stock size, or { problem } in words. `how` is one of howsOf(kind);
 * "new" keeps each row's colour from a loaded `template`, "recolor" needs one, "picture" needs a
 * drawing (`picture`) and takes a `look`.
 */
export function makeGraphic({ kind, seed, how = howsOf(kind)[0], template = null, picture = null, look: lk } = {}) {
  return make(kind, how, { seed, template, picture, ...(lk ? { look: lk } : {}) });
}

const HOW_WORDS = {
  new: "drawn with the Ship Lab's procedural generator",
  picture: "made with the Ship Lab from a picture the maker loaded",
};

/** What a graphic's credit says about where it came from, and how it was finished. */
export function graphicCredit({ kind, seed, how, fromSheet, date, palette = "none", turn = "" }) {
  const label = KINDS[kind]?.label ?? kind;
  const after = [turn && `turned ${turn}`, palette !== "none" && `kept to the ${palette} palette`].filter(Boolean);
  const finished = after.length ? `, ${after.join(" and ")},` : "";
  if (how === "recolor") {
    const from = fromSheet ? "a sheet the maker loaded" : "the Ship Lab's base set (CC0)";
    return `${label} recoloured with the Ship Lab (seed ${seed}) from ${from}${finished || ","} on ${date}.`;
  }
  const from = fromSheet ? ", row colours from a sheet the maker loaded" : "";
  return `${label} ${HOW_WORDS[how] ?? HOW_WORDS.new} (seed ${seed}${from})${finished} on ${date}.`;
}

/** The download's name: the stock sheet's name, as a PNG. */
export const graphicFile = (kind) => `${kind}.png`;

/**
 * Where a graphic goes. The pack format carries ship sheets only ([[ship_sheet]]), so a stock
 * graphic cannot travel in a pack yet: the download is the PNG on its own.
 */
export function graphicWhere(kind) {
  return [
    "Packs carry ship sheets only, so this is a PNG on its own.",
    `In a client's graphics folder, rename it ${kind}.bm2 and put it over the stock file: the Foundation Client reads PNG in a .bm2.`,
    `With no ${kind}.bm2 or ${kind}.bmp there, ${kind}.png is read as it is.`,
  ].join("\n");
}

/** Frame `f` (counted along the rows, `cols` to a row) of a sheet whose frames are w×h. */
export function frameAt(picture, f, w, h, cols) {
  const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  const x0 = (f % cols) * w, y0 = Math.floor(f / cols) * h;
  for (let y = 0; y < h; y++) {
    const at = ((y0 + y) * picture.width + x0) * 4;
    out.data.set(picture.data.subarray(at, at + w * 4), y * w * 4);
  }
  return out;
}

/** Frame `col` of row `r` of a sheet whose frames are `cell` pixels square. */
export const cellOf = (picture, cell, col, r) => frameAt(picture, r * Math.floor(picture.width / cell) + col, cell, cell, Math.floor(picture.width / cell));

export { rowLabel };

/** Keeps a graphic in the account's Armory as a graphic standing in for stock sheet `kind`. */
export function keepGraphic(client, { png, name, madeBy, kind }) {
  return client.uploadFile("graphic", png, { name, madeBy, sheet: kind });
}

/** The base set's sheet for `kind` (static/create/lab/base/, listed in its index.json), or null. */
/**
 * What the page's address asks the Lab to open, as the Armory's "Make one in the Ship Lab" links
 * do: `?mode=graphics&kind=bombs` is { mode: "graphics", group: "Weapons", kind: "bombs" }; a mode
 * alone is { mode }. Only modes made here count (not a link elsewhere, not one still coming). A
 * mode or kind the Lab doesn't know is null: the Lab opens as it always does.
 */
export function fromAddress(search) {
  const q = new URLSearchParams(search || "");
  const m = modeNamed(q.get("mode") || "");
  if (!m || m.href || m.tag === "Coming") return null;
  const kind = q.get("kind");
  if (kind === null) return { mode: m.id };
  if (m.id !== "graphics" || !Object.hasOwn(KINDS, kind)) return null;
  return { mode: "graphics", group: KINDS[kind].group, kind };
}

/** The mode the Lab opens on: the one the address asks for, except a mode that waits for the site
    (modes.js `needs`), which opens once the status says it can: until then the Lab opens on ship. */
export function openingMode(asked) {
  return asked && !modeNamed(asked.mode)?.needs ? asked.mode : "ship";
}

/** Once /api/shiplab/status answers: the mode to switch to, or null. The address's From a 3D model
    opens now, unless the player has picked a mode meanwhile; a mode the site can't do closes. */
export function modeOnStatus({ asked, current, moved, available }) {
  if (available) return asked?.mode === "model" && !moved && current !== "model" ? "model" : null;
  return current === "model" ? "ship" : null;
}

export const baseSheetUrl = (kind, index) => (index?.sheets?.[kind] ? `/static/create/lab/base/${index.sheets[kind].file}` : null);

// ---------------------------------------------------------------- DOM

const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

function paint(canvas, picture) {
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(picture.data), picture.width, picture.height), 0, 0);
}

async function pngBytes(picture) {
  const c = canvasOf(picture.width, picture.height);
  paint(c, picture);
  const blob = await new Promise((resolve) => c.toBlob(resolve, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

function save(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A picture ({ width, height, data }) from a loaded file or a fetched image. */
async function pictureOf(blob) {
  const bitmap = await createImageBitmap(blob);
  const c = canvasOf(bitmap.width, bitmap.height), g = c.getContext("2d");
  g.drawImage(bitmap, 0, 0);
  return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
}

/** A canvas showing `picture`, for drawImage (Watch it fly). */
function canvasFor(picture) {
  const c = canvasOf(picture.width, picture.height);
  paint(c, picture);
  return c;
}

function start() {
  const $ = (id) => document.getElementById(id);
  const say = (text, bad = false) => { const m = $("msg"); m.textContent = text; m.className = bad ? "msg err" : "msg"; };
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const options = (select, names, any) => {
    select.replaceChildren(...(any ? ["any", ...names] : names).map((n) => el("option", { value: n, textContent: n === "any" ? "Any" : n[0].toUpperCase() + n.slice(1) })));
  };
  const still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // The modes down the side, from modes.js.
  $("lab-modes").replaceChildren(el("h2", { className: "kicker", textContent: "Make" }), ...MODES.flatMap((m, i) => {
    const tag = el("span", { className: `tag ${m.tag === "Free" ? "free" : "soon"}`, textContent: m.tag });
    const head = m.tag !== "Free" && MODES[i - 1]?.tag === "Free" ? [el("h2", { className: "kicker", textContent: "Coming" })] : [];
    if (m.href) return [...head, el("a", { className: "lab-mode", href: m.href }, `${m.label} `, tag)];
    if (m.tag !== "Free") return [...head, el("span", { className: "lab-mode off" }, `${m.label} `, tag)];
    const b = el("button", { type: "button", className: "lab-mode" }, `${m.label} `, tag);
    b.dataset.mode = m.id;
    b.setAttribute("aria-pressed", "false");
    if (m.needs) { b.dataset.needs = m.needs; b.hidden = true; } // shown once the site says it can
    return [...head, b];
  }));

  options($("palette"), Object.keys(PALETTES), true);
  options($("hull"), Object.keys(HULLS), true);
  options($("set-palette"), Object.keys(PALETTES), false);
  $("for-ship").replaceChildren(...SHIP_NAMES.map((n, i) => el("option", { value: String(i), textContent: n })));

  const state = {
    mode: "ship",
    one: { seed: newSeed(), front: 0 },
    set: { seed: newSeed(), palette: Object.keys(PALETTES)[0], locked: {}, fronts: Array(8).fill(0), shown: 0 },
    sheets: [], // what is shown: [{ slot, seed, sheet }]
    gfx: { group: "Weapons", kind: "bombs", seed: newSeed(), how: "new", template: null, file: "", drawing: null, drawingFile: "",
      look: "game", palette: "none", turn: "", picture: null, base: null },
  };
  state.set.palette = $("set-palette").value = Object.keys(PALETTES)[state.set.seed % Object.keys(PALETTES).length];

  // The base set: the recolour template where no sheet is loaded, and Watch it fly's bursts.
  const base = { index: null, pictures: new Map() };
  const baseReady = fetch("/static/create/lab/base/index.json").then((r) => (r.ok ? r.json() : null)).then((x) => { base.index = x; }).catch(() => {});
  async function basePicture(kind) {
    await baseReady;
    const url = baseSheetUrl(kind, base.index);
    if (!url) return null;
    if (!base.pictures.has(kind))
      base.pictures.set(kind, fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject())).then(pictureOf).catch(() => null));
    return base.pictures.get(kind);
  }
  const booms = {};
  Promise.all(["explode0", "explode2", "empburst", "exhaust"].map(async (k) => { const p = await basePicture(k); if (p) booms[k] = canvasFor(p); }));

  const pick = (v) => (v === "any" ? undefined : v);
  function drawShip() {
    const { seed, front } = state.one;
    const sheet = sheetOf(ship(seed, { palette: pick($("palette").value), hull: pick($("hull").value) }));
    state.sheets = [{ slot: Number($("for-ship").value), seed, sheet: front ? rebaseSheet(sheet, front) : sheet }];
    $("seed").value = String(seed);
    show(0);
  }
  function drawSet() {
    const s = state.set;
    const ships = shipSet(s.seed, { palette: s.palette, locked: s.locked });
    state.sheets = ships.map((x) => {
      const sheet = sheetOf(x.picture);
      return { slot: x.slot, seed: x.seed, sheet: s.fronts[x.slot] ? rebaseSheet(sheet, s.fronts[x.slot]) : sheet };
    });
    $("set-grid").replaceChildren(...state.sheets.map((x) => {
      const c = canvasOf(CELL, CELL);
      c.className = "pixel";
      paint(c, frameOf(x.sheet, 0));
      c.title = `Look at the ${SHIP_NAMES[x.slot]}`;
      c.addEventListener("click", () => { s.shown = x.slot; drawSet(); });
      const lock = el("button", { type: "button", textContent: s.locked[x.slot] !== undefined ? "Unlock" : "Lock" });
      lock.setAttribute("aria-pressed", String(s.locked[x.slot] !== undefined));
      lock.addEventListener("click", () => {
        if (s.locked[x.slot] !== undefined) delete s.locked[x.slot];
        else s.locked[x.slot] = x.seed;
        drawSet();
      });
      return el("li", { className: (x.slot === s.shown ? "on " : "") + (s.locked[x.slot] !== undefined ? "locked" : "") },
        c, el("span", { className: "name", textContent: SHIP_NAMES[x.slot] }), lock);
    }));
    show(s.shown);
  }

  let shown = null; // the sheet in the big view and the previews
  function show(i) {
    shown = state.sheets.find((x) => x.slot === i) ?? state.sheets[0];
    paint($("sheet"), shown.sheet);
    $("sheet-for").textContent = state.mode === "set" ? `· ${SHIP_NAMES[shown.slot]}` : "";
    const date = today();
    const palette = state.mode === "set" ? state.set.palette : pick($("palette").value) ?? "random";
    $("credit").textContent = creditNote({ seeds: state.sheets.map((x) => x.seed), palette, date });
    $("ship-visual").textContent = shipVisual(packIdFor($("pack-name").value), ids());
    flyShip();
  }
  /** Sheet ids in the pack: the one chosen for a single ship; 1-8 by game ship for a set. */
  const ids = () => (state.mode === "set" ? state.sheets.map((x) => ({ slot: x.slot, id: x.slot + 1 }))
    : [{ slot: Number($("for-ship").value), id: Number($("sheet-id").value) }]);

  // ---- Watch it fly: the ship, or the graphic's shots, at the game's own size and speed.
  const flights = { ship: null, gfx: null };
  function flyShip() {
    flights.ship?.stop();
    flights.ship = startFly($("fly"), { kind: "ship", sheet: canvasFor(shown.sheet), booms, zoom: 1 });
  }
  $("fly").addEventListener("keydown", (e) => {
    const k = FLY_KEYS[e.key.toLowerCase()];
    if (k) { flights.ship?.key(k, true); e.preventDefault(); }
  });
  $("fly").addEventListener("keyup", (e) => { const k = FLY_KEYS[e.key.toLowerCase()]; if (k) flights.ship?.key(k, false); });
  $("fly").addEventListener("blur", () => { for (const k of new Set(Object.values(FLY_KEYS))) flights.ship?.key(k, false); });
  $("fly").addEventListener("click", () => $("fly").focus());

  let shot = 0;
  function flyGraphic() {
    flights.gfx?.stop();
    flights.gfx = null;
    const g = state.gfx, on = state.mode === "graphics" && flies(g.kind) && !!g.picture;
    $("gfx-fly-box").hidden = !on;
    if (!on) return;
    const list = shots(g.kind);
    shot = Math.min(shot, list.length - 1);
    $("gfx-shots").replaceChildren(...list.map((x, i) => {
      const b = el("button", { type: "button", textContent: x.label });
      b.setAttribute("aria-pressed", String(i === shot));
      b.addEventListener("click", () => { shot = i; flyGraphic(); });
      return b;
    }));
    flights.gfx = startFly($("gfx-fly"), { kind: g.kind, sheet: canvasFor(g.picture), booms, shot, zoom: 2 });
  }

  // ---- Graphics: one sheet at twice its size, every type of it, and the detail of one.
  const tiles = []; // [{ canvas, picture, strip, t }] animated together
  function tile(strip, size, label) {
    const canvas = canvasOf(size, size);
    canvas.className = "pixel";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    const t = { canvas, strip, t: 0 };
    tiles.push(t);
    drawTile(t);
    return canvas;
  }
  function drawTile(x) {
    const g = state.gfx, s = x.strip, c = x.canvas, ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    if (!g.picture) return;
    const f = frameAt(g.picture, s.first + (x.t % s.n), s.w, s.h, s.cols);
    const k = Math.min(c.width / s.w, c.height / s.h), scale = k >= 1 ? Math.max(1, Math.floor(k * 0.9)) : k;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvasFor(f), Math.round((c.width - s.w * scale) / 2), Math.round((c.height - s.h * scale) / 2), Math.round(s.w * scale), Math.round(s.h * scale));
  }
  function openDetail(strip, label) {
    $("gfx-detail-title").textContent = `${KINDS[state.gfx.kind].label}: ${label}`;
    const c = $("gfx-detail-canvas");
    tiles.splice(0, tiles.length, ...tiles.filter((x) => x.canvas !== c));
    tiles.push({ canvas: c, strip, t: 0 });
    drawTile(tiles.at(-1));
    $("gfx-detail").showModal();
  }
  $("gfx-detail-close").addEventListener("click", () => $("gfx-detail").close());

  function drawTypes() {
    const g = state.gfx, list = strips(g.kind), types = TYPES[g.kind];
    tiles.length = 0;
    const byRow = new Map(list.map((s) => [s.row, s]));
    let body;
    if (types) {
      const labelled = types.rows.some(([r]) => r);
      body = el("div", { className: `lab-types${types.big ? " big" : ""}` });
      body.setAttribute("role", "table");
      body.style.gridTemplateColumns = `${labelled ? "auto " : ""}repeat(${types.cols.length}, max-content)`;
      if (labelled) body.append(el("span"));
      body.append(...types.cols.map((c) => el("span", { className: "col", textContent: c })));
      for (const [name, rows] of types.rows) {
        if (labelled) body.append(el("span", { className: "rowname", textContent: name }));
        types.cols.forEach((col, i) => {
          if (i >= rows.length) return body.append(el("span"));
          const what = name ? `${name} ${/^\d+$/.test(col) ? "level " : ""}${col}` : col;
          const b = el("button", { type: "button", className: "lab-type", title: `See ${what} bigger` }, tile(byRow.get(rows[i]), types.big ? 96 : 56, what));
          b.addEventListener("click", () => openDetail(byRow.get(rows[i]), what));
          body.append(b);
        });
      }
    } else {
      body = el("ol", { className: "lab-rows" }, ...list.map((s) => {
        const b = el("button", { type: "button", className: "lab-type", title: `See ${s.label} bigger` }, tile(s, s.n === 1 && s.w > 96 ? 160 : 72, s.label));
        b.addEventListener("click", () => openDetail(s, s.label));
        return el("li", {}, b, el("span", { className: "name", textContent: s.label }));
      }));
    }
    $("gfx-types").replaceChildren(body);
  }

  function hows() {
    const g = state.gfx, list = howsOf(g.kind);
    if (!list.includes(g.how)) g.how = list[0];
    $("gfx-hows").replaceChildren(...list.map((h) => {
      const b = el("button", { type: "button", textContent: howLabel(h), className: h === g.how ? "button" : "" });
      b.setAttribute("aria-pressed", String(h === g.how));
      b.addEventListener("click", () => { Object.assign(g, { how: h, seed: newSeed() }); say(""); drawGraphic(); });
      return b;
    }));
  }

  let drawing = 0; // the latest draw: an older one that finishes late is dropped
  async function drawGraphic() {
    const g = state.gfx, spec = KINDS[g.kind], grid = gridOf(g.kind), mine = ++drawing;
    hows();
    $("gfx-hint").textContent = spec.hint;
    $("gfx-for").textContent = `· ${spec.label}, ${grid.width}×${grid.height}`;
    $("gfx-picture-box").hidden = g.how !== "picture";
    $("gfx-prompt-note").hidden = g.how !== "prompt";
    const turns = turnsOf(g.kind);
    $("gfx-turn-field").hidden = !turns.length;
    $("gfx-turn").replaceChildren(el("option", { value: "", textContent: "As made" }), ...turns.map((t) => el("option", { value: t, textContent: t[0].toUpperCase() + t.slice(1) })));
    if (!turns.includes(g.turn)) g.turn = "";
    $("gfx-turn").value = g.turn;
    $("gfx-palette").value = g.palette;
    $("gfx-look").value = g.look;

    let template = g.template;
    if (!template && g.how === "recolor") template = await basePicture(g.kind);
    if (mine !== drawing) return;
    const made = g.how === "prompt" ? { problem: null } : makeGraphic({ kind: g.kind, seed: g.seed, how: g.how, template, picture: g.drawing, look: look(g.look) });
    const done = made.picture ? finish(g.kind, made.picture, { turn: g.turn, palette: g.palette, template }) : made;
    if (done.problem) say(done.problem, true);
    g.picture = done.picture ?? null;
    const c = $("gfx-sheet");
    if (g.picture) paint(c, g.picture);
    else { c.width = grid.width; c.height = grid.height; c.getContext("2d").clearRect(0, 0, c.width, c.height); }
    c.style.width = `${Math.min(grid.width * 2, 720)}px`;
    drawTypes();
    $("credit").textContent = g.picture ? graphicCredit({ kind: g.kind, seed: g.seed, how: g.how, fromSheet: !!g.template, date: today(), palette: g.palette, turn: g.turn }) : "";
    $("gfx-where").textContent = graphicWhere(g.kind);
    flyGraphic();
  }

  function kinds() {
    const g = state.gfx;
    for (const b of $("gfx-groups").children) b.setAttribute("aria-pressed", String(b.dataset.group === g.group));
    $("gfx-kind").replaceChildren(...kindsIn(g.group).map((k) => el("option", { value: k, textContent: KINDS[k].label })));
    if (KINDS[g.kind].group !== g.group) g.kind = kindsIn(g.group)[0];
    $("gfx-kind").value = g.kind;
  }
  $("gfx-groups").replaceChildren(...GROUPS.map((name) => {
    const b = el("button", { type: "button", className: "lab-group", textContent: name });
    b.dataset.group = name;
    b.addEventListener("click", () => { state.gfx.group = name; kinds(); changeKind(); });
    return b;
  }));
  $("gfx-palette").replaceChildren(...SHEET_PALETTES.map((n) => el("option", { value: n, textContent: n === "none" ? "As made" : n === "default" ? "The game's" : n[0].toUpperCase() + n.slice(1) })));
  $("gfx-look").replaceChildren(...LOOKS.map((n) => el("option", { value: n, textContent: n[0].toUpperCase() + n.slice(1) })));

  function setMode(mode) {
    state.mode = mode;
    for (const b of document.querySelectorAll(".lab-mode[data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    const gfx = mode === "graphics";
    const mdl = mode === "model";
    $("ship-tools").hidden = mode !== "ship";
    $("set-tools").hidden = mode !== "set";
    $("gfx-tools").hidden = !gfx;
    $("model-tools").hidden = !mdl;
    $("ship-view").hidden = $("pack-fields").hidden = $("ship-visual-box").hidden = gfx || mdl;
    $("gfx-where-box").hidden = !gfx;
    $("for-ship-field").hidden = $("sheet-id-field").hidden = mode !== "ship";
    $("keep").textContent = addLabel(mode);
    $("download-png").textContent = gfx || mdl ? "Download PNG" : "Sheet PNG";
    $("download-png").className = gfx || mdl ? "button" : "";
    $("credit-head").textContent = gfx || mdl ? "Credit" : "In the pack's description";
    say("");
    if (gfx) { flights.ship?.stop(); kinds(); drawGraphic(); }
    else if (mdl) {
      flights.ship?.stop(); flights.gfx?.stop(); $("gfx-fly-box").hidden = true;
      modelShow();
      if (model.msg) say(model.msg.text, model.msg.bad);
      if (model.waiting && !model.lost) modelWatch();
    }
    else { flights.gfx?.stop(); $("gfx-fly-box").hidden = true; if (mode === "set") drawSet(); else drawShip(); }
    if (!mdl) modelStop(); // a render keeps going on the service; the page asks again on the way back
  }
  let moved = false; // the player picked a mode: the address's mode no longer opens on its own
  for (const b of document.querySelectorAll(".lab-mode[data-mode]")) b.addEventListener("click", () => { moved = true; setMode(b.dataset.mode); });

  $("random").addEventListener("click", () => { state.one = { seed: newSeed(), front: 0 }; drawShip(); });
  $("use-seed").addEventListener("click", () => {
    const v = $("seed").value.trim(), n = Number(v);
    if (!/^\d+$/.test(v) || n >= 2 ** 31) return say("A seed is a whole number from 0 to 2147483647.", true);
    state.one = { seed: n, front: 0 };
    say("");
    drawShip();
  });
  for (const id of ["palette", "hull"]) $(id).addEventListener("change", () => { state.one.front = 0; drawShip(); });
  $("for-ship").addEventListener("change", () => { state.sheets[0].slot = Number($("for-ship").value); show(state.sheets[0].slot); });
  $("sheet-id").addEventListener("input", () => show(shown.slot));
  $("pack-name").addEventListener("input", () => show(shown.slot));
  $("reroll").addEventListener("click", () => { state.set.seed = newSeed(); for (let i = 0; i < 8; i++) if (state.set.locked[i] === undefined) state.set.fronts[i] = 0; drawSet(); });
  $("set-palette").addEventListener("change", () => { state.set.palette = $("set-palette").value; drawSet(); });

  function forgetSheet() {
    Object.assign(state.gfx, { template: null, file: "" });
    $("gfx-file").value = "";
    $("gfx-clear").hidden = true;
    $("gfx-loaded").textContent = "Optional: your own sheet at the stock size. Without one, Recolor starts from the Ship Lab's base set.";
  }
  function changeKind() {
    const g = state.gfx, was = g.file;
    g.kind = $("gfx-kind").value;
    // A loaded sheet fits one size: keep it only where it fits.
    const misfit = g.template && sheetProblem(g.kind, g.template);
    if (misfit) forgetSheet();
    say(misfit ? `${was} doesn't fit: ${misfit}` : "");
    drawGraphic();
  }
  $("gfx-kind").addEventListener("change", changeKind);
  $("gfx-again").addEventListener("click", () => { state.gfx.seed = newSeed(); say(""); drawGraphic(); });
  $("gfx-palette").addEventListener("change", () => { state.gfx.palette = $("gfx-palette").value; drawGraphic(); });
  $("gfx-turn").addEventListener("change", () => { state.gfx.turn = $("gfx-turn").value; drawGraphic(); });
  $("gfx-look").addEventListener("change", () => { state.gfx.look = $("gfx-look").value; drawGraphic(); });
  $("gfx-file").addEventListener("change", async () => {
    const file = $("gfx-file").files?.[0];
    if (!file) return;
    let pic;
    try { pic = await pictureOf(file); } catch { return say(`${file.name} isn't a picture this browser can read: load a PNG or BMP.`, true); }
    const g = state.gfx, problem = sheetProblem(g.kind, pic);
    if (problem) { $("gfx-file").value = ""; return say(problem, true); }
    Object.assign(g, { template: pic, file: file.name, seed: newSeed() });
    $("gfx-loaded").textContent = `Using ${file.name}: Recolor turns its colours to a new hue, and a new look keeps each row's colour from it.`;
    $("gfx-clear").hidden = false;
    say("");
    drawGraphic();
  });
  $("gfx-clear").addEventListener("click", () => { forgetSheet(); say(""); drawGraphic(); });
  $("gfx-picture").addEventListener("change", async () => {
    const file = $("gfx-picture").files?.[0];
    if (!file) return;
    try { state.gfx.drawing = await pictureOf(file); } catch { return say(`${file.name} isn't a picture this browser can read: load a PNG or BMP.`, true); }
    state.gfx.drawingFile = file.name;
    say("");
    drawGraphic();
  });

  // ---- From a 3D model: the site's Ship Lab worker renders it (mode-model.js); the page polls the job.
  const lab = shiplab();
  const me = api("/api/me");
  const model = { file: "", bytes: null, png: null, picture: null, roll: null, jobId: null, waiting: false, lost: false,
    poller: null, gen: 0, starting: false, msg: null };
  $("model-palette").replaceChildren(...MODEL_PALETTES.map((n) => el("option", { value: String(n), textContent: n ? `${n} colours` : "As rendered" })));
  $("model-ship").replaceChildren(...SHIP_NAMES.map((n, i) => el("option", { value: String(i), textContent: n })));
  me.then((r) => { $("model-signin").hidden = r.ok; });

  // The mode's words and credit show only while it is the mode: another mode's lines stay its own.
  function modelSay(text, bad = false) {
    model.msg = text ? { text, bad } : null;
    if (state.mode === "model") say(text, bad);
  }
  function modelSteps(job) {
    const list = $("model-steps");
    list.hidden = !job;
    list.replaceChildren(...(job ? progress(job).map((s) => el("li", { className: s.state, textContent: s.label })) : []));
  }
  function modelShow() {
    const m = model;
    $("model-check").hidden = !m.lost;
    if (state.mode !== "model") return;
    $("model-for").textContent = m.file ? `· ${m.file}` : "";
    const c = $("model-sheet");
    if (m.picture) paint(c, m.picture);
    else { c.width = 360; c.height = 144; c.getContext("2d").clearRect(0, 0, c.width, c.height); }
    $("model-roll-box").hidden = !m.roll;
    if (m.roll) paint($("model-roll"), m.roll);
    $("credit").textContent = m.picture ? modelCredit({ file: m.file, date: today() }) : "";
  }
  function modelStop() {
    model.poller?.stop();
    model.poller = null;
  }
  /** Polls the current job; an answer for an older render or file is dropped. */
  function modelWatch() {
    modelStop();
    const gen = model.gen;
    model.lost = false;
    $("model-check").hidden = true;
    model.poller = pollJob({ id: model.jobId, fetchJob: lab.job, onUpdate: (v) => { if (gen === model.gen) modelUpdate(v, gen); } });
  }
  async function modelUpdate(v, gen) {
    if (v.job) modelSteps(v.job);
    if (v.kind === "wait") return modelSay(v.job.state === "queued" ? "Queued: waiting for the Ship Lab." : "Rendering your model…");
    if (v.kind === "retrying") return modelSay(v.message);
    if (v.kind === "lost") {
      model.lost = true;
      $("model-check").hidden = false;
      return modelSay(v.message, true);
    }
    model.waiting = false;
    if (v.kind !== "done") return modelSay(v.message, true); // failed, gone or a state this page doesn't know
    let picture, roll = null;
    try {
      picture = await pictureOf(new Blob([v.sheet], { type: "image/png" }));
      if (v.roll) roll = await pictureOf(new Blob([v.roll], { type: "image/png" }));
    } catch { return gen === model.gen && modelSay("The render came back as a picture this browser can't read. Render it again.", true); }
    if (gen !== model.gen) return;
    Object.assign(model, { png: v.sheet, picture, roll });
    modelShow();
    modelSay("Rendered from your model.");
  }

  $("model-render").addEventListener("click", async () => {
    if (model.starting) return;
    if (!model.bytes) return modelSay("Load a .glb, .gltf or .obj first.", true);
    const gen = ++model.gen; // taken before any wait: a newer file or render makes this one stale
    modelStop();
    Object.assign(model, { jobId: null, waiting: false, lost: false });
    model.starting = true;
    $("model-render").disabled = true;
    modelSteps(null);
    modelSay("Sending your model to the Ship Lab…");
    try {
      const { bytes, file } = model;
      const tweaked = { front: $("model-front").value, tilt: $("model-tilt").value, palette: $("model-palette").value, outline: $("model-outline").checked };
      const s = await startRender({ token: gen, isCurrent: (t) => t === model.gen, signedIn: me.then((r) => r.ok),
        start: lab.start, job: () => renderJob(bytes, file, tweaked) });
      if (s.kind === "stale") return;
      if (s.kind !== "started") return modelSay(s.message, true);
      Object.assign(model, { jobId: s.id, waiting: true });
      modelSteps({ state: "queued" });
      modelSay("Queued: waiting for the Ship Lab.");
      if (state.mode === "model") modelWatch();
    } finally {
      model.starting = false;
      $("model-render").disabled = false;
    }
  });
  $("model-check").addEventListener("click", () => { if (model.waiting) modelWatch(); });
  $("model-file").addEventListener("change", async () => {
    const file = $("model-file").files?.[0];
    if (!file) return;
    const problem = modelProblem({ name: file.name, size: file.size });
    if (problem) { $("model-file").value = ""; return modelSay(problem, true); }
    const gen = ++model.gen;
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); }
    catch { return gen === model.gen && modelSay("That file couldn't be read. Try again.", true); }
    if (gen !== model.gen) return;
    modelStop();
    Object.assign(model, { file: file.name, bytes, png: null, picture: null, roll: null, jobId: null, waiting: false, lost: false });
    modelSteps(null);
    $("model-tweaks").hidden = false;
    modelSay("");
    modelShow();
  });

  $("sheet").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const n = Math.floor(((e.clientY - r.top) / r.height) * 4) * COLS + Math.floor(((e.clientX - r.left) / r.width) * COLS);
    if (n <= 0 || n >= FRAMES) return;
    if (state.mode === "set") {
      state.set.fronts[shown.slot] = rebasedFrom(n, state.set.fronts[shown.slot]);
      drawSet();
    } else {
      state.one.front = rebasedFrom(n, state.one.front);
      drawShip();
    }
    say(`Frame ${n} is now frame 0, pointing up.`);
  });

  // Previews: the turning ship and the roll; the graphic's types, playing together.
  const spin = $("spin").getContext("2d"), roll = $("roll");
  let tick = 0;
  function frameLoop() {
    tick++;
    if (state.mode === "graphics") {
      if (!still && tick % 5 === 0) for (const x of tiles) { x.t++; drawTile(x); }
    } else if (shown) {
      const f = frameOf(shown.sheet, Math.floor(tick / 4) % FRAMES);
      spin.putImageData(new ImageData(f.data, CELL, CELL), 0, 0);
      paint(roll, rollFrame(frameOf(shown.sheet, 0), Math.sin(tick / 40) * 75));
    }
    requestAnimationFrame(frameLoop);
  }

  // Download.
  const sheetFor = (slot) => state.sheets.find((x) => x.slot === slot)?.sheet ?? shown.sheet;
  async function packShips() {
    return Promise.all(ids().map(async ({ slot, id }) => ({ slot, id, png: await pngBytes(sheetFor(slot)) })));
  }
  $("download-pack").addEventListener("click", async () => {
    const name = $("pack-name").value.trim() || "Ship Lab ships";
    const problem = skinsProblem(ids().map(({ slot }) => ({ slot, sheet: sheetFor(slot) })));
    if (problem) return say(problem, true);
    const input = labPack({ name, author: $("pack-author").value, description: $("credit").textContent, ships: await packShips() });
    const r = await buildPack(input);
    if (!r.ok) return say(r.problems.map((p) => p.message).join(" "), true);
    save(r.zip, r.name, "application/zip");
    say(`Downloaded ${r.name}. Put it on your zone and add the [ShipVisual] lines to the arena's arena.conf.`);
  });
  $("download-png").addEventListener("click", async () => {
    if (state.mode === "graphics") {
      const g = state.gfx;
      if (!g.picture) return say(`Make a ${lower(KINDS[g.kind].label)} sheet first.`, true);
      save(await pngBytes(g.picture), graphicFile(g.kind), "image/png");
      return say(`Downloaded ${graphicFile(g.kind)}. ${graphicWhere(g.kind).split("\n")[1]}`);
    }
    if (state.mode === "model") {
      const m = model;
      if (!m.png) return say("Render a sheet from your model first.", true);
      save(m.png, modelFile(m.file), "image/png");
      return say(`Downloaded ${modelFile(m.file)}.`);
    }
    save(await pngBytes(shown.sheet), `${SHIP_NAMES[shown.slot].toLowerCase()}-${shown.seed}.png`, "image/png");
  });

  // Add to the Armory, for a signed-in account.
  const client = armory();
  me.then((r) => {
    const names = r.ok && Array.isArray(r.data?.names) ? r.data.names.map((n) => n?.name).filter((n) => typeof n === "string" && n) : [];
    if (!names.length) return;
    $("keep-as").replaceChildren(...names.map((n) => el("option", { value: n, textContent: n })));
    $("keep-in").hidden = false;
    $("keep-out").hidden = true;
  });
  $("keep").addEventListener("click", async () => {
    const madeBy = $("keep-as").value;
    if (state.mode === "graphics") {
      const g = state.gfx;
      if (!g.picture) return say(`Make a ${lower(KINDS[g.kind].label)} sheet first.`, true);
      const r = await keepGraphic(client, { png: await pngBytes(g.picture), name: `Ship Lab ${KINDS[g.kind].label} ${g.seed}`.slice(0, 48), madeBy, kind: g.kind });
      return r.ok ? say(addedWords(1)) : say(notAdded(r), true);
    }
    if (state.mode === "model") {
      const m = model;
      if (!m.png) return say("Render a sheet from your model first.", true);
      const r = await keepRender({ png: m.png, name: `Rendered from ${m.file}`.slice(0, 48), madeBy, slot: Number($("model-ship").value) });
      return r.ok ? say(addedWords(1)) : say(notAdded(r), true);
    }
    const todo = state.mode === "set" ? state.sheets : [shown];
    for (const x of todo) {
      const name = `${$("pack-name").value.trim() || "Ship Lab"} ${SHIP_NAMES[x.slot]}`.slice(0, 48);
      const r = await keep(client, { png: await pngBytes(x.sheet), name, madeBy, slot: x.slot });
      if (!r.ok) return say(notAdded(r), true);
    }
    say(addedWords(todo.length));
  });

  forgetSheet();
  const asked = fromAddress(location.search);
  if (asked && asked.kind) Object.assign(state.gfx, { group: asked.group, kind: asked.kind });
  setMode(openingMode(asked));
  requestAnimationFrame(frameLoop);

  // From a 3D model shows only when the site says it renders: a 404, an error or no answer keeps it
  // hidden (mode-model.js modelAvailable), with the lede's line about it.
  lab.status().then((r) => {
    const on = modelAvailable(r);
    for (const b of document.querySelectorAll('.lab-mode[data-needs="render"]')) b.hidden = !on;
    $("model-note").hidden = !on;
    const next = modeOnStatus({ asked, current: state.mode, moved, available: on });
    if (next) setMode(next);
  });
}

if (typeof document !== "undefined" && document.getElementById("lab")) start();
