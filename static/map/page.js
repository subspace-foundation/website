// The map editor (/create/map/): make or change a SubSpace map (.lvl) in the browser and download it.
// A map opens from a file you pick or drop, and Download saves it back. Lifted from the Foundation
// zone's map editor (its drawing, palette, generator and Your maps), without the arena restarts.
// Your maps, the Arena picker and Put on (library.js, website#324): maps kept in your Armory, and the
// map sent to an arena you own (/create/map/?zone=<id>&arena=<name> opens that arena's map). Text
// goes in with textContent only.
// Game labels (labels.js) mark spawns, bases, flag spots and areas with rules, kept in the map as eLVL
// regions; on Publish, spawn labels can also be set in an arena you own (arena-send.js).
// Play (website#389): with an arena picked, a link into it, the join link its public directory entry
// gives (arena-directory.js); while the map is a draft it asks first: Put on, then play, or play the old map.
// /create/map/?armory=<id> opens a map kept in your Armory (website#145), read on the site's own origin.
// Tilesets (tilesets.js): a map shows its own, the Foundation's Foundry tiles (the default), one handed
// over from the Tileset tool (/create/map/?tileset=handoff) or Continuum's classic tiles. Foundry and
// handed-off tilesets come with wall sets, so walls join up as they are drawn (autotile.js).
// A map that carries a sheet of the Classic community tilesets says whose tiles they are when it leaves
// the page (website#263): Download and Put on carry the sheet's credit, and the Foundation grants no
// licence to them.
import { Lvl } from "./lvl.js";
import { LvlGen } from "./lvlgen.js";
import { DrawTools } from "./drawtools.js";
import { Dlg } from "./dialogs.js";
import { mapName } from "./names.js";
import { upload, uploadWords, SITE_MAX } from "../uploads.js";
import { Elvl } from "./elvl.js";
import * as Labels from "./labels.js";
import { Mapgen } from "./mapgen/index.js";
import { editorPick, nextKind } from "./mapgen/for-modes.js";
import { editorMap, modeLines, zoneCatalogue } from "./arena-modes.js";
import { showChecklist } from "../arena-builder/modes.js";
import { myArenas, sendSpawns, sendWords, zoneOp } from "./arena-send.js";
import * as Lib from "./library.js";
import { api, messageFor } from "../account.js";
import { directoryPath, joinHref, searchProblem } from "../arena-directory.js";
import { armory, armoryMessage } from "../armory-api.js";
import { Autotile } from "./autotile.js";
import { OBJECTS, MAX_SIZE, isObject, loadSheets, drawObject } from "./objects.js";
import { FOUNDRY, LEGACY, HANDOFF_KEY, wallSets, tilesetBmp, prefixFor, choiceFor, readHandoff, sha256Hex, classicSheetOf } from "./tilesets.js";
import { moveLegacyMap } from "./legacy-move.js";
import { CLASSIC, classicBuilt, loadCollection, sourceLine } from "../tiles/classic.js";
import { restyleMap, fillMap, THEME_CHOICES } from "./restyle.js";
import { history, applyTiles } from "./history.js";
import * as Rock from "./rockfill.js";

const { N, TS, SPECIAL } = Lvl;
const $ = (id) => document.getElementById(id);

let grid = new Uint8Array(N * N), prefix = null, mapTileset = null;
let defaultTileset = null; // Continuum's classic tiles.bm2, copied in at build time: what players see when a map has none
let classicBmp = null; // the same file's bytes: a map with no tileset of its own keeps its regions on it
// Game labels: the map's regions as labels (labels.js); a label change is one undo step like a tile change.
let labels = [], labelSel = -1, armed = null, labelsEditing = false, labelDrag = null;
let lvzLayer = null; // the LVZ images panel (lvz-layer.js), once mounted
// the cells the editor (or the generator, for a map it made) hollowed: the only ones a fill puts back
let hollowed = new Set(), pendingHollow = new Set();
const readLabels = (p) => { try { return Labels.fromRegions(Elvl.regions(p)); } catch { return []; } };
let tool = "pencil", cur = 1;
const cam = { x: 512 * TS, y: 512 * TS, z: 0.5 };
// undo and redo (history.js); a retile or recolour step carries its own status text for both
const hist = history({
  apply(s, dir) {
    applyTiles(grid, s, dir);
    if (s.labels) { labels = s.labels[dir === "undo" ? 0 : 1]; labelSel = -1; panel.render(); }
    if (s.fill) showFill(s.fill[dir === "undo" ? 0 : 1]);
    if (s.art) { ({ prefix, mapTileset, choice, ownSets } = s.art[dir === "undo" ? 0 : 1]); applyChoice(); noteBlankSlots(); }
    if (s.hollowSet) hollowed = s.hollowSet[dir === "undo" ? 0 : 1];
    if (s.hollowed) for (const i of s.hollowed) dir === "undo" ? hollowed.delete(i) : hollowed.add(i);
    if (s.refilled) for (const i of s.refilled) dir === "undo" ? hollowed.add(i) : hollowed.delete(i);
  },
  after() { changed(); drawMini(); draw(); },
  say: (text) => say(text, true),
});
const { undoStack, redoStack } = hist;
const specialBtns = [];
// The tileset shown and kept (tilesets.js): own / foundry / handoff / classic / classic:<id>. arts holds
// the Foundry, handed-off and Classic community tilesets: { name, bmp, canvas, sets, community? }.
let choice = "classic", wallLayout = null;
const arts = { foundry: null, handoff: null };
// After Restyle in place or Fill them (restyle.js) the map shows its own, new tileset: ownSets are the
// theme's wall sets when the map followed its layout (so Auto tile still draws right), and tileUndo the
// tileset before, for ↶ (one step).
let ownSets = null, tileUndo = null;
const setsOf = () => (choice === "own" ? ownSets : arts[choice] && arts[choice].sets) || [];
const tileset = () => (choice === "own" ? mapTileset : arts[choice] ? arts[choice].canvas : null) || defaultTileset;

const say = (text, ok) => { const m = $("msg"); m.textContent = text || ""; m.className = "mapmsg " + (ok ? "ok" : "bad"); };

// Changes since the map was opened, downloaded or saved to Your maps: leaving or replacing the map asks
// first. A draft (as the zone's editor's Draft tag): the picked arena's map differs from this one, so
// Put on is on, and leaving or replacing the map asks too. arenaSeq is the change count when the map
// was the picked arena's own (opened from it, or put on it).
let changeSeq = 0, savedSeq = 0, arenaSeq = -1, arenaMap = "", arenaAt = ""; // arenaAt: whose map that was (pickValue)
let putting = false; // Put on is sending: its button stays off
let mapGen = 0; // counts whole-map replacements (open, new, random): which map Your maps' libId is about
const hasChanges = () => changeSeq !== savedSeq;
const draft = () => !!picked && !(arenaAt === Lib.pickValue(picked) && changeSeq === arenaSeq);
const changed = () => { changeSeq++; noteLib(); notePick(); drawArenaModes(); };
const markSaved = (seq = changeSeq) => { savedSeq = Math.max(savedSeq, seq); }; // never back to an older state
// Your maps (library.js): the Armory map being edited (opened from it or saved to it), and the change
// count when it last matched what Your maps holds: Save to my maps is on only while they differ.
let libId = "", libSeq = -1, libName = "", takes = null, pilot = "", arenas = [], picked = null;
let arenaModes = null; // Game modes on <arena> (website#478): { a, features, entries } for the picked arena, once read
const client = armory(window.fetch.bind(window));
const needsAsk = () => hasChanges() || draft();
const ask = (text, opts) => (needsAsk() ? Dlg.confirm(text, opts) : Promise.resolve(true));

function noteTileset() {
  const own = !!tilesetBmp(prefix || new Uint8Array(0));
  const art = arts[choice];
  $("tilesetnote").textContent = choice === "own" ? "This map's own tileset. Download keeps it in the map."
    : art && art.community ? `${art.name}, from the ${CLASSIC.label}: ${art.sources}. ${art.credit} Download puts them in the map${own ? ", in place of its own tileset" : ""}.`
    : art ? `${art.name} tiles. Download puts them in the map${own ? ", in place of its own tileset" : ""}: players see the classic tiles in a map that has none.`
    : defaultTileset ? `Continuum's classic tiles, which players see in a map with no tileset of its own. Download ${own ? "takes this map's own tileset out" : "adds none"}.`
    : "No tileset: tiles show as flat colours.";
  $("classicinfo").hidden = !(art && art.community);
}
/** What a message for leaving the page says of the tiles the map carries: the Classic community sheet's
    name and credit (website#263), or "" for the map's own, the Foundry's, a handed-off sheet's or
    Continuum's classic tiles. */
function classicWords() {
  const art = arts[choice];
  return art && art.community && art.credit ? ` ${art.name}: ${art.credit}` : "";
}
// Auto tile's rail button (drawtools.js makes it)
const tidyButton = () => document.querySelector('[data-tool="tidy"]');
let blank = new Map();
/** The tileset picker and the wall sets that come with the chosen tileset. */
function applyChoice() {
  const pick = $("tilesetpick"), own = !!(prefix && mapTileset);
  if (choice === "own" && !own) choice = "classic";
  if (!arts[choice] && choice !== "own" && choice !== "classic") choice = "classic";
  const opts = [];
  if (own) opts.push(["own", "This map's own"]);
  if (arts.handoff) opts.push(["handoff", arts.handoff.name]);
  if (arts.foundry) opts.push(["foundry", "Foundry (default)"]);
  opts.push(["classic", "Classic Continuum"]);
  const community = Object.keys(arts).filter((k) => k.startsWith("classic:") && arts[k]);
  const group = document.createElement("optgroup");
  group.label = CLASSIC.label;
  group.append(...community.map((k) => new Option(arts[k].name, k, false, k === choice)));
  pick.replaceChildren(...opts.map(([v, l]) => new Option(l, v, false, v === choice)), ...(community.length ? [group] : []));
  pick.value = choice;
  const sets = setsOf();
  Autotile.clear();
  for (const l of sets) Autotile.register(l);
  const ws = $("wallset");
  ws.replaceChildren(...sets.map((l, i) => new Option(l.name.replace(/^[^:]*:\s*/, ""), String(i))));
  wallLayout = sets[0] || null;
  const restyling = $("wallmode").value === "restyle";
  ws.parentElement.hidden = restyling || !wallLayout; $("autowrap").hidden = restyling || !wallLayout; $("wallnote").hidden = restyling;
  $("wallnote").textContent = wallLayout ? "Walls auto tile as you draw them: ends, turns, edges and inside corners. Auto tile (T) fixes walls you drag over."
    : "This tileset has no wall sets: tiles are drawn as you pick them. Choose Foundry to auto tile walls.";
  const tidy = tidyButton(); if (tidy) tidy.hidden = !wallLayout;
  $("dtTidySel").hidden = !wallLayout;
  // fill with panels (website#217): offered when a wall set has a panel (the Tileset tool's Panels)
  const panelsOpt = $("fillpiece").querySelector('option[value="panels"]');
  if (panelsOpt) panelsOpt.hidden = panelsOpt.disabled = !sets.some((l) => l.motifs && l.motifs.length);
  // a tileset with no panels can't be filled with them: the fill goes back to flat
  if (panelsOpt && panelsOpt.disabled && fillNow === "panels") showFill("flat");
  if (!wallLayout && tool === "tidy") setTool("pencil");
  blank = choice === "own" ? Lvl.blankSlots(mapTileset) : new Map();
  noteTileset(); drawPalette(); draw();
}
function noteBlankSlots() {
  const note = $("blanknote");
  let tiles = 0;
  const kinds = new Set();
  if (blank.size) for (let i = 0; i < N * N; i++) if (blank.has(grid[i])) { tiles++; kinds.add(grid[i]); }
  note.hidden = tiles === 0; $("fillblank").hidden = tiles === 0;
  if (tiles) note.textContent = `Crosses mark wall tiles in unused slots (${[...kinds].join(", ")}). The map may use a .lvz file to draw over them in game. Choose “Fill them” to add wall art.`;
}
/** The Name field: what the map is called in Your maps, and its file name (names.js mapName). */
function setName(text) { $("mapname").value = `${Lib.itemName(text)}.lvl`; }
const fileBase = () => mapName($("mapname").value);

