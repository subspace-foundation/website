// The pack creator page: a form for the manifest, a list of files, and Build, which makes the
// zip in the browser (core.js) and offers it as a download. Nothing is uploaded anywhere.
// Text from the user goes into the page with textContent only.
// A pack holding a sheet of the Classic community tilesets carries that sheet's credit and a licence
// that can't claim the tiles (website#263): the sheets are known by their art's hash.

import { buildPack, oggProblems, sha256Hex } from "./core.js";
import { fieldProblems, pathProblem, safeName, classicFields, classicHeld } from "./manifest.js";
import { initShips } from "./ships.js";
import { initScripts } from "./scripts.js";
import { initSounds } from "./sounds.js";
import { CLASSIC, loadCollection, shortCredit } from "../tiles/classic.js";

const $ = (id) => document.getElementById(id);
const say = (text, ok) => { const m = $("msg"); m.textContent = text || ""; m.className = "msg " + (ok ? "ok" : "bad"); };

// The pack being made: files as [{ path, data: Uint8Array }]. Other sections (ship sheets,
// scripts, sounds) add to the same list through window.packCreator.
const state = { files: [], sheets: [] };
let dirty = false, lastUrl = null;
const listeners = [], beforeBuild = [];
const setDirty = (d) => { dirty = d; if (d) clearResult(); };

const FIELDS = ["pack_id", "name", "version", "description", "authors", "license", "homepage"];

function meta() {
  const v = (id) => $("f-" + id).value.trim();
  return {
    pack_id: v("pack_id"),
    version: v("version"),
    name: v("name"),
    description: v("description"),
    authors: v("authors").split(",").map((a) => a.trim()).filter(Boolean),
    license: v("license"),
    homepage: v("homepage"),
  };
}

function showFieldProblems(metaIn = meta()) {
  const probs = fieldProblems(metaIn);
  for (const f of FIELDS) {
    const p = probs.find((x) => x.where === f);
    const el = $("m-" + f);
    // An empty required field is only an error once Build is pressed.
    el.textContent = p && !(p.code === "missing_field" && !el.dataset.shown) ? p.message : "";
  }
  return probs;
}

