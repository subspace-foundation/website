// The pack creator's Start page and opened-pack report (/create/2/). Opening a pack reads it here,
// checks it as the client would, keeps it in this browser and says how it opens. Nothing is
// uploaded. The DOM is built with textContent only: pack text never becomes markup.

import { openPack, ownPackId, addDesignOnTop, packBytes, BLANK_DESIGN } from "./open.js";
import { packStore, idbBackend, savedWhen } from "./store.js";
import { fieldProblems } from "./manifest.js";
import { createNewDesignForm, startingDesign } from "./new-design.js";
import { buildPack } from "./core.js";
import { designerFiles } from "./design.js";
import { createEditorPage } from "./editor-page.js";
import { RECIPES } from "./recipes.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k.includes("-")) e.setAttribute(k, v);
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e[k] = v;
  }
  for (const kid of kids) if (kid != null) e.append(kid);
  return e;
};
const code = (text) => el("code", { textContent: text });
const kib = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KiB`);

let store = packStore(null);
try { store = packStore(idbBackend()); } catch { /* no IndexedDB: packs aren't kept */ }

const RUNTIME_URL = "/static/create/designer/runtime.lua";
let runtimeText = null;
const runtime = async () => (runtimeText ??= await fetch(RUNTIME_URL).then((r) => {
  if (!r.ok) throw new Error(`the designer's runtime didn't load (${r.status})`);
  return r.text();
}));

// ---- Start ----------------------------------------------------------------------------------

function show(which) {
  $("start").hidden = which !== "start";
  $("report").hidden = which !== "report";
  $("editor").hidden = which !== "editor";
  $("crumb").textContent = { start: "Pack creator", report: "Pack creator / Open", editor: "Pack creator / Design" }[which];
  document.querySelector(".c2").classList.toggle("c2-wide", which === "editor");
  window.scrollTo(0, 0);
}

const editor = createEditorPage({ $, el, store, onBack: () => { show("start"); listKept(); }, onSaved: () => listKept() });

async function openEditor(args) {
  try {
    await editor.open(args);
    show("editor");
  } catch (e) {
    say(`The design editor can't open this: ${e.message}`, true);
    show("start");
  }
}

// The recipe the new-design form is making a design for, or null for a blank design.
let pendingRecipe = null;
// "cosmetic" while the form is making a cosmetic pack (a design with a first skin), else null.
let pendingKind = null;

/** A new pack with an empty design, under the name and pack id the form asked for. */
async function newDesign(fields) {
  const recipe = pendingRecipe, kind = pendingKind;
  const meta = { ...fields, api_version: 2 };
  const packId = meta.pack_id;
  const built = await buildPack({ meta, files: designerFiles(startingDesign(kind), await runtime()) });
  if (!built.ok) throw new Error(built.problems[0].message);
  const report = await openPack(built.zip);
  let kept = store.available;
  await store.keep({ pack_id: packId, name: meta.name, version: meta.version, bytes: built.zip, mine: true })
    .catch(() => { kept = false; });
  // A cosmetic pack is saved at once, so its first skin's sheet and cosmetic = true are in it.
  await openEditor({ report, files: kind === "cosmetic" ? [...report.files] : report.files, packId, recipe, ...(kind === "cosmetic" ? { tab: "skins" } : {}) });
  if (!kept) $("e-saved").textContent = "This browser isn't keeping packs: download what you make.";
}

function say(text, isError = false) {
  $("open-msg").textContent = text;
  $("open-msg").classList.toggle("err", isError);
}