async function loadDefaultTileset() {
  try {
    const r = await fetch("/create/map/tiles.bm2");
    if (r.ok) { classicBmp = new Uint8Array(await r.arrayBuffer()); defaultTileset = Lvl.decodeBmp(classicBmp); }
  } catch { defaultTileset = null; }
  // the Foundry tiles and their wall sets (static/tiles/themes); without them the classic tiles stand in
  try {
    const [b, j] = await Promise.all([fetch(FOUNDRY.bmp), fetch(FOUNDRY.layout)]);
    if (b.ok && j.ok) {
      const bmp = tilesetBmp(new Uint8Array(await b.arrayBuffer()));
      const { sets } = wallSets(await j.text());
      if (bmp) arts.foundry = { name: FOUNDRY.name, bmp, canvas: Lvl.decodeBmp(bmp), sets };
    }
  } catch { arts.foundry = null; }
  // the built-in themes' old four-set sheets, to move a map saved with one (website#359)
  try { const r = await fetch(LEGACY); if (r.ok) legacy.push(...((await r.json()).sheets || [])); } catch { /* none */ }
  // the Classic community tilesets, when the build has them (static/tiles/classic.js)
  if (!classicBuilt($("tilesetpick"))) return;
  $("classicnoticemap").textContent = CLASSIC.notice;
  const collection = await loadCollection();
  legacy.push(...collection.legacy);
  // all at once (an arena's map waits for them), kept in the collection's order
  const got = await Promise.all(collection.sheets.map(async (c) => {
    try {
      const [b, j] = await Promise.all([fetch(c.bmp), fetch(c.layout)]);
      if (!b.ok || !j.ok) return null;
      const bmp = tilesetBmp(new Uint8Array(await b.arrayBuffer()));
      const { sets } = wallSets(await j.text());
      if (!bmp) return null;
      // the sheet's own bytes' hash, so a map that carries them is known at once (website#263)
      return { name: c.name, bmp, canvas: Lvl.decodeBmp(bmp), sets, community: true, credit: c.credit || "", sources: sourceLine(c), sha256: await sha256Hex(bmp) };
    } catch { return null; /* left out */ }
  }));
  collection.sheets.forEach((c, i) => { if (got[i]) arts[`classic:${c.id}`] = got[i]; });
}
/** A tileset handed over from the Tileset tool (?tileset=handoff): read once, then forgotten. */
function takeHandoff() {
  let text = null;
  try { text = localStorage.getItem(HANDOFF_KEY); localStorage.removeItem(HANDOFF_KEY); } catch { text = null; }
  const h = readHandoff(text);
  if (!h.ok) { say(h.error, false); return false; }
  let canvas;
  try { canvas = Lvl.decodeBmp(h.bmp); } catch { say("The handed-over tileset couldn't be drawn. Open it from the Tileset tool again.", false); return false; }
  arts.handoff = { name: h.name, bmp: h.bmp, canvas, sets: h.sets };
  say(`Using ${h.name} from the Tileset tool${h.sets.length ? `, with ${h.sets.length} wall set${h.sets.length === 1 ? "" : "s"}` : ""}. Download puts it in the map.`, true);
  return true;
}

// ---- replace the whole map (a file, empty, random) as one undoable change -----------------------
async function replaceMap(next, nextPrefix, nextTileset, note, madeLabels, { onlyUnsaved = false, newMap = false } = {}) {
  // onlyUnsaved: the arena's own map, opening on its arena: a draft there isn't lost by it
  if (!await (onlyUnsaved ? (hasChanges() ? Dlg.confirm : async () => true) : ask)("Replace the map you're editing? Undo brings its tiles back.", { title: "Replace the map?", ok: "Replace" })) return false;
  const change = [];
  for (let i = 0; i < N * N; i++) if (grid[i] !== next[i]) change.push([i, grid[i], next[i]]);
  for (const [i, , t] of change) grid[i] = t;
  if (nextPrefix !== undefined || madeLabels) {
    const nextLabels = madeLabels || readLabels(nextPrefix);
    if (labels.length || nextLabels.length) change.labels = [labels, nextLabels];
    labels = nextLabels; labelSel = -1;
  }
  // what was hollowed comes with the map: the generator's for a map it made, none for a file
  change.hollowSet = [hollowed, pendingHollow]; hollowed = pendingHollow; pendingHollow = new Set();
  if (change.length || change.labels || change.hollowSet[0].size || change.hollowSet[1].size) { undoStack.push(change); redoStack.length = 0; changed(); }
  mapGen++;
  if (nextPrefix !== undefined) {
    prefix = nextPrefix; mapTileset = nextTileset; ownSets = null; tileUndo = null; $("tileundo").disabled = true;
    // a map that carries a Classic community sheet is known by its bytes, then its picture (website#263)
    const own = mapTileset && tilesetBmp(prefix);
    const gen = mapGen;
    const known = !newMap && !mapTileset && defaultTileset ? "classic" : await classicSheetOf(arts, own);
    // another map was opened (or made, or generated) while this one's sheet was being known: that
    // one stands, and this opening leaves its state and its words alone
    if (mapGen !== gen) return false;
    choice = known || choiceFor(own, arts);
    applyChoice();
  }
  panel.render();
  noteBlankSlots();
  showFill(fillOfMap());
  centre(); drawMini(); draw();
  say(note, true);
  if (nextPrefix !== undefined && choice === "own") await moveLegacy(note);
  return true;
}

// ---- a map saved with an old four-set sheet (website#359) -----------------------------------------
// The generated sheets went from four wall sets to three. A map that carries one of the old sheets
// (known by its art: tilesets.js findLegacy) moves to the sheet that replaced it, as one undo step that
// puts the old tiles and the old tileset back. The move and its step are legacy-move.js, without the
// DOM; this is the page's wiring: the map's state, the undo stack and the screen.
const legacy = [];
async function loadSheet(addr) {
  const [b, j] = await Promise.all([fetch(`${addr}.bmp`), fetch(`${addr}.json`)]);
  if (!b.ok || !j.ok) return null;
  const bmp = tilesetBmp(new Uint8Array(await b.arrayBuffer()));
  return bmp ? { bmp, sets: wallSets(await j.text()).sets } : null;
}
async function moveLegacy(opened) {
  await moveLegacyMap({
    grid, prefix, mapTileset, choice, ownSets, arts, legacy, loadSheet, decodeBmp: Lvl.decodeBmp, say, opened,
    setArt(next) { ({ prefix, mapTileset, choice, ownSets } = next); },
    push(step) { undoStack.push(step); redoStack.length = 0; },
    redraw() { applyChoice(); noteBlankSlots(); changed(); drawMini(); draw(); },
  });
}

async function openFile(f) {
  if (!f) return;
  if (!/\.lvl$/i.test(f.name)) { say("Choose a .lvl map file.", false); return; }
  await tilesReady;
  let m;
  try { m = Lvl.parse(new Uint8Array(await f.arrayBuffer())); } catch (err) { say(`${f.name} could not be read: ${err.message}`, false); return; }
  if (await replaceMap(m.grid, m.prefix, m.tileset, `Opened ${f.name}: ${m.count.toLocaleString()} tiles.`)) {
    setName(f.name); markSaved(); libId = ""; libSeq = -1; noteLib(); loadLib(); setLibOpen(false);
  }
}
$("openfile").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; openFile(f); });
$("newmap").addEventListener("click", async () => {
  if (await replaceMap(new Uint8Array(N * N), null, null, "Started an empty map.", undefined, { newMap: true })) { setName("map"); markSaved(); libId = ""; libSeq = -1; noteLib(); loadLib(); }
});

// ---- random maps: by game mode (mapgen/), or shapes (lvlgen.js) -----------------------------------
// The game modes place spawns, bases, flags and routes as labels, and check the map; the shapes are terrain.
const SHAPES = ["caves", "base", "rings", "spokes", "maze"];
{
  const modes = document.createElement("optgroup"), shapes = document.createElement("optgroup");
  modes.label = "Game modes"; shapes.label = "Shapes";
  for (const [id, label] of Object.entries(Mapgen.MODES)) modes.append(new Option(label, `mode:${id}`));
  for (const id of SHAPES) shapes.append(new Option(LvlGen.GEN_LAYOUTS[id], id));
  $("genlayout").append(modes, shapes);
}
/** A base outline (basegen.js SHAPES) in words, for the status line. */
const SHAPE_WORDS = { rect: "rectangular", round: "round", oct: "octagonal", heart: "heart", hex: "hexagonal", L: "L-shaped", T: "T-shaped", plus: "plus-shaped", blob: "blob", stepped: "stepped" };
const genMode = () => ($("genlayout").value.startsWith("mode:") ? $("genlayout").value.slice(5) : null);
function genControls() {
  const mode = genMode();
  // a mode is mirrored as its game needs, sets its own amount of rock and places its own flags
  $("gensym").hidden = !!mode;
  $("gendensity").closest(".row").hidden = !!mode;
  $("genflags").closest(".row").hidden = !!mode;
  // a base mode (Base duel) draws classic bases: its layout, corridor width and loops in place of shapes and doors
  const base = mode && Mapgen.BASE_MODES[mode];
  $("gendoorsrow").hidden = mode !== "base";
  $("genbaserow").hidden = !base;
  $("genbaselayout").hidden = !(base && base.layouts); // Base pack has one layout
  $("genwildrow").hidden = !(base && base.layouts); // wildness: Base duel's bases
  $("genshapesrow").hidden = !mode || !!base;
  $("gencurverow").hidden = !mode;
  $("genmirror").hidden = mode === "escort"; // attack against defence: not mirrored
  if (base && base !== genBase) $("genwidth").value = String(base.width); // each base mode's own default width
  genBase = base || null;
  widthNote();
}
let genBase = null;
const widthNote = () => { $("genwidthnote").hidden = $("genbaserow").hidden || Number($("genwidth").value) >= 6; };
$("genlayout").addEventListener("change", genControls);
// Random map for the arena's modes (website#477): with an arena picked, the kind of random map starts
// at the one that places the spots its game modes read; a kind the player chose stays theirs.
// the kind the editor opened at, and whether the kind shown came from an arena
const genStart = $("genlayout").value;
let genChosen = false, genAuto = false, genPick = null;
/** The line under the kind: what the arena's modes get from it, or which kind they need. */
function genForNote() {
  const note = $("genfor");
  note.hidden = !genPick;
  note.textContent = !genPick ? "" : $("genlayout").value === genPick.value ? genPick.words : genPick.other;
}
$("genlayout").addEventListener("change", () => { genChosen = true; genAuto = false; genForNote(); });
/** Shows the kind for the arena's pick (nextKind). */
function genKind() {
  const next = nextKind({ start: genStart, auto: genAuto, chosen: genChosen }, genPick);
  genAuto = next.auto;
  if (next.value !== null && $("genlayout").value !== next.value) { $("genlayout").value = next.value; genControls(); }
  genForNote();
}
async function genForArena(a) {
  genPick = null;
  arenaModes = null; // the last arena's checklist goes now, not when this arena's content answers
  drawArenaModes();
  if (!a) { genKind(); return; }
  genForNote();
  const r = await zoneOp(window.fetch.bind(window), a.zoneId, "arena_content", { name: a.arena });
  if (picked !== a) return; // another arena picked meanwhile
  const c = r.ok && r.data && r.data.ok ? r.data.ok : null;
  genPick = c ? editorPick(c.features, a.arena) : null;
  genKind();
  void modesForArena(a, c);
}