function human(n) {
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1048576).toFixed(2)} MiB`;
}

function renderFiles() {
  const body = $("files");
  body.replaceChildren();
  if (!state.files.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 3;
    td.className = "empty";
    td.textContent = "No files yet. A pack with no files is valid, but does nothing.";
    tr.append(td);
    body.append(tr);
  }
  for (const f of state.files) {
    const tr = document.createElement("tr");
    const path = document.createElement("td");
    const code = document.createElement("code");
    code.textContent = f.path;
    path.append(code);
    // This creator writes script API 1 packs, so an Ogg Vorbis sound is flagged here, as Build would.
    const p = pathProblem(f.path) ?? oggProblems([f])[0];
    if (p) {
      const warn = document.createElement("div");
      warn.className = "fieldmsg";
      warn.textContent = p.message;
      path.append(warn);
    }
    const size = document.createElement("td");
    size.textContent = human(f.data.length);
    const act = document.createElement("td");
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "link";
    rm.textContent = "Remove";
    rm.addEventListener("click", () => { removeFile(f.path); });
    act.append(rm);
    tr.append(path, size, act);
    body.append(tr);
  }
  $("filecount").textContent = state.files.length ? `(${state.files.length})` : "";
  for (const fn of listeners) fn();
}

function putFile(path, data) {
  const i = state.files.findIndex((f) => f.path === path);
  if (i >= 0) state.files[i] = { path, data };
  else state.files.push({ path, data });
  state.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  setDirty(true);
  renderFiles();
}

function removeFile(path) {
  state.files = state.files.filter((f) => f.path !== path);
  state.sheets = state.sheets.filter((s) => s.asset !== path);
  setDirty(true);
  renderFiles();
}

async function addFiles(list) {
  const folder = $("folder").value;
  const replaced = [];
  for (const file of list) {
    const path = `${folder}/${safeName(file.name)}`;
    if (state.files.some((f) => f.path === path)) replaced.push(path);
    putFile(path, new Uint8Array(await file.arrayBuffer()));
  }
  const also = replaced.length ? ` Replaced ${replaced.join(", ")}: the names are the same once made safe.` : "";
  say(list.length ? `Added ${list.length} file(s) to ${folder}/.${also}` : "", !replaced.length);
}

function clearResult() {
  $("result").hidden = true;
  if (lastUrl) { URL.revokeObjectURL(lastUrl); lastUrl = null; }
}

/**
 * The Classic community sheets this pack holds (website#263): the build's collection whose art is one of
 * the pack's files, each known by its art's hash. [] when the build has no collection, when a sheet's
 * art can't be fetched, or where the platform can't hash: the check never holds up a Build.
 */
async function heldSheets() {
  try {
    const { sheets } = await loadCollection(fetch);
    if (!sheets.length) return [];
    const arts = [];
    for (const s of sheets) {
      let bmp = null;
      try { const r = await fetch(s.bmp); if (r.ok) bmp = new Uint8Array(await r.arrayBuffer()); } catch { bmp = null; }
      const sha256 = bmp && (await sha256Hex(bmp));
      if (sha256) arts.push({ ...s, sha256, size: bmp.length });
    }
    if (!arts.length) return [];
    // only a file that could be a sheet's art is hashed, so a big pack isn't hashed twice — and a
    // [[ship_sheet]]'s asset is hashed whatever its size, for it can hold classic art (the sheet's
    // own bytes as a picture file)
    const sizes = new Set(arts.map((a) => a.size));
    const sheetAssets = new Set(state.sheets.map((s) => s && s.asset).filter(Boolean));
    const files = [];
    for (const f of state.files) if (sizes.has(f.data.length) || sheetAssets.has(f.path)) files.push({ path: f.path, sha256: await sha256Hex(f.data) });
    return classicHeld(arts, files);
  } catch { return []; }
}

/** The held sheets' credits (classicFields says each once, however many sheets share their sources). */
function creditsOf(held) {
  return held.map((s) => s.credit || (s.sources && s.sources.length ? shortCredit(s.sources) : "")).filter(Boolean);
}

async function build() {
  for (const fn of beforeBuild) fn();
  for (const f of FIELDS) $("m-" + f).dataset.shown = "1";
  clearResult();
  // a pack holding a Classic community sheet says whose tiles they are and claims no licence to them
  const held = await heldSheets();
  const packMeta = classicFields(meta(), creditsOf(held));
  showFieldProblems(packMeta);
  const out = await buildPack({ meta: packMeta, files: state.files, sheets: state.sheets });
  if (!out.ok) {
    const first = out.problems[0];
    say(`${first.message}${out.problems.length > 1 ? ` (and ${out.problems.length - 1} more)` : ""}`, false);
    // take the author to the first field that needs fixing, where its message is shown
    const bad = [...document.querySelectorAll(".fields .fieldmsg")].find((m) => m.textContent);
    const input = bad && $("f-" + bad.id.slice(2));
    if (input) { input.focus(); input.scrollIntoView({ block: "center" }); }
    return;
  }
  lastUrl = URL.createObjectURL(new Blob([out.zip], { type: "application/zip" }));
  const a = $("download");
  a.href = lastUrl;
  a.download = out.name;
  a.textContent = `Download ${out.name}`;
  $("r-sha").textContent = out.sha256;
  $("r-size").textContent = `${human(out.size)} zipped, ${human(out.unpacked)} unpacked, ${state.files.length + 1} files`;
  $("r-manifest").textContent = out.manifest;
  $("result").hidden = false;
  dirty = false;
  const names = held.map((s) => s.name);
  const carried = names.length
    ? ` The pack carries ${names.join(", ")} from the ${CLASSIC.label}: its manifest credits the tiles and grants no licence to them.`
    : "";
  say(`Built.${carried} Check it with oss-pack validate, then try it in a local zone.`, true);
}

async function loadTemplates() {
  const sel = $("template");
  try {
    const r = await fetch("/create/templates.json");
    if (!r.ok) throw new Error(String(r.status));
    const all = await r.json();
    sel.replaceChildren();
    for (const name of Object.keys(all)) {
      const o = document.createElement("option");
      o.value = name;
      o.textContent = name.charAt(0).toUpperCase() + name.slice(1).replace(/[-_]/g, " ") + " template";
      sel.append(o);
    }
    $("use-template").disabled = !sel.options.length;
    $("use-template").addEventListener("click", () => {
      const t = all[sel.value];
      if (!t) return;
      if (state.files.length && !confirm("Replace the pack's files with the template's?")) return;
      const enc = new TextEncoder();
      state.files = [];
      state.sheets = [];
      for (const [path, text] of Object.entries(t)) if (path !== "manifest.toml") putFile(path, enc.encode(text));
      if (!$("f-version").value) $("f-version").value = "0.1.0";
      say(`Started from the ${sel.value} template.`, true);
    });
  } catch {
    $("use-template").disabled = true;
  }
}

for (const f of FIELDS) $("f-" + f).addEventListener("input", () => { setDirty(true); showFieldProblems(); });
$("add").addEventListener("change", (e) => { addFiles([...e.target.files]); e.target.value = ""; });
$("build").addEventListener("click", build);
addEventListener("beforeunload", (e) => { if (dirty && (state.files.length || $("f-name").value)) e.preventDefault(); });

// For the other sections of the page.
window.packCreator = {
  files: () => state.files,
  putFile,
  removeFile,
  setSheets(sheets) { state.sheets = sheets; setDirty(true); renderFiles(); },
  onChange(fn) { listeners.push(fn); },
  beforeBuild(fn) { beforeBuild.push(fn); },
  sheets: () => state.sheets,
  say,
};

renderFiles();
loadTemplates();
initShips(window.packCreator);
initScripts(window.packCreator);
initSounds(window.packCreator);