async function listKept() {
  const list = await store.list().catch(() => []);
  const ul = $("kept");
  ul.replaceChildren(...list.map((r) => el("li", {},
    el("span", { class: "c2-row-main" }, code(r.pack_id), " ",
      el("span", { class: "muted", textContent: `${r.version} · ${savedWhen(r.saved)}` })),
    el("span", { class: "c2-row-acts" },
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Open",
        onclick: () => openBytes(r.bytes, `${r.pack_id}-${r.version}.zip`, { mine: r.mine, keep: false }) }),
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Remove",
        "aria-label": `Remove ${r.pack_id} from this browser`,
        onclick: async () => { await store.remove(r.pack_id); listKept(); } })))));
  $("no-kept").textContent = store.available
    ? "Packs you open are kept here, in this browser only."
    : "This browser isn't keeping packs (private windows often don't), so download what you make.";
  $("no-kept").hidden = list.length > 0;
}

async function listGallery() {
  const ul = $("gallery");
  let packs = [];
  try {
    const r = await fetch("/packs/packs.json", { cache: "no-cache" });
    if (r.ok) packs = (await r.json()).packs ?? [];
  } catch { /* the gallery stays empty */ }
  ul.replaceChildren(...packs.map((p) => el("li", { class: "c2-card" },
    el("h3", { textContent: p.name }),
    el("p", { class: "muted", textContent: p.description }),
    el("p", { class: "c2-meta" }, code(p.pack_id), ` · API ${p.api_version} · ${p.license || "no licence given"}`),
    el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Open and change",
      onclick: async (ev) => {
        ev.target.disabled = true;
        try {
          const r = await fetch(p.download);
          if (!r.ok) throw new Error(`${p.download}: ${r.status}`);
          await openBytes(new Uint8Array(await r.arrayBuffer()), p.download.split("/").pop(), { mine: false });
        } catch (e) {
          say(`That pack didn't download: ${e.message}`, true);
        } finally {
          ev.target.disabled = false;
        }
      } }))));
  if (!packs.length) ul.append(el("li", { class: "c2-note", textContent: "The gallery didn't load." }));
}

async function openFile(file) {
  if (!file) return;
  if (!/\.zip$/i.test(file.name)) return say(`${file.name} isn't a .zip: packs are zip files.`, true);
  await openBytes(new Uint8Array(await file.arrayBuffer()), file.name, { mine: false });
}

// ---- the opened pack --------------------------------------------------------------------------

let current = null; // { report, fileName, mine, files }

async function openBytes(bytes, fileName, { mine = false, keep = true } = {}) {
  say("Opening...");
  const report = await openPack(bytes);
  if (!report.ok && !report.checks) return say(`${fileName}: ${report.message}`, true);
  say("");
  let notice = "";
  if (keep && report.meta && report.ok) {
    const old = await store.get(report.meta.pack_id).catch(() => null);
    if (old?.mine && !mine) {
      // Someone else's pack with the id of one of yours: open it, but keep yours as it is.
      notice = `Your own ${report.meta.pack_id} in this browser is kept as it is; this copy isn't stored.`;
    } else {
      await store.keep({ pack_id: report.meta.pack_id, name: report.meta.name, version: report.meta.version, bytes, mine }).catch(() => {});
    }
  }
  current = { report, fileName, mine, files: report.files, notice };
  renderReport();
  show("report");
  listKept();
}

