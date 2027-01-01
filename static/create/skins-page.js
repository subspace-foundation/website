// The design editor's Skins tab: ship skins (spec page ship-visual, "Skins"), each drawn as one
// 36×36 picture of the ship pointing up (its art, skin-art.js) from which the page makes the
// 40-frame sheet and, unless the author imports one or turns it off, the roll image.
//
// What a design keeps of a skin (design.skins, data only; the runtime doesn't read it):
//
//   { id = 1, name = "Ember", ships = { 0, 1 }, roll = "made", access = "free", art = { ... } }
//
//   id      the [[ship_sheet]] id, 1-65535, unique among the pack's sheets
//   ships   the ships that may wear it (skin_ships): 0 Warbird to 7 Shark
//   roll    "made" (from the art), "imported" (the author's own roll image) or "none"
//   access  who may wear it in the zone's settings: "free", "staff", "earned" or "squad"
//           (with squad = "<squad name>"); only the zone config on this tab uses it
//   art     the art: 36 rows, each its pixels' RGBA in base64 (skin-art.js artRows)
//
// And design.cosmetic, when the author has chosen: true writes cosmetic = true (a cosmetic pack
// start sets it), false writes cosmetic = false, and no value leaves the manifest's as written.
// Adding a skin never makes a pack cosmetic by itself: a zone may require the pack for its HUD.
//
// The files at assets/skins/skin<id>.png and skin<id>-roll.png belong to this tab: a save writes
// them for the design's skins only, and drops a [[ship_sheet]] row that names one for a sheet id
// no skin has (a skin removed). The pack's other sheets are kept as written, less a roll_asset at
// one of these paths. The tab names what a save leaves out.
//
// The art is in the design, so the editor's undo takes back a stroke as it takes back a name. A
// save writes the sheet (assets/skins/skin<id>.png, frame 0 the art) and the roll image
// (assets/skins/skin<id>-roll.png) afresh from it, with the manifest's [[ship_sheet]] tables (the
// pack's other sheets kept as written). A skin with no art in its design (written by hand) takes
// its art from its sheet's frame 0.
//
// The stock ships' art is never loaded here: a skin is drawn, imported or recoloured from the
// author's own pictures.
//
// The functions down to the DOM section are pure, for node tests.

import { SHIPS, nextSheetId, skinProblem } from "./ships.js";
import {
  ART, ROLL_STEPS, blank, copyArt, turned, banked, sheetOf, rollOf, frameOf, rollWords, rollProblem, outsideCircle,
  artColours, pickedCount, recoloured, fitPicture, filled, hex, fromHex, encodePng, decodePng, artRows, artFromRows,
} from "./skin-art.js";
import { cosmeticPanel } from "./cosmetic.js";

export const SKIN_DIR = "assets/skins";
export const sheetPath = (id) => `${SKIN_DIR}/skin${id}.png`;
export const rollPath = (id) => `${SKIN_DIR}/skin${id}-roll.png`;
/** A file this tab writes (a skin's sheet or roll image), so a save replaces it. */
export const isSkinFile = (path) => /^assets\/skins\/skin\d+(-roll)?\.png$/.test(path);
export const ACCESS = Object.freeze([["free", "Anyone"], ["staff", "Staff"], ["squad", "A squad"], ["earned", "Earned (granted)"]]);
export const NAME_MAX = 32;

/** A new skin for `design`: the next free sheet id among the design's skins and the manifest's sheets. */
export function newSkin(design, manifestSheets = []) {
  const id = nextSheetId([...skinList(design), ...manifestSheets.filter((s) => Number.isInteger(s?.id))]);
  return { id, name: `Skin ${id}`, ships: [0], roll: "made", access: "free", art: artRows(starterArt()) };
}

/**
 * The [[ship_sheet]] row a skin writes; its roll image only when `roll` (one is written and usable).
 * A name the spec doesn't allow (1 to 32 characters) is left out, so the sheet is still drawn
 * while the tab says what's wrong with it.
 */
export function skinRow(skin, { roll = false } = {}) {
  const named = typeof skin.name === "string" && skin.name.length > 0 && [...skin.name].length <= NAME_MAX;
  return {
    id: skin.id, ...(named ? { name: skin.name } : {}), asset: sheetPath(skin.id),
    ...(roll ? { roll_asset: rollPath(skin.id) } : {}),
    skin_ships: shipsOf(skin),
  };
}

/**
 * The manifest's [[ship_sheet]] rows a save writes, or null to leave them as written (a design
 * with no skins list): the manifest's sheets whose ids no skin has, as written, then each skin's.
 * `rollOk(id)` says whether a skin's roll image is written.
 */
export function sheetsToWrite(design, manifestSheets, rollOk = () => false) {
  if (!Array.isArray(design.skins)) return null;
  return [...otherSheetsOf(design, manifestSheets), ...writtenSkins(design).map((s) => skinRow(s, { roll: rollOk(s.id) }))];
}

/** The skins a save writes: those with at least one ship (a skin for none isn't a valid sheet). */
export const writtenSkins = (design) => skinList(design).filter((s) => shipsOf(s).length > 0);

/**
 * The design's skins: the tables in its list (a nil or a number written there by hand is no skin),
 * or none when design.lua has no list there (a keyed table by hand, say).
 */
export const skinList = (design) => (Array.isArray(design?.skins) ? design.skins.filter((s) => s && typeof s === "object" && !Array.isArray(s)) : []);

/** A skin's ships as written: each of 0 (Warbird) to 7 (Shark) once, in order (design.lua may have others by hand). */
export const shipsOf = (skin) => (Array.isArray(skin?.ships) ? [...new Set(skin.ships)].filter((n) => Number.isInteger(n) && n >= 0 && n < SHIPS.length).sort((a, b) => a - b) : []);

/** The manifest's sheets a save keeps as written: not a skin's id, and not at a skin's path. */
export function otherSheetsOf(design, manifestSheets) {
  const mine = new Set(skinList(design).map((s) => s.id));
  return (Array.isArray(manifestSheets) ? manifestSheets : [])
    .filter((s) => !mine.has(s?.id) && !isSkinFile(String(s?.asset ?? "")))
    .map((s) => (isSkinFile(String(s?.roll_asset ?? "")) ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== "roll_asset")) : s));
}

/**
 * What a save leaves out under assets/skins/ (that path is the tab's): the manifest's sheets there
 * that no skin written has, and the pack's files there for no skin in the design. A skin with no
 * ship keeps its files (its art and roll image come back when a ship is picked); only its
 * [[ship_sheet]] row goes. [] for a design without a skins list, whose save leaves the pack's
 * sheets and files as they are.
 */