// ---- Game modes on <arena> (website#478) -----------------------------------------------------------
// Opened on an arena, the side column starts with the game modes it runs, each with the arena builder's
// checklist (arena-builder/modes.js), read from the labels being edited and checked against the tiles
// being drawn (arena-modes.js): a tile edit that breaks a mode is flagged here before it goes on.
async function modesForArena(a, content) {
  arenaModes = null;
  drawArenaModes();
  if (!a || !content) return;
  const features = Array.isArray(content.features) ? content.features : [];
  if (!features.length) return;
  const entries = await zoneCatalogue(window.fetch.bind(window), a.zoneId);
  if (picked !== a) return; // another arena picked meanwhile
  arenaModes = { a, features, entries };
  drawArenaModes();
}
/** Draws the checklist for the picked arena from the labels and tiles as they are now. */
function drawArenaModes() {
  const box = $("arenamodes"), list = $("arenamodeslist");
  const lines = arenaModes && arenaModes.a === picked ? modeLines(arenaModes.features, arenaModes.entries, labels, editorMap(grid, labels, N)) : [];
  box.hidden = !lines.length;
  list.replaceChildren();
  if (!lines.length) return;
  $("arenamodestitle").textContent = `Game modes on ${picked.arena}`;
  const el = (tag, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const button = (text, cls) => { const b = el("button", cls, text); b.type = "button"; return b; };
  for (const m of lines) {
    list.append(el("p", "am-mode", m.name));
    if (m.note) list.append(el("p", "am-note", m.note));
    showChecklist(list, m.rows, { el, button, name: m.name });
  }
}
$("genwidth").addEventListener("change", widthNote);
genControls();
/** The checks a generated map passed, listed under Randomize, then the shapes placed on it. */
function showChecks(checks, shapes) {
  const items = checks.map((c) => {
    const li = document.createElement("li"), mark = document.createElement("span");
    mark.className = c.ok ? "ok" : "bad"; mark.textContent = c.ok ? "✓" : "✗";
    li.append(mark, ` ${c.name}: ${c.value}`);
    return li;
  });
  if (shapes !== undefined) { const li = document.createElement("li"); li.className = "shapes"; li.textContent = `Shapes: ${shapes || "none"}`; items.push(li); }
  $("genchecks").replaceChildren(...items);
}
/** The wall set after the one walls are drawn with: the motifs' walls, so they read as built pieces. */
function secondWallSet() {
  const sets = setsOf(), i = sets.indexOf(wallLayout);
  return sets.length > 1 && i >= 0 ? sets[(i + 1) % sets.length] : null;
}
$("randomize").addEventListener("click", async () => {
  const seed = (Math.random() * 2 ** 32) >>> 0, mode = genMode(), tile = cur > 0 && cur <= 161 ? cur : 1;
  // an empty fill draws solid rock as its outline: a band one tile deep
  const thickness = Number($("genthick").value) || ($("fillpiece").value === "empty" ? 1 : 0), size = $("gensize").value;
  if (mode) {
    const curve = Number($("gencurve").value);
    const opts = { mode, size, thickness, tile, tiles: wallLayout, tiles2: secondWallSet(), doors: $("gendoors").checked,
      shapes: $("genshapes").value, symmetry: $("genmirror").value, curve,
      layout: $("genbaselayout").value, width: Number($("genwidth").value), loops: $("genloops").value, wild: Number($("genwild").value) };
    const g = Mapgen.generate(seed, opts);
    pendingHollow = thickness ? hollowOf(g.grid, Mapgen.generate(seed, { ...opts, thickness: 0 }).grid) : new Set();
    // what the Walls slider made: below its middle only straight walls, past it some curves, at its end today's curves
    const walls = Mapgen.BASE_MODES[mode]
      ? (curve <= 0 ? "square corners" : curve < 0.35 ? "some corners cut" : curve < 0.7 ? "corners cut at 45°" : "rounded corners where corridors are wide enough")
      : curve < 0.5 ? "straight walls, 45° turns" : curve < 1 ? "mostly curved walls, some straight" : "curved walls";
    const count = (kind, one, many) => { const n = g.labels.filter((l) => l.kind === kind).length; return n ? `${n} ${n === 1 ? one : many}` : ""; };
    const placed = [count("spawn", "spawn", "spawns"), count("base", "base", "bases"), count("flagspot", "flag", "flags"), count("area", "area", "areas"), count("route", "route", "routes")].filter(Boolean);
    const kind = Mapgen.BASE_MODES[mode]?.layouts ? `${Mapgen.MODES[mode]}, ${Mapgen.BASE_LAYOUTS[g.plan.layout].toLowerCase()}` : Mapgen.MODES[mode];
    const wild = g.plan.wild ? `, wildness ${g.plan.wild}, ${SHAPE_WORDS[g.plan.shape] ?? g.plan.shape} outline` : "";
    // "each its own" with no second base close enough in length: say the right base is the mirror
    const fallback = g.plan.mirrored ? "No second base with a main path as long was found, so Blue's base mirrors Red's. " : "";
    const note = `A random map for ${kind} (${walls}${wild}), with ${placed.join(", ")} as game labels. ${fallback}`
      + `${g.ok ? "Every check passed" : "A check failed (see the list)"}. Randomize again for another, or draw on it.`;
    if (!await replaceMap(g.grid, undefined, undefined, note, g.labels)) return;
    $("genseed").textContent = `Seed ${seed} · ${g.size[0]} × ${g.size[1]} tiles`;
    showChecks(g.checks, Mapgen.BASE_MODES[mode] ? undefined : g.shapes);
    return;
  }
  const opts = {
    layout: $("genlayout").value, size, symmetry: Number($("gensym").value),
    thickness, density: Number($("gendensity").value), flags: $("genflags").checked, tile, tiles: wallLayout,
  };
  const g = LvlGen.generate(seed, opts);
  pendingHollow = thickness ? hollowOf(g.grid, LvlGen.generate(seed, { ...opts, thickness: 0 }).grid) : new Set();
  if (!await replaceMap(g.grid, undefined, undefined, `A random ${LvlGen.GEN_LAYOUTS[g.layout].toLowerCase()} map. Randomize again for another, or draw on it.`)) return;
  $("genseed").textContent = `Seed ${seed}`;
  showChecks([]);
});

function centre() {
  let minX = N, minY = N, maxX = -1, maxY = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (grid[y * N + x]) {
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (maxX < 0) { cam.x = cam.y = 512 * TS; cam.z = 1; return; }
  cam.x = (minX + maxX + 1) / 2 * TS; cam.y = (minY + maxY + 1) / 2 * TS;
  const w = view.clientWidth * devicePixelRatio, h = view.clientHeight * devicePixelRatio;
  cam.z = Math.max(0.05, Math.min(4, Math.min(w / ((maxX - minX + 4) * TS), h / ((maxY - minY + 4) * TS))));
}

// ---- drawing -------------------------------------------------------------------------------------
const view = $("view"), vctx = view.getContext("2d");
function resize() { view.width = view.clientWidth * devicePixelRatio; view.height = view.clientHeight * devicePixelRatio; draw(); drawPalette(); }
function toTile(px, py) {
  const s = TS * cam.z, sx = px * devicePixelRatio, sy = py * devicePixelRatio;
  return [Math.floor((sx - view.width / 2 + cam.x * cam.z) / s), Math.floor((sy - view.height / 2 + cam.y * cam.z) / s)];
}
// Map objects (216-220): animated sprites, the classic ones when the build has them (objects.js).
let objSheets = null, objStill = false, objTimer = 0;
const objTime = () => (objStill ? null : performance.now() / 1000);
/** A tile in one cell: an object fits its sprite's first frame into the cell (palette, previews). */
function drawTile(ctx, t, dx, dy, s) {
  const ts = tileset();
  if (isObject(t) && objSheets) {
    drawObject(ctx, objSheets, t, dx, dy, s / OBJECTS[t].size, null);
  } else if (blank.has(t)) {
    ctx.strokeStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(dx, dy); ctx.lineTo(dx + s, dy + s);
    ctx.moveTo(dx + s, dy); ctx.lineTo(dx, dy + s);
    ctx.stroke();
  } else if (t <= 190 && ts) {
    const i = t - 1;
    ctx.drawImage(ts, (i % 19) * TS, Math.floor(i / 19) * TS, TS, TS, dx, dy, s + 0.5, s + 0.5);
  } else {
    ctx.fillStyle = Lvl.color(t);
    const g = s >= 6 ? 1 : 0;
    ctx.fillRect(dx, dy, s - g, s - g);
  }
}
function draw() {
  vctx.imageSmoothingEnabled = false;
  vctx.fillStyle = "#06070B"; vctx.fillRect(0, 0, view.width, view.height);
  const s = TS * cam.z, ox = view.width / 2 - cam.x * cam.z, oy = view.height / 2 - cam.y * cam.z;
  // chart grid every 16 tiles
  if (s * 16 >= 24) {
    vctx.strokeStyle = "#111725"; vctx.lineWidth = 1; vctx.beginPath();
    for (let k = 0; k <= N; k += 16) {
      const x = Math.round(ox + k * s) + 0.5, y = Math.round(oy + k * s) + 0.5;
      if (x >= 0 && x <= view.width) { vctx.moveTo(x, Math.max(0, oy)); vctx.lineTo(x, Math.min(view.height, oy + N * s)); }
      if (y >= 0 && y <= view.height) { vctx.moveTo(Math.max(0, ox), y); vctx.lineTo(Math.min(view.width, ox + N * s), y); }
    }
    vctx.stroke();
  }
  // LVZ map objects on the BelowAll and AfterBackground layers go under the tiles (lvz-layer.js)
  if (lvzLayer) lvzLayer.overlay("below", vctx, s, ox, oy);
  const x0 = Math.max(0, Math.floor(-ox / s)), y0 = Math.max(0, Math.floor(-oy / s));
  const x1 = Math.min(N - 1, Math.ceil((view.width - ox) / s)), y1 = Math.min(N - 1, Math.ceil((view.height - oy) / s));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const t = grid[y * N + x]; if (t && !(objSheets && isObject(t))) drawTile(vctx, t, ox + x * s, oy + y * s, s);
  }
  // objects on top, at their real size from their top-left tile: one starting just left of or above
  // the view can still reach into it
  // they animate only when big enough to see it (4 px a tile): zoomed further out, a redraw every
  // frame would cost the whole map's tiles for movement nobody can see
  let shown = 0;
  const animate = s >= 4;
  if (objSheets) {
    const t = animate ? objTime() : null;
    for (let y = Math.max(0, y0 - MAX_SIZE + 1); y <= y1; y++) for (let x = Math.max(0, x0 - MAX_SIZE + 1); x <= x1; x++) {
      const k = grid[y * N + x];
      if (k < 216 || k > 220) continue;
      const z = OBJECTS[k].size;
      if (x + z <= x0 || y + z <= y0) continue;
      drawObject(vctx, objSheets, k, ox + x * s, oy + y * s, s, t); shown++;
    }
  }
  // animate while objects are in view (about 20 frames a second, the fastest sprite's rate)
  if (shown && animate && !objStill && !objTimer) objTimer = setTimeout(() => requestAnimationFrame(() => { objTimer = 0; draw(); }), 50);
  if (lvzLayer) lvzLayer.overlay("above", vctx, s, ox, oy);
  vctx.strokeStyle = "rgba(70, 224, 238, .4)"; vctx.lineWidth = 1; vctx.strokeRect(ox, oy, N * s, N * s);
  Labels.drawLabels(vctx, labels, s, ox, oy, labelsEditing ? labelSel : -1, devicePixelRatio);
  if (tools) tools.overlay(vctx, s, ox, oy, view);
}
const mini = $("mini");
function drawMini() { Lvl.drawOverview(mini, grid); }

// ---- tiles palette: the tileset itself (19 x 10 slots), scaled, special slots labelled -------------
const pal = $("palette"), pctx = pal.getContext("2d");
let palHover = 0;
function palTileAt(e) {
  const r = pal.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / r.width * 19), y = Math.floor((e.clientY - r.top) / r.height * 10);
  return x >= 0 && x < 19 && y >= 0 && y < 10 ? y * 19 + x + 1 : 0;
}
function drawPalette() {
  // canvas pixels follow the shown size, so tiles and labels stay crisp at any zoom
  const w = Math.max(19, Math.round(pal.clientWidth * devicePixelRatio)) || 608;
  const h = Math.round(w * 10 / 19);
  if (pal.width !== w || pal.height !== h) { pal.width = w; pal.height = h; }
  const k = w / 19; // canvas pixels per tile
  const at = (t) => { const i = t - 1; return [(i % 19) * k, Math.floor(i / 19) * k]; };
  pctx.imageSmoothingEnabled = false;
  pctx.fillStyle = "#06070B"; pctx.fillRect(0, 0, w, h);
  const ts = tileset();
  if (ts) {
    pctx.drawImage(ts, 0, 0, 19 * TS, 10 * TS, 0, 0, w, h);
    for (const t of blank.keys()) {
      const [x, y] = at(t);
      pctx.fillRect(x, y, k, k);
      drawTile(pctx, t, x, y, k);
    }
  } else for (let t = 1; t <= 190; t++) {
    const [x, y] = at(t), g = Math.max(1, Math.round(k / 16));
    pctx.fillStyle = Lvl.color(t); pctx.fillRect(x + g, y + g, k - 2 * g, k - 2 * g);
  }
  // special slots: a frame around each group and its name in a dark band along the bottom
  const font = Math.max(7, Math.round(k * 0.3));
  pctx.font = `600 ${font}px "Inter Tight", system-ui, sans-serif`;
  pctx.textAlign = "center"; pctx.textBaseline = "middle";
  for (const [first, last, , label, col] of Lvl.GROUPS) {
    const [x, y] = at(first), gw = (last - first + 1) * k;
    const band = Math.round(font * 1.35);
    pctx.fillStyle = "rgba(6, 7, 11, .78)"; pctx.fillRect(x, y + k - band, gw, band);
    pctx.fillStyle = col;
    const text = gw < pctx.measureText(label).width + 4 ? label.slice(0, Math.max(1, Math.floor(gw / (font * 0.6)))) : label;
    pctx.fillText(text, x + gw / 2, y + k - band / 2 + 0.5, gw - 2);
    const lw = Math.max(1, Math.round(k / 20));
    pctx.strokeStyle = col; pctx.lineWidth = lw;
    pctx.strokeRect(x + lw / 2, y + lw / 2, gw - lw, k - lw);
  }
  if (palHover && palHover !== cur) {
    const [x, y] = at(palHover), lw = Math.max(1, Math.round(k / 16));
    pctx.strokeStyle = "#EEF1F6"; pctx.lineWidth = lw; pctx.strokeRect(x + lw / 2, y + lw / 2, k - lw, k - lw);
  }
  if (cur >= 1 && cur <= 190) {
    const [x, y] = at(cur), lw = Math.max(2, Math.round(k / 8));
    pctx.strokeStyle = "#06070B"; pctx.lineWidth = lw + 2; pctx.strokeRect(x + lw / 2, y + lw / 2, k - lw, k - lw);
    pctx.strokeStyle = "#46E0EE"; pctx.lineWidth = lw; pctx.strokeRect(x + lw / 2, y + lw / 2, k - lw, k - lw);
  }
  const c = $("current").getContext("2d"); c.imageSmoothingEnabled = false;
  c.fillStyle = "#06070B"; c.fillRect(0, 0, 16, 16); drawTile(c, cur, 0, 0, 16);
  const tn = Lvl.tileName(cur);
  $("curName").textContent = `Tile ${cur}` + (tn ? ` · ${tn}` : "");
  drawSpecials();
}
pal.addEventListener("pointermove", (e) => {
  const t = palTileAt(e);
  if (t === palHover) return;
  palHover = t;
  const tn = t ? Lvl.tileName(t) : "";
  pal.title = t ? `Tile ${t}` + (tn ? ` · ${tn}` : "") : "";
  drawPalette();
});
pal.addEventListener("pointerleave", () => { palHover = 0; drawPalette(); });
// keyboard: arrows move the selection around the palette
pal.addEventListener("keydown", (e) => {
  const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -19, ArrowDown: 19 }[e.key];
  if (!d) return;
  e.preventDefault(); e.stopPropagation();
  const base = cur >= 1 && cur <= 190 ? cur : 1;
  const next = base + d;
  if (next >= 1 && next <= 190) pickTile(next);
});

