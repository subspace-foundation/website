// The design editor's page (/create/2/, the Design view): Layers and the asset library on the left,
// the stage in the middle, the inspector with ⓘ help on the right. The model is editor.js; every
// change is written to scripts/designer/design.lua through design.js and the pack is kept in this
// browser. The stage shows a still sketch of where things sit until the live client is wired to
// it. Pack text only ever goes into textContent.

import { Editor, GROUPS, KINDS, ANCHORS, ID, groupOf, panelProblems, panelName } from "./editor.js";
import { fieldsFor, fieldByKey, helpFor, fieldProblem, PIVOTS, COMES_IN, COLOUR_NAMES, EFFECTS, PANEL_FIELD } from "./help.js";
import { assetPath, imageProblem, gridFont, sliceGrid, imagesIn, usesOf, PACK_LIMIT } from "./assets.js";
import { layoutBoxes, panelBoxes, panelSize, offScreenAnywhere, SCREENS } from "./layout.js";
import { writeDesign, withPack, isPanelGroup, DESIGN_PATH, RUNTIME_PATH, RUNTIME_VERSION } from "./design.js";
import { packBytes } from "./open.js";
import { createTryLook } from "./try-look.js";
import { createTrySkin, sceneFor, tryThenShow, NO_HOOK, cantRun } from "./try-skin.js";
import { createRecipePanel } from "./recipe-page.js";
import { recipeById, PLAYER_SETTINGS } from "./recipes.js";
import { createLiveStage, detect, missingText, meterRows, soundRow, healthText, OverrunWindow, EVENTS,
  GAP, createPlanRunner, createStageEvents, wireTimed, stageFrame, stageShower, createScenePicker } from "./stage.js";
import { createWhenView } from "./when-page.js";
import { elementProblems } from "./rules.js";
import { isSound, isOgg, soundInfo, checkPackSounds, luaSoundCalls, toneSound, wavePlayer, TONES } from "./sounds.js";
import { createDetailsPanel, keepDesign } from "./details-panel.js";
import { createFilesView, openDesign, withScripts, brokenBytes, arenaUpdate, applyArenaUpdate } from "./files-page.js";
import { createLookView } from "./look-page.js";
import { createSkinsView, sheetsToWrite, isSkinFile, rollPath, skinList } from "./skins-page.js";
import { createNameEffectsView, nfxSave } from "./name-effects-page.js";
import { assetVariantWords } from "./variants-page.js";
import { BIND, isBinding, plainValue, settingsFor, bindTo, bindShown, shownValues, variantFiles, bindVariant,
  bindingProblem, bindingProblems, withLookDefaults, freshBinding, anchorName, unbound } from "./bind.js";

const enc = new TextEncoder();

let runtimeData = null;

export async function editorFiles(files, design) {
  const out = [...files, { path: DESIGN_PATH, data: enc.encode(writeDesign(design)) }];
  const index = out.findIndex((f) => f.path === RUNTIME_PATH);
  if (design.runtime !== RUNTIME_VERSION || index < 0) return out;

  const header = new TextDecoder().decode(out[index].data.subarray(0, 100));
  const version = /^-- Foundation pack designer runtime (\d+\.\d+\.\d+)/.exec(header)?.[1];
  if (!version || version.localeCompare(RUNTIME_VERSION, "en", { numeric: true }) >= 0) return out;

  if (!runtimeData) {
    const r = await fetch("/static/create/designer/runtime.lua");
    if (!r.ok) throw new Error("The designer's runtime didn't load (" + r.status + ")");
    runtimeData = enc.encode(await r.text());
  }
  out[index] = { path: RUNTIME_PATH, data: runtimeData };
  return out;
}