export function leftOut(design, manifestSheets, packFiles) {
  if (!Array.isArray(design.skins)) return [];
  const written = new Set(writtenSkins(design).map((s) => s.id));
  const mine = new Set(skinList(design).map((s) => s.id));
  const idOf = (path) => Number(/skin(\d+)(?:-roll)?\.png$/.exec(path)?.[1]);
  const why = (id) => (mine.has(id) ? ": its skin has no ship (0 to 7) picked (its art is kept)" : ": not a skin here");
  const rows = (Array.isArray(manifestSheets) ? manifestSheets : []).filter((x) => !written.has(x?.id) && isSkinFile(String(x?.asset ?? "")));
  const named = new Set(rows.map((x) => x.asset));
  const loose = (packFiles ?? []).map((f) => f.path).filter((p) => isSkinFile(p) && !mine.has(idOf(p)) && !named.has(p));
  return [...rows.map((x) => `sheet ${x.id} (${x.asset})${why(x.id)}`), ...loose.map((p) => `${p}${why(idOf(p))}`)];
}

// Whether the pack is cosmetic, and what a cosmetic design also does (cosmetic.js, shared with the
// Name effects tab).
export { isCosmetic, notCosmetic } from "./cosmetic.js";

// What the zone's settings can't hold: a comment starts at ";", a line ends a value. The server
// reads global.conf as Latin-1, so a letter beyond plain ASCII, saved as UTF-8, comes out garbled.
const CONFIG_BAD = /[;\n\r]/;
const ASCII = /^[\x20-\x7e]*$/;
const NOT_ASCII = "Use plain letters, digits and punctuation (ASCII) for the zone's settings: the server reads global.conf as Latin-1, so other letters come out garbled.";

/** A skin's problems, [{ field, message }]: its name, ships, squad and id (`all` is every skin). */
export function skinProblems(skin, all = [skin]) {
  const out = [];
  const name = typeof skin.name === "string" ? skin.name : "";
  if (!name.trim() || [...name].length > NAME_MAX)
    out.push({ field: "name", message: `A skin's name is 1 to ${NAME_MAX} characters.` });
  else if (name !== name.trim())
    out.push({ field: "name", message: "A skin's name doesn't start or end with a space: the zone's settings would drop it." });
  else if (CONFIG_BAD.test(name))
    out.push({ field: "name", message: 'A skin\'s name has no ";": in the zone\'s settings, it starts a comment.' });
  else if (!ASCII.test(name))
    out.push({ field: "name", message: NOT_ASCII });
  if (!Array.isArray(skin.ships) || !skin.ships.length)
    out.push({ field: "ships", message: "Pick at least one ship that may wear it." });
  else if (skin.ships.some((n) => !Number.isInteger(n) || n < 0 || n >= SHIPS.length) || new Set(skin.ships).size !== skin.ships.length)
    out.push({ field: "ships", message: "Each ship is 0 (Warbird) to 7 (Shark), named once: design.lua has others." });
  if (skin.access === "squad") {
    const sq = typeof skin.squad === "string" ? skin.squad.trim() : "";
    if (!sq) out.push({ field: "squad", message: "Name the squad whose members may wear it." });
    else if (/[;=:\[\]\n\r]/.test(sq)) out.push({ field: "squad", message: 'A squad name for the settings has no ";", "=", ":", "[" or "]".' });
    else if (!ASCII.test(sq)) out.push({ field: "squad", message: NOT_ASCII });
  }
  if (!Number.isInteger(skin.id) || skin.id < 1 || skin.id > 65535)
    out.push({ field: "id", message: "A skin's sheet id is a whole number from 1 to 65535." });
  else if (all.filter((s) => s.id === skin.id).length > 1)
    out.push({ field: "id", message: `Sheet id ${skin.id} is used twice.` });
  return out;
}

/** The ships as the zone's settings name them: "all", or their names. */
export function shipsWords(ships) {
  const set = [...new Set(ships)].sort((a, b) => a - b);
  return set.length === SHIPS.length ? "all" : set.map((s) => SHIPS[s]).join(" ");
}

/**
 * The zone's settings for these skins (an oss-server global.conf's [Skins] and [SkinSquads]), as
 * text to copy. `packId` and `version` name the pack, which the zone must also offer in [Packs].
 */
export function skinsConfig(packId, version, skins) {
  const listed = skins.filter((s) => shipsOf(s).length); // a skin for no ship isn't written
  const ids = (access) => listed.filter((s) => s.access === access).map((s) => s.id).join(" ");
  const lines = [
    `; The pack must be offered too: in [Packs], Optional = ${packId} ${version}`,
    "[Skins]",
    `Pack = ${packId}`,
    ...listed.map((s) => `Skin${s.id} = ${shipsWords(shipsOf(s))}, ${s.name}`),
  ];
  if (ids("free")) lines.push(`Free = ${ids("free")}`);
  if (ids("staff")) lines.push(`Staff = ${ids("staff")}`);
  const squads = new Map();
  for (const s of listed.filter((x) => x.access === "squad" && x.squad?.trim())) {
    const k = s.squad.trim();
    squads.set(k, [...(squads.get(k) ?? []), s.id]);
  }
  if (squads.size) lines.push("", "[SkinSquads]", ...[...squads].map(([k, v]) => `${k} = ${v.join(" ")}`));
  return lines.join("\n") + "\n";
}

/** The staff command that gives an earned skin to a player, one line per earned skin. */
export function grantLines(skins) {
  return skins.filter((s) => s.access === "earned" && shipsOf(s).length).map((s) => `?grant skin <player>:${s.id}`);
}

/** A simple hull to start from: the page's own drawing, two colours, the nose up. */
export function starterArt() {
  const art = blank();
  for (let y = 0; y < ART; y++)
    for (let x = 0; x < ART; x++) {
      const dx = x + 0.5 - ART / 2, dy = y + 0.5 - ART / 2;
      const hull = (dx / 5.5) ** 2 + (dy / 14) ** 2 <= 1;
      const wing = dy > 0 && dy < 9 && Math.abs(dx) <= 4 + (dy * 10) / 9 && Math.abs(dx) < 15;
      const fin = dy > 9 && dy < 14 && Math.abs(dx) < 3.5;
      if (hull) art.data.set(dy < -8 ? [150, 200, 255, 255] : [210, 215, 225, 255], (y * ART + x) * 4);
      else if (wing || fin) art.data.set([90, 100, 120, 255], (y * ART + x) * 4);
    }
  return art;
}