// ---- editing -------------------------------------------------------------------------------------
let panning = null, space = false;
view.addEventListener("contextmenu", (e) => e.preventDefault());
view.addEventListener("pointerdown", (e) => {
  view.setPointerCapture(e.pointerId);
  if (e.button === 2 || e.button === 1 || space || tool === "pan") { panning = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y }; return; }
  if (e.button !== 0) return;
  const [x, y] = toTile(e.offsetX, e.offsetY);
  if (labelsEditing && labelDown(x, y)) return;
  if (tools.handles(tool)) tools.down(x, y, e);
});
view.addEventListener("pointermove", (e) => {
  const [x, y] = toTile(e.offsetX, e.offsetY);
  $("status").textContent = `x ${x} · y ${y} · tile ${x >= 0 && y >= 0 && x < N && y < N ? grid[y * N + x] : "–"} · zoom ${cam.z.toFixed(2)}`;
  if (labelDrag) { labelMove(x, y); return; }
  if (panning) {
    cam.x = panning.cx - (e.clientX - panning.x) * devicePixelRatio / cam.z;
    cam.y = panning.cy - (e.clientY - panning.y) * devicePixelRatio / cam.z;
    draw(); return;
  }
  if (tools.handles(tool)) tools.move(x, y, e);
});
const up = (e) => {
  if (labelDrag) { labelUp(); return; }
  if (panning) { panning = null; return; }
  if (tools.handles(tool)) { const [x, y] = toTile(e.offsetX, e.offsetY); tools.up(x, y, e); }
};
view.addEventListener("pointerup", up);
view.addEventListener("pointercancel", up);
function zoomAt(px, py, f) {
  const before = toTile(px, py);
  cam.z = Math.min(8, Math.max(0.05, cam.z * f));
  const after = toTile(px, py);
  cam.x += (before[0] - after[0]) * TS; cam.y += (before[1] - after[1]) * TS; draw();
}
view.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
$("zoomIn").addEventListener("click", () => zoomAt(view.clientWidth / 2, view.clientHeight / 2, 1.4));
$("zoomOut").addEventListener("click", () => zoomAt(view.clientWidth / 2, view.clientHeight / 2, 1 / 1.4));

const undo = () => hist.undo(), redo = () => hist.redo();

// ---- game labels (labels.js) ----------------------------------------------------------------------
/** Replaces the labels as one undoable change. */
function setLabels(next, note) {
  const step = [];
  step.labels = [labels, next];
  labels = next; // before changed(): it redraws the game-mode checklist from these labels
  undoStack.push(step); redoStack.length = 0; changed();
  if (labelSel >= labels.length) labelSel = -1;
  panel.render(); draw();
  if (note) say(note, true);
}
/** A press on the map while labels are edited: place the armed kind, or take hold of a label. */
function labelDown(x, y) {
  if (x < 0 || y < 0 || x >= N || y >= N) return false;
  if (armed) {
    const l = Labels.create(armed, x, y, labels);
    labelDrag = { before: labels, i: labels.length, mode: Labels.kindOf(armed).shape, sx: x, sy: y };
    labels = [...labels, l]; labelSel = labelDrag.i;
    if (!["ballspawn", "flagspot", "area"].includes(armed)) armed = null; // several of these in a row
  } else {
    const i = Labels.hit(labels, x, y);
    if (i < 0) return false;
    const l = labels[i];
    labelDrag = { before: labels, i, mode: l.kind === "foreign" || Labels.shapeOf(l) === "path" ? "hold" : "move", sx: x, sy: y, ox: l.x, oy: l.y };
    labelSel = i;
  }
  panel.render(); draw();
  return true;
}
function labelMove(x, y) {
  const d = labelDrag, l = { ...labels[d.i] };
  const cx = Math.max(0, Math.min(N - 1, x)), cy = Math.max(0, Math.min(N - 1, y));
  if (d.mode === "point") { const r = Math.round(Math.hypot(cx - d.sx, cy - d.sy)); if (r >= 1) l.r = r; }
  else if (d.mode === "rect") { l.x = Math.min(cx, d.sx); l.y = Math.min(cy, d.sy); l.w = Math.abs(cx - d.sx) + 1; l.h = Math.abs(cy - d.sy) + 1; }
  else if (d.mode === "move") {
    const w = Labels.shapeOf(l) === "rect" ? l.w : 1, h = Labels.shapeOf(l) === "rect" ? l.h : 1;
    l.x = Math.max(0, Math.min(N - w, d.ox + cx - d.sx)); l.y = Math.max(0, Math.min(N - h, d.oy + cy - d.sy));
  } else return;
  labels = labels.map((v, k) => (k === d.i ? l : v));
  draw();
}
function labelUp() {
  const d = labelDrag, after = labels;
  labelDrag = null;
  if (after === d.before) { panel.render(); return; } // a click on a label: selected, nothing changed
  labels = d.before;
  setLabels(after, d.mode === "move" ? "Label moved." : "Label added. Download or Publish keeps it in the map.");
}
const panel = Labels.mountPanel($("labels"), {
  labels: () => labels, set: setLabels, grid: () => grid, redraw: () => draw(),
  selected: () => labelSel, select: (i) => { labelSel = i; },
  armed: () => armed, arm: (k) => { armed = k; if (k) { labelsEditing = true; lvzLetGo(); } view.classList.toggle("labelling", labelsEditing); },
  editing: () => labelsEditing, setEditing: (on) => { labelsEditing = on; if (on) lvzLetGo(); else labelSel = -1; view.classList.toggle("labelling", on); draw(); },
});
/** Only one panel takes the map's clicks: Game labels taking them stops LVZ placement. */
function lvzLetGo() { if (lvzLayer) lvzLayer.stopPlacing("LVZ placement off: Game labels has the map."); }
/** The map's prefix with the tileset and labels in it (null: none, a map of tiles alone), or undefined
    (said) when it can't be made yet. */