const playWave = wavePlayer();
const kib = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KiB` : `${(n / 1048576).toFixed(2)} MiB`);
// The pack format's advice since 0.5.0: a pack an arena requires, or that draws a game mode's HUD,
// SHOULD be at most 2.5 MiB, so it downloads in a few seconds. Under the 4 MiB limit, a pack past it
// still loads, so the page says so as a warning.
const PACK_AIM = 2621440;

/** A pack sound's length in seconds, from its header (an .ogg's from its last page); null when the
 * pack hasn't got it, it isn't a sound, or the file doesn't say. The When tab's meters use it. */
export function soundSeconds(files, path) {
  const f = files.find((x) => x.path === path);
  return f && (isSound(path) || isOgg(path)) ? soundInfo(path, f.data).seconds : null;
}

/** The manifest fields a save writes afresh: the Details' fields, and the Look tab's variants and
 *  settings once it changed them (null until then: the manifest's own are kept as written), and
 *  `skins`: what the Skins tab writes (skinsSet). */
export function savedSet(session, skins = {}) {
  return { ...session.set, ...(session.variant ? { variant: session.variant } : {}), ...(session.look ? { setting: session.look } : {}), ...skins };
}

/**
 * What a save writes for the skins: the pack's files with those the Skins tab wrote before replaced
 * by `skinFiles` (what it writes for `design` now), and the manifest's keys, whose rows name the
 * roll images among those files. A design without a skins list changes neither.
 */
export function skinsSave(design, packFiles, skinFiles, manifest) {
  const files = Array.isArray(design.skins) ? [...packFiles.filter((f) => !isSkinFile(f.path)), ...skinFiles] : packFiles;
  return { files, set: skinsSetFor(design, files, manifest) };
}

/** The manifest's keys for the skins of `design`, whose rows name the roll images among `files`. */
export const skinsSetFor = (design, files, manifest) => skinsSet(design, manifest, (id) => files.some((f) => f.path === rollPath(id)));

/**
 * What a design writes in the manifest for its skins: its [[ship_sheet]] tables (the manifest's
 * other sheets kept as written; none for a design without a skins list), and `cosmetic` when the
 * author has chosen (pack-format, "Cosmetic packs"). `rollOk(id)` says whether a skin's roll
 * image is written.
 */
export function skinsSet(design, manifest, rollOk) {
  const sheets = sheetsToWrite(design, manifest?.ship_sheet, rollOk);
  const cosmetic = typeof design.cosmetic === "boolean" ? { cosmetic: design.cosmetic } : {};
  return { ...(sheets ? { ship_sheet: sheets } : {}), ...cosmetic };
}

/**
 * The line offering a design made before runtime 1.11.1 the arena ends (files-page.js arenaUpdate):
 * what changes, an Update button and a Not now, or null for no update. `onUpdate` and `onDismiss`
 * run on the buttons.
 */
export function arenaNotice(el, update, { onUpdate, onDismiss }) {
  if (!update) return null;
  const parts = [];
  if (update.runtime) parts.push(`it runs on runtime ${update.from ?? "an older one"}, on which a kill count goes on across arenas`);
  if (update.turned) parts.push(`${update.turned === 1 ? "a layer" : `${update.turned} layers`} you turned into Lua ${update.turned === 1 ? "counts" : "count"} kills in a row the same way`);
  const what = [update.runtime ? "moves the design to this runtime" : null,
    update.turned ? `adds the arena's end to ${update.turned === 1 ? "that layer's" : "those layers'"} Lua in main.lua` : null].filter(Boolean).join(" and ");
  return el("div", { class: "c2-arena-update", role: "status" },
    el("p", { textContent: `Since runtime 1.11.1, entering another arena ends a kill count, as the help says. This design doesn't yet: ${parts.join(", and ")}. Update ${what}: one undo step, and Files & Lua shows the change.` }),
    el("p", { class: "c2-rinline" },
      el("button", { type: "button", class: "btn btn-primary btn-sm", textContent: "Update", onclick: () => onUpdate() }),
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Not now", onclick: () => onDismiss() })));
}

/** The browser's key for a dismissed arena update, one for each pack. */
export const arenaDismissKey = (packId) => `c2-arena-update-dismissed:${packId}`;

/**
 * The line under the assets about the pack's size: { text, warn, over }, `warn` past the 2.5 MiB
 * advice, `over` past the 4 MiB limit (a save is refused then: sizeRefusal).
 */
export function packSizeNote(bytes) {
  const over = bytes > PACK_LIMIT;
  return {
    text: `${over ? "Too big to save: " : ""}The pack is ${kib(bytes)} of 4 MiB. A pack an arena requires should be at most 2.5 MiB, so it downloads in a few seconds. Images are PNG or BMP; a grid font is an image of 16 × 6 cells. Sounds are WAV, WA2 or Ogg Vorbis.`,
    warn: bytes > PACK_AIM,
    over,
  };
}

/**
 * Why a pack of `bytes` isn't saved or downloaded, or null: past 4 MiB the client refuses it
 * (pack-format, too_large), so the page keeps the last save instead of one that can't be used.
 */
export function sizeRefusal(bytes) {
  if (bytes <= PACK_LIMIT) return null;
  return `the pack would be ${kib(bytes)}, past the 4 MiB (4194304 bytes) a pack may be, so the game would refuse it. Remove or shrink an image or a sound; the last save is kept.`;
}
/**
 * A pack's bytes on their way out (a save or a download): past the limit, `refuse(reason)` and
 * nothing else (sizeRefusal); else `use(bytes)`, awaited. Returns whether they went out.
 */
export async function ifItFits(bytes, use, refuse) {
  const refused = sizeRefusal(bytes.length);
  if (refused) { refuse(refused); return false; }
  await use(bytes);
  return true;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ANCHOR_NAMES = {
  "top-left": "top left", top: "top centre", "top-right": "top right", left: "middle left", center: "centre",
  right: "middle right", "bottom-left": "bottom left", bottom: "bottom centre", "bottom-right": "bottom right",
};
const TOOLS = ["text", "image", "rect", "line", "panel", "feed"];

/**
 * The toolbar for adding to Layers group `g` with element `sel` selected: { label, parent, add,
 * beside }. A selected one-at-a-time group is the parent new elements go in (`label`, else the
 * Layers group's). Panels and feeds are HUD only. A feed is never one of such a group's turns, as
 * add() puts it beside the group, so with one selected it is offered `beside` it, apart.
 */
export function toolbarFor(g, sel) {
  const parent = sel?.kind === "group" && sel.one_at_a_time ? sel.id : null;
  const tools = TOOLS.filter((k) => (k !== "panel" && k !== "feed") || g === "hud");
  const beside = parent ? tools.filter((k) => k === "feed") : [];
  return { label: parent || GROUPS.find((x) => x.id === g).label, parent, add: tools.filter((k) => !beside.includes(k)), beside };
}

/**
 * The Layers list's look badges from bindingProblems: element id -> { text, messages, title }.
 * `messages` are every problem of the element, each after where it is ("Colour: …", "State 2: …")
 * and saying what to fix (`title` is them one to a line, for a mouse's tooltip); `text` says what
 * they are: a field drawn from its default, a state's look test, or both.
 */
export function lookIssuesOf(problems) {
  const by = new Map();
  for (const p of problems) {
    if (!p.id) continue;
    const at = by.get(p.id) ?? { fields: false, states: false, messages: [] };
    at[p.key === "states" ? "states" : "fields"] = true;
    const where = p.key === "states" ? `State ${p.state + 1}` : fieldByKey(p.key)?.label;
    at.messages.push(where ? `${where}: ${p.message}` : p.message);
    by.set(p.id, at);
  }
  return new Map([...by].map(([id, at]) => [id, {
    text: at.fields && at.states ? "Its look values and a state's look test have problems"
      : at.states ? "A state's look test won't test what it says" : "Can't take its look value: draws the default",
    messages: at.messages,
    title: at.messages.join("\n"),
  }]));
}

/**
 * An element's look badge in its Layers row, for `issue` from lookIssuesOf: { badge, reasons, id }.
 * `badge` is the short text shown under the row's select button (and its tooltip); `reasons` is
 * every problem as text in the page, hidden, which describes the select button
 * (aria-describedby="`id`"): a screen reader reads them once, with the element, and they aren't part
 * of the button's name. (The inspector lists them, visible, once the element is selected.) `id` is
 * null for an element id the editor wouldn't take (editor.js ID; only a hand-edited design has one).
 */
export function lookBadge(el, elementId, issue) {
  const id = ID.test(elementId) ? `e-lreasons-${elementId}` : null;
  return {
    id,
    badge: el("span", { class: "c2-lwarn", textContent: issue.text, title: issue.title, "aria-hidden": "true" }),
    reasons: id ? el("span", { id, hidden: true, textContent: `${issue.text}. ${issue.messages.join(" ")}` }) : null,
  };
}

/** The selected element's look problems in the inspector, each with what to fix, or null. */
export function lookReasons(el, issue) {
  if (!issue) return null;
  return el("section", { class: "c2-isec", id: "e-look-reasons", role: "note", "aria-labelledby": "e-look-reasons-h" },
    el("h3", { class: "c2-sub", id: "e-look-reasons-h", textContent: issue.text }),
    el("ul", { class: "c2-lreasons" }, ...issue.messages.map((m) => el("li", { class: "c2-msg err", textContent: m }))));
}

/** Whether element `e` in group `parent` has a turn's own Life and Fade: a one-at-a-time group's
 *  child does, except a feed, whose lines have their own (feed.life and feed.fade). */
/**
 * The frame picker's choices for an image's frame (opts.src) among `frames` (each [x, y, w, h]):
 * the whole image, each frame, and the frame as it is as Custom when it's none of them, with the
 * one picked. A frame written by hand that isn't a list shows as written, as the pivot's custom does.
 */
export function frameChoices(frames, value) {
  const n = frames.findIndex((fr) => same(fr, value));
  const choices = [["", "The whole image"], ...frames.map((fr, i) => [String(i), `Frame ${i + 1}: ${fr.join(", ")}`])];
  if (value && n < 0) choices.push(["custom", `Custom: ${Array.isArray(value) ? value.join(", ") : JSON.stringify(value)}`, true]);
  return { choices, picked: value ? (n >= 0 ? String(n) : "custom") : "" };
}

export const hasTurnTiming = (e, parent) => !!parent?.one_at_a_time && e.kind !== "feed";
const FILTERS = [["all", "All"], ["hud", "HUD"], ["world", "World"], ["under", "Under"]];

/**
 * The editor page. `el` builds DOM (textContent only), `store` keeps packs, `onBack` returns to the
 * start, `onSaved` is told when the kept list changed.
 */
/**
 * The inspector's control for a text's outline, shadow or shake (`f.input`): a switch and its colour
 * on one line, its numbers on the next. Each change calls `commit` with the whole table, so the
 * runtime always gets all of it; switching it on or off also calls `redraw`, to show or hide the rest.
 */
export function effectControl(el, f, value, id, commit, redraw) {
  const on = !!value;
  const c = el("input", { id, type: "checkbox", class: "c2-check", checked: on, "aria-label": `${f.label} on` });
  c.addEventListener("change", () => { commit(c.checked ? { ...EFFECTS[f.input] } : undefined); redraw(); });
  if (!on) return el("span", { class: "c2-ictl" }, c, el("span", { class: "muted", textContent: "off" }));
  const cur = { ...value };
  const first = [c];
  if (f.input !== "shake") {
    const alpha = () => (/^#[0-9a-f]{8}$/i.test(cur.color ?? "") ? cur.color.slice(7) : "");
    const hex = el("input", { class: "c2-in c2-mono c2-hex", value: cur.color ?? "", spellcheck: false, autocomplete: "off",
      "aria-label": `${f.label}: colour, #rrggbb or #rrggbbaa` });
    const pick = el("input", { type: "color", class: "c2-pick", "aria-label": `${f.label}: pick a colour`,
      value: /^#[0-9a-f]{6}/i.test(cur.color ?? "") ? cur.color.slice(0, 7).toLowerCase() : "#000000" });
    hex.addEventListener("input", () => { cur.color = hex.value.trim(); commit({ ...cur }); });
    // The picker has no opacity, so a picked colour keeps the opacity the hex had.
    pick.addEventListener("input", () => { cur.color = pick.value + alpha(); hex.value = cur.color; commit({ ...cur }); });
    first.push(pick, hex);
  }
  // `label` names the box for a screen reader; `shown` is the word beside it, short to fit the column.
  const number = (key, label, min, max, step, { shown = label, unit } = {}) => {
    const inp = el("input", { type: "number", class: "c2-in c2-num", min: String(min), max: String(max), step: String(step),
      value: String(cur[key] ?? ""), "aria-label": `${f.label}: ${label}`, title: `${label[0].toUpperCase()}${label.slice(1)}, ${min} to ${max}` });
    inp.addEventListener("input", () => { cur[key] = inp.value.trim() === "" ? undefined : Number(inp.value); commit({ ...cur }); });
    return [el("span", { class: "muted", textContent: shown }), inp, ...(unit ? [el("span", { class: "muted", textContent: unit })] : [])];
  };
  const line = (...kids) => el("span", { class: "c2-effect-line" }, ...kids);
  const lines = {
    outline: () => [line(...first), line(...number("width", "width", 1, 3, 1, { unit: "units" }))],
    shadow: () => [line(...first), line(...number("dx", "across", -16, 16, 1, { shown: "x" }), ...number("dy", "down", -16, 16, 1, { shown: "y" }))],
    shake: () => [line(...first, ...number("amp", "by", 1, 20, 1, { unit: "units" })),
      line(...number("rate", "at", 0.5, 20, 0.5, { unit: "jolts a second" }))],
  }[f.input]();
  return el("span", { class: "c2-ictl c2-effect" }, ...lines);
}

/**
 * The inspector's "Player moves it" for a group: a switch, then its size and the client's box. Each
 * change commits the whole table, kept here as it's typed (the inspector isn't redrawn while you
 * type, so `value` would go stale); switching it on or off also calls `redraw`. `start()` is a new
 * panel's table, and `notes()` what to say about it now, read again after each change.
 */
export function panelControl(el, f, value, id, commit, redraw, { start, notes }) {
  const on = !!value && typeof value === "object";
  const c = el("input", { id, type: "checkbox", class: "c2-check", checked: on, "aria-label": "The player can move it" });
  c.addEventListener("change", () => { commit(c.checked ? start() : undefined); redraw(); });
  if (!on) return el("span", { class: "c2-ictl" }, c, el("span", { class: "muted", textContent: "no: drawn at its anchor" }));
  const cur = { ...value };
  const note = el("span", { class: "c2-small c2-msg err", role: "status" });
  const show = () => { const n = notes(); note.textContent = n.join(" "); note.hidden = !n.length; };
  const size = (key, label) => {
    const inp = el("input", { type: "number", class: "c2-in c2-num", min: "8", max: "1000", step: "1", value: String(cur[key] ?? ""),
      "aria-label": `Panel ${label}`, title: `Panel ${label}, 8 to 1000 units` });
    // A size the field refuses is committed (so its message shows) but not kept: the box, ticked
    // next, saves with the last size that was.
    inp.addEventListener("input", () => {
      const v = inp.value.trim() === "" ? undefined : Number(inp.value);
      if (Number.isInteger(v) && v >= 8 && v <= 1000) cur[key] = v;
      commit({ ...cur, [key]: v });
      show();
    });
    return inp;
  };
  const box = el("input", { type: "checkbox", class: "c2-check", checked: cur.frame === "box", "aria-label": "The client's box behind it" });
  box.addEventListener("change", () => {
    if (box.checked) cur.frame = "box"; else delete cur.frame;
    commit({ ...cur });
    show();
  });
  show();
  return el("span", { class: "c2-ictl c2-effect" },
    el("span", { class: "c2-effect-line" }, c, el("span", { class: "muted", textContent: "size" }), size("w", "width"),
      el("span", { class: "muted", textContent: "×" }), size("h", "height"), el("span", { class: "muted", textContent: "units" })),
    el("label", { class: "c2-effect-line" }, box, el("span", { class: "muted", textContent: "the client's box behind it" })),
    note);
}

export function createEditorPage({ $, el, store, onBack, onSaved }) {
  const code = (text) => el("code", { textContent: text });
  let ed = null;
  let session = null; // { report, files, packId, name, version, meta, set, look, keptAs }
  let options = [];
  let screen = SCREENS[0];
  let filter = "all";
  let openHelp = null;
  let lastProblem = null; // { key, message }
  let lookIssues = new Map(); // element id -> its look badge, { text, messages, title } (lookIssuesOf)
  let fromInspector = false;
  let saveTimer = null;
  let lastZip = 0;
  // The live stage: the client's browser build, loaded the first time the stage shows it.
  let mode = "live";
  let live = null;
  let livePack = null; // the pack id the client was started on
  let liveScene = null; // the scene it was started in
  let skinHook = null; // whether the loaded client has try_skin; null before it loads
  let liveProblem = null; // why the live stage can't run here, in words
  let overruns = new OverrunWindow();
  let lastStats = null; // when the last stats report came, in seconds (performance.now)
  let tab = "design"; // the Design, When, Look or Files & Lua tab
  let recipe = null; // the recipe panel (recipe-page.js) while a recipe's steps show, in the inspector's place
  const bitmaps = new Map(); // image path -> ImageBitmap, for the asset thumbnails
  const slicers = new Map(); // image path -> { cols, rows }, the sheet slicer's grid

  fetch("/create/api.json").then((r) => (r.ok ? r.json() : null)).then((a) => { options = a?.options ?? []; })
    .catch(() => { /* help shows no spec range */ });

  // ---- opening --------------------------------------------------------------------------------

  async function open({ report, files, packId, recipe: recipeId = null, tab: startTab = null }) {
    const design = files.find((f) => f.path === DESIGN_PATH);
    if (!design) throw new Error("This pack has no design to edit.");
    // The last pack's tried skins come off the client while it is still the open one.
    if (session) trySkin.closing();
    session = {
      report, packId, name: report.meta.name, version: report.meta.version,
      meta: { ...report.meta, pack_id: packId },
      files: files.filter((f) => f.path !== DESIGN_PATH),
      set: { pack_id: packId, ...(report.meta.api_version < 2 ? { api_version: 2 } : {}) },
      look: null, // the [[setting]] rows once the Look tab has changed them (look-page.js)
      variant: null, // the [[variant]] rows once the Look tab has changed them (variants-page.js)
      changed: files !== report.files || packId !== report.meta.pack_id,
      keptAs: packId, // the id this design is kept under here: a new pack id moves it
    };
    // A design.lua that no longer reads opens in Files & Lua, with the line named (openDesign).
    const opened = openDesign(files, report.kind === "design" && files === report.files ? report.design : null);
    session.broken = opened.broken;
    // The look first: the editor's first render checks values bound to it against this pack's look.
    lookView.open();
    openDesignIn(opened.design, opened.scripts);
    if (startTab && !session.broken) tab = startTab;
    bitmaps.clear();
    for (const img of imagesIn(session.files)) loadBitmap(img.path);
    showTitle();
    details.open(session);
    $("e-saved").textContent = session.changed ? "" : "Opened";
    lastZip = report.size;
    overruns = new OverrunWindow();
    lastStats = null;
    $("e-meters").replaceChildren();
    // What the last pack's stage had going is not this one's.
    stageEvents.opened();
    if (live?.started && livePack !== packId) {
      setHealth("warn", `The client is still running ${livePack}: it runs one pack a page. Reload the page to run ${packId} in it.`);
    }
    recipe = null;
    const steps = recipeId && !session.broken ? recipeById(recipeId) : null;
    if (steps) {
      recipe = startRecipe(steps);
      tab = "design";
    }
    setMode(liveProblem ? "sketch" : mode);
    setTab(session.broken ? "files" : tab === "files" ? "files" : tab);
    if (session.changed) scheduleSave(0);
  }

  // The editor for a design and the scripts, and the Skins tab reading that design's skins (their
  // sheets and roll images from the pack's files, where the design has no art), and the Name
  // effects tab its effects: on opening a pack, and when design.lua reads again after a fix.
  function openDesignIn(design, scripts) {
    makeEditor(design, scripts);
    skinsReady = skinsView.open();
    nfxView.open();
    arenaShown = null;
    showArenaUpdate();
  }

  // The editor for a design and the pack's own scripts, drawing the page on every change.
  function makeEditor(design, scripts) {
    ed = new Editor(design, { scripts });
    ed.onChange((kind) => {
      if (kind === "design") { scheduleSave(); renderAll(!fromInspector); }
      else renderAll(true);
      showArenaUpdate();
    });
  }

  // A design made before runtime 1.11.1 that still counts kills across arenas: a line under the
  // title offers to bring it up (arenaNotice), until the author updates it or says Not now, which
  // this browser keeps for that pack (and this page too, where storage is blocked).
  const arenaPutOff = new Set();
  function arenaDismissed() {
    if (arenaPutOff.has(session.packId)) return true;
    try { return storage?.getItem(arenaDismissKey(session.packId)) === "1"; } catch { return false; }
  }
  // What the arena line shows now: drawn again only when that changes, so a screen reader hears it once.
  let arenaShown = null;
  function showArenaUpdate() {
    const update = session && ed && !session.broken && !arenaDismissed() ? arenaUpdate(ed.design, ed.scripts) : null;
    const key = JSON.stringify([session?.packId ?? null, update]);
    if (key === arenaShown) return;
    arenaShown = key;
    const notice = arenaNotice(el, update, {
      onUpdate: () => applyArenaUpdate(ed),
      onDismiss: () => {
        arenaPutOff.add(session.packId);
        try { storage?.setItem(arenaDismissKey(session.packId), "1"); } catch { /* storage blocked: gone until the page closes */ }
        arenaShown = JSON.stringify([session.packId, null]);
        $("e-arena-update").replaceChildren();
      },
    });
    $("e-arena-update").replaceChildren(...(notice ? [notice] : []));
  }

  async function loadBitmap(path) {
    const f = session.files.find((x) => x.path === path);
    if (!f || typeof createImageBitmap !== "function") return;
    try {
      bitmaps.set(path, await createImageBitmap(new Blob([f.data])));
      renderAssets();
    } catch { /* the browser can't decode it: no thumbnail */ }
  }

  // ---- saving ---------------------------------------------------------------------------------

  function scheduleSave(delay = 500) {
    clearTimeout(saveTimer);
    $("e-saved").textContent = "Saving...";
    saveTimer = setTimeout(save, delay);
  }

  // The pack's files as a save writes them: its own scripts from the editor, the design, and the
  // runtime it needs. A design.lua that doesn't read is kept as it is, as the author left it.
  async function filesNow(design = ed.design) {
    const own = [...withScripts(await tabFilesWith(design), ed.scripts)];
    if (session.broken) return [...own, { path: DESIGN_PATH, data: brokenBytes(session.broken) }];
    // Each value from the look is written with its setting's default as it is now.
    return editorFiles(own, withPack(withLookDefaults(design, lookNow()), session.packId));
  }

  // The pack's files with the skins' sheets and roll images as the Skins tab makes them now, in place
  // of the ones it wrote before. A design without a skins list leaves the pack's files as they are.
  async function skinFilesWith(design) {
    if (!Array.isArray(design.skins)) return session.files;
    await skinsReady;
    return skinsSave(design, session.files, await skinsView.files(design), session.report.manifest).files;
  }
  // The pack's files with what the Skins and Name effects tabs write for `design` now. The Name
  // effects tab reads the scripts as they are in the editor (a script may use its images).
  const tabFilesWith = async (design) => nfxSave(design, [...withScripts(await skinFilesWith(design), ed.scripts)]);
  // The skins' manifest keys for `design`, naming the roll images in `files` (what the save writes).
  const skinsNow = (design, files) => skinsSetFor(design, files, session.report.manifest);

  // A save: the design taken once, so its files and its manifest agree.
  async function bytesNow() {
    filesView.flush();
    const design = ed.design;
    const files = await filesNow(design);
    return packBytes(session.report, { files, set: savedSet(session, skinsNow(design, files)) });
  }

  // The pack as a save writes it, with `design` in place of the editor's: for the stage only (a
  // recipe's "Jump to the last seconds"), never kept.
  async function bytesWith(design) {
    const own = withScripts(await tabFilesWith(design), ed.scripts);
    const files = await editorFiles(own, withPack(withLookDefaults(design, lookNow()), session.packId));
    return packBytes(session.report, { files, set: savedSet(session, skinsNow(design, files)) });
  }

  // ---- recipes ----------------------------------------------------------------------------------
  // A recipe's steps show in the inspector's place, beside the stage; each answer changes the design,
  // which is saved (and run on the live stage) like any other change.

  // The look's settings changed other than on the Look tab: everything that shows them, drawn again.
  function lookShown() {
    renderLayers();
    if (tab === "look") lookView.render();
    if (mode === "live" && session) tryLook.render();
  }

  // The look rows settings recipes took away, for Redo: one map for the pack, shared by its panels.
  const dropped = new WeakMap();
  const droppedFor = (s) => { if (!dropped.has(s)) dropped.set(s, new Map()); return dropped.get(s); };

  function startRecipe(r) {
    const putFiles = (list) => {
      const paths = new Set(list.map((f) => f.path));
      session.files = [...session.files.filter((f) => !paths.has(f.path)), ...list];
      for (const f of list) if (/\.(png|bmp)$/.test(f.path)) loadBitmap(f.path);
      scheduleSave();
      // A look binding may name one of the files, and the recipe puts and drops them after the page
      // has drawn the change (from its own listener): Layers is drawn again, so its badges follow.
      renderAssets();
      renderLayers();
    };
    const mine = session;
    const panel = createRecipePanel({
      el, host: $("e-recipe"), recipe: r, ed: () => ed, putFiles,
      alive: () => recipe === panel && session === mine,
      packOpen: () => session === mine,
      paths: () => session.files.map((f) => f.path),
      dropFiles: (paths) => {
        const gone = new Set(paths);
        session.files = session.files.filter((f) => !gone.has(f.path));
        for (const p of paths) bitmaps.delete(p);
        scheduleSave();
        renderAssets();
        renderLayers();
      },
      fonts: () => imagesIn(session.files).filter((i) => gridFont(i.width, i.height).ok),
      // A settings recipe's rows go in and out as the Look tab's own changes do (Undo may come from
      // the Look tab); Layers' badges and the stage's Try strip follow.
      lookRows: () => lookView.tables(),
      putSettings: (rows) => { lookView.changeSettings({ add: rows }); lookShown(); },
      dropSettings: (keys) => { lookView.changeSettings({ drop: keys }); lookShown(); },
      droppedRows: droppedFor(mine),
      fileBytes: (path) => session.files.find((f) => f.path === path)?.data,
      sounds: () => session.files.map((f) => f.path).filter((p) => isSound(p) || isOgg(p)),
      addSounds: (list) => addSounds(list),
      canFire: () => mode === "live" && !!live?.started && livePack === session?.packId,
      fire: (plan) => fire(plan),
      restart: () => { clearTimeout(saveTimer); return save(); },
      tryDesign: async (design) => {
        if (!live?.started || livePack !== session.packId) return;
        live.run(await bytesWith(design)).then((how) => stageEvents.reloaded(how),
          (e) => setHealth("over", `The client didn't take the new version: ${e.message}`));
      },
      onDone: (made, parts) => {
        recipe = null;
        const group = parts?.elements?.find((e) => e.kind === "group");
        setTab("design");
        if (group && ed.element(group.id)) ed.select(group.id);
      },
    });
    return panel;
  }

  async function save() {
    if (details.bad) { $("e-saved").textContent = details.FIX_FIRST; return; }
    try {
      const bytes = await bytesNow();
      lastZip = bytes.length;
      // Past the limit, nothing goes to the live client or the store: the last save is kept.
      await ifItFits(bytes, async () => {
        if (live?.started && livePack === session.packId) {
          live.run(bytes).then((how) => {
            stageEvents.reloaded(how);
            // The client keeps tried values over a reload; a changed look may change what is sent.
            tryLook.apply();
            // And the tried skins, drawn from the new sheets; a changed design may drop one.
            trySkin.again();
            skinsView.stageChanged();
          }, (e) => setHealth("over", `The client didn't take the new version: ${e.message}`));
        }
        if (!store.available) {
          $("e-saved").textContent = "This browser isn't keeping packs: download what you make.";
        } else {
          // A new pack id from the Details panel moves the kept design to it (keepDesign).
          await keepDesign(store, session, bytes);
          $("e-saved").textContent = "Saved in this browser";
          onSaved?.();
        }
      }, (why) => { $("e-saved").textContent = `Not saved: ${why}`; });
    } catch (e) {
      $("e-saved").textContent = `Not saved: ${e.message}`;
    }
    renderSize();
  }

  async function download() {
    if (details.bad) { details.show(true); throw new Error("fix the details first."); }
    clearTimeout(saveTimer);
    const bytes = await bytesNow();
    let refused = null;
    await ifItFits(bytes, () => {
      const name = `${session.packId}-${session.version}.zip`;
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const a = el("a", { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }, (why) => { refused = why; });
    if (refused) {
      // The Download button's handler says "Not downloaded: …" in the status, in place of the
      // "Saving..." of the save this cancelled.
      lastZip = bytes.length;
      renderSize();
      throw new Error(refused);
    }
    save();
  }

  // ---- details ----------------------------------------------------------------------------------
  // The manifest's name, id, version, description, authors, licence and homepage, checked as they
  // are typed with the spec's rules (manifest.js). Valid details are saved at once; a problem
  // holds saving and Download until it's fixed.

  function showTitle() {
    $("e-title").textContent = session.packId;
    $("e-meta").textContent = `${session.version} · API ${Math.max(2, session.report.meta.api_version)}`;
  }

  // The Details panel (details-panel.js) puts valid details into the session; the editor saves them.
  const details = createDetailsPanel({
    $, el, store,
    onInvalid: () => clearTimeout(saveTimer),
    onValid: (was) => {
      // The live client runs this design: it follows the new id when the next save reloads it.
      if (livePack === was) livePack = session.packId;
      // The values and skins tried on it move with it.
      tryLook.moved(was, session.packId);
      trySkin.moved(was, session.packId);
      showTitle();
      scheduleSave();
    },
  });

  // ---- drawing the page -------------------------------------------------------------------------

  function renderAll(inspector) {
    if (!ed) return;
    $("e-undo").disabled = !ed.canUndo;
    $("e-redo").disabled = !ed.canRedo;
    renderLayers();
    renderTools();
    renderStage();
    renderAssets();
    if (inspector) renderInspector();
    if (tab === "when") when.render();
    filesView.changed();
    if (tab === "files") filesView.render();
    if (tab === "look") lookView.render();
    if (tab === "skins") skinsView.render();
    if (tab === "nfx") nfxView.render();
  }

  // The Look tab's "Use the stage". The tab hides the stage, and a hidden canvas isn't drawn the
  // same in every browser, so the live client's stage is shown over the page while its frame is
  // taken: the canvas (and its WebGPU or WebGL context) moves into the overlay and back. The author sees
  // what is saved.
  const showStage = stageShower(() => el("div", { class: "c2-shot", role: "status", "aria-live": "polite" },
    el("p", { class: "c2-note", textContent: "Taking the stage's frame for the preview…" })));
  function captureLook() {
    const at = { mode, livePack, packId: session?.packId };
    const host = $("e-live");
    if (at.mode !== "live" || !live?.started || at.livePack !== at.packId || !host) return stageFrame(live, at);
    // At once: the frame the client last drew while hidden reads in the first animation frame
    // after the stage shows (stage.js frame()).
    return showStage(host, () => stageFrame(live, at));
  }

  // The Design and When tabs share the stage: When puts the selected rule over it, so a rule can
  // be tried on the live client, and swaps Layers and the inspector for the rules and catalogue.
  // Look and Files & Lua take the whole width. While design.lua doesn't read, only Files & Lua opens.
  function setTab(t) {
    if (session?.broken) t = "files";
    tab = t;
    for (const id of ["e-left", "e-toolbar"]) $(id).hidden = t !== "design";
    $("e-insp").hidden = t !== "design" || !!recipe;
    $("e-recipe").hidden = t !== "design" || !recipe;
    for (const id of ["w-list", "w-rule", "w-cat"]) $(id).hidden = t !== "when";
    document.querySelector(".c2-designer").hidden = t === "files" || t === "look" || t === "skins" || t === "nfx";
    $("f-view").hidden = t !== "files";
    $("l-view").hidden = t !== "look";
    $("s-view").hidden = t !== "skins";
    $("n-view").hidden = t !== "nfx";
    for (const b of document.querySelectorAll(".c2-tabs [role=tab]")) {
      b.setAttribute("aria-selected", String(b.dataset.tab === t));
      b.disabled = !!session?.broken && b.dataset.tab !== "files";
    }
    renderAll(true);
    // Back from the Look tab, the strip shows the look as it is now.
    if (mode === "live" && session) tryLook.render();
  }

  function appears(e) {
    if (e.kind === "feed") return `a line a rule shows, ${e.feed?.life ?? 4} s each`;
    if (e.visible === "shown" || ed.element(e.parent)?.one_at_a_time) return e.life ? `shown by a rule, ${e.life} s` : "shown by a rule";
    if (e.follow === "me") return "follows me";
    return "always";
  }

  // The look as the Look tab has it, and the pack's paths: what a value from the look is checked against.
  function lookNow() {
    return lookView.current();
  }
  const pathsNow = () => (session?.files ?? []).map((f) => f.path);

  function renderLayers() {
    const box = $("e-layers");
    lookIssues = lookIssuesOf(bindingProblems(ed.design, lookNow(), pathsNow()));
    box.replaceChildren(...GROUPS.map((g) => {
      const head = el("h3", { class: "c2-lgroup", textContent: g.label });
      if (g.later) return el("div", { class: "c2-lblock" }, head, el("p", { class: "c2-note", textContent: g.later }));
      const rows = ed.rows(g.id);
      return el("div", { class: "c2-lblock" }, head,
        rows.length ? el("ul", { class: "c2-lrows" }, ...rows.map((r) => layerRow(r)))
          : el("p", { class: "c2-note", textContent: g.note }));
    }));
    showLookReasons();
  }

  // The selected element's look problems in the inspector's slot for them (renderInspector), drawn
  // again on every change (renderLayers): an edit in the inspector doesn't redraw the inspector, so
  // it keeps the focus, but can make or mend a look problem.
  function showLookReasons() {
    const slot = $("e-look-slot");
    if (!slot) return;
    const box = lookReasons(el, ed?.selected ? lookIssues.get(ed.selected) : undefined);
    slot.replaceChildren(...(box ? [box] : []));
  }

  function layerRow({ element: e, depth, hidden }) {
    const sel = ed.selected === e.id;
    const act = (label, text, fn, opts = {}) => el("button", { type: "button", class: "c2-lact", textContent: text,
      "aria-label": `${label} ${e.id}`, title: label, onclick: fn, ...opts });
    const look = lookIssues.has(e.id) ? lookBadge(el, e.id, lookIssues.get(e.id)) : null;
    // The badge is out of the select button, but a click or tap on it still selects the element.
    look?.badge.addEventListener("click", () => ed.select(e.id));
    return el("li", { class: `c2-lrow${sel ? " sel" : ""}${depth ? " c2-child" : ""}${hidden ? " c2-off" : ""}` },
      el("button", { type: "button", class: "c2-lname", "aria-current": sel ? "true" : "false",
        ...(look?.id ? { "aria-describedby": look.id } : {}), onclick: () => ed.select(e.id) },
        el("span", { class: "c2-lid", textContent: e.id }),
        el("span", { class: "c2-lkind", textContent: `${KINDS[e.kind]?.label ?? e.kind} · ${appears(e)}` })),
      ...(look ? [look.badge, look.reasons].filter(Boolean) : []),
      el("span", { class: "c2-lacts" },
        act(hidden ? "Show on the stage" : "Hide on the stage", hidden ? "Show" : "Hide", () => ed.toggleHidden(e.id),
          { "aria-pressed": hidden ? "true" : "false" }),
        act("Duplicate", "⧉", () => ed.duplicate(e.id)),
        act("Draw later (on top)", "↑", () => ed.move(e.id, "up")),
        act("Draw earlier (beneath)", "↓", () => ed.move(e.id, "down"))));
  }

  function targetGroup() {
    const sel = ed.selected && ed.element(ed.selected);
    if (sel) {
      const g = groupOf(ed.design, sel);
      return g === "panels" ? "hud" : g;
    }
    return filter === "all" ? "hud" : filter;
  }

  function renderTools() {
    const g = targetGroup();
    const { label, parent, add, beside } = toolbarFor(g, ed.element(ed.selected));
    const tool = (k) => el("button", {
      type: "button", class: "btn btn-secondary btn-sm", textContent: KINDS[k].label,
      onclick: () => {
        const id = ed.add(k, k === "panel" ? "panels" : g, parent);
        const first = imagesIn(session.files)[0];
        if (k === "image" && first) ed.set(id, "asset", first.path);
      },
    });
    $("e-tools").replaceChildren(el("span", { class: "c2-toollabel", textContent: `Add to ${label}:` }),
      ...add.map(tool),
      ...(beside.length ? [el("span", { class: "c2-toollabel", textContent: `Beside ${parent}:` }), ...beside.map(tool)] : []));
    $("e-filter").replaceChildren(el("span", { class: "c2-toollabel", textContent: "Show:" }), ...FILTERS.map(([id, text]) => el("button", {
      type: "button", class: "btn btn-secondary btn-sm", textContent: text, "aria-pressed": filter === id ? "true" : "false",
      onclick: () => { filter = id; renderAll(false); },
    })));
  }

  // ---- the stage: a still sketch ------------------------------------------------------------------

  const hudSize = () => ({ width: screen.width / screen.scale, height: screen.height / screen.scale });
  const imageDims = () => Object.fromEntries(imagesIn(session.files).map((i) => [i.path, { width: i.width, height: i.height }]));

  // The design as the stage shows it: each value from the look at its setting's default now.
  const shownDesign = () => withLookDefaults(ed.design, lookNow());

  function visibleBoxes() {
    const { width, height } = hudSize();
    return layoutBoxes(shownDesign(), { width, height, images: imageDims() }).filter((b) =>
      !ed.hidden.has(b.id) && !hiddenByParent(b.id) && (filter === "all" || b.layer === filter));
  }

  function hiddenByParent(id) {
    let e = ed.element(id);
    for (let n = 0; e?.parent && n < 64; n++) {
      if (ed.hidden.has(e.parent)) return true;
      e = ed.element(e.parent);
    }
    return false;
  }

  function renderStage() {
    const cv = $("e-canvas");
    const { width, height } = hudSize();
    cv.width = width;
    cv.height = height;
    const g = cv.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(cv);
    const ink = css.getPropertyValue("--ink").trim() || "#eef1f6";
    const muted = css.getPropertyValue("--muted").trim() || "#9aa3b5";
    const line = css.getPropertyValue("--line-2").trim() || "#273049";
    const signal = css.getPropertyValue("--signal").trim() || "#46e0ee";
    g.fillStyle = css.getPropertyValue("--ground").trim() || "#06070b";
    g.fillRect(0, 0, width, height);
    g.strokeStyle = line;
    g.lineWidth = 1;
    for (let x = 0; x <= width; x += 64) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, height); g.stroke(); }
    for (let y = 0; y <= height; y += 64) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(width, y + 0.5); g.stroke(); }
    if (filter !== "hud") { // where your ship is, for the map layers
      g.strokeStyle = muted;
      g.beginPath(); g.arc(width / 2, height / 2, 7, 0, Math.PI * 2); g.stroke();
      g.fillStyle = muted;
      g.font = `${Math.round(11 * (cv.clientWidth ? cv.width / cv.clientWidth : 1))}px system-ui, sans-serif`;
      g.fillText("your ship", width / 2 + 10, height / 2 + 4);
    }
    // Labels and outlines stay the same size on the page whatever the screen's units.
    const px = cv.clientWidth ? cv.width / cv.clientWidth : 1;
    g.font = `${Math.round(12 * px)}px system-ui, sans-serif`;
    const texts = new Map(shownDesign().elements.map((x) => [x.id, x.text]));
    for (const b of visibleBoxes()) {
      const sel = b.id === ed.selected;
      const e = ed.element(b.id);
      g.strokeStyle = sel ? signal : b.layer === "hud" ? ink : muted;
      g.lineWidth = (sel ? 2 : 1) * px;
      g.setLineDash(e?.visible === "shown" || b.rough ? [4, 3] : []);
      if (b.line) {
        g.beginPath(); g.moveTo(b.line[0], b.line[1]); g.lineTo(b.line[2], b.line[3]); g.stroke();
      } else {
        g.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.max(1, Math.round(b.w)), Math.max(1, Math.round(b.h)));
      }
      g.setLineDash([]);
      g.fillStyle = sel ? signal : muted;
      const label = e?.kind === "text" ? `${b.id}: ${String(plainValue(texts.get(b.id)) ?? "").slice(0, 40)}` : b.id;
      g.fillText(label, b.x + 3 * px, b.y > 16 * px ? b.y - 4 * px : b.y + b.h + 14 * px);
    }
    if (filter === "all" || filter === "hud") { // panels the player moves, where they ask to start
      g.setLineDash([2, 3]);
      for (const p of panelBoxes(shownDesign(), { width, height, images: imageDims() })) {
        if (ed.hidden.has(p.id)) continue;
        g.strokeStyle = p.id === ed.selected ? signal : muted;
        g.lineWidth = px;
        g.strokeRect(p.x + 0.5, p.y + 0.5, p.w, p.h);
        g.fillStyle = muted;
        const label = `${p.id}: the player moves it`;
        const lw = g.measureText(label).width;
        g.fillText(label, Math.max(3 * px, Math.min(p.x + 3 * px, width - lw - 3 * px)),
          p.y + p.h + 14 * px <= height ? p.y + p.h + 14 * px : p.y - 4 * px);
      }
      g.setLineDash([]);
    }
    const selected = ed.selected && ed.element(ed.selected);
    if (selected?.kind === "group") { // a group has no box of its own: outline what's in it
      const inside = new Set();
      for (let grew = true; grew;) {
        grew = false;
        for (const e of ed.design.elements) if ((e.parent === selected.id || inside.has(e.parent)) && !inside.has(e.id)) { inside.add(e.id); grew = true; }
      }
      const bs = visibleBoxes().filter((b) => inside.has(b.id));
      if (bs.length) {
        const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
        const x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h));
        g.strokeStyle = signal;
        g.lineWidth = 2 * px;
        g.setLineDash([6 * px, 4 * px]);
        g.strokeRect(x0 - 4 * px, y0 - 4 * px, x1 - x0 + 8 * px, y1 - y0 + 8 * px);
        g.setLineDash([]);
        g.fillStyle = signal;
        g.fillText(selected.id, x0 - 4 * px, y0 - 8 * px);
      }
    }
    $("e-stagenote").textContent = mode === "live"
      ? "The SubSpace Foundation Client, running your pack offline: each edit reloads it. Select and move elements in Sketch."
      : `A sketch of where each element sits at ${screen.label} (${width} × ${height} HUD units). ` +
        "Dashed outlines are shown only by a rule, or text measured roughly. Click to select, drag to move. Live client shows the real thing.";
    const off = offScreenAnywhere(shownDesign(), imageDims());
    const ids = Object.keys(off);
    $("e-offscreen").textContent = ids.length
      ? `Past the screen's edge: ${ids.map((id) => `${id} (${off[id].join(", ")})`).join("; ")}.` : "";
  }

  function stagePoint(ev) {
    const cv = $("e-canvas");
    const r = cv.getBoundingClientRect();
    return [(ev.clientX - r.left) * (cv.width / r.width), (ev.clientY - r.top) * (cv.height / r.height)];
  }

  function hit(x, y) {
    const boxes = visibleBoxes();
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      const pad = b.line ? 4 : 0;
      if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return b.id;
    }
    return null;
  }

  function nudge(id, dx, dy, merge) {
    const e = ed.element(id);
    if (!e) return;
    ed.change((d) => {
      const x = d.elements.find((q) => q.id === id);
      x.x = Math.round((x.x || 0) + dx);
      x.y = Math.round((x.y || 0) + dy);
      if (x.kind === "line") { x.x2 = Math.round((x.x2 || 0) + dx); x.y2 = Math.round((x.y2 || 0) + dy); }
    }, { merge });
  }

  let drag = null;
  function wireStage() {
    const cv = $("e-canvas");
    cv.addEventListener("pointerdown", (ev) => {
      if (!ed) return;
      const [x, y] = stagePoint(ev);
      const id = hit(x, y);
      ed.select(id);
      if (id) {
        drag = { id, x, y, moved: 0, merge: `${id}:drag:${Date.now()}` };
        cv.setPointerCapture(ev.pointerId);
      }
    });
    cv.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      const [x, y] = stagePoint(ev);
      const dx = Math.round(x - drag.x), dy = Math.round(y - drag.y);
      if (!dx && !dy) return;
      nudge(drag.id, dx, dy, drag.merge);
      drag.x += dx;
      drag.y += dy;
    });
    const end = () => { if (drag) { drag = null; renderInspector(); } };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("keydown", (ev) => {
      if (!ed?.selected) return;
      const step = ev.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      if (d) { ev.preventDefault(); nudge(ed.selected, d[0], d[1], `${ed.selected}:nudge`); renderInspector(); }
    });
  }

  // ---- the live stage ------------------------------------------------------------------------------

  function setHealth(level, text) {
    $("e-health").textContent = text;
    $("e-health").classList.toggle("err", level === "over");
    $("e-health").classList.toggle("c2-warn", level === "warn");
  }

  function setMode(m) {
    mode = m;
    for (const b of document.querySelectorAll("#e-mode button")) {
      b.setAttribute("aria-pressed", b.dataset.mode === m ? "true" : "false");
      if (b.dataset.mode === "live") b.disabled = !!liveProblem;
    }
    $("e-live").hidden = m !== "live";
    stageEvents.mode(m);
    $("e-stage").hidden = m !== "sketch";
    $("e-scene").hidden = m !== "live";
    $("e-try").hidden = m !== "live";
    if (m === "live" && session) tryLook.render();
    $("e-meters").hidden = m !== "live";
    if (m === "live") startLive();
    if (ed) renderStage();
  }

  async function startLive() {
    const miss = missingText(detect());
    if (miss) return unavailable(miss);
    live ??= createLiveStage({ host: $("e-live"), onStats, onLook: (list) => tryLook.report(list) });
    try {
      if (live.started) return;
      setHealth("ok", "Loading the client...");
      const info = await live.load();
      clientNote(info);
      // Whether skins can be tried is known now: the Skins tab's controls follow at once.
      skinHook = live.has("try_skin");
      skinsView.stageChanged();
      if (!session || mode !== "live") return;
      livePack = session.packId;
      // A client without try_skin refuses the "pair" scene, so it starts in "solo".
      liveScene = sceneFor(scenes.chosen(), skinHook);
      scenes.started(liveScene, skinHook);
      await live.run(await bytesNow(), liveScene);
      // Values tried before (kept in this browser) go to the new client at once.
      tryLook.restarted();
      // So do skins tried before it started.
      trySkin.again();
      skinsView.stageChanged();
      setHealth("ok", "Running your pack. The meters come once a second.");
    } catch (e) {
      unavailable(e.message);
    }
  }

  function unavailable(text) {
    liveProblem = text;
    setMode("sketch");
    setHealth("warn", text);
    skinsView.stageChanged();
  }

  function clientNote(info) {
    const short = String(info.commit || "").slice(0, 7);
    $("e-clientnote").replaceChildren("The stage runs the SubSpace Foundation Client's browser build",
      short ? ` (${short})` : "", ", licensed GPL-2.0: ",
      el("a", { class: "link", href: info.source || "https://github.com/subspace-foundation/oss-client", rel: "noopener", textContent: "source" }), " · ",
      el("a", { class: "link", href: "/create/client/LICENSE.txt", textContent: "licence" }), " · ",
      el("a", { class: "link", href: "/create/client/ASSETS.md", textContent: "the classic graphics it draws with" }),
      ", which are not this project's work.");
  }

  function onStats(list) {
    if (!session || !Array.isArray(list)) return;
    const stat = list.find((x) => x.pack_id === session.packId);
    if (!stat) return;
    // How long this report covers: the time since the last one (a second for the first).
    const now = performance.now() / 1000;
    const seconds = lastStats === null ? 1 : now - lastStats;
    lastStats = now;
    const sound = soundRow(stat, seconds);
    const rows = [...meterRows(stat), ...(sound ? [sound] : [])];
    $("e-meters").replaceChildren(...rows.flatMap((r, i) => [i ? " · " : "",
      el("span", { class: r.level === "ok" ? "" : r.level === "warn" ? "c2-warn" : "c2-over", textContent: r.text })]));
    const h = healthText(stat, overruns.add(stat.overruns, performance.now() / 1000));
    setHealth(h.level, h.text);
  }

  // A plan's steps, each at its time; a new plan, opening a pack or going back stops the rest.
  const plans = createPlanRunner((kind, arg) => {
    try { live?.fire(kind, arg); } catch (e) { setHealth("warn", e.message); }
  });
  const fire = (plan) => plans.run(plan);
  const stageEvents = createStageEvents({ runner: plans, reloadLine: $("e-reload") });

  // ---- assets -----------------------------------------------------------------------------------

  function renderAssets() {
    if (!session) return;
    const imgs = imagesIn(session.files);
    $("e-assets").replaceChildren(...imgs.map((i) => {
      const thumb = el("canvas", { class: "c2-thumb", width: 40, height: 40, "aria-hidden": "true" });
      const bm = bitmaps.get(i.path);
      const g = thumb.getContext?.("2d");
      if (bm && g) {
        const s = Math.min(40 / bm.width, 40 / bm.height, 4);
        g.imageSmoothingEnabled = false;
        g.drawImage(bm, (40 - bm.width * s) / 2, (40 - bm.height * s) / 2, bm.width * s, bm.height * s);
      }
      const used = usesOf(ed.design, i.path);
      return el("li", {}, thumb,
        el("span", { class: "c2-row-main" }, code(i.path.slice(7)), el("br"),
          el("span", { class: "muted", textContent: `${i.width} × ${i.height} · ${kib(i.bytes)}${variantWords(i.path)}${used.length ? ` · used by ${used.join(", ")}` : ""}` })),
        el("button", { type: "button", class: "c2-lact", textContent: "Remove", "aria-label": `Remove ${i.path}`,
          disabled: used.length > 0, title: used.length ? "In use: change the elements or name effects that use it first" : "Remove from the pack",
          onclick: () => {
            session.files = session.files.filter((f) => f.path !== i.path);
            bitmaps.delete(i.path);
            scheduleSave();
            renderAll(true);
          } }));
    }));
    renderSounds();
    renderSize();
  }

  // Sounds: WAV, WA2 and Ogg Vorbis checked as a pack's sounds are (the page plays back only a WAV).
  // What the client refuses is said as an error; what plays but is outside the pack format is a
  // note, since the author may well mean a long one as music. One a rule plays can't be removed.
  function renderSounds() {
    const list = session.files.filter((f) => isSound(f.path) || isOgg(f.path));
    $("e-sounds").replaceChildren(...list.map((f) => {
      const info = soundInfo(f.path, f.data);
      const used = ed.soundUses(f.path);
      return el("li", {},
        el("span", { class: "c2-row-main" }, code(f.path.slice(7)), el("br"),
          el("span", { class: info.refused ? "c2-msg err" : "muted", textContent: `${info.text} · ${kib(f.data.length)}${variantWords(f.path)}${used.length ? ` · rule${used.length > 1 ? "s" : ""} ${used.join(", ")}` : ""}` })),
        ...(info.playable ? [el("button", { type: "button", class: "c2-lact", textContent: "Play", "aria-label": `Play ${f.path}`, onclick: () => playWave(f.data) })] : []),
        el("button", { type: "button", class: "c2-lact", textContent: "Remove", "aria-label": `Remove ${f.path}`, onclick: () => {
          const problem = ed.soundRemoveProblem(f.path);
          if (problem) { assetMsg(problem, false); return; }
          session.files = session.files.filter((x) => x.path !== f.path);
          assetMsg(`Removed ${f.path.slice(7)}.`, true);
          scheduleSave();
          renderAll(true);
        } }));
    }));
  }

  // Which variant an asset belongs to, for its line: " · variant red of set sky", " · the default of set sky".
  const variantWords = (path) => assetVariantWords(path, session.variant ?? session.report.look?.variant);

  function assetMsg(text, ok) {
    $("e-assetmsg").textContent = text;
    $("e-assetmsg").classList.toggle("err", !ok);
  }

  /** Puts sounds in the pack (a same-named one is replaced) and returns the paths added. */
  function putSounds(sounds) {
    for (const snd of sounds) {
      session.files = session.files.filter((f) => f.path !== snd.path);
      session.files.push(snd);
    }
    if (sounds.length) { scheduleSave(); renderAll(true); }
    return sounds.map((snd) => snd.path);
  }

  async function addSounds(fileList) {
    const r = checkPackSounds(await Promise.all(fileList.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
    const paths = putSounds(r.added);
    assetMsg(r.message, r.ok);
    return paths;
  }

  function renderSize() {
    const note = packSizeNote(lastZip);
    $("e-size").textContent = note.text;
    $("e-size").classList.toggle("c2-warn", note.warn && !note.over);
    $("e-size").classList.toggle("c2-over", note.over);
  }

  async function addImages(fileList) {
    const msgs = [];
    for (const file of fileList) {
      const data = new Uint8Array(await file.arrayBuffer());
      const path = assetPath(file.name, session.files.map((f) => f.path));
      const problem = imageProblem(path, data);
      if (problem) { msgs.push(problem); continue; }
      session.files.push({ path, data });
      loadBitmap(path);
      msgs.push(`Added ${path.slice(7)}.`);
    }
    $("e-assetmsg").textContent = msgs.join(" ");
    $("e-assetmsg").classList.toggle("err", msgs.some((m) => !m.startsWith("Added")));
    scheduleSave();
    renderAll(true);
  }

  // ---- the inspector ------------------------------------------------------------------------------

  function renderInspector() {
    const box = $("e-insp");
    const e = ed?.selected && ed.element(ed.selected);
    if (!e) {
      box.replaceChildren(el("h2", { class: "c2-sub c2-first", textContent: "Inspector" }),
        el("p", { class: "c2-note", textContent: "Select an element on the stage or in Layers, or add one with the buttons above the stage." }));
      return;
    }
    const layer = groupOf(ed.design, e) === "panels" ? "hud" : groupOf(ed.design, e);
    const idInput = el("input", { id: "e-id", class: "c2-in c2-mono", value: e.id, maxLength: 32, spellcheck: false, autocomplete: "off" });
    const idMsg = el("p", { class: "c2-msg", role: "status" });
    idInput.addEventListener("change", () => {
      const problem = ed.rename(e.id, idInput.value.trim());
      if (problem) { idMsg.textContent = problem; idMsg.classList.add("err"); }
    });
    const head = el("section", { class: "c2-isec" },
      el("h2", { class: "c2-sub c2-first", textContent: "Selected" }),
      el("div", { class: "c2-irow" }, el("label", { htmlFor: "e-id", class: "c2-ik", textContent: "Id" }), idInput), idMsg,
      el("p", { class: "c2-note", textContent: `${KINDS[e.kind]?.label ?? e.kind} · ${GROUPS.find((g) => g.id === groupOf(ed.design, e)).label} · ${appears(e)}` }),
      el("p", { class: "c2-iacts" },
        e.kind === "group"
          ? el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Ungroup", onclick: () => {
            const problem = ed.ungroup(e.id);
            if (problem) { idMsg.textContent = problem; idMsg.classList.add("err"); }
          } })
          : el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Put in a group", onclick: () => ed.group(e.id) }),
        el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Duplicate", onclick: () => ed.duplicate(e.id) }),
        el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Remove", onclick: () => {
          const n = ed.remove(e.id);
          if (n) $("e-saved").textContent = `Removed ${e.id} and ${n} rule action${n > 1 ? "s" : ""} that pointed at it. Undo brings them back.`;
        } })));
    const off = offScreenAnywhere(shownDesign(), imageDims())[e.id];
    const warn = off ? el("p", { class: "c2-msg err", textContent: `Past the screen's edge at ${off.join(", ")}.` }) : null;
    const notes = (elementProblems(ed.design)[e.id] || []).map((m) => el("p", { class: "c2-msg err", textContent: m }));
    const lookSlot = el("div", { id: "e-look-slot" });

    const sections = [];
    let current = null;
    const fields = fieldsFor(e, layer);
    // Under Place, after the anchor and offset it starts from.
    if (e.kind === "group" && !e.parent && (e.layer || "hud") === "hud") fields.splice(fields.findLastIndex((x) => x.section === "Place") + 1, 0, PANEL_FIELD);
    if (e.kind === "group") fields.push({
      key: "one_at_a_time", section: "Motion", label: "Shows one at a time", input: "switch",
      does: "Select this group to add children. They start hidden. Showing one fades out the others.",
    });
    if (hasTurnTiming(e, ed.element(e.parent))) {
      for (const key of ["life", "fade"]) fields.push({ ...fieldByKey(key), needs: null });
    }
    const look = lookNow();
    for (const f of fields) {
      if (f.needs && ed.get(e.id, f.needs) === undefined) continue;
      if (f.key === "shown_if" && !e.shown_if && !settingsFor("shown_if", look).length) continue;
      if (!current || current.title !== f.section) {
        current = { title: f.section, rows: [] };
        sections.push(current);
      }
      current.rows.push(fieldRow(e, f, layer, look));
    }
    box.replaceChildren(head, ...(warn ? [warn] : []), ...notes, lookSlot, ...sections.map((s) => el("section", { class: "c2-isec" },
      el("h2", { class: "c2-sub", textContent: s.title }), ...s.rows)));
    showLookReasons();
  }

  function commit(e, f, value) {
    const v = value === "" || value === undefined || value === null ? undefined : value;
    const problem = fieldProblem(f, v);
    lastProblem = problem ? { key: f.key, message: problem } : null;
    const msg = document.getElementById(`e-msg-${f.key}`);
    if (msg) { msg.textContent = problem || ""; msg.classList.toggle("err", !!problem); }
    if (problem) return;
    fromInspector = true;
    try { ed.set(e.id, f.key, v); } finally { fromInspector = false; }
  }

  function fieldRow(e, f, layer, look = lookNow()) {
    const id = `e-f-${f.key.replace(/\./g, "-")}`;
    const value = ed.get(e.id, f.key);
    const bindable = !!BIND[f.key]?.types && f.input !== "shown-if";
    const bound = bindable && isBinding(value) && value.look !== undefined;
    const control = bound ? boundSummary(value, look, f.key) : controlFor(e, f, value, id, look);
    const lookProblem = isBinding(value) ? bindingProblem(f.key, value, look, pathsNow()) : null;
    const helpOpen = openHelp === f.key;
    const info = el("button", { type: "button", class: "c2-info", textContent: "i", "aria-expanded": helpOpen ? "true" : "false",
      "aria-label": `About ${f.label}`, onclick: () => { openHelp = helpOpen ? null : f.key; renderInspector(); } });
    const row = el("div", { class: "c2-irow" },
      el("label", { class: "c2-ik", htmlFor: bound ? `${id}-look` : id, textContent: f.label }), info, control);
    const msg = el("p", { class: "c2-msg", id: `e-msg-${f.key}`, role: "status",
      textContent: lastProblem?.key === f.key ? lastProblem.message : lookProblem ?? "" });
    if (lastProblem?.key === f.key || lookProblem) msg.classList.add("err");
    const out = [row];
    if (bindable && (bound || settingsFor(f.key, look).length)) out.push(lookRow(e, f, value, id, look));
    out.push(msg);
    if (helpOpen) out.push(helpBox(f, layer, value));
    return el("div", { class: "c2-field" }, ...out);
  }

  // A value from the look, in words: the setting's name and the default it draws without one.
  function boundSummary(b, look, key) {
    const s = look.settings.find((x) => x.key === b.look);
    const d = plainValue(freshBinding(key, b, look));
    const shown = d && typeof d === "object" ? `${anchorName(d)}${d.dx || d.dy ? ` ${d.dx ?? 0}, ${d.dy ?? 0}` : ""}` : String(d);
    const team = Array.isArray(b.default) ? (b.team !== undefined ? `team ${b.team}'s` : "my team's") : null;
    // The swatch is coloured through the CSSOM: the page's CSP refuses style attributes.
    let swatch = null;
    if (/^#[0-9a-f]{6}/i.test(shown)) {
      swatch = el("span", { class: "c2-bswatch", "aria-hidden": "true" });
      swatch.style.backgroundColor = shown.slice(0, 7);
    }
    return el("span", { class: "c2-ictl c2-bound" }, swatch,
      el("span", { class: "c2-btext" }, el("b", { textContent: s?.name ?? b.look }),
        `${team ? ` (${team})` : ""}: ${shown}`, el("span", { class: "muted", textContent: " until the look says otherwise" })));
  }

  // "From the look": set the field here, or take it from one of the look's settings of its type
  // (a per_team one for my team or a given team). Unbinding keeps the default it drew.
  function lookRow(e, f, value, id, look) {
    const choices = [["", "Set here"]];
    for (const s of settingsFor(f.key, look)) {
      if (s.per_team) {
        choices.push([`${s.key}@`, `${s.name}: my team's`]);
        for (let t = 0; t < s.per_team; t++) choices.push([`${s.key}@${t}`, `${s.name}: team ${t}'s`]);
      } else choices.push([`${s.key}@`, s.name]);
    }
    const cur = isBinding(value) && value.look !== undefined ? `${value.look}@${value.team ?? ""}` : "";
    if (cur && !choices.some(([v]) => v === cur)) choices.push([cur, `${value.look} (not in the look now)`, true]);
    const s = select(`${id}-look`, choices, cur, (v) => {
      if (!v) { ed.setFields(e.id, unbound(f.key, freshBinding(f.key, value, look), e)); renderInspector(); return; }
      const [key, team] = v.split("@");
      commit(e, f, bindTo(look.settings.find((x) => x.key === key), team === "" ? null : Number(team)));
      renderInspector();
    });
    s.setAttribute("aria-label", `${f.label}: from the look`);
    return el("div", { class: "c2-irow c2-ilook" }, el("span", { class: "c2-ik", textContent: "From the look" }), s);
  }

  // "Shown while": a setting of the look (on/off, choice or variant) and the value it draws at.
  function shownIfControl(e, f, value, id, look) {
    const settings = settingsFor("shown_if", look);
    const cur = value?.look ?? "";
    const choices = [["", "whatever the look"], ...settings.map((s) => [s.key, s.name])];
    if (cur && !settings.some((s) => s.key === cur)) choices.push([cur, `${cur} (not in the look now)`, true]);
    const pick = select(id, choices, cur, (k) => {
      const s = settings.find((x) => x.key === k);
      commit(e, f, s ? bindShown(s, shownValues(s, look)[0]?.value) : undefined);
      renderInspector();
    });
    const s = settings.find((x) => x.key === cur);
    if (!s) return el("span", { class: "c2-ictl" }, pick);
    const values = shownValues(s, look);
    const key = (v) => JSON.stringify(v);
    const equals = select(`${id}-equals`, values.map((v) => [key(v.value), v.name]), key(value.equals), (v) => {
      commit(e, f, bindShown(s, JSON.parse(v)));
      renderInspector();
    });
    equals.setAttribute("aria-label", `${f.label}: the value it shows at`);
    return el("span", { class: "c2-ictl c2-wrap" }, pick, el("span", { class: "muted", textContent: "is" }), equals);
  }

  function helpBox(f, layer, value) {
    const h = helpFor(f, { options, layer, value });
    const dl = el("dl", {},
      ...(h.range ? [el("dt", { textContent: "Range" }), el("dd", { textContent: h.range })] : []),
      el("dt", { textContent: "Others see" }), el("dd", { textContent: h.others }),
      el("dt", { textContent: "In design.lua" }), el("dd", {}, code(h.lua)));
    return el("div", { class: "c2-help", role: "note" },
      el("p", { textContent: h.does }), dl,
      ...(h.links.length ? [el("p", { class: "c2-hlinks" }, ...h.links.flatMap((l, i) => [
        i ? " · " : "", el("a", { class: "link", href: l.href, rel: "noopener", target: "_blank", textContent: `${l.text} ↗` })]))] : []));
  }

  function numberInput(e, f, value, id) {
    const shown = value === undefined ? "" : f.toUi ? f.toUi(value) : value;
    const inp = el("input", { id, type: "number", class: "c2-in c2-num", value: String(shown), step: String(f.step ?? "any"),
      placeholder: f.dflt ?? "",
      ...(f.min !== undefined ? { min: String(f.min) } : {}), ...(f.max !== undefined ? { max: String(f.max) } : {}) });
    inp.addEventListener("input", () => {
      if (inp.value.trim() === "") return commit(e, f, undefined);
      const n = Number(inp.value);
      commit(e, f, Number.isFinite(n) && f.fromUi ? f.fromUi(n) : n);
    });
    return el("span", { class: "c2-ictl" }, inp, f.unit ? el("span", { class: "muted", textContent: f.unit }) : null);
  }

  function select(id, choices, value, onChange) {
    const s = el("select", { id, class: "c2-in" }, ...choices.map(([v, text, disabled]) =>
      el("option", { value: v, textContent: text, ...(disabled ? { disabled: true } : {}) })));
    s.value = value;
    s.addEventListener("change", () => onChange(s.value));
    return s;
  }

  function controlFor(e, f, value, id, look = lookNow()) {
    switch (f.input) {
      case "shown-if": return shownIfControl(e, f, value, id, look);
      case "number": return numberInput(e, f, value, id);
      case "range": {
        const v = value ?? 1;
        const out = el("output", { class: "c2-mono", textContent: Number(v).toFixed(2) });
        const r = el("input", { id, type: "range", class: "c2-range", min: String(f.min), max: String(f.max), step: String(f.step), value: String(v) });
        r.addEventListener("input", () => { out.textContent = Number(r.value).toFixed(2); commit(e, f, Number(r.value) === 1 ? undefined : Number(r.value)); });
        return el("span", { class: "c2-ictl" }, r, out);
      }
      case "text": {
        const inp = el("input", { id, class: "c2-in", value: value ?? "", maxLength: f.max ?? 200 });
        inp.addEventListener("input", () => commit(e, f, inp.value));
        return inp;
      }
      case "colour": {
        const listId = `${id}-names`;
        const inp = el("input", { id, class: "c2-in c2-mono", value: value ?? "", placeholder: f.hexOnly ? "#ffffff" : "white",
          spellcheck: false, autocomplete: "off" });
        const pick = el("input", { type: "color", class: "c2-pick", "aria-label": `${f.label}: pick a colour`,
          value: /^#[0-9a-f]{6}/i.test(value ?? "") ? value.slice(0, 7).toLowerCase() : "#ffffff" });
        inp.addEventListener("input", () => commit(e, f, inp.value.trim()));
        pick.addEventListener("input", () => { inp.value = pick.value; commit(e, f, pick.value); });
        if (!f.hexOnly) inp.setAttribute("list", listId);
        return el("span", { class: "c2-ictl" }, pick, inp,
          f.hexOnly ? null : el("datalist", { id: listId }, ...COLOUR_NAMES.map((n) => el("option", { value: n }))));
      }
      case "switch": {
        const c = el("input", { id, type: "checkbox", class: "c2-check", checked: !!value });
        c.addEventListener("change", () => commit(e, f, c.checked ? true : undefined));
        return c;
      }
      case "choice": {
        const wrap = el("span", { class: "c2-seg", role: "group", id });
        for (const v of f.choices) {
          const on = (value ?? "") === v;
          wrap.append(el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: f.names[v],
            "aria-pressed": on ? "true" : "false", onclick: () => { commit(e, f, v); renderInspector(); } }));
        }
        return wrap;
      }
      case "anchor": {
        const cur = value || "top-left";
        const grid = el("span", { class: "c2-anchor", role: "group", id },
          ...ANCHORS.map((a) => el("button", { type: "button", "aria-label": ANCHOR_NAMES[a], title: ANCHOR_NAMES[a],
            "aria-pressed": a === cur ? "true" : "false", onclick: () => { commit(e, f, a); renderInspector(); } })));
        return el("span", { class: "c2-ictl" }, grid,
          el("span", { class: "muted c2-small", textContent: `${ANCHOR_NAMES[cur]}: holds there on any screen size` }));
      }
      case "pivot": {
        const name = Object.keys(PIVOTS).find((k) => same(PIVOTS[k], value ?? [0.5, 0.5]));
        const choices = Object.keys(PIVOTS).map((k) => [k, k.replace("-", " ")]);
        if (!name) choices.push(["custom", `custom: ${JSON.stringify(value)}`, true]);
        return select(id, choices, name || "custom", (v) => commit(e, f, v === "centre" ? undefined : PIVOTS[v]));
      }
      case "comes-in": {
        const name = Object.keys(COMES_IN).find((k) => same(COMES_IN[k], value ?? null));
        const choices = Object.keys(COMES_IN).map((k) => [k, k === "none" ? "Just appears" : k[0].toUpperCase() + k.slice(1)]);
        if (!name) choices.push(["custom", "Custom (set in Lua)", true]);
        return select(id, choices, name || "custom", (v) => commit(e, f, COMES_IN[v] ?? undefined));
      }
      case "pulse": return pulseControl(e, f, value, id);
      case "panel": return panelControl(el, f, value, id, (v) => commit(e, f, v), renderInspector,
        { start: () => panelStart(e), notes: () => panelNotes(e) });
      case "outline": case "shadow": case "shake":
        return effectControl(el, f, value, id, (v) => commit(e, f, v), renderInspector);
      case "asset": {
        const imgs = imagesIn(session.files);
        const choices = [["", imgs.length ? "Pick an image" : "Add an image first"], ...imgs.map((i) => [i.path, i.path.slice(7)])];
        // An image of a variant set: drawn from the variant the look picks.
        const LOOK = "\u0000look:";
        for (const v of variantFiles("image", look, pathsNow())) choices.push([`${LOOK}${v.set}/${v.file}`, `${v.file} from the ${v.set} variants (the look picks)`]);
        const cur = isBinding(value) ? `${LOOK}${value.set}/${value.file}` : value ?? "";
        if (isBinding(value) && !choices.some(([v]) => v === cur)) choices.push([cur, `${value.file} from the ${value.set} variants (not in the look now)`, true]);
        return select(id, choices, cur, (v) => {
          if (!v.startsWith(LOOK)) return commit(e, f, v);
          const [set, file] = v.slice(LOOK.length).split(/\/(.*)/);
          commit(e, f, bindVariant(set, file, look));
        });
      }
      case "font": {
        const imgs = imagesIn(session.files).filter((i) => gridFont(i.width, i.height).ok);
        const s = select(id, [["", "The game's own"], ...imgs.map((i) => [i.path, i.path.slice(7)])], value ?? "", (v) => commit(e, f, v));
        const img = value && imagesIn(session.files).find((i) => i.path === value);
        return el("span", { class: "c2-ictl c2-wrap" }, s,
          img ? el("span", { class: "muted c2-small", textContent: gridFont(img.width, img.height).note } ) : null);
      }
      case "frame": return frameControl(e, f, value, id);
      default: return el("span", { class: "muted", textContent: String(value ?? "") });
    }
  }

  // A group the player can move: on or off, its size, and the client's box behind it or none.
  // A group the player can move: its notes are read again after each change, since the
  // inspector isn't redrawn while you type.
  function panelNotes(e) {
    const g = ed.element(e.id);
    if (!g?.panel) return [];
    const { width, height } = hudSize();
    const out = panelBoxes(shownDesign(), { width, height, images: imageDims() }).find((p) => p.id === e.id)?.outside ?? [];
    const hidden = g.visible === "shown" || g.shown_if || g.one_at_a_time;
    return [
      panelProblems(ed.design)[e.id],
      out.length ? `Past the panel's edge: ${out.join(", ")}. Make the panel bigger or move them in.` : null,
      g.panel.frame === "box" && hidden
        ? "The client draws its box whenever the panel is shown, even while the group is hidden: turn the box off, or put a background of your own in the group." : null,
    ].filter(Boolean);
  }

  function panelStart(e) {
    const { width, height } = hudSize();
    return { ...panelSize(shownDesign(), e.id, { width, height, images: imageDims() }), name: panelName(e.id) };
  }

  function pulseControl(e, f, value, id) {
    const on = !!value;
    const what = value && value.alpha !== undefined && value.scale === undefined ? "alpha" : "scale";
    const c = el("input", { id, type: "checkbox", class: "c2-check", checked: on, "aria-label": "Pulse on" });
    c.addEventListener("change", () => { commit(e, f, c.checked ? { rate: 1.5, scale: 1.08 } : undefined); renderInspector(); });
    if (!on) return el("span", { class: "c2-ictl" }, c, el("span", { class: "muted", textContent: "off" }));
    const rate = el("input", { type: "number", class: "c2-in c2-num", min: "0.05", max: "20", step: "0.05", value: String(value.rate ?? 1),
      "aria-label": "Pulse: swings a second" });
    const which = select(`${id}-what`, [["scale", "size"], ["alpha", "opacity"]], what, (v) => {
      const amount = v === "scale" ? 1.08 : 0.4;
      commit(e, f, { rate: value.rate ?? 1, [v]: amount });
      renderInspector();
    });
    const amount = el("input", { type: "number", class: "c2-in c2-num", min: "0", max: what === "alpha" ? "1" : "16", step: "0.01",
      value: String(value[what] ?? ""), "aria-label": `Pulse: ${what === "alpha" ? "opacity" : "size"} it swings to` });
    const update = () => commit(e, f, { ...value, rate: Number(rate.value), [what]: Number(amount.value) });
    rate.addEventListener("input", update);
    amount.addEventListener("input", update);
    return el("span", { class: "c2-ictl c2-wrap" }, c, which, el("span", { class: "muted", textContent: "to" }), amount,
      el("span", { class: "muted", textContent: "at" }), rate, el("span", { class: "muted", textContent: "/s" }));
  }

  function frameControl(e, f, value, id) {
    const asset = e.asset && imagesIn(session.files).find((i) => i.path === plainValue(e.asset));
    if (!asset) return el("span", { class: "muted c2-small", textContent: "Pick the image first." });
    const grid = slicers.get(asset.path) ?? { cols: 1, rows: 1 };
    const frames = sliceGrid(asset.width, asset.height, grid.cols, grid.rows);
    const num = (label, key) => {
      const inp = el("input", { type: "number", class: "c2-in c2-num", min: "1", max: "64", step: "1", value: String(grid[key]),
        "aria-label": `Sheet: ${label}` });
      inp.addEventListener("change", () => {
        const v = Math.max(1, Math.min(64, Math.floor(Number(inp.value)) || 1));
        slicers.set(asset.path, { ...grid, [key]: v });
        renderInspector();
      });
      return inp;
    };
    const { choices, picked } = frameChoices(frames, value);
    const s = select(id, choices, picked, (v) => commit(e, f, v === "" ? undefined : frames[Number(v)]));
    return el("span", { class: "c2-ictl c2-wrap" }, el("span", { class: "muted", textContent: "Sheet" }), num("columns", "cols"),
      el("span", { class: "muted", textContent: "×" }), num("rows", "rows"), s);
  }

  // ---- wiring -------------------------------------------------------------------------------------

  $("e-screen").replaceChildren(...SCREENS.map((s) => el("option", { value: s.id, textContent: s.label })));
  $("e-screen").addEventListener("change", () => { screen = SCREENS.find((s) => s.id === $("e-screen").value); renderAll(false); });
  $("e-undo").addEventListener("click", () => ed?.undo());
  $("e-redo").addEventListener("click", () => ed?.redo());
  $("e-back").addEventListener("click", () => { clearTimeout(saveTimer); stageEvents.back(); if (ed && saveTimer) save(); onBack(); });
  $("e-download").addEventListener("click", () => download().catch((e) => { $("e-saved").textContent = `Not downloaded: ${e.message}`; }));
  $("e-addimg").addEventListener("change", (ev) => { addImages([...ev.target.files]); ev.target.value = ""; });
  $("e-addsnd").addEventListener("change", (ev) => { addSounds([...ev.target.files]); ev.target.value = ""; });
  $("e-tone").replaceChildren(...Object.entries(TONES).map(([k, t]) => el("option", { value: k, textContent: t.label })));
  const tonePlaceholder = () => { $("e-tonename").placeholder = `${$("e-tone").value}.wav`; };
  $("e-tone").addEventListener("change", tonePlaceholder);
  tonePlaceholder();
  $("e-toneplay").addEventListener("click", () => playWave(toneSound($("e-tone").value).data));
  $("e-toneadd").addEventListener("click", () => {
    if (!session) return;
    const snd = toneSound($("e-tone").value, $("e-tonename").value);
    const existed = session.files.some((f) => f.path === snd.path);
    putSounds([snd]);
    assetMsg(`${existed ? "Replaced" : "Added"} ${snd.path}. A rule's Sound or Music action plays it.`, true);
  });
  document.addEventListener("keydown", (ev) => {
    if (!ed || $("editor").hidden) return;
    const t = ev.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === "z") { ev.preventDefault(); if (ev.shiftKey) ed.redo(); else ed.undo(); }
    else if (mod && ev.key.toLowerCase() === "y") { ev.preventDefault(); ed.redo(); }
  });
  wireStage();
  for (const b of document.querySelectorAll("#e-mode button")) b.addEventListener("click", () => setMode(b.dataset.mode));
  $("e-events").replaceChildren(...EVENTS.map((ev) => el("button", { type: "button", class: "btn btn-secondary btn-sm",
    textContent: ev.label, onclick: () => fire({ steps: ev.fire, every: GAP }) })));
  $("e-arena-send").addEventListener("click", () => fire({ steps: [["arena", $("e-arena").value]], every: GAP }));
  const timedNow = wireTimed({ n: $("e-timed-n"), every: $("e-timed-t"), go: $("e-timed") }, fire);
  for (const b of document.querySelectorAll(".c2-tabs [role=tab]")) b.addEventListener("click", () => setTab(b.dataset.tab));
  const filesView = createFilesView({
    $, el, ed: () => ed, session: () => session, files: () => filesNow(), look: () => lookNow(),
    // design.lua reads again: the design opens, with the scripts as they are now.
    onFixed: (design) => {
      session.broken = null;
      openDesignIn(design, ed.scripts);
      scheduleSave(0);
      setTab("design");
    },
    onBrokenText: () => scheduleSave(),
  });
  // The "Try the look" strip under the live stage: tried values go only to a client running this pack.
  let storage = null;
  try { storage = globalThis.localStorage ?? null; } catch { /* storage blocked: tried values last until the page closes */ }
  // The Scene the client starts in, kept in this browser (stage.js createScenePicker).
  const scenes = createScenePicker({ select: $("e-scenes"), note: $("e-scene-note"), el, storage });
  const tryLook = createTryLook({
    host: $("e-try"), el, look: lookNow, packId: () => session?.packId, storage,
    send: (values) => (!live?.started || !session ? null : livePack === session.packId ? live.setLook(values) : "other"),
  });
  // The Skins tab's "Try on the stage": tried skins go only to a client running this pack, and last
  // until another pack opens.
  const trySkin = createTrySkin({
    packId: () => session?.packId, skins: () => skinList(ed?.design), scene: () => liveScene,
    // Nothing to try on: no client can run here, or the one that loaded has no try_skin.
    blocked: () => (liveProblem ? cantRun(liveProblem) : skinHook === false ? NO_HOOK : null),
    send: (values) => (!live?.started || !session ? null : livePack === session.packId ? live.trySkin(values) : "other"),
  });
  // A skin is tried from its sheet as saved, so a try saves first (the save's reload sends the
  // tried skins again, drawn from the art as it is now); the Design tab then shows the stage, with
  // the focus on its tab.
  const tryOnStage = (sendNow) => tryThenShow(sendNow, {
    save: () => { clearTimeout(saveTimer); return save(); },
    show: () => { if (mode !== "live" && !liveProblem) setMode("live"); setTab("design"); $("e-tab-design").focus(); },
  });
  let skinsReady = Promise.resolve();
  const skinsView = createSkinsView({
    host: $("s-view"), el, ed: () => ed, session: () => session,
    onArt: () => scheduleSave(), look: () => lookNow(),
    stage: {
      parts: trySkin.parts,
      get tried() { return trySkin.tried; },
      get usable() { return trySkin.usable; },
      text: () => trySkin.text(),
      tryOn: (part, skin, ship) => tryOnStage(() => trySkin.tryOn(part, skin, ship)),
      takeOff: () => trySkin.takeOff(),
    },
  });
  const nfxView = createNameEffectsView({ host: $("n-view"), el, ed: () => ed, session: () => session, look: () => lookNow() });
  const lookView = createLookView({
    $, el, session: () => session,
    onChange: (rows) => { session.look = rows; scheduleSave(); },
    onVariants: (rows) => { session.variant = rows; scheduleSave(); renderAssets(); },
    // The variants panel's files: one put again replaces the one at its path.
    putFiles: (list) => {
      const paths = new Set(list.map((f) => f.path));
      session.files = [...session.files.filter((f) => !paths.has(f.path)), ...list];
      for (const f of list) if (/\.(png|bmp)$/.test(f.path)) loadBitmap(f.path);
      scheduleSave();
      renderAssets();
    },
    dropFiles: (paths) => {
      const gone = new Set(paths);
      session.files = session.files.filter((f) => !gone.has(f.path));
      for (const p of paths) bitmaps.delete(p);
      scheduleSave();
      renderAssets();
    },
    captureStage: () => captureLook(),
    packFiles: () => filesNow(),
    // The Player settings recipe, on the design: it writes its settings here. Not while another
    // recipe's steps are open (its panel would go on following the design unseen).
    playerSettingsBusy: () => (recipe ? "Close the recipe open beside the stage first: its Back to the editor button ends it." : null),
    onPlayerSettings: () => {
      if (recipe) return;
      recipe = startRecipe(PLAYER_SETTINGS);
      setTab("design");
    },
  });
  const when = createWhenView({
    $, el, ed: () => ed,
    // Music plays any of the pack's sounds, an .ogg as much as a WAV, so the pickers offer both.
    sounds: () => (session ? session.files.map((f) => f.path).filter((p) => isSound(p) || isOgg(p)) : []),
    soundSeconds: (path) => soundSeconds(session?.files ?? [], path),
    luaSounds: () => (session ? luaSoundCalls(withScripts(session.files, ed.scripts)) : []),
    look: () => lookNow(),
    paths: () => pathsNow(),
    addSounds: (files) => (session ? addSounds(files) : Promise.resolve([])),
    fire: (plan) => { if (plan) fire(plan); },
    timed: () => timedNow(),
    canFire: () => mode === "live" && !!live?.started && livePack === session?.packId,
  });

  return { open };
}
