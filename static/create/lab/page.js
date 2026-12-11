// The Ship Lab page (/create/lab/): a random ship or a set of eight (procgen.js), its sheet, a
// turning and rolling preview and a small flight preview, then a ship pack to download (the pack
// creator's own buildPack) or the sheet kept in the account's Armory. Its weapon graphics mode
// (graphics.js) makes a new or recoloured weapon or item sheet at its stock size, for a PNG download
// or the Armory.
//
// The functions down to the DOM section are pure, for node tests; the page starts only in a browser.

import { ship, shipSet, sheet as sheetOf, newSeed, PALETTES, HULLS, SHIP_NAMES, CELL, COLS, FRAMES } from "./procgen.js";
import { SHEETS, LABELS, templateProblem, recolor, fresh } from "./graphics.js";
import { rebasedFrom } from "../ships.js";
import { buildPack } from "../core.js";
import { armory } from "../../armory-api.js";
import { api, messageFor } from "../../account.js";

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
 * The pack builder's input for a ship pack: { meta, files, sheets }. `ships` is [{ id, png }], the
 * sheets as PNG bytes; each is stored as assets/ship-<id>.png.
 */
export function labPack({ name, author = "", packId = packIdFor(name), version = "1.0.0", description, ships }) {
  const files = ships.map(({ id, png }) => ({ path: `assets/ship-${id}.png`, data: png }));
  return {
    meta: {
      pack_id: packId, version, name: String(name ?? "").trim(), description,
      authors: author.trim() ? [author.trim()] : [], license: "", homepage: "",
    },
    files,
    sheets: ships.map(({ id }) => ({ id, asset: `assets/ship-${id}.png` })),
  };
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

/** The frame a ship heading `degrees` clockwise from up is drawn with. */
export function frameForHeading(degrees) {
  return ((Math.round(degrees / 9) % FRAMES) + FRAMES) % FRAMES;
}

/** One step of the flight preview: turn, thrust and drift (the arena wraps round). */
export function fly(state, keys, { width, height }) {
  const heading = (state.heading + (keys.right ? 5 : 0) - (keys.left ? 5 : 0) + 360) % 360;
  const a = (heading * Math.PI) / 180, push = keys.up ? 0.12 : keys.down ? -0.08 : 0;
  let vx = (state.vx + Math.sin(a) * push) * 0.99, vy = (state.vy - Math.cos(a) * push) * 0.99;
  const speed = Math.hypot(vx, vy);
  if (speed > 4) { vx *= 4 / speed; vy *= 4 / speed; }
  return { heading, vx, vy, x: (state.x + vx + width) % width, y: (state.y + vy + height) % height };
}

/** Keeps a sheet in the account's Armory as a graphic for game ship `slot` (0-7). */
export function keep(client, { png, name, madeBy, slot }) {
  return client.uploadFile("graphic", png, { name, madeBy, sheet: `ship${slot + 1}` });
}

export const today = (now = new Date()) => now.toISOString().slice(0, 10);

// ---------------------------------------------------------------- weapon graphics

/** The weapon and item sheets the mode makes, in the picker's order. */
export const GRAPHIC_KINDS = Object.keys(SHEETS);

/**
 * A weapon or item sheet: { picture } at the stock size, or { problem } in words. `how` is "new"
 * (graphics.js fresh, keeping each row's colour from a loaded template) or "recolor" (needs one).
 */
export function makeGraphic({ kind, seed, how = "new", template = null }) {
  if (!SHEETS[kind]) return { problem: `There is no graphic called ${kind}.` };
  if (template) {
    const problem = templateProblem(kind, template);
    if (problem) return { problem };
  }
  if (how === "recolor") {
    if (!template) return { problem: `Load your ${LABELS[kind].toLowerCase()} sheet to recolour it.` };
    return { picture: recolor(template, seed) };
  }
  return { picture: fresh(kind, seed, template) };
}

/** What a weapon graphic's credit says about where it came from. */
export function graphicCredit({ kind, seed, how, fromSheet, date }) {
  if (how === "recolor") return `${LABELS[kind]} recoloured with the Ship Lab (seed ${seed}) from a sheet the maker loaded, on ${date}.`;
  const from = fromSheet ? ", row colours from a sheet the maker loaded" : "";
  return `${LABELS[kind]} drawn with the Ship Lab's procedural generator (seed ${seed}${from}) on ${date}.`;
}

/** The download's name: the stock sheet's name, as a PNG. */
export const graphicFile = (kind) => `${kind}.png`;

/**
 * Where a weapon graphic goes. The pack format carries ship sheets only ([[ship_sheet]]), so a stock
 * graphic cannot travel in a pack yet: the download is the PNG on its own.
 */
export function graphicWhere(kind) {
  return [
    "Packs carry ship sheets only, so this is a PNG on its own.",
    `In a client's graphics folder, rename it ${kind}.bm2 and put it over the stock file: the Foundation Client reads PNG in a .bm2.`,
    `With no ${kind}.bm2 or ${kind}.bmp there, ${kind}.png is read as it is.`,
  ].join("\n");
}

/** Frame `col` of row `r` of a sheet whose frames are `cell` pixels square. */
export function cellOf(picture, cell, col, r) {
  const f = { width: cell, height: cell, data: new Uint8ClampedArray(cell * cell * 4) };
  for (let y = 0; y < cell; y++) {
    const at = ((r * cell + y) * picture.width + col * cell) * 4;
    f.data.set(picture.data.subarray(at, at + cell * 4), y * cell * 4);
  }
  return f;
}

const ROLE_NAMES = { regular: "Regular", emp: "EMP", bounce: "Bounce", thor: "Thor", burst: "Burst", armed: "Armed",
  item: "Item", ball: "Ball", phased: "Phased", trail: "Trail", enemy: "Enemy", own: "Own" };

/** A row's caption: what it is and its weapon level ("Bounce L2", "Thor"). */
export const rowLabel = ({ role, level }) => `${ROLE_NAMES[role] ?? role}${level ? ` L${level}` : ""}`;

/** Keeps a weapon or item sheet in the account's Armory as a graphic standing in for stock sheet `kind`. */
export function keepGraphic(client, { png, name, madeBy, kind }) {
  return client.uploadFile("graphic", png, { name, madeBy, sheet: kind });
}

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

function start() {
  const $ = (id) => document.getElementById(id);
  const say = (text, bad = false) => { const m = $("msg"); m.textContent = text; m.className = bad ? "msg err" : "msg"; };
  const options = (select, names, any) => {
    select.replaceChildren(...(any ? ["any", ...names] : names).map((n) => Object.assign(document.createElement("option"), { value: n, textContent: n === "any" ? "Any" : n[0].toUpperCase() + n.slice(1) })));
  };
  options($("palette"), Object.keys(PALETTES), true);
  options($("hull"), Object.keys(HULLS), true);
  options($("set-palette"), Object.keys(PALETTES), false);
  $("gfx-kind").replaceChildren(...GRAPHIC_KINDS.map((k) => Object.assign(document.createElement("option"), { value: k, textContent: LABELS[k] })));
  $("gfx-kind").value = "bombs";
  $("for-ship").replaceChildren(...SHIP_NAMES.map((n, i) => Object.assign(document.createElement("option"), { value: String(i), textContent: n })));

  const state = {
    mode: "ship",
    one: { seed: newSeed(), front: 0 },
    set: { seed: newSeed(), palette: Object.keys(PALETTES)[0], locked: {}, fronts: Array(8).fill(0), shown: 0 },
    sheets: [], // what is shown: [{ slot, seed, sheet }]
    gfx: { kind: "bombs", seed: newSeed(), how: "new", template: null, file: "", picture: null },
  };
  state.set.palette = $("set-palette").value = Object.keys(PALETTES)[state.set.seed % Object.keys(PALETTES).length];

  const pick = (v) => (v === "any" ? undefined : v);
  function drawShip() {
    const { seed, front } = state.one;
    const base = sheetOf(ship(seed, { palette: pick($("palette").value), hull: pick($("hull").value) }));
    state.sheets = [{ slot: Number($("for-ship").value), seed, sheet: front ? rebaseSheet(base, front) : base }];
    $("seed").value = String(seed);
    show(0);
  }
  function drawSet() {
    const s = state.set;
    const ships = shipSet(s.seed, { palette: s.palette, locked: s.locked });
    state.sheets = ships.map((x) => {
      const base = sheetOf(x.picture);
      return { slot: x.slot, seed: x.seed, sheet: s.fronts[x.slot] ? rebaseSheet(base, s.fronts[x.slot]) : base };
    });
    const grid = $("set-grid");
    grid.replaceChildren(...state.sheets.map((x) => {
      const li = document.createElement("li");
      li.className = (x.slot === s.shown ? "on " : "") + (s.locked[x.slot] !== undefined ? "locked" : "");
      const c = canvasOf(CELL, CELL);
      c.className = "pixel";
      paint(c, frameOf(x.sheet, 0));
      c.title = `Look at the ${SHIP_NAMES[x.slot]}`;
      c.addEventListener("click", () => { s.shown = x.slot; drawSet(); });
      const name = Object.assign(document.createElement("span"), { className: "name", textContent: SHIP_NAMES[x.slot] });
      const lock = Object.assign(document.createElement("button"), { type: "button", textContent: s.locked[x.slot] !== undefined ? "Unlock" : "Lock" });
      lock.setAttribute("aria-pressed", String(s.locked[x.slot] !== undefined));
      lock.addEventListener("click", () => {
        if (s.locked[x.slot] !== undefined) delete s.locked[x.slot];
        else s.locked[x.slot] = x.seed;
        drawSet();
      });
      li.append(c, name, lock);
      return li;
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
  }
  /** Sheet ids in the pack: the one chosen for a single ship; 1-8 by game ship for a set. */
  const ids = () => (state.mode === "set" ? state.sheets.map((x) => ({ slot: x.slot, id: x.slot + 1 }))
    : [{ slot: Number($("for-ship").value), id: Number($("sheet-id").value) }]);

  // Weapon graphics: one sheet, shown at 2x, with each row animated below it.
  let rows = []; // [{ canvas, row }] for the animation
  function drawGraphic() {
    const g = state.gfx;
    const r = makeGraphic(g);
    if (r.problem) say(r.problem, true);
    g.picture = r.picture ?? null;
    const sheet = SHEETS[g.kind], c = $("gfx-sheet");
    $("gfx-for").textContent = `· ${LABELS[g.kind]}, ${sheet.width}×${sheet.height}`;
    $("gfx-recolor").disabled = !g.template;
    $("gfx-recolor").title = g.template ? "" : "Load your sheet first";
    if (g.picture) paint(c, g.picture);
    else { c.width = sheet.width; c.height = sheet.height; c.getContext("2d").clearRect(0, 0, c.width, c.height); }
    c.style.width = `${sheet.width * 2}px`;
    rows = sheet.rows.map((spec, i) => {
      const li = document.createElement("li"), canvas = canvasOf(sheet.cell, sheet.cell);
      canvas.className = "pixel";
      li.append(canvas, Object.assign(document.createElement("span"), { className: "name", textContent: rowLabel(spec) }));
      return { li, canvas, row: i };
    });
    $("gfx-rows").replaceChildren(...rows.map((x) => x.li));
    $("credit").textContent = graphicCredit({ kind: g.kind, seed: g.seed, how: g.how, fromSheet: !!g.template, date: today() });
    $("gfx-where").textContent = graphicWhere(g.kind);
  }
  async function pictureFrom(file) {
    const bitmap = await createImageBitmap(file);
    const c = canvasOf(bitmap.width, bitmap.height), g = c.getContext("2d");
    g.drawImage(bitmap, 0, 0);
    return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
  }

  function setMode(mode) {
    state.mode = mode;
    for (const b of document.querySelectorAll(".lab-mode[data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    const weapons = mode === "weapons";
    $("ship-tools").hidden = mode !== "ship";
    $("set-tools").hidden = mode !== "set";
    $("weapon-tools").hidden = !weapons;
    $("ship-view").hidden = $("pack-fields").hidden = $("ship-visual-box").hidden = weapons;
    $("gfx-where-box").hidden = !weapons;
    $("for-ship-field").hidden = $("sheet-id-field").hidden = mode !== "ship";
    $("keep-name-field").hidden = false;
    $("keep").textContent = mode === "set" ? "Keep all eight in my Armory" : "Keep in my Armory";
    $("download-png").textContent = weapons ? "Download PNG" : "Sheet PNG";
    $("download-png").className = weapons ? "button" : "";
    $("credit-head").textContent = weapons ? "Credit" : "In the pack's description";
    say("");
    if (weapons) drawGraphic(); else if (mode === "set") drawSet(); else drawShip();
  }
  for (const b of document.querySelectorAll(".lab-mode[data-mode]")) b.addEventListener("click", () => setMode(b.dataset.mode));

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
    Object.assign(state.gfx, { template: null, file: "", how: "new" });
    $("gfx-file").value = "";
    $("gfx-clear").hidden = true;
    $("gfx-loaded").textContent = "Optional: a BMP or PNG of the stock size.";
  }
  $("gfx-kind").addEventListener("change", () => {
    const g = state.gfx, was = g.file;
    g.kind = $("gfx-kind").value;
    g.how = "new";
    // A loaded sheet fits one size: keep it only where it fits.
    const misfit = g.template && templateProblem(g.kind, g.template);
    if (misfit) forgetSheet();
    say(misfit ? `${was} doesn't fit: ${misfit} Load a ${LABELS[g.kind].toLowerCase()} sheet to use one.` : "");
    drawGraphic();
  });
  $("gfx-new").addEventListener("click", () => { Object.assign(state.gfx, { seed: newSeed(), how: "new" }); say(""); drawGraphic(); });
  $("gfx-recolor").addEventListener("click", () => { Object.assign(state.gfx, { seed: newSeed(), how: "recolor" }); say(""); drawGraphic(); });
  $("gfx-file").addEventListener("change", async () => {
    const file = $("gfx-file").files?.[0];
    if (!file) return;
    let pic;
    try { pic = await pictureFrom(file); } catch { return say(`${file.name} isn't a picture this browser can read: load a PNG or BMP.`, true); }
    const g = state.gfx, problem = templateProblem(g.kind, pic);
    if (problem) { $("gfx-file").value = ""; return say(problem, true); }
    Object.assign(g, { template: pic, file: file.name, how: "new", seed: newSeed() });
    $("gfx-loaded").textContent = `Using ${file.name}. New look keeps each row's colour from it; Recolor turns all of its colours to a new hue.`;
    $("gfx-clear").hidden = false;
    say("");
    drawGraphic();
  });
  $("gfx-clear").addEventListener("click", () => {
    forgetSheet();
    say("");
    drawGraphic();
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

  // Previews: the turning ship, the roll, and the ship flying over a starfield.
  const spin = $("spin").getContext("2d"), roll = $("roll"), view = $("fly"), g = view.getContext("2d");
  const keys = {}, KEYS = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
  view.addEventListener("keydown", (e) => { if (KEYS[e.key]) { keys[KEYS[e.key]] = true; e.preventDefault(); } });
  view.addEventListener("keyup", (e) => { if (KEYS[e.key]) keys[KEYS[e.key]] = false; });
  view.addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
  view.addEventListener("click", () => view.focus());
  const stars = Array.from({ length: 140 }, (_, i) => ({ x: (i * 7919) % 480, y: (i * 104729) % 270, depth: 0.2 + ((i * 31) % 80) / 100 }));
  let craft = { heading: 0, vx: 0, vy: 0, x: 240, y: 135 }, tick = 0;
  const frameCanvas = canvasOf(CELL, CELL);
  function frameLoop() {
    tick++;
    if (state.mode === "weapons") {
      const g = state.gfx, sheet = SHEETS[g.kind];
      if (g.picture && tick % 6 === 0) {
        const col = (tick / 6) % sheet.frames;
        for (const x of rows) paint(x.canvas, cellOf(g.picture, sheet.cell, col, x.row));
      }
    } else if (shown) {
      const f = frameOf(shown.sheet, Math.floor(tick / 4) % FRAMES);
      spin.putImageData(new ImageData(f.data, CELL, CELL), 0, 0);
      paint(roll, rollFrame(frameOf(shown.sheet, 0), Math.sin(tick / 40) * 75));
      craft = fly(craft, keys, view);
      g.fillStyle = "#000";
      g.fillRect(0, 0, view.width, view.height);
      for (const s of stars) {
        g.fillStyle = `rgba(205, 214, 255, ${0.25 + s.depth * 0.6})`;
        g.fillRect(Math.floor((((s.x - craft.x * s.depth) % 480) + 480) % 480), Math.floor((((s.y - craft.y * s.depth) % 270) + 270) % 270), 1, 1);
      }
      paint(frameCanvas, frameOf(shown.sheet, frameForHeading(craft.heading)));
      g.imageSmoothingEnabled = false;
      g.drawImage(frameCanvas, Math.round(view.width / 2 - CELL / 2), Math.round(view.height / 2 - CELL / 2));
    }
    requestAnimationFrame(frameLoop);
  }

  // Download.
  async function packShips() {
    return Promise.all(ids().map(async ({ slot, id }) => ({ id, png: await pngBytes(state.sheets.find((x) => x.slot === slot)?.sheet ?? shown.sheet) })));
  }
  $("download-pack").addEventListener("click", async () => {
    const name = $("pack-name").value.trim() || "Ship Lab ships";
    const input = labPack({ name, author: $("pack-author").value, description: $("credit").textContent, ships: await packShips() });
    const r = await buildPack(input);
    if (!r.ok) return say(r.problems.map((p) => p.message).join(" "), true);
    save(r.zip, r.name, "application/zip");
    say(`Downloaded ${r.name}. Put it on your zone and add the [ShipVisual] lines to the arena's arena.conf.`);
  });
  $("download-png").addEventListener("click", async () => {
    if (state.mode === "weapons") {
      const g = state.gfx;
      if (!g.picture) return say(`Make a ${LABELS[g.kind].toLowerCase()} sheet first.`, true);
      save(await pngBytes(g.picture), graphicFile(g.kind), "image/png");
      return say(`Downloaded ${graphicFile(g.kind)}. ${graphicWhere(g.kind).split("\n")[1]}`);
    }
    save(await pngBytes(shown.sheet), `${SHIP_NAMES[shown.slot].toLowerCase()}-${shown.seed}.png`, "image/png");
  });

  // Keep in the Armory, for a signed-in account.
  const client = armory();
  api("/api/me").then((r) => {
    const names = r.ok && Array.isArray(r.data?.names) ? r.data.names.map((n) => n?.name).filter((n) => typeof n === "string" && n) : [];
    if (!names.length) return;
    $("keep-as").replaceChildren(...names.map((n) => Object.assign(document.createElement("option"), { value: n, textContent: n })));
    $("keep-in").hidden = false;
    $("keep-out").hidden = true;
  });
  $("keep").addEventListener("click", async () => {
    const madeBy = $("keep-as").value;
    if (state.mode === "weapons") {
      const g = state.gfx;
      if (!g.picture) return say(`Make a ${LABELS[g.kind].toLowerCase()} sheet first.`, true);
      const r = await keepGraphic(client, { png: await pngBytes(g.picture), name: `Ship Lab ${LABELS[g.kind]} ${g.seed}`.slice(0, 48), madeBy, kind: g.kind });
      return r.ok ? say("Kept in your Armory.") : say(r.error.message || messageFor(r), true);
    }
    const todo = state.mode === "set" ? state.sheets : [shown];
    for (const x of todo) {
      const name = `${$("pack-name").value.trim() || "Ship Lab"} ${SHIP_NAMES[x.slot]}`.slice(0, 48);
      const r = await keep(client, { png: await pngBytes(x.sheet), name, madeBy, slot: x.slot });
      if (!r.ok) return say(r.error.message || messageFor(r), true);
    }
    say(todo.length === 1 ? "Kept in your Armory." : `Kept all ${todo.length} in your Armory.`);
  });

  setMode("ship");
  requestAnimationFrame(frameLoop);
}

if (typeof document !== "undefined" && document.getElementById("lab")) start();