function savedPrefix() {
  const art = arts[choice], base = art ? art.bmp : classicBmp;
  try { return Labels.prefixWith(prefixFor(prefix, choice, base), labels, base); }
  catch { say("The classic tiles that keep this map's labels haven't loaded. Try again in a moment.", false); return undefined; }
}
/** Pushes a retile's changes as one undo step. */
function pushTiles(step) {
  if (!step.length) return;
  undoStack.push(step); redoStack.length = 0; drawMini(); draw();
}
const tilesWord = (n) => `${n.toLocaleString()} wall tile${n === 1 ? "" : "s"}`;
// A new tileset puts other pieces in the slots: every wall drawn in one of the old tileset's wall sets
// is retiled with the new one's set of the same place in its list, and the pen keeps its place too.
$("tilesetpick").addEventListener("change", (e) => {
  const before = setsOf(), pen = before.indexOf(wallLayout);
  choice = e.target.value; tileUndo = null; $("tileundo").disabled = true; applyChoice();
  const sets = setsOf();
  if (pen > 0 && sets.length) { wallLayout = sets[pen % sets.length]; $("wallset").value = String(pen % sets.length); }
  const step = Autotile.retile(grid, before, sets);
  const done = choice === "classic" ? "Showing the classic tiles. Walls are drawn as you pick them."
    : step.length ? `Tileset changed: ${tilesWord(step.length)} retiled to its wall layout. Undo puts the old tiles back; Download keeps the tileset in the map.`
    : "Tileset changed. Download keeps it in the map.";
  step.undone = `Retile undone: ${tilesWord(step.length)} back as they were. The tileset stays; Redo retiles them again.`;
  step.redone = done;
  pushTiles(step); changed(); noteBlankSlots();
  say(done, true);
});
// ---- Restyle in place and Fill them (restyle.js): new art for the map's own walls, no tile changed ----
/** The RGBA of a 304 x 160 tileset canvas, or null. */
function rgbaOf(canvas) {
  if (!canvas || canvas.width < 304 || canvas.height < 160) return null;
  return canvas.getContext("2d").getImageData(0, 0, 304, 160).data;
}
/** Makes a restyle's or fill's tileset the map's own (restyle.js wrote it into the prefix, eLVL data
    kept), with ↶ to put the one before back. */
function useOwnArt(r, sets) {
  tileUndo = { prefix, mapTileset, choice, ownSets };
  prefix = r.prefix;
  mapTileset = Lvl.decodeBmp(r.bmp);
  ownSets = sets; choice = "own";
  $("tileundo").disabled = false;
  applyChoice(); noteBlankSlots(); changed();
}
const themeName = (id) => (THEME_CHOICES.find((c) => c.id === id) || { name: id }).name;
$("restyletheme").replaceChildren(...THEME_CHOICES.map((c) => new Option(c.name, c.id)));
$("wallmode").addEventListener("change", (e) => {
  const re = e.target.value === "restyle";
  $("restylerow").hidden = !re;
  $("wallset").parentElement.hidden = re || !wallLayout; $("autowrap").hidden = re || !wallLayout; $("wallnote").hidden = re;
});
$("restylego").addEventListener("click", () => {
  const id = $("restyletheme").value, r = restyleMap({ grid, prefix, shown: rgbaOf(tileset()), choice, themeId: id, n: N });
  if (!r.changed) { $("restylenote").textContent = "This map has no walls to restyle yet."; return; }
  useOwnArt(r, r.sets);
  const s = (k, w) => `${k.toLocaleString()} ${w}${k === 1 ? "" : "s"}`;
  $("restylenote").textContent = `Redrew ${s(r.redrawn, "wall slot")} in ${s(r.structures, "structure")} in ${themeName(id)}`
    + (r.follows ? ", keeping the slots that already follow its layout" : "") + ". No tile changed; Download keeps the new tileset in the map."
    + (r.keptArt ? "" : ` Classic tiles are never copied into a map, so its special tiles are ${themeName(id)}'s too.`);
  say(`Walls restyled in ${themeName(id)}. ↶ puts the old tileset back.`, true);
});
$("fillblank").addEventListener("click", () => {
  const id = $("restyletheme").value, r = fillMap({ grid, prefix, own: rgbaOf(mapTileset), themeId: id, n: N });
  if (!r.changed) { say("No blank wall slots to fill.", false); return; }
  useOwnArt(r, null);
  say(`Filled ${r.plan.size} blank wall slot${r.plan.size === 1 ? "" : "s"} in ${themeName(id)}, each as the piece its walls need. ↶ puts the old tileset back.`, true);
});
$("tileundo").addEventListener("click", () => {
  if (!tileUndo) return;
  ({ prefix, mapTileset, choice, ownSets } = tileUndo);
  tileUndo = null; $("tileundo").disabled = true;
  applyChoice(); noteBlankSlots(); changed();
  $("restylenote").textContent = "";
  say("The map's previous tileset is back.", true);
});
// The fill (website#332): flat or with details retiles the rock's inside pieces; empty hollows the rock
// to a band one tile deep; leaving empty fills its sealed pockets back. One undo step, which puts the
// Fill choice back with the tiles, so the choice always says how the map's rock is filled. The page
// starts flat whatever the browser restored.
let fillNow = "flat";
/** The tiles empty in a hollow map that are wall in the same map drawn solid. */
function hollowOf(hollowGrid, solidGrid) {
  const out = new Set();
  for (let i = 0; i < N * N; i++) if (!hollowGrid[i] && solidGrid[i] >= 1 && solidGrid[i] <= 161) out.add(i);
  return out;
}
const showFill = (m) => { const f = Autotile.setFill(m); fillNow = f === "details" || f === "panels" ? f : m === "empty" ? "empty" : "flat"; $("fillpiece").value = fillNow; };
showFill("flat");
const inLabel = (x, y) => labels.some((l) => x >= l.x && y >= l.y && x < l.x + (l.w || 1) && y < l.y + (l.h || 1));
const insideOf = (i) => { const l = Autotile.owner(grid[i]), v = l && l.pieces && l.pieces["255"]; return (Array.isArray(v) ? v[0] : v) || grid[i]; };
/** How the map's rock is filled, from its tiles: with panels when a set's panel is drawn, with
    details when one of a set's inside details is, empty when the choice is empty and no wall is walled
    in all round, else flat. */
function fillOfMap() {
  const details = new Set(), panelTiles = new Set();
  for (const l of setsOf()) {
    const v = l.pieces && l.pieces["255"];
    if (Array.isArray(v)) for (const t of v.slice(1)) if (t !== v[0]) details.add(t);
    for (const mo of l.motifs || []) for (const t of mo.tiles) panelTiles.add(t);
  }
  for (let i = 0; i < N * N; i++) if (panelTiles.has(grid[i])) return "panels";
  let inner = false;
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x, t = grid[i];
    if (!t) continue;
    if (details.has(t)) return "details";
    if (!inner && t <= 161 && grid[i - 1] && grid[i + 1] && grid[i - N] && grid[i + N] && grid[i - N - 1] && grid[i - N + 1] && grid[i + N - 1] && grid[i + N + 1]) inner = true;
  }
  return fillNow === "empty" && !inner ? "empty" : "flat";
}
const FILL_WORDS = { flat: "flat", details: "with the style's details", panels: "with panels", empty: "empty" };
$("fillpiece").addEventListener("change", (e) => {
  const was = fillNow, sets = setsOf();
  showFill(e.target.value);
  const now = fillNow, back = now !== "empty" && was === "empty", known = hollowed.size;
  const step = now === "empty" ? Rock.hollow(grid) : back ? Rock.refill(grid, hollowed, inLabel, insideOf) : [];
  const moved = step.length;
  if (now === "empty") { step.hollowed = step.map(([i]) => i); for (const i of step.hollowed) hollowed.add(i); }
  if (back) { step.refilled = step.map(([i]) => i); for (const i of step.refilled) hollowed.delete(i); }
  step.push(...(sets.length ? Autotile.retile(grid, sets, sets) : []));
  const what = FILL_WORDS[now];
  const done = now === "empty" ? (moved ? `Hollowed the rock: ${tilesWord(moved)} emptied, leaving a band of wall one tile deep. Undo fills it again.` : "Rock is empty-filled: there was no solid rock to hollow.")
    : back ? (moved ? `Filled ${moved.toLocaleString()} hollow tile${moved === 1 ? "" : "s"} back, ${what}. Undo hollows them again.`
      : !known ? "Can't tell rock from rooms on this map, so nothing was filled: fill hollow rock by hand (the Fill tool or a filled shape). New walls are drawn " + what + "."
      : `Rock is filled ${what}; nothing the editor hollowed is still sealed and empty.`)
    : step.length ? `Refilled ${tilesWord(step.length)} ${what}. Undo puts the old tiles back.` : `Rock is filled ${what}.`;
  step.fill = [was, now];
  step.undone = `Fill undone: back to ${FILL_WORDS[was]}.`; step.redone = done;
  undoStack.push(step); redoStack.length = 0; drawMini(); draw();
  if (step.length) changed();
  say(done, true);
});
// A new wall set recolours the walls drawn in the one before; Undo puts their colour back and keeps the
// new set for drawing, so a second colour can still be added.
$("wallset").addEventListener("change", (e) => {
  const sets = setsOf(), prev = wallLayout;
  wallLayout = sets[+e.target.value] || sets[0] || null;
  if (wallLayout && (cur < 1 || cur > 161 || Autotile.owner(cur) !== wallLayout)) pickTile(Autotile.resolve(wallLayout, "lone"));
  const step = prev && wallLayout && prev !== wallLayout ? Autotile.retile(grid, [prev], [wallLayout]) : [];
  const short = wallLayout ? wallLayout.name.replace(/^[^:]*:\s*/, "") : "", was = prev ? prev.name.replace(/^[^:]*:\s*/, "") : "";
  const done = !wallLayout ? "" : step.length ? `Recoloured ${tilesWord(step.length)} to ${short}. Undo keeps their old colour; new walls are drawn in ${short}.`
    : `Drawing walls with ${wallLayout.name}.`;
  step.undone = `Recolour undone: ${tilesWord(step.length)} back in ${was}. New walls are still drawn in ${short}.`;
  step.redone = done;
  pushTiles(step); if (step.length) changed();
  say(done, true);
});
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);

function pickTile(t) { cur = t; if (lvzLayer) lvzLayer.stopPlacing("Placement off: drawing walls again."); if (["erase", "pan", "pick", "select", "lasso", "wand"].includes(tool)) setTool("pencil"); drawPalette(); }
pal.addEventListener("click", (e) => { const t = palTileAt(e); if (t) pickTile(t); });
mini.addEventListener("click", (e) => {
  const r = mini.getBoundingClientRect();
  cam.x = (e.clientX - r.left) / r.width * N * TS; cam.y = (e.clientY - r.top) / r.height * N * TS; draw();
});
// Special tiles: doors, safe zones and fly-over/under come from the tileset; the asteroids, station and
// wormhole are sprites (objects.js); the flag and goal are drawn in game from the zone's graphics, so
// here they show in their chart colour.
const TILESET_SPECIALS = new Set([162, 166, 171, 173, 176]);
for (const [t, label, col] of SPECIAL) {
  const c = document.createElement("canvas"); c.className = "px"; c.width = c.height = 32; c.setAttribute("aria-hidden", "true");
  const b = document.createElement("button"); b.type = "button"; b.className = "special";
  const span = document.createElement("span"); span.textContent = label;
  b.append(c, span);
  b.title = `Tile ${t} · ${label}`;
  b.addEventListener("click", () => pickTile(t));
  $("specials").append(b);
  specialBtns.push({ t, col, c, b });
}
function drawSpecials() {
  for (const { t, col, c, b } of specialBtns) {
    const x = c.getContext("2d");
    x.imageSmoothingEnabled = false;
    x.fillStyle = "#06070B"; x.fillRect(0, 0, 32, 32);
    if ((TILESET_SPECIALS.has(t) && tileset()) || (isObject(t) && objSheets)) drawTile(x, t, 0, 0, 32);
    else { x.fillStyle = col; x.fillRect(6, 6, 20, 20); }
    b.setAttribute("aria-pressed", String(t === cur));
  }
}
function setTool(t) {
  tool = t;
  for (const b of document.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === t));
  view.classList.toggle("panning", t === "pan");
  if (lvzLayer) lvzLayer.stopPlacing("Placement off: drawing walls again.");
  tools.toolOn(t);
}
// the drawing tools (drawtools.js): shapes, fill, text, selections. Walls join up with the chosen wall
// set (autotile.js) when the tileset has wall sets; otherwise tiles are drawn as picked.
const tools = DrawTools.mount({
  N, get grid() { return grid; },
  cur: () => cur, tool: () => tool, layout: () => wallLayout,
  setTool, pick: (t) => { cur = t; if (lvzLayer) lvzLayer.stopPlacing("Placement off: drawing walls again."); drawPalette(); say(`Drawing with tile ${t}.`, true); },
  commit(change) { if (change.length) { undoStack.push(change); redoStack.length = 0; changed(); drawMini(); } draw(); },
  draw: () => draw(), drawTile, say,
});
// Auto tile (the tidy tool) needs wall sets: applyChoice shows it when the tileset has them.
{ const b = tidyButton(); if (b) b.hidden = true; }
setTool("pencil");