/** What the checks say about one skin: the sheet's problem, the roll's (or null) and a warning. */
export function skinChecks(art, { roll = "made", imported = null } = {}) {
  const sheet = skinProblem(sheetOf(art));
  let rollImg = null, rollIssue = null;
  if (roll === "made") rollImg = rollOf(art);
  else if (roll === "imported") rollImg = imported;
  if (rollImg) rollIssue = rollProblem(rollImg);
  else if (roll === "imported") rollIssue = { message: "No roll image imported yet.", bad: [] };
  const cut = outsideCircle(art);
  return {
    sheet, roll: rollIssue, rollImg: rollIssue ? null : rollImg,
    cut: cut ? `${cut} solid pixel${cut === 1 ? " is" : "s are"} outside the circle, so the corners are cut off as the ship turns.` : null,
  };
}

// ---------------------------------------------------------------- DOM

/** An RGBA image drawn on `canvas` at its size, pixels kept sharp; a canvas with no 2D context is left. */
function paint(canvas, img, { grid = false, guide = false } = {}) {
  const g = canvas.getContext?.("2d");
  if (!g || typeof ImageData !== "function") return;
  const src = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
  src.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, canvas.width, canvas.height);
  const k = canvas.width / img.width;
  if (grid) {
    g.strokeStyle = "rgba(127,127,127,0.18)";
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 1; i < img.width; i++) { g.moveTo(i * k + 0.5, 0); g.lineTo(i * k + 0.5, canvas.height); g.moveTo(0, i * k + 0.5); g.lineTo(canvas.width, i * k + 0.5); }
    g.stroke();
  }
  if (guide) {
    g.strokeStyle = "rgba(80,170,255,0.7)";
    g.setLineDash([6, 4]);
    g.beginPath();
    g.arc(canvas.width / 2, canvas.height / 2, canvas.width / 2 - 1, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
}

async function readPicture(bytes) {
  const mine = await decodePng(bytes).catch(() => null);
  if (mine) return mine;
  if (typeof createImageBitmap !== "function") return null;
  try {
    const bmp = await createImageBitmap(new Blob([bytes]));
    const c = Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
    const g = c.getContext("2d");
    g.drawImage(bmp, 0, 0);
    bmp.close?.();
    const d = g.getImageData(0, 0, c.width, c.height);
    return { width: d.width, height: d.height, data: d.data };
  } catch { return null; }
}

/**
 * Wires the Skins tab in `host`. `ed()` is the design editor: skins and their art change through
 * it, so its undo covers them. `session()` is the open pack; `onArt()` is called when what a save
 * writes changes outside the design (an imported roll image). Returns { open, render, files,
 * rollOk, art, apply, ... }.
 */
export function createSkinsView({ host, el, ed, session, onArt = () => {}, check = skinChecks, look = () => null, stage = null }) {
  const arts = new Map(); // skin id → its art (RGBA): the design's, or the stroke being drawn
  const synced = new Map(); // skin id → the design's art rows (joined) that `arts` holds
  const base = new Map(); // skin id → the art read from its sheet, for a design with no art rows (an undo back to it)
  const rolls = new Map(); // skin id → an imported roll image (RGBA)
  const raw = new Map(); // skin id → { sheet, roll } bytes kept as they were, for art that didn't read
  const checks = new Map(); // skin id → skinChecks(...), made again when its art changes
  const encoded = new Map(); // skin id → { art, sheet, roll } PNG bytes for the art drawn
  let selected = null;
  let tool = "pen", colour = "#d23c3c", mirror = false;
  // The frame viewer; block −1 is level. It plays unless the browser asks for reduced motion.
  let frame = 0, block = -1, timer = null;
  let pointer = null; // the pointer drawing the open stroke; another is ignored until it lifts
  let playing = !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let playBtn = null;
  let cursor = [18, 18], keyed = false; // the keyboard's pixel on the art, shown while the art has focus
  const rollVersion = new Map(); // skin id → a count of roll images imported, for the save's cache
  let msgEl = null; // kept across redraws, so a screen reader announces a change to it
  let frameText = null, frameSlider = null; // the viewer's label and slider, as last built
  let pick = { from: null, to: "#3cc864", tolerance: 24 };
  let message = "";
  let stroke = null; // the art before the stroke being drawn
  let last = null; // the stroke's last pixel, [x, y]: the next one is joined to it
  let tryPart = "me", tryShip = null; // "Try on the stage": the ship chosen, and its type

  const skins = () => skinList(ed()?.design);
  const skinOf = (id) => skins().find((s) => s.id === id) ?? null;
  const btn = (text, onclick, extra = {}) => el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: text, onclick, ...extra });
  // A swatch: a small canvas filled with the colour (the page's CSP allows no style attributes).
  function swatch(colour) {
    const c = el("canvas", { width: 18, height: 18, class: "c2-swatchfill", "aria-hidden": "true" });
    const g = c.getContext?.("2d");
    if (g) { g.fillStyle = colour; g.fillRect(0, 0, 18, 18); }
    return c;
  }

  // The checks for skin `id`, made again when its art, roll mode or imported roll image changes
  // (an undo can change the roll mode alone).
  function checkOf(id) {
    const s = skinOf(id), art = arts.get(id);
    if (!s || !art) return null;
    const key = `${s.roll}|${rollVersion.get(id) ?? 0}`;
    const had = checks.get(id);
    if (had?.key === key) return had.c;
    const c = check(art, { roll: s.roll, imported: rolls.get(id) ?? null });
    checks.set(id, { key, c });
    return c;
  }
  const touched = (id) => { checks.delete(id); }; // the art changed
  const rowsKey = (s) => (Array.isArray(s?.art) ? s.art.join("") : "");

  /** `arts` as the design has them now (after an undo, say); a stroke being drawn is kept. */
  function sync() {
    for (const s of skins()) {
      const key = rowsKey(s);
      if (synced.get(s.id) === key) continue;
      const art = artFromRows(s.art) ?? base.get(s.id) ?? null;
      if (art) arts.set(s.id, art);
      if (artFromRows(s.art)) raw.delete(s.id);
      else if (!art) arts.delete(s.id);
      synced.set(s.id, key);
      touched(s.id);
    }
  }

  /**
   * Reads each skin's art: the design's, else its sheet's frame 0 (else the simple hull, for a skin
   * the pack has no sheet for); and any imported roll image.
   */
  async function open() {
    dropStroke();
    arts.clear(); synced.clear(); base.clear(); rolls.clear(); raw.clear(); checks.clear(); encoded.clear();
    message = "";
    const files = session()?.files ?? [];
    const bytesAt = (p) => files.find((f) => f.path === p)?.data ?? null;
    for (const s of skins()) {
      synced.set(s.id, rowsKey(s));
      const art = artFromRows(s.art);
      if (art) arts.set(s.id, art);
      else {
        const sheetBytes = bytesAt(sheetPath(s.id));
        const sheet = sheetBytes ? await readPicture(sheetBytes) : null;
        if (sheet && sheet.width === ART * 10 && sheet.height === ART * 4) base.set(s.id, frameOf(sheet, 0));
        else if (sheetBytes) raw.set(s.id, { sheet: sheetBytes, roll: bytesAt(rollPath(s.id)) });
        else base.set(s.id, starterArt());
        if (base.has(s.id)) arts.set(s.id, base.get(s.id));
      }
      if (s.roll === "imported") {
        const rb = bytesAt(rollPath(s.id));
        const img = rb ? await readPicture(rb) : null;
        if (img) rolls.set(s.id, img);
      }
    }
    selected = skins()[0]?.id ?? null;
    render();
  }

  /**
   * The files a save writes for the skins of `design` (the editor's now, unless given): each one's
   * sheet and, when usable, its roll image; a skin with no ship too, so nothing of it is lost while
   * no ship is picked (the manifest names only the skins written). What to write is settled from `design` before the first
   * PNG is encoded, so an edit made meanwhile can't mix into it; a save names in the manifest
   * exactly the roll images this returns.
   */
  async function files(design = ed()?.design ?? {}) {
    const jobs = [];
    for (const s of skinList(design)) {
      const art = artFromRows(s.art) ?? base.get(s.id) ?? null;
      if (!art) {
        const kept = raw.get(s.id);
        if (kept?.sheet) jobs.push({ path: sheetPath(s.id), data: kept.sheet });
        if (kept?.roll && s.roll !== "none") jobs.push({ path: rollPath(s.id), data: kept.roll });
        continue;
      }
      const key = `${Array.isArray(s.art) ? s.art.join("") : `sheet${s.id}`}|${s.roll}|${rollVersion.get(s.id) ?? 0}`;
      let e = encoded.get(s.id);
      if (e?.key !== key) {
        const c = check(art, { roll: s.roll, imported: rolls.get(s.id) ?? null });
        e = { key, sheet: encodePng(sheetOf(art)), roll: c.rollImg ? encodePng(c.rollImg) : null };
        encoded.set(s.id, e);
      }
      jobs.push({ path: sheetPath(s.id), data: e.sheet });
      if (e.roll) jobs.push({ path: rollPath(s.id), data: e.roll });
    }
    return Promise.all(jobs.map(async (j) => ({ path: j.path, data: await j.data })));
  }

  /** Whether skin `id`'s roll image is written (usable, and not turned off). */
  function rollOk(id) {
    const s = skinOf(id);
    if (!s || s.roll === "none") return false;
    if (!arts.has(id)) return !!raw.get(id)?.roll;
    return !!checkOf(id)?.rollImg;
  }

  // ---- changing a skin's pixels ------------------------------------------------------------------

  /** Puts `art` in skin `id`'s design: one undo step, and a save. */
  function setArt(id, art) {
    arts.set(id, art);
    const rows = artRows(art);
    synced.set(id, rows.join(""));
    touched(id);
    ed().change((d) => { const s = skinList(d).find((x) => x.id === id); if (s) s.art = rows; });
    render();
  }

  /** The tool at art pixel (x, y) of the selected skin, as one undo step unless a stroke is open. */
  function apply(x, y) {
    const id = selected, art = arts.get(id);
    if (!art || x < 0 || y < 0 || x >= ART || y >= ART) return;
    const rgba = tool === "erase" ? [0, 0, 0, 0] : [...fromHex(colour), 255];
    if (tool === "pick") {
      const i = (y * ART + x) * 4;
      if (art.data[i + 3]) { colour = hex(art.data.subarray(i, i + 3)); tool = "pen"; render(); }
      return;
    }
    let next;
    if (tool === "fill") {
      next = filled(art, x, y, rgba);
      if (mirror) next = filled(next, ART - 1 - x, y, rgba);
    } else {
      next = copyArt(art);
      for (const px of mirror ? [x, ART - 1 - x] : [x]) next.data.set(rgba, (y * ART + px) * 4);
    }
    if (next.data.every((v, i) => v === art.data[i])) return;
    // In a stroke, only the art and the preview are drawn: the checks (the sheet and all 400 roll
    // frames, tens of milliseconds) are made once, when it ends.
    if (stroke) { arts.set(id, next); drawArt(); return; }
    setArt(id, next);
  }

  /** The pen or eraser along a stroke to (x, y): every pixel on the line from the last one. */
  function strokeTo(x, y) {
    if (!last) { last = [x, y]; apply(x, y); return; }
    const [x0, y0] = last, n = Math.max(Math.abs(x - x0), Math.abs(y - y0));
    for (let i = 1; i <= n; i++) apply(Math.round(x0 + ((x - x0) * i) / n), Math.round(y0 + ((y - y0) * i) / n));
    last = [x, y];
  }

  let strokeId = null; // the skin a stroke draws on
  function beginStroke() { stroke = arts.get(selected) ? copyArt(arts.get(selected)) : null; strokeId = selected; last = null; }
  function endStroke() {
    last = null;
    if (!stroke) return;
    const id = strokeId, was = stroke;
    stroke = null;
    strokeId = null;
    // The skin and its art are there: a change to the design while the stroke was open dropped it (dropStroke).
    const art = arts.get(id);
    if (art.data.every((v, i) => v === was.data[i])) return;
    setArt(id, art);
  }
  /** A stroke still open when the design changes under it (an undo mid-drag) is dropped, not written over it. */
  function dropStroke() {
    if (!stroke) return;
    const id = strokeId;
    stroke = null;
    strokeId = null;
    last = null;
    pointer = null;
    if (id !== null) synced.delete(id); // the art is read again from the design
  }

  // An import goes to the skin it was chosen for: another may be picked, or this one removed, while it reads.
  async function importPicture(file) {
    const id = selected;
    const img = await readPicture(new Uint8Array(await file.arrayBuffer()));
    if (!skinOf(id)) return;
    if (!img) { message = `${file.name} isn't a picture this browser can read.`; render(); return; }
    const fit = fitPicture(img);
    if (fit.problem) { message = fit.problem; render(); return; }
    message = "";
    setArt(id, fit.art);
  }

  async function importRoll(file) {
    const id = selected;
    const img = await readPicture(new Uint8Array(await file.arrayBuffer()));
    if (!skinOf(id)) return;
    if (!img) { message = `${file.name} isn't a picture this browser can read.`; render(); return; }
    message = "";
    rolls.set(id, img);
    rollVersion.set(id, (rollVersion.get(id) ?? 0) + 1);
    touched(id);
    if (skinOf(id).roll !== "imported") change(id, (s) => { s.roll = "imported"; });
    else { onArt(); render(); }
  }

  // ---- the design's skins, through the editor -----------------------------------------------------

  // `merge` makes a run of typing one undo step.
  // The checks follow a change of roll mode by themselves (checkOf), so none are cleared here.
  function change(id, fn, merge = null) {
    ed().change((d) => { const s = skinList(d).find((x) => x.id === id); if (s) fn(s); }, { merge });
  }

  function add() {
    const s = newSkin(ed().design, session()?.report?.manifest?.ship_sheet ?? []);
    arts.set(s.id, starterArt());
    synced.set(s.id, s.art.join(""));
    ed().change((d) => { d.skins = [...skinList(d), s]; });
    selected = s.id;
    touched(s.id);
    render();
  }

  function remove(id) {
    ed().change((d) => { d.skins = skinList(d).filter((s) => s.id !== id); });
    selected = skins()[0]?.id ?? null;
    render();
  }

  // ---- drawing the tab ------------------------------------------------------------------------------

  let artCanvas = null, viewCanvas = null;
  function drawArt() {
    const art = arts.get(selected);
    if (artCanvas && art) {
      paint(artCanvas, art, { grid: true, guide: true });
      const g = keyed && artCanvas.getContext?.("2d");
      if (g) {
        const k = artCanvas.width / ART;
        g.strokeStyle = "#ffd23c";
        g.lineWidth = 2;
        g.strokeRect(cursor[0] * k + 1, cursor[1] * k + 1, k - 2, k - 2);
      }
    }
    drawView();
  }
  function drawView() {
    const art = arts.get(selected), c = stroke ? checks.get(selected)?.c : checkOf(selected);
    if (!viewCanvas || !art) return;
    // Made roll frames are drawn from the art as it is (in a stroke, too); an imported roll image as imported.
    const made = skinOf(selected)?.roll === "made";
    const img = rolledShown() && !made && c?.rollImg ? frameOf(c.rollImg, frame, block)
      : rolledShown() ? turned(banked(art, ROLL_STEPS[block]), frame * 9)
      : turned(art, frame * 9);
    paint(viewCanvas, img);
    if (frameText) frameText.textContent = frameLabel();
    if (frameSlider) frameSlider.value = String(frame);
  }
  // A bank is drawn from the roll image in use, or made from the art (failing frames and all, so the
  // author sees them); with no roll image to show, the frame is drawn level and says so.
  const rolledShown = () => block >= 0 && (skinOf(selected)?.roll === "made" || !!(stroke ? checks.get(selected)?.c : checkOf(selected))?.rollImg);
  const frameLabel = () => `Frame ${frame} (${frame * 9}°)${rolledShown() ? `, rolled ${rollWords(block)}` : block >= 0 ? ", level: no roll image to show" : ", level"}`;

  function tick() {
    if (!playing || !viewCanvas?.isConnected || host.hidden || host.closest?.("[hidden]")) { timer = null; return; }
    frame = (frame + 1) % 40;
    drawView();
    timer = setTimeout(tick, 90);
  }
  function play() {
    clearTimeout(timer);
    timer = null;
    if (playing && typeof setTimeout === "function" && viewCanvas?.getContext) timer = setTimeout(tick, 90);
  }

  function render() {
    const focused = globalThis.document?.activeElement;
    const keep = focused?.id && host.contains?.(focused) ? { id: focused.id, start: focused.selectionStart, end: focused.selectionEnd } : null;
    build();
    if (keep) {
      const again = globalThis.document.getElementById?.(keep.id);
      if (again) {
        again.focus();
        if (typeof keep.start === "number") try { again.setSelectionRange(keep.start, keep.end); } catch { /* not a text field */ }
      }
    }
  }

  function build() {
    dropStroke();
    sync();
    const list = skins();
    if (selected !== null && !skinOf(selected)) selected = list[0]?.id ?? null;
    const s = skinOf(selected);
    const head = el("div", { class: "c2-lkhead" },
      el("h2", { class: "c2-sub c2-first", id: "s-title", textContent: "Ship skins" }),
      el("p", { class: "c2-note", textContent: "A skin changes how a player's ship looks to everyone, and nothing else. Draw the ship pointing up: the page turns it into the 40 frames and the roll frames, and checks them as the game does. The zone decides who wears which, with the settings at the bottom." }),
      msgNode());
    const rows = el("ul", { class: "c2-skinlist", "aria-label": "Skins" }, ...list.map((x) => {
      const c = arts.has(x.id) ? checkOf(x.id) : null;
      const bad = c?.sheet || skinProblems(x, list).length;
      return el("li", {},
        el("button", { type: "button", id: `s-row-${x.id}`, class: `c2-skinrow${x.id === selected ? " sel" : ""}`, "aria-current": x.id === selected ? "true" : "false",
          onclick: () => { selected = x.id; frame = 0; render(); } },
          el("span", { class: "c2-skinname", textContent: x.name || `Skin ${x.id}` }),
          el("span", { class: "c2-lkind", textContent: `${shipsWords(shipsOf(x)) || "no ships"} · sheet ${x.id}` }),
          bad ? el("span", { class: "c2-lwarn", textContent: "Needs a fix" }) : null));
    }));
    const left = el("div", { class: "c2-lkcol c2-skinside" },
      el("h3", { class: "c2-lkgname", textContent: "Skins" }), rows,
      el("p", {}, btn("Add a skin", add, { id: "s-add" })),
      ...cosmeticBlock(),
      ...otherSheets());
    host.replaceChildren(head, s ? el("div", { class: "c2-skingrid" }, left, editorCol(s), sideCol(s, list)) : el("div", { class: "c2-skingrid" }, left,
      el("div", { class: "c2-lkcol" }, el("p", { class: "c2-note", id: "s-none", textContent: notAList()
        ? "design.lua's skins isn't a list, so the tab shows no skins and a save leaves the pack's sheets as they are. Adding a skin here makes it a list of the skins you add."
        : "No skins yet. Add one to draw it, or import a picture of your own ship." }))),
    configBlock(list));
    drawArt();
    play();
  }

  const notAList = () => { const v = ed()?.design?.skins; return v !== undefined && v !== null && !Array.isArray(v); };

  function msgNode() {
    msgEl ??= el("p", { class: "c2-msg err", id: "s-msg", role: "status" });
    if (msgEl.textContent !== message) msgEl.textContent = message;
    return msgEl;
  }

  // Whether the pack is cosmetic, the author's to choose, with what that means (cosmetic.js).
  const cosmeticBlock = () => cosmeticPanel({ el, ed, manifest: () => session()?.report?.manifest, look, prefix: "s" });

  function otherSheets() {
    const design = ed()?.design ?? {};
    const sheets = session()?.report?.manifest?.ship_sheet;
    const others = otherSheetsOf(design, sheets);
    const dropped = leftOut(design, sheets, session()?.files);
    const out = dropped.length ? [el("p", { class: "c2-note c2-lwarn", id: "s-dropped", textContent: `A save leaves out, under ${SKIN_DIR}/ (which belongs to this tab): ${dropped.join("; ")}. To keep one, ${dropped.some((d) => d.includes("has no ship")) ? "pick a ship for its skin, " : ""}undo its removal, or move it (and its row) elsewhere.` })] : [];
    if (!others.length) return out;
    return [...out, el("p", { class: "c2-note", textContent: `Also in manifest.toml: ${others.map((x) => `sheet ${x?.id}${x?.name ? ` (${x.name})` : ""}`).join(", ")}. They're kept as written; once a skin is saved, manifest.toml's [[ship_sheet]] tables are written afresh, so comments inside them aren't kept.` })];
  }

  function editorCol(s) {
    const id = s.id;
    const art = arts.get(id);
    if (!art) {
      return el("div", { class: "c2-lkcol" }, el("p", { class: "c2-note", textContent: `${sheetPath(id)} isn't a 360×144 sheet this page can read, so it's kept as it is. Start the art again to draw it here.` }),
        btn("Start the art again", () => setArt(id, starterArt()), { id: "s-restart" }));
    }
    const tools = [["pen", "Pen"], ["erase", "Eraser"], ["fill", "Fill"], ["pick", "Pick a colour"]];
    const toolbar = el("div", { class: "c2-skintools", role: "toolbar", "aria-label": "Drawing tools" },
      ...tools.map(([t, label]) => btn(label, () => { tool = t; render(); }, { id: `s-tool-${t}`, "aria-pressed": String(tool === t) })),
      el("label", { class: "c2-skincolour" }, "Colour ", el("input", { type: "color", value: colour, id: "s-colour", oninput: (ev) => { colour = ev.target.value; } })),
      btn("Mirror", () => { mirror = !mirror; render(); }, { id: "s-mirror", "aria-pressed": String(mirror), title: "Draw both halves at once, left and right" }),
      btn("Undo", () => ed().undo(), { id: "s-undo", disabled: !ed().canUndo }),
      btn("Redo", () => ed().redo(), { id: "s-redo", disabled: !ed().canRedo }));
    const verb = tool === "pick" ? "pick its colour" : tool === "erase" ? "erase" : tool === "fill" ? "fill" : "draw";
    artCanvas = el("canvas", { class: "c2-skinart", id: "s-art", width: 432, height: 432, tabIndex: 0, role: "application", "aria-roledescription": "pixel art", "aria-describedby": "s-cursor",
      "aria-label": `Skin ${s.name}'s art, 36 by 36 pixels, the ship pointing up. Click or drag to ${verb}; or move with the arrow keys (Shift for 4 pixels) and press Space to ${verb}.` });
    const cursorText = el("p", { class: "c2-lkroom", id: "s-cursor", "aria-live": "polite", textContent: keyed ? `Pixel ${cursor[0] + 1}, ${cursor[1] + 1}` : "" });
    artCanvas.addEventListener("focus", () => { keyed = artCanvas.matches?.(":focus-visible") ?? false; if (!keyed) return; cursorText.textContent = `Pixel ${cursor[0] + 1}, ${cursor[1] + 1}`; drawArt(); });
    artCanvas.addEventListener("blur", () => { keyed = false; cursorText.textContent = ""; drawArt(); });
    artCanvas.addEventListener("keydown", (ev) => {
      const step = ev.shiftKey ? 4 : 1;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      if (move) {
        ev.preventDefault();
        cursor = [Math.max(0, Math.min(ART - 1, cursor[0] + move[0])), Math.max(0, Math.min(ART - 1, cursor[1] + move[1]))];
        keyed = true;
        cursorText.textContent = `Pixel ${cursor[0] + 1}, ${cursor[1] + 1}`;
        drawArt();
      } else if (ev.key === " " || ev.key === "Enter") {
        ev.preventDefault();
        keyed = true;
        apply(...cursor);
      }
    });
    const at = (ev) => {
      const r = artCanvas.getBoundingClientRect?.();
      if (!r || !r.width) return null;
      return [Math.floor(((ev.clientX - r.left) / r.width) * ART), Math.floor(((ev.clientY - r.top) / r.height) * ART)];
    };
    artCanvas.addEventListener("pointerdown", (ev) => {
      if (stroke) return; // one pointer draws at a time
      const p = at(ev);
      if (!p) return;
      if (tool === "pen" || tool === "erase") { beginStroke(); pointer = ev.pointerId; artCanvas.setPointerCapture?.(ev.pointerId); strokeTo(...p); }
      else apply(...p);
    });
    const mine = (ev) => stroke && ev.pointerId === pointer;
    artCanvas.addEventListener("pointermove", (ev) => { if (mine(ev)) { const p = at(ev); if (p) strokeTo(...p); } });
    for (const e of ["pointerup", "pointercancel", "lostpointercapture"]) artCanvas.addEventListener(e, (ev) => { if (mine(ev)) { pointer = null; endStroke(); } });
    const file = el("input", { type: "file", accept: "image/png,image/bmp,image/gif,image/jpeg,image/webp", class: "c2-hidden", id: "s-import",
      onchange: (ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) importPicture(f); } });
    const starts = el("p", { class: "c2-skinstarts" },
      btn("Import a picture…", () => file.click(), { id: "s-import-btn", title: "A picture of your own ship pointing up: it's centred and fitted inside the circle" }), file,
      btn("Start from a simple hull", () => setArt(id, starterArt()), { id: "s-hull" }),
      btn("Clear", () => setArt(id, blank()), { id: "s-clear" }));
    return el("div", { class: "c2-lkcol c2-skinedit" },
      el("h3", { class: "c2-lkgname", textContent: "Art" }), toolbar, artCanvas, cursorText,
      el("p", { class: "c2-note", textContent: "Inside the dashed circle stays whole as the ship turns. Only your own art: the game's stock ships aren't offered here." }),
      starts, recolourBlock(art));
  }

  function recolourBlock(art) {
    const colours = artColours(art, { tolerance: pick.tolerance });
    if (pick.from && !colours.some((c) => c.colour === pick.from) && !pickedCount(art, pick.from, pick.tolerance)) pick.from = null;
    const n = pick.from ? pickedCount(art, pick.from, pick.tolerance) : 0;
    return el("div", { class: "c2-skinrecolour" },
      el("h3", { class: "c2-lkgname", textContent: "Recolour a part" }),
      el("p", { class: "c2-note", textContent: colours.length ? "Pick a part by its colour, then the colour to make it: its shading is kept." : "Draw or import the art first." }),
      el("div", { class: "c2-swatches", role: "group", "aria-label": "The art's colours" }, ...colours.map((c, i) => el("button", {
        type: "button", id: `s-sw-${i}`, class: "c2-swatch", "aria-pressed": String(pick.from === c.colour),
        "aria-label": `${c.colour}, ${c.count} pixel${c.count === 1 ? "" : "s"}`, title: `${c.colour}, ${c.count} pixel${c.count === 1 ? "" : "s"}`,
        onclick: () => { pick.from = c.colour; render(); } }, swatch(c.colour)))),
      el("label", {}, "Match within ", el("input", { type: "range", min: "0", max: "120", step: "4", value: String(pick.tolerance), id: "s-tol",
        onchange: (ev) => { pick.tolerance = Number(ev.target.value); render(); } })),
      el("label", { class: "c2-skincolour" }, "Make it ", el("input", { type: "color", value: pick.to, id: "s-to", oninput: (ev) => { pick.to = ev.target.value; } })),
      btn(pick.from ? `Recolour ${n} pixel${n === 1 ? "" : "s"}` : "Recolour", () => {
        if (!pick.from) return;
        setArt(selected, recoloured(arts.get(selected), pick.from, pick.to, pick.tolerance));
        pick.from = pick.to;
        render();
      }, { id: "s-recolour", disabled: !pick.from || !n }));
  }

  function sideCol(s, list) {
    const id = s.id;
    const c = arts.has(id) ? checkOf(id) : null;
    const problems = skinProblems(s, list);
    const msg = (field) => problems.find((p) => p.field === field)?.message ?? "";
    viewCanvas = el("canvas", { class: "c2-skinview", width: 144, height: 144, role: "img", "aria-label": "The skin turning, as the game draws it" });
    const frameIn = el("input", { type: "range", min: "0", max: "39", step: "1", value: String(frame), id: "s-frame", "aria-label": "Frame",
      oninput: (ev) => { frame = Number(ev.target.value); playing = false; if (playBtn) playBtn.textContent = "Play"; drawView(); } });
    const rollSel = el("select", { class: "c2-in", id: "s-rollview", "aria-label": "Roll shown",
      onchange: (ev) => { block = Number(ev.target.value); drawView(); } },
      el("option", { value: "-1", textContent: "Level", selected: block < 0 }),
      ...ROLL_STEPS.map((r, b) => el("option", { value: String(b), textContent: `Rolled ${rollWords(b)}`, selected: block === b, disabled: s.roll === "none" })));
    frameSlider = frameIn;
    frameText = el("p", { class: "c2-lkroom", id: "s-frame-label", textContent: frameLabel() });
    const viewer = el("div", { class: "c2-skinviewer" }, viewCanvas, frameText,
      el("p", { class: "c2-skinplay" }, playBtn = btn(playing ? "Pause" : "Play", () => { playing = !playing; render(); }, { id: "s-play" }), frameIn),
      el("label", {}, "Show ", rollSel));
    const check = (ok, text, kind = ok ? "pass" : "fail") => el("li", { class: kind }, el("span", { class: "c2-verdict", textContent: ok ? "✓" : kind === "note" ? "!" : "✗" }), " ", text);
    const rollText = s.roll === "none" ? "No roll frames: the ship is drawn level."
      : !c?.roll ? `Roll frames ${s.roll === "made" ? "made from the art" : "imported"}: all 400 pass.`
      : c.roll.bad.length ? `${c.roll.bad.length} of 400 roll frames fail (${c.roll.message}), so the game draws this skin level.`
      : `${c.roll.message} The game draws this skin level.`;
    const checksList = c ? el("ul", { class: "c2-checks c2-skinchecks", "aria-label": "Checks", id: "s-checks" },
      check(!c.sheet, c.sheet ?? "All 40 frames pass: 36×36, at least 200 solid pixels, centred within 5."),
      check(s.roll === "none" || !c.roll, rollText, s.roll === "none" ? "note" : c.roll ? "note" : "pass"),
      ...(c.cut ? [check(false, c.cut, "note")] : [])) : null;
    const rollFile = el("input", { type: "file", accept: "image/png", class: "c2-hidden", id: "s-rollfile",
      onchange: (ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) importRoll(f); } });
    const rollChoice = el("fieldset", { class: "c2-skinroll" }, el("legend", { textContent: "Roll frames" }),
      ...[["made", "Made from the art"], ["imported", "My own roll image"], ["none", "None (drawn level)"]].map(([v, label]) =>
        el("label", {}, el("input", { type: "radio", name: "s-roll", id: `s-roll-${v}`, value: v, checked: s.roll === v,
          onchange: () => change(id, (x) => { x.roll = v; }) }), ` ${label}`)),
      el("p", {}, btn("Import a roll image…", () => rollFile.click(), { id: "s-rollimport", title: "360×1440: 10 blocks of 40 frames, left 45° at the top to right 45° at the bottom" }), rollFile));
    const field = (label, input, m, mid) => el("div", { class: "c2-skinfield" }, el("label", { htmlFor: input.id, textContent: label }), input,
      el("p", { class: "c2-msg err", id: mid, textContent: m }));
    const nameIn = el("input", { class: "c2-in", id: "s-name", value: s.name, maxLength: 40, autocomplete: "off", "aria-describedby": "s-name-msg",
      oninput: (ev) => change(id, (x) => { x.name = ev.target.value; }, `skin:${id}:name`) });
    const ships = el("fieldset", { class: "c2-skinships", "aria-describedby": "s-ships-msg" }, el("legend", { textContent: "Ships that may wear it" }),
      ...SHIPS.map((name, n) => el("label", {}, el("input", { type: "checkbox", id: `s-ship-${n}`, value: String(n), checked: (s.ships ?? []).includes(n),
        onchange: (ev) => change(id, (x) => { x.ships = ev.target.checked ? [...new Set([...(x.ships ?? []), n])].sort((a, b) => a - b) : (x.ships ?? []).filter((v) => v !== n); }) }), ` ${name}`)),
      el("p", { class: "c2-msg err", id: "s-ships-msg", textContent: msg("ships") }));
    const access = el("select", { class: "c2-in", id: "s-access", onchange: (ev) => change(id, (x) => { x.access = ev.target.value; if (x.access !== "squad") delete x.squad; }) },
      ...ACCESS.map(([v, label]) => el("option", { value: v, textContent: label, selected: s.access === v })));
    const squad = s.access === "squad" ? field("Squad", el("input", { class: "c2-in", id: "s-squad", value: s.squad ?? "", autocomplete: "off", "aria-describedby": "s-squad-msg",
      oninput: (ev) => change(id, (x) => { x.squad = ev.target.value; }, `skin:${id}:squad`) }), msg("squad"), "s-squad-msg") : null;
    return el("div", { class: "c2-lkcol c2-skinmeta" },
      el("h3", { class: "c2-lkgname", textContent: "In the game" }), viewer, checksList, rollChoice,
      ...tryBlock(s),
      el("h3", { class: "c2-lkgname", textContent: "This skin" }),
      field("Name", nameIn, msg("name"), "s-name-msg"), ships,
      field("Who may wear it", access, "", "s-access-msg"), squad,
      el("p", { class: "c2-note", textContent: `Sheet id ${id}. ${msg("id")}` }),
      el("p", {}, btn("Remove this skin", () => remove(id), { id: "s-remove" })));
  }

  /**
   * "Try on the stage" (try-skin.js, through `stage`): the skin on your ship or the other one, as
   * one of the ships it lists; and taking the tried skins off. None without a stage. While no skin
   * can be tried (`stage.usable` false: a client without try_skin, or none that can run here), the
   * controls are off and the line says why.
   */
  function tryBlock(s) {
    if (!stage) return [];
    const ships = shipsOf(s);
    if (!ships.includes(tryShip)) tryShip = ships[0] ?? null;
    tryPartSel = el("select", { class: "c2-in", id: "s-try-part", "aria-label": "Which ship",
      onchange: (ev) => { tryPart = ev.target.value; render(); } },
      ...stage.parts.map((p) => el("option", { value: p.id, textContent: p.label, selected: p.id === tryPart })));
    tryShipSel = el("select", { class: "c2-in", id: "s-try-ship", "aria-label": "As the ship",
      onchange: (ev) => { tryShip = Number(ev.target.value); } },
      ...ships.map((n) => el("option", { value: String(n), textContent: SHIPS[n], selected: n === tryShip })));
    const after = (p, then = () => {}) => Promise.resolve(p).then(() => { render(); then(); }, () => render());
    tryBtn = btn("Try on the stage", () => after(stage.tryOn(tryPart, s.id, tryShip)), { id: "s-try" });
    // Take skins off turns itself off: the focus goes to Try (or the ship choice) rather than nowhere.
    tryOff = btn("Take skins off", () => after(stage.takeOff(), () => (tryBtn.disabled ? tryPartSel : tryBtn).focus?.()), { id: "s-try-off" });
    // One status element for the tab's life, so a screen reader hears each change to its text.
    tryStatus ??= el("p", { class: "c2-msg", id: "s-try-status", role: "status" });
    tryNoShip = !ships.length;
    stageChanged();
    return [
      el("h3", { class: "c2-lkgname", textContent: "Try on the stage" }),
      el("p", { class: "c2-note", textContent: "Puts the skin on a ship of the live stage, drawn as a zone has the game draw it, from the pack as saved. It stays in this browser, not in the pack." }),
      el("div", { class: "c2-skintry" }, tryPartSel, tryShipSel),
      el("p", { class: "c2-skintry" }, tryBtn, tryOff),
      tryStatus,
    ];
  }

  // The try block's controls and line, as last built.
  let tryPartSel = null, tryShipSel = null, tryBtn = null, tryOff = null, tryStatus = null, tryNoShip = false;
  /** The try block's controls and line, as the stage has them now, without building the tab again. */
  function stageChanged() {
    if (!stage || !tryBtn) return;
    const usable = stage.usable !== false;
    tryPartSel.disabled = !usable;
    tryShipSel.disabled = !usable || tryNoShip;
    tryBtn.disabled = !usable || tryShip === null;
    tryOff.disabled = !usable || !(stage.tried?.me || stage.tried?.other);
    const text = [usable && tryNoShip ? "To try this skin, pick a ship that may wear it (This skin, below)." : "", stage.text()].filter(Boolean).join(" ");
    if (tryStatus.textContent !== text) tryStatus.textContent = text;
  }


  function configBlock(list) {
    if (!list.length) return el("div");
    const meta = session()?.report?.manifest ?? {};
    const text = skinsConfig(session()?.packId ?? meta.pack_id ?? "", session()?.version ?? meta.version ?? "", list);
    const grants = grantLines(list);
    const box = el("textarea", { class: "c2-skinconf", id: "s-config", readOnly: true, rows: String(text.split("\n").length), value: text, "aria-label": "The zone's settings for these skins" });
    return el("div", { class: "c2-lkcol c2-skinzone" },
      el("h3", { class: "c2-lkgname", textContent: "For the zone" }),
      el("p", { class: "c2-note", textContent: "Add these to the zone's global.conf (Open SubSpace server). Players type ?skin to see and wear the skins they may." }),
      box,
      el("p", {}, btn("Copy", async (ev) => {
        const b = ev?.target;
        try {
          await navigator.clipboard.writeText(text);
          message = "";
          msgNode();
          if (b) { b.textContent = "Copied"; setTimeout(() => { if (b.isConnected) b.textContent = "Copy"; }, 1500); }
        } catch { message = "The browser didn't let the page copy: select the settings and copy them."; render(); }
      }, { id: "s-copy" })),
      ...(grants.length ? [el("p", { class: "c2-note", textContent: "Staff give an earned skin with:" }), el("pre", { class: "c2-skinconf", id: "s-grants", textContent: grants.join("\n") })] : []));
  }

  return {
    open, render, files, rollOk,
    apply, beginStroke, strokeTo, endStroke, importPicture, importRoll, add, remove,
    art: (id = selected) => arts.get(id) ?? null,
    select: (id) => { selected = id; render(); },
    setTool: (t, c) => { tool = t; if (c) colour = c; },
    setMirror: (m) => { mirror = m; },
    selected: () => selected,
    stageChanged,
  };
}