function renderReport() {
  const { report: r, fileName, mine } = current;
  const m = r.meta;
  $("r-title").textContent = m?.pack_id || fileName;
  $("r-sub").replaceChildren("Opened ", code(fileName), `, ${kib(r.size)}. Nothing left your browser.`);
  if (current.notice) $("r-sub").append(" ", current.notice);
  const parts = m ? [`API ${m.api_version}`, `${r.files.length + 1} files`, m.license || "no licence given",
    m.authors.join(", ") || "no authors given"] : [];
  $("r-summary").textContent = parts.join(" · ");

  $("r-checks").replaceChildren(...r.checks.map((c) => el("li", { class: c.note ? "note" : c.ok ? "pass" : "fail" },
    el("span", { class: "c2-verdict", textContent: c.note ? "Note" : c.ok ? "Pass" : "Fails" }), el("span", { textContent: c.text }))));
  if (!r.ok) {
    $("r-checks").append(el("li", { class: "c2-note",
      textContent: "The game would refuse this pack as it is. Fix what fails, or download it only to look inside." }));
  }

  const how = $("r-how");
  const files = current.files;
  if (files !== r.files) {
    how.replaceChildren(el("p", {}, "A design is added on top: ", code("scripts/designer/"),
      " and three marked lines at the end of ", code("scripts/main.lua"),
      ". The pack's own Lua keeps running; the design draws beside it. Download to keep it."));
  } else if (r.kind === "design") {
    const d = r.design;
    const main = r.files.find((f) => f.path === "scripts/main.lua");
    const onTop = main && new TextDecoder().decode(main.data).includes("design.install({ beside = true })");
    how.replaceChildren(el("p", { textContent:
      `This pack has a design made in the pack creator: ${d.elements?.length ?? 0} layers, ` +
      `${d.rules?.length ?? 0} rules and ${d.counters?.length ?? 0} counters` +
      (onTop ? `, drawn on top of its own Lua (scripts/main.lua, ${r.mainLines} lines).` : ".") +
      " The design editor opens it." }));
  } else if (r.designProblem) {
    // A design.lua edited by hand that no longer reads: the editor opens it in Files & Lua.
    how.replaceChildren(
      el("p", {}, "This pack has a design made in the pack creator, but its ", code("scripts/designer/design.lua"), " doesn't read:"),
      el("p", { class: "c2-msg err", textContent: r.designProblem.replace(/\.*$/, ".") }),
      el("p", { textContent: "Open it in the design editor: Files & Lua shows that line to put right, and the rest of the pack opens as files." }));
  } else if (r.kind === "lua") {
    how.replaceChildren(
      el("p", {}, "This pack draws with its own Lua", r.mainLines ? el("span", {}, " (", code("scripts/main.lua"), `, ${r.mainLines} lines)`) : "",
        ", so it has no design to edit as layers. You can look through its files, and ",
        el("strong", { textContent: "add a design on top" }),
        ": new layers drawn beside what its Lua draws. It adds ", code("scripts/designer/"),
        " and three marked lines at the end of ", code("scripts/main.lua"), "."));
  } else {
    how.replaceChildren(el("p", { textContent:
      "This pack has no script: it brings files (art, sounds, ship sheets) for the game to use. You can add a design to give it layers of its own." }));
  }
  how.append(...luaSoundList(r));
  $("r-ontop").hidden = r.kind === "design" || !!r.designProblem || !r.mainIsText || files !== r.files || !r.ok;
  $("r-edit").hidden = !r.ok || !(r.kind === "design" || files !== r.files || r.designProblem);

  const id = $("r-id");
  id.value = mine || !m ? (m?.pack_id ?? "") : ownPackId(m.pack_id);
  checkId();
  const lic = m?.license;
  $("r-licence").textContent = mine ? "" :
    `Making your own version? Give it your own pack id (set above) and keep the licence's terms: ${lic
      ? `this pack is ${lic}.` : "this pack names no licence, so ask its authors before you share a changed copy."}`;
}

/**
 * What the pack's own Lua does with sound, read-only: each oss.sound and oss.music call in its
 * scripts (scripts/designer/ aside), and a warning for a file it names that the pack hasn't got.
 */
function luaSoundList(r) {
  const calls = r.luaSounds ?? [];
  if (!calls.length) return [];
  return [
    el("p", { textContent: `Its own Lua plays sound in ${calls.length} place${calls.length > 1 ? "s" : ""}:` }),
    el("ul", { class: "c2-luasounds", "aria-label": "Sound in its scripts" }, ...calls.map((c) => el("li", {},
      code(`${c.path}:${c.line}`), " ", code(`oss.${c.fn}(${c.arg})`),
      ...(c.missing ? [el("span", { class: "c2-warn", textContent: ` The pack has no ${c.asset}.` })] : [])))),
  ];
}