// ---- LVZ images on the map (lvz-layer.js) -----------------------------------------------------------
// An add-on to the map, loaded on its own: if it can't load or its panel can't be built, the panel says
// so and the map editor carries on.
const lvzFailed = () => { lvzLayer = null; $("lvzpanel").textContent = "The LVZ images panel didn't load. The map itself works as before."; };
import("./lvz-layer.js").then((LvzLayer) => {
  const fetchImpl = window.fetch.bind(window);
  try { lvzLayer = LvzLayer.mount($("lvzpanel"), {
    view, cam, place: () => picked, redraw: () => draw(),
    waitingChanged: () => notePick(), // .lvz waiting for the arena keep Put on on
    // placing LVZ takes the map's clicks from Game labels
    placingOn: () => { if (labelsEditing || armed) { labelsEditing = false; armed = null; labelSel = -1; view.classList.remove("labelling"); panel.render(); } },
    fetchImpl, api: (path) => api(path, {}, fetchImpl), lib: armory(fetchImpl), armoryMessage,
    ops: (zoneId, op, args) => zoneOp(fetchImpl, zoneId, op, args),
    pilotName: () => Lib.pilotName(fetchImpl),
    upload: (b) => upload(fetchImpl, "file", b),
    sha256Hex: async (b) => (await import("../zone-owner.js")).sha256Hex(b),
    sameUpload: async (data, sha, size) => (await import("../zone-owner.js")).sameUpload(data, sha, size),
  }); } catch { lvzFailed(); return; }
  draw(); notePick();
}, lvzFailed);
window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || document.querySelector("dialog[open]")) return;
  if (e.key === " ") { space = true; e.preventDefault(); }
  if (e.key === "t" && !(e.metaKey || e.ctrlKey) && !wallLayout) return; // Auto tile: only with wall sets
  if (labelsEditing && !(e.metaKey || e.ctrlKey)) {
    if (e.key === "Escape" && (armed || labelSel >= 0)) { e.preventDefault(); armed = null; labelSel = -1; panel.render(); draw(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && labelSel >= 0) {
      e.preventDefault();
      const i = labelSel; labelSel = -1;
      setLabels(labels.filter((_, k) => k !== i), "Label deleted. Undo brings it back.");
      return;
    }
  }
  if (!((e.metaKey || e.ctrlKey) && /^[zy]$/i.test(e.key)) && tools.key(e)) { e.preventDefault(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  else if (!e.metaKey && !e.ctrlKey) {
    if (e.key === "b") setTool("pencil"); else if (e.key === "r") setTool("rect"); else if (e.key === "e") setTool("erase");
  }
});
window.addEventListener("keyup", (e) => { if (e.key === " ") space = false; });

// ---- open by dropping a file on the page ----------------------------------------------------------
const stage = $("stage");
stage.addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); stage.classList.add("drop"); } });
stage.addEventListener("dragleave", () => stage.classList.remove("drop"));
stage.addEventListener("drop", (e) => { e.preventDefault(); stage.classList.remove("drop"); openFile(e.dataTransfer.files[0]); });

// ---- download --------------------------------------------------------------------------------------
let downloading = false; // a second click while the first is still working is ignored
$("download").addEventListener("click", async () => {
  if (downloading) return;
  downloading = true;
  try { await download(); } finally { downloading = false; }
});
async function download() {
  const p = savedPrefix();
  if (p === undefined) return;
  const bytes = Lvl.serialize(grid, p);
  if (!bytes.length) { say("The map is empty; draw something first.", false); return; }
  const file = `${fileBase()}.lvl`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  a.download = file; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  markSaved();
  const head = `Downloaded ${file} (${bytes.length.toLocaleString()} bytes). Put it in your zone's arena folder and name it in the arena's [General] Map setting.`;
  const credit = classicWords(); // whose tiles the map carries, when they are a Classic community sheet's
  say(head + credit, true);
  // As on the zone's editor, a download keeps a copy in Your maps (the map being edited, once), where
  // the site takes files for this account (not signed out or offline).
  if (takes !== true) return;
  const kept = await keepInLib(bytes);
  say(`${head}${credit} ${keptWords(kept)}`, kept.ok);
}

// ---- Your maps (library.js) ----------------------------------------------------------------------
/** Your maps folds away once a map is open, as on the zone's editor; its title shows and hides it. */
function setLibOpen(open) {
  $("libpanel").classList.toggle("folded", !open);
  $("libtoggle").setAttribute("aria-expanded", String(open));
}
$("libtoggle").addEventListener("click", () => setLibOpen($("libtoggle").getAttribute("aria-expanded") !== "true"));
/** The Name field differs from the name the map is kept under in Your maps. */
const renamed = () => !!libId && Lib.itemName($("mapname").value) !== libName;
$("mapname").addEventListener("input", () => noteLib());
/** Save to my maps: on only with changes or a Name Your maps doesn't have, and where the site takes
    files. */
function noteLib() {
  const b = $("libsave");
  if (!b) return;
  const st = Lib.saveState(changeSeq, libSeq, takes, renamed());
  b.disabled = st.disabled; b.classList.toggle("lit", st.lit); b.title = st.title;
}
/** Keeps `bytes` (version `seq` of the map open as `gen`) in Your maps under `name`, in place of the
    map being edited there: { ok, why, already }. Keeps run one at a time (Save, Download and Put on
    queue here), and each decides when its turn comes, against what Your maps has then:
    - the same map still open, and Your maps has this version under this name, or a newer one: no
      copy (`already` "same" or "newer");
    - the same map still open: the copy replaces its item and becomes the map being edited;
    - another map opened since: no copy if an earlier keep of that map has this version under this
      name, or a newer one; otherwise a copy of its own, which replaces nothing and isn't adopted.
    A rename in the Your maps list made after the keep was asked for carries over to its name; a rename
    of the copy of a map no longer open carries over only to keeps of the version that copy holds (or an
    older one), since a newer version's copy is one of its own, and the two would share the name. */
let libBusy = Promise.resolve();
let libKeeps = 0; // keeps asked for and not done yet: a read of the list answers too late to forget the copy a keep is making
const keptOf = new Map(); // gen → { seq, name, id }: the latest copy kept of each map opened, adopted or not
// { gen, from, to, seq }: renames in the Your maps list of copies kept here, in order: the open map's
// (no seq), and those of copies of maps no longer open (seq: the version that copy holds)
const listRenames = [];
function keepInLib(bytes, seq = changeSeq, { name = Lib.itemName($("mapname").value), gen = mapGen, at = listRenames.length } = {}) {
  libKeeps++;
  const run = libBusy.then(() => keepNow(bytes, seq, renamedSince(at, gen, name, seq), gen)).finally(() => { libKeeps--; });
  libBusy = run.catch(() => {});
  return run;
}
/** `name` of version `seq` of map `gen` after the list renames made since `at`. */
function renamedSince(at, gen, name, seq) {
  for (const r of listRenames.slice(at)) if (r.gen === gen && r.from === name && !(r.seq < seq)) name = r.to;
  return name;
}
async function keepNow(bytes, seq, name, gen) {
  const same = mapGen === gen, atTurn = listRenames.length; // renames from here on carry over to the copy
  if (same && libId && libSeq > seq) return { ok: true, name: libName, why: "", already: "newer" };
  if (same && libId && libSeq === seq && libName === name) return { ok: true, name, why: "", already: "same" };
  const k = same ? null : keptOf.get(gen);
  if (k && k.seq > seq) return { ok: true, name: k.name, why: "", already: "newer" };
  if (k && k.seq === seq && k.name === name) return { ok: true, name, why: "", already: "same" };
  if (!pilot) pilot = await Lib.pilotName(window.fetch.bind(window));
  if (!pilot) return { ok: false, why: "sign in to keep maps there." };
  const replaces = same ? libId : "";
  const res = await Lib.saveMap(client, bytes, name, pilot, replaces);
  if (!res.ok) { loadLib(); return { ok: false, why: Lib.libraryWords(res.r) }; }
  // renamed in the list while it uploaded: the copy that replaced the renamed item takes its new name
  const later = renamedSince(atTurn, gen, name, seq);
  if (later !== name && (await client.rename(res.item.id, later)).ok) name = later;
  // the item it replaced is gone: it no longer stands for the map it was kept from
  if (replaces && res.removed) for (const [g, k] of keptOf) if (g !== gen && k.id === replaces) keptOf.delete(g);
  const was = keptOf.get(gen);
  if (!was || was.seq <= seq) keptOf.set(gen, { seq, name, id: res.item.id });
  // still the same map, and its item (a map opened during the upload, or removed from the list, stays)
  if (mapGen === gen && libId === replaces) {
    libId = res.item.id; libSeq = seq; libName = name; noteLib();
    // a reload opens the copy just kept, not the one it replaced
    const q = new URLSearchParams(location.search);
    if (q.has("armory")) { q.set("armory", libId); window.history.replaceState(null, "", `${location.pathname}?${q}`); }
  }
  loadLib();
  return { ok: true, name, why: res.removed ? "" : "the copy it replaces couldn't be removed; remove it from the list." };
}
/** What a keep says after "…": a copy kept, Your maps having it already, or why not. */
function keptWords(kept) {
  if (kept.already) return kept.already === "newer" ? "Your maps has a newer version already." : "It's in Your maps already.";
  return kept.ok ? `A copy is in Your maps.${kept.why ? ` But ${kept.why}` : ""}` : `It couldn't be kept in Your maps: ${kept.why}`;
}
$("libsave").addEventListener("click", async () => {
  const p = savedPrefix();
  if (p === undefined) return;
  const bytes = Lvl.serialize(grid, p);
  if (!bytes.length) { say("The map is empty; draw something first.", false); return; }
  const b = $("libsave");
  b.disabled = true;
  say("Saving to Your maps…", true);
  const seq = changeSeq, nm = Lib.itemName($("mapname").value);
  const kept = await keepInLib(bytes, seq, { name: nm, gen: mapGen });
  if (kept.ok) markSaved(seq); // as on the zone's editor: nothing unsaved once Your maps has it
  noteLib();
  if (kept.already === "newer") { say(`Your maps has a newer version of ${kept.name || nm} already.`, true); return; }
  say(kept.ok ? `Saved ${kept.name || nm} in Your maps.${kept.why ? ` But ${kept.why}` : ""}${picked ? ` ${picked.arena} keeps its map until you Put it on.` : ""}` : `${nm} wasn't saved: ${kept.why}`, kept.ok);
});
async function loadLib() {
  const list = $("libmaps");
  const on = {
    open: (m) => openArmory(m.id),
    rename: async (m) => {
      const typed = await Dlg.prompt(`A new name for ${m.name}:`, { title: "Rename map", value: m.name, ok: "Rename" });
      if (typed === null || !typed.trim() || typed.trim() === m.name) return;
      const next = Lib.itemName(typed);
      const open = m.id === libId, gen = mapGen;
      const r = await client.rename(m.id, next);
      // a keep replaced the open map's item under its old name while the rename was on its way (the
      // item renamed may be gone by then): the rename goes to the copy that replaced it
      if (open && m.id !== libId && libId && mapGen === gen && libName === m.name) {
        const was = libId, again = await client.rename(was, next);
        if (again.ok && libId === was && libName === m.name) {
          listRenames.push({ gen, from: libName, to: next });
          setName(next); libName = next; noteLib();
          const k = keptOf.get(gen);
          if (k && k.id === was) k.name = next;
          say(`Renamed it ${next}.`, true);
        } else {
          say(`${m.name} wasn't renamed: a newer copy was kept meanwhile under the old name. ${again.ok ? "Rename it again." : `Renaming that copy failed: ${Lib.libraryWords(again)}`}`, false);
        }
        loadLib();
        return;
      }
      say(r.ok ? `Renamed it ${next}.` : Lib.libraryWords(r), r.ok);
      // a copy of a map no longer open: its keeps still queued take the new name too
      if (r.ok) for (const [g, k] of keptOf) if (k.id === m.id) { if (g !== mapGen) listRenames.push({ gen: g, from: k.name, to: next, seq: k.seq }); k.name = next; }
      if (r.ok && m.id === libId) {
        listRenames.push({ gen: mapGen, from: libName, to: next });
        setName(next); libName = next; noteLib();
      }
      loadLib();
    },
    remove: async (m) => {
      if (!await Dlg.confirm(`Remove ${m.name} from your maps? Arenas using it keep their copy.`, { title: "Remove map", ok: "Remove", danger: true })) return;
      const r = await client.remove(m.id);
      say(r.ok ? `Removed ${m.name} from your maps.` : Lib.libraryWords(r), r.ok);
      if (r.ok) for (const [g, k] of keptOf) if (k.id === m.id) keptOf.delete(g); // that copy is gone
      if (r.ok && m.id === libId) { libId = ""; libSeq = -1; noteLib(); }
      loadLib();
    },
  };
  if (takes === false) { Lib.renderMaps(document, list, [], { on, state: "off" }); $("libcount").textContent = ""; return; }
  const was = libId; // the copy this read is about: a keep landing meanwhile changes what the open map is kept as
  const r = await client.listAll();
  const state = r.ok ? "ok" : r.error && r.error.code === "not_signed_in" ? "out" : "error";
  const maps = Lib.mapsOf(r);
  // website#420: a kept copy removed elsewhere (another tab) is gone from the list: forget it, so the
  // next keep makes a new item instead of renaming or updating a gone one. Only the copy this read
  // started with, and never while a keep is on its way: a keep's copy is newer than this answer.
  if (r.ok && libId && libId === was && !libKeeps && !maps.some((m) => m.id === libId)) { libId = ""; libSeq = -1; noteLib(); }
  Lib.renderMaps(document, list, maps, { current: libId, on, state });
  $("libcount").textContent = r.ok ? String(maps.length) : "";
}
$("libfile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  if (!/\.lvl$/i.test(f.name)) { say("Choose a .lvl map file.", false); return; }
  const bytes = new Uint8Array(await f.arrayBuffer());
  try { Lvl.parse(bytes); } catch (err) { say(`${f.name} could not be read: ${err.message}`, false); return; }
  if (!pilot) pilot = await Lib.pilotName(window.fetch.bind(window));
  if (!pilot) { say("Sign in to keep maps in Your maps.", false); return; }
  const res = await Lib.saveMap(client, bytes, Lib.itemName(f.name), pilot);
  if (!res.ok) { say(`${f.name} wasn't added: ${Lib.libraryWords(res.r)}`, false); return; }
  loadLib();
  await openArmory(res.item.id);
});

// ---- the arena picker and Put on (library.js) -----------------------------------------------------
// What each arena's map is, as arena_content says (pickValue → true: a map file of its own, which Put
// on replaces; false: none, so it plays the zone's own map, shared with the zone's other arenas).
const ownMaps = new Map();
/** Reads whether arena `a` has a map of its own: true, false, or null when the zone didn't say. */
async function ownMapOf(a) {
  const key = Lib.pickValue(a);
  if (ownMaps.has(key)) return ownMaps.get(key);
  const r = await zoneOp(window.fetch.bind(window), a.zoneId, "arena_content", { name: a.arena });
  if (ownMaps.has(key)) return ownMaps.get(key); // a Put on answered meanwhile: it is newer
  const c = r.ok && r.data && r.data.ok ? r.data.ok : null;
  if (!c || !("map" in c)) return null;
  // a map waiting for the arena to empty is its own too: it was put on from here
  const own = c.map !== null || (c.pending_map !== null && c.pending_map !== undefined);
  ownMaps.set(key, own);
  return own;
}
function notePick() {
  const d = draft();
  $("editing").hidden = !picked;
  $("editingtext").textContent = Lib.editingWords(picked, d ? "" : arenaMap, d);
  $("drafttag").hidden = !d;
  const back = $("backarena");
  // the arena builder is the arena's page on My arenas, at its Map tab
  if (picked) { back.href = Lib.arenaPageHref(picked); back.textContent = "Back to the arena builder"; back.setAttribute("aria-label", `Back to the arena builder for ${picked.arena}`); }
  // opened from the game mode wizard's Map step (?return=): back to it, for the arena it is about
  const wiz = $("backwizard"), ret = Lib.returnOf(location.search), want = Lib.arenaOf(location.search);
  const same = (w) => !!(w && picked && picked.zoneId === w.zone && picked.arena.toLowerCase() === String(w.arena).toLowerCase());
  const from = ret ? new URLSearchParams(ret.split("#")[1] || "") : null; // the wizard's own arena
  wiz.hidden = !(ret && same(want) && same({ zone: from.get("zone"), arena: from.get("arena") || "" }));
  if (ret) wiz.href = ret;
  // .lvz saved with the map and waiting for this arena are something to Put on, though the map isn't
  const st = Lib.putOnState(picked, takes, d || Boolean(lvzLayer && lvzLayer.pending()));
  const b = $("publish");
  b.textContent = st.text; b.disabled = st.disabled || putting; b.title = st.why;
  notePlay();
}
// another arena: this map isn't its own, so it's a draft there (picking the arena it came from again is not)
$("arenapick").addEventListener("change", () => { picked = Lib.pickedOf($("arenapick").value, arenas); notePick(); findPlay(picked); void genForArena(picked); if (lvzLayer) lvzLayer.placeChanged(); });
/** Fills the Arena picker with the arenas you own; ?zone=&arena= picks one and, with `openMap`, opens
    its map. */
async function loadArenas(mineP, mapP, openMap = true) {
  const mine = await mineP;
  arenas = mine.arenas || [];
  const pick = $("arenapick");
  pick.replaceChildren(new Option("None: just a map", ""), ...arenas.map((a) => new Option(`${a.arena} · ${a.zone}`, Lib.pickValue(a))));
  const want = Lib.arenaOf(location.search);
  if (!want) { notePick(); return; }
  picked = arenas.find((a) => a.zoneId === want.zone && a.arena.toLowerCase() === want.arena.toLowerCase()) || null;
  pick.value = Lib.pickValue(picked);
  notePick();
  if (lvzLayer && picked) lvzLayer.placeChanged();
  findPlay(picked);
  void genForArena(picked);
  if (!picked) {
    say(mine.error ? `${want.arena}'s map can't be opened: ${messageFor({ ok: false, error: mine.error })}`
      : `${want.arena} isn't one of your open arenas in that zone, so its map can't be opened here.`, false);
    return;
  }
  ownMapOf(picked); // read now, so Put on knows whether the arena plays the zone's own map
  if (!openMap || !mapP) return;
  const a = picked;
  say(`Opening ${a.arena}'s map…`, true);
  const [r] = await Promise.all([mapP, tilesReady]);
  // picked another arena (or none) while it loaded: that choice stands, and this map isn't opened over it
  if (picked !== a) { say(`${a.arena}'s map wasn't opened: you picked ${picked ? picked.arena : "no arena"} meanwhile.`, true); return; }
  const m = r.ok && r.data && r.data.ok ? r.data.ok.map : null;
  if (!r.ok) { const { zoneMessage } = await import("../zones.js"); say(`${a.arena}'s map can't be opened: ${zoneMessage(r)}`, false); return; }
  if (!m) { say(`${a.arena} has no map file of its own: draw one, then Put on ${a.arena}.`, true); return; }
  const bytes = Lib.fromBase64(m.data);
  let map;
  try { map = Lvl.parse(bytes || new Uint8Array(0)); } catch (err) { say(`${m.name} could not be read: ${err.message}`, false); return; }
  // replacing what is open asks only for unsaved changes (it isn't a draft lost: the arena's map comes
  // back); the draft state stands as it is while that is asked
  if (await replaceMap(map.grid, map.prefix, map.tileset, `Opened ${a.arena}'s map, ${m.name}: ${map.count.toLocaleString()} tiles.`, undefined, { onlyUnsaved: true })) {
    setName(m.name); markSaved(); libId = ""; libSeq = -1; arenaSeq = changeSeq; arenaAt = Lib.pickValue(a); arenaMap = m.name;
    noteLib(); notePick(); loadLib(); setLibOpen(false);
  }
}

$("publish").addEventListener("click", () => putOn());
// Back to the wizard: the wizard opened this page in a tab of its own, and is still there as it was
// (it checks the map again when you come back); without it, the link opens the wizard afresh.
$("backwizard").addEventListener("click", (e) => {
  let w = null;
  try { w = window.opener && !window.opener.closed && window.opener.location.origin === location.origin ? window.opener : null; } catch { w = null; }
  if (!w || needsAsk()) return; // unsaved changes: the page asks before it goes, as leaving does
  e.preventDefault();
  w.focus();
  window.close();
});
/** Put on: sends the map to the picked arena. Answers { ok, pending }: whether the arena has it now, or
    will once it empties (pending). */
async function putOn() {
  const a = picked, no = { ok: false, pending: false };
  if (!a || putting) return no;
  const p = savedPrefix();
  if (p === undefined) return no;
  const bytes = Lvl.serialize(grid, p);
  if (!bytes.length) { say("The map is empty; draw something first.", false); return no; }
  if (bytes.length > SITE_MAX.map) { say(`The map is ${bytes.length.toLocaleString()} bytes; the site takes maps up to ${SITE_MAX.map.toLocaleString()}.`, false); return no; }
  // what is sent: these bytes, and the spawn labels they carry, as they are now
  // and the map they are a version of, under the name it has now
  const seq = changeSeq, spawns = Labels.spawnSettings(labels);
  const keep = { name: Lib.itemName($("mapname").value), gen: mapGen, at: listRenames.length };
  let sent = false;
  putting = true; notePick();
  try {
    if (!(await ownCopyOk(a))) return no;
    say(`Sending the map to ${a.arena}… The zone fetches and checks it, which can take a little while.`, true);
    const fetchImpl = window.fetch.bind(window);
    const [zo, zs] = await Promise.all([import("../zone-owner.js"), import("../zones.js")]);
    const res = await Lib.putOnArena({
      upload: (kind, bytesOut) => upload(fetchImpl, kind, bytesOut),
      sha256Hex: zo.sha256Hex, sameUpload: zo.sameUpload,
      ops: (zoneId, op, args) => zoneOp(fetchImpl, zoneId, op, args),
    }, a, zo.zoneFileName(`${fileBase()}.lvl`, ".lvl"), bytes);
    const head = Lib.putWords(a, res, (x) => (x.stage === "upload" ? uploadWords(x.r) : zs.zoneMessage(x.r)));
    if (!res.ok) { say(head, false); return no; }
    // the arena has this map now (or once it empties): no longer a draft there
    sent = true;
    arenaSeq = seq; arenaAt = Lib.pickValue(a); arenaMap = res.map ? res.map.name : `${fileBase()}.lvl`;
    ownMaps.set(Lib.pickValue(a), true); // a map of its own now
    markSaved(seq);
    const credit = classicWords(); // whose tiles the map carries, when they are a Classic community sheet's
    say(head + credit, true);
    // as Publish on the zone's editor: a copy is kept in Your maps, and the spawn labels become the
    // arena's spawn settings
    const more = [];
    // (a newer version saved meanwhile stays: an older one never replaces it)
    if (takes === true) more.push(keptWords(await keepInLib(bytes, seq, keep)));
    more.push(...await spawnsWith(a, res.pending, spawns));
    // the .lvz files saved with the map for this arena go on it too
    if (lvzLayer) { const w = await lvzLayer.publish(a); if (w) more.push(w); }
    say([head + credit, ...more].join(" "), true);
    return { ok: true, pending: res.pending };
  } catch (err) {
    const why = err && err.message ? err.message : "something went wrong";
    say(sent ? `The map is on ${a.arena}, but what comes after failed: ${why}.` : `${a.arena} kept its map: ${why}.`, false);
    return no;
  } finally {
    putting = false; notePick();
  }
}