function checkId() {
  const v = $("r-id").value.trim();
  const p = fieldProblems({ pack_id: v, version: "1.0.0", name: "x", description: "x" }).filter((x) => x.where === "pack_id");
  $("r-id-msg").textContent = p.length ? p[0].message : "";
  $("r-id-msg").classList.toggle("err", p.length > 0);
  $("r-download").disabled = p.length > 0 || !current?.report.meta;
  $("r-edit").disabled = $("r-download").disabled;
}

async function download() {
  const { report: r, files } = current;
  const set = { pack_id: $("r-id").value.trim() };
  if (files !== r.files && r.meta.api_version < 2) set.api_version = 2; // the designer's runtime needs API 2
  const bytes = await packBytes(r, { files, set });
  const name = `${set.pack_id}-${r.meta.version}.zip`;
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  if (set.pack_id !== r.meta.pack_id || files !== r.files) {
    // Your own version now: keep it as yours.
    await store.keep({ pack_id: set.pack_id, name: r.meta.name, version: r.meta.version, bytes, mine: true }).catch(() => {});
    listKept();
  }
}

// ---- wiring -------------------------------------------------------------------------------------

$("file").addEventListener("change", (e) => { openFile(e.target.files?.[0]); e.target.value = ""; });
const drop = $("drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  openFile(e.dataTransfer?.files?.[0]);
});
$("back").addEventListener("click", () => show("start"));
$("r-id").addEventListener("input", checkId);
$("r-download").addEventListener("click", () => download().catch((e) => { $("r-id-msg").textContent = e.message; }));
$("r-ontop").addEventListener("click", async () => {
  try {
    current.files = addDesignOnTop(current.report.files, await runtime());
    renderReport();
  } catch (e) {
    $("r-id-msg").textContent = e.message;
  }
});

$("r-edit").addEventListener("click", () => openEditor({ report: current.report, files: current.files, packId: $("r-id").value.trim() }));
const designForm = createNewDesignForm({ $, store, make: newDesign });

// "Make something": each recipe asks for the new design's name and id with the same form, then
// opens the editor with its steps beside the stage.
function useForm(recipe, kind = null) {
  pendingRecipe = recipe?.id ?? null;
  pendingKind = kind;
  $("nd-recipe").hidden = !recipe && !kind;
  $("nd-recipe").textContent = recipe ? `Recipe: ${recipe.title}. This makes a new design, then asks the recipe's questions beside the stage.`
    : kind === "cosmetic" ? "A cosmetic pack changes only how players look, and players can turn it off. It opens on the Skins tab, with a first skin to draw." : "";
  $("nd-create").textContent = recipe ? `Make the design and start` : kind === "cosmetic" ? "Make the pack" : "Make the design";
  $("new-cosmetic").setAttribute("aria-expanded", String(kind === "cosmetic" && !$("nd-form").hidden));
}
$("new-design").addEventListener("click", () => useForm(null)); // after new-design.js's own: switched, or closed
$("new-cosmetic").addEventListener("click", async () => {
  if (!$("nd-form").hidden && pendingKind === "cosmetic") { designForm.close(); useForm(null); return; }
  await designForm.ask();
  $("new-design").setAttribute("aria-expanded", "false");
  useForm(null, "cosmetic");
});
$("nd-cancel").addEventListener("click", () => useForm(null));
$("recipes").replaceChildren(...RECIPES.map((r) => el("li", {},
  el("span", { class: "c2-row-main" }, el("strong", { textContent: r.title }), " ", el("span", { class: "muted", textContent: r.blurb })),
  el("span", { class: "c2-row-acts" }, el("button", {
    type: "button", class: "btn btn-secondary btn-sm", textContent: "Make one", "aria-label": `Make a ${r.title}`,
    onclick: async () => {
      await designForm.ask();
      useForm(r);
      $("nd-name").value = r.title;
      $("nd-name").dispatchEvent(new Event("input"));
      $("nd-name").select();
    },
  })))));
$("no-recipes").hidden = RECIPES.length > 0;

show("start");
listKept();
listGallery();