/** Before the first Put on of an arena that plays the zone's own map (arena_content has no map file
    of its own for it, so the zone's other arenas share that map): says it gets a copy of its own, to
    confirm. Arenas known to have their own are not asked again. */
async function ownCopyOk(a) {
  if ((await ownMapOf(a)) !== false) return true; // its own, or the zone didn't say: it has the last word
  return Dlg.confirm(Lib.ownCopyWords(a), { title: `Give ${a.arena} a map of its own?`, ok: "Put on" });
}

// ---- Play the arena (website#389) -------------------------------------------------------------------
// The picked arena's join link, as its Play on the arena pages (arena-directory.js joinHref): only an
// arena listed in the public directory with a play address has one. playFor is the arena it is for.
let playHref = "", playFor = "", playSeq = 0;
const PLAY_PAGES = 5;
/** Reads `a`'s entry from the public directory (GET /api/arenas): that zone's arena of exactly its
    name (name=, site-service#97). A site from before name= refuses it (400): then that zone's
    directory searched by the name, a few pages at most. */
async function findPlay(a) {
  const seq = ++playSeq;
  playHref = ""; playFor = Lib.pickValue(a); notePlay();
  if (!a) return;
  const name = a.arena.toLowerCase();
  const mine = (r) => (r.ok && r.data && Array.isArray(r.data.arenas) ? r.data.arenas : [])
    .find((d) => d && d.zone && d.zone.id === a.zoneId && typeof d.arena === "string" && d.arena.toLowerCase() === name) || null;
  let entry = null;
  const one = searchProblem(a.arena) ? null : await api(directoryPath({ zone: a.zoneId, name: a.arena }), {}, window.fetch.bind(window));
  if (seq !== playSeq) return; // another arena was picked meanwhile
  if (one && one.status !== 400) entry = mine(one);
  else entry = await searchPlay(a, seq, mine);
  if (seq !== playSeq) return;
  playHref = entry ? joinHref(entry.join) : "";
  notePlay();
}
/** The older way: that zone's directory searched by the arena's name, read on for a few pages. */
async function searchPlay(a, seq, mine) {
  const q = searchProblem(a.arena) ? "" : a.arena;
  let entry = null, after = "";
  // a short name can be in many arenas' names and pitches: read on, a few pages at most
  for (let page = 0; page < PLAY_PAGES && !entry; page++) {
    const r = await api(directoryPath({ zone: a.zoneId, q, after }), {}, window.fetch.bind(window));
    if (seq !== playSeq) return null; // another arena was picked meanwhile
    entry = mine(r);
    after = r.ok && r.data && typeof r.data.next === "string" ? r.data.next : "";
    if (!after) break;
  }
  return entry;
}
function notePlay() {
  const b = $("playarena");
  const on = !!picked && !!playHref && playFor === Lib.pickValue(picked);
  b.hidden = !on;
  if (!on) { b.removeAttribute("href"); return; }
  b.href = playHref;
  b.textContent = `Play ${picked.arena}`;
  b.title = draft() ? `${picked.arena} still has its old map: Play asks whether to Put this one on first.` : `Join ${picked.arena} in ${picked.zone}.`;
}
// The map is the arena's own: Play is a plain link. A draft: Play asks first, as the zone's editor's
// Enter arena does. Put on, then play goes in once the arena has the map; Play the old map opens the
// arena in a new tab, so the draft stays here.
$("playarena").addEventListener("click", async (e) => {
  const a = picked, href = playHref;
  if (!a || !href || !draft()) return;
  e.preventDefault();
  if (putting) { say(`The map is still being sent to ${a.arena}: Play once it's on.`, true); return; }
  const canPut = !Lib.putOnState(a, takes, true).disabled;
  const choices = [...(canPut ? [{ value: "put", label: "Put on, then play" }] : []), { value: "old", label: "Play the old map" }];
  const how = await Dlg.choose(canPut ? `${a.arena} still has its old map: this one is a draft. Put it on first?`
    : `${a.arena} still has its old map: this one is a draft, and this site can't put it on yet.`, { title: `Play ${a.arena}`, choices });
  if (how === "old") { window.open(href, "_blank", "noopener"); return; }
  if (how !== "put") return;
  const res = await putOn();
  // a pending map goes in once the arena is empty: joining now would keep it waiting, so stay
  if (res.ok && !res.pending && picked === a) window.location.assign(href);
});

// ---- spawn labels to an arena (arena-send.js) ------------------------------------------------------
/** After Put on: the spawn labels set in the same arena, as the zone's editor sets them on Publish:
    the words to add. A map still pending keeps the arena on its old map, whose spawns stay, so then
    they are offered (offerSpawns) to set once the new map is in. */
async function spawnsWith(a, pending, settings) {
  if (pending) {
    const action = Object.keys(settings).length ? "Set the spawn labels" : "Reset spawn settings";
    await offerSpawns(a, `${action} in ${a.arena} once the new map is in: until then its players fly the old map.`);
    return ["Its spawn settings wait for the new map: set them below once it's in."];
  }
  $("spawnsend").hidden = true;
  const r = await sendSpawns(window.fetch.bind(window), a.zoneId, a.arena, settings);
  if (!r.error && !r.set && !r.skipped.length) return [];
  return [sendWords(a.arena, r, (e) => messageFor(e))];
}
/** After Put on: the spawn labels' settings, to set in one of your arenas, `preferred` first (only
    those the zone lets owners change there; the rest are listed as skipped). */
async function offerSpawns(preferred = null, why = "") {
  const box = $("spawnsend");
  const settings = Labels.spawnSettings(labels);
  const n = Object.keys(settings).length;
  box.hidden = false;
  const line = (text) => { const p = document.createElement("p"); p.className = "hint"; p.textContent = text; return p; };
  box.replaceChildren(line("Reading your arenas…"));
  const mine = await myArenas(window.fetch.bind(window));
  if (mine.error) { box.replaceChildren(line(`Your spawn labels can also be set in an arena you own: ${messageFor({ ok: false, error: mine.error })}`)); return; }
  if (!mine.arenas.length) { box.replaceChildren(line("Your spawn labels can also be set in an arena you own; you have no open arena in a linked zone yet.")); return; }
  const head = document.createElement("p");
  head.className = "kicker"; head.textContent = "Spawns to an arena";
  const pick = document.createElement("select");
  pick.setAttribute("aria-label", "Arena to set the spawns in");
  mine.arenas.forEach((a, i) => pick.append(new Option(`${a.arena} · ${a.zone}`, String(i))));
  const at = preferred ? mine.arenas.findIndex((a) => a.zoneId === preferred.zoneId && a.arena === preferred.arena) : -1;
  if (at >= 0) pick.value = String(at);
  const go = document.createElement("button");
  go.type = "button"; go.textContent = n ? "Apply spawn settings" : "Reset spawn settings";
  const out = line(`${why} ${n ? `Sets ${Object.keys(settings).join(", ")} where allowed. ` : ""}Resets existing spawn settings without labels.`);
  out.setAttribute("role", "status");
  go.addEventListener("click", async () => {
    const a = mine.arenas[+pick.value];
    go.disabled = true; out.textContent = "Asking the zone…";
    const r = await sendSpawns(window.fetch.bind(window), a.zoneId, a.arena, Labels.spawnSettings(labels));
    go.disabled = false;
    out.textContent = sendWords(a.arena, r, (e) => messageFor(e));
  });
  const row = document.createElement("div"); row.className = "row"; row.append(pick, go);
  box.replaceChildren(head, row, out);
}

/** The Armory item an address names (?armory=<id>), or "". */
function armoryOf(search) {
  let id = "";
  try { id = new URLSearchParams(search).get("armory") || ""; } catch { id = ""; }
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : "";
}
/** Opens the Armory map `id`: its name from the item, its bytes read on the site's own origin. */
async function openArmory(id) {
  const client = armory(window.fetch.bind(window));
  say("Opening the map from your Armory…", true);
  const [r, f] = await Promise.all([client.get(id), client.fileBytes(id)]);
  const failed = !r.ok ? r : !f.ok ? f : null;
  if (failed) {
    say(failed.error && failed.error.code === "not_signed_in" ? "Sign in to open a map from your Armory." : armoryMessage({ ...failed, file: true }), false);
    return;
  }
  const item = r.data, bytes = f.bytes;
  if (!item || item.kind !== "map") { say("That Armory item isn't a map.", false); return; }
  const label = typeof item.name === "string" && item.name ? item.name : "map";
  let m;
  try { m = Lvl.parse(bytes); } catch (err) { say(`${label} could not be read: ${err.message}`, false); return; }
  if (await replaceMap(m.grid, m.prefix, m.tileset, `Opened ${label} from Your maps: ${m.count.toLocaleString()} tiles.`)) {
    setName(label); markSaved(); libId = id; libSeq = changeSeq; libName = Lib.itemName(label); noteLib(); loadLib(); setLibOpen(false);
  }
}

window.addEventListener("beforeunload", (e) => { if (needsAsk()) { e.preventDefault(); e.returnValue = ""; } });
window.addEventListener("resize", resize);
resize();
$("objstill").addEventListener("change", (e) => { objStill = e.target.checked; draw(); });
loadSheets().then(({ sheets }) => { objSheets = sheets; drawSpecials(); drawPalette(); draw(); }).catch(() => { objSheets = null; });
const tilesReady = loadDefaultTileset().then(() => {
  let handoff = "";
  try { handoff = new URLSearchParams(location.search).get("tileset") || ""; } catch { handoff = ""; }
  if (handoff === "handoff") takeHandoff();
  choice = choiceFor(null, arts);
  applyChoice(); drawSpecials();
  if (wallLayout) pickTile(Autotile.resolve(wallLayout, "lone"));
  const fromArmory = armoryOf(location.search);
  if (fromArmory) openArmory(fromArmory);
});
// Whether the site takes files, then Your maps.
Lib.takesFiles(window.fetch.bind(window)).then((t) => {
  takes = t;
  $("filesnote").hidden = t !== false;
  $("filesnote").textContent = t === false ? Lib.NO_FILES : "";
  $("libadd").hidden = t === false;
  noteLib(); notePick(); loadLib();
});
// The arena named in the address: its map is asked for at once, beside the arenas and the tilesets, as
// the zone's editor opens its arena's map first (the map waits only for the tiles it is drawn with).
{
  const fetchImpl = window.fetch.bind(window), want = Lib.arenaOf(location.search), openMap = !armoryOf(location.search);
  const mineP = myArenas(fetchImpl);
  const mapP = want && openMap ? zoneOp(fetchImpl, want.zone, "get_map", { arena: want.arena }) : null;
  loadArenas(mineP, mapP, openMap);
}
