// The Look tab's variants panel (website#557): the pack's [[variant]] sets (pack-format 0.5.0,
// "look"), declared without writing TOML. A variant is a folder of files the pack carries; the
// first of each set is its default, and a file a variant lacks is the default's (lua-client-api
// oss.variant_path). So a new variant starts as a copy of the default's folder, and lists the
// files it changes; the rest can go back to falling back. look.js checks the rows as the client
// does. The pure parts are exported for tests; the panel is drawn by look-page.js. Pack text only
// ever goes into textContent.

import { LIMITS } from "./look.js";
import { safeName, pathProblem, LIMITS as PACK } from "./manifest.js";
import { writeZip } from "./zip.js";
import { imageProblem, imageSize } from "./assets.js";
import { soundInfo } from "./sounds.js";

const KEY = /^[a-z][a-z0-9_]{0,23}$/;
const ID = /^[a-z0-9_-]{1,32}$/;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const copies = (n) => (n === 1 ? "1 copy" : `${n} copies`);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Why a file the author gives can't go in the pack at `path`, or null: a path the format refuses,
 * an image that isn't the PNG or BMP its name says (or is too big), or a sound the client won't
 * play. The checks the Assets list's uploads make.
 */
export function fileProblem(path, data) {
  const p = pathProblem(path);
  if (p) return p.message;
  if (/\.(png|bmp)$/.test(path)) {
    // Replace keeps the file's name, so an image of the other kind is said as such.
    const type = imageSize(data)?.type;
    if (type && type !== path.slice(-3)) return `${path} is named .${path.slice(-3)}, but this is a ${type.toUpperCase()} image: pick a ${path.slice(-3).toUpperCase()}.`;
    return imageProblem(path, data);
  }
  if (/\.(wav|wa2|ogg)$/.test(path)) {
    const s = soundInfo(path, data);
    return s.refused ? `${path}: ${s.text}` : null;
  }
  return null;
}

/** The folder a new variant gets: assets/<set>/<id>, or sounds/<set>/<id> for a set kept in sounds/
 *  (an Ogg sound may only be there). */
export const variantFolder = (set, id, top = "assets") => `${top}/${set}/${id}`;

/** The pack's files under `dir` (its files and its subfolders'). */
export function filesUnder(dir, files) {
  if (typeof dir !== "string" || !dir) return [];
  return files.filter((f) => f.path.startsWith(`${dir}/`));
}

/** Variant `v`'s own files: those under its folder, less those in another variant's folder inside it. */
export function ownFiles(v, rows, files) {
  if (typeof v?.dir !== "string") return [];
  const deeper = rows.filter((r) => r !== v && typeof r?.dir === "string" && r.dir.startsWith(`${v.dir}/`)).map((r) => r.dir);
  return filesUnder(v.dir, files).filter((f) => !deeper.some((d) => f.path.startsWith(`${d}/`)));
}

/** The folders the pack has: every path's parents, sorted. */
export function foldersOf(files) {
  const out = new Set();
  for (const f of files) {
    const parts = f.path.split("/");
    for (let n = 1; n < parts.length; n++) out.add(parts.slice(0, n).join("/"));
  }
  return [...out].sort();
}

/** The rows of `set`, each with its place in `rows`, in order (the first is the default). */
export function setRows(rows, set) {
  return rows.map((row, i) => ({ row, i })).filter((x) => x.row?.set === set);
}

/** The sets of `rows`, in the order their first variants come. */
export function setsOf(rows) {
  return [...new Set(rows.map((r) => r?.set).filter((s) => typeof s === "string"))];
}

/** An id like `base` that no row of `set` has: base, base-2, base-3... */
export function freeId(base, rows, set) {
  const taken = new Set(setRows(rows, set).map((x) => x.row.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * How variant `v` differs from its set's default `def`, file by file, by its name in the folder:
 * [{ name, status, path, defPath }]. status is "changed" (its own, unlike the default's), "same"
 * (its own, the very bytes of the default's), "only" (its own, the default has none) or "default"
 * (it has none, so the default's is used). The default's own list is all "own". A folder of
 * another of `rows` inside one isn't its files.
 */
export function variantFiles(v, def, files, rows = []) {
  const own = new Map(ownFiles(v, rows, files).map((f) => [f.path.slice(v.dir.length + 1), f]));
  if (!def || def === v) return [...own].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, f]) => ({ name, status: "own", path: f.path }));
  const base = new Map(ownFiles(def, rows, files).map((f) => [f.path.slice(def.dir.length + 1), f]));
  const names = [...new Set([...base.keys(), ...own.keys()])].sort();
  return names.map((name) => {
    const f = own.get(name), d = base.get(name);
    const status = !f ? "default" : !d ? "only" : same(f.data, d.data) ? "same" : "changed";
    return { name, status, path: f?.path ?? `${v.dir}/${name}`, defPath: d?.path ?? null };
  });
}

/** "Changes 2 files", "Changes none: every file is the default's", for a variant's line. */
export function changesText(list) {
  const changed = list.filter((x) => x.status === "changed" || x.status === "only").length;
  const copied = list.filter((x) => x.status === "same").length;
  if (!changed) return copied ? `Changes none yet: ${copies(copied)} of the default's` : "Changes none: every file is the default's";
  return `Changes ${plural(changed, "file")}${copied ? `; ${copies(copied)} of the default's` : ""}`;
}

/**
 * A new variant of `set`, a copy of its default's folder: { row, copies } where copies are the new
 * files ({ path, data }) under assets/<set>/<id> (sounds/<set>/<id> when the default is in
 * sounds/). Null when the set has no default with files.
 */
export function newVariant(rows, set, files) {
  const def = setRows(rows, set)[0]?.row;
  const src = def ? ownFiles(def, rows, files) : [];
  if (!src.length) return null;
  const top = def.dir.startsWith("sounds/") ? "sounds" : "assets";
  let id = freeId("new", rows, set);
  // The folder must be a new one, not another variant's or a file's.
  while (files.some((f) => f.path.startsWith(`${variantFolder(set, id, top)}/`))) id = freeId(`${id}-x`, rows, set);
  const dir = variantFolder(set, id, top);
  const made = src.map((f) => ({ path: `${dir}/${f.path.slice(def.dir.length + 1)}`, data: f.data }));
  const row = { set, id, name: "New variant", dir };
  // The default's preview, when it is in its folder, is copied too: the copy is the new one's preview.
  if (typeof def.preview === "string" && def.preview.startsWith(`${def.dir}/`)) row.preview = `${dir}/${def.preview.slice(def.dir.length + 1)}`;
  return { row, copies: made };
}

const mib = (n) => `${(n / 1048576).toFixed(1)} MiB`;

/**
 * Why copying `copies` into the pack would break its limits, or "": at most 256 files counting
 * manifest.toml, 16 MiB unpacked, 4 MiB zipped. `files` are the pack's files as a save writes
 * them (design.lua and the editor's scripts too), and the zip is measured on them with the copies.
 */
export async function copyProblem({ files, copies, zipped = async (list) => (await writeZip(list)).length }) {
  const n = files.length + copies.length + 1;
  if (n > PACK.files) return `A copy of the default's ${plural(copies.length, "file")} would make the pack ${n} files, counting manifest.toml; a pack holds at most ${PACK.files}.`;
  const bytes = (list) => list.reduce((t, f) => t + f.data.length, 0);
  const all = [...files, ...copies];
  // manifest.toml, which a save writes: its tables and a [files] line (path and hash) for each file.
  const manifest = 4096 + all.reduce((t, f) => t + f.path.length + 80, 0);
  const unpacked = bytes(all) + manifest;
  if (unpacked > PACK.unpacked) return `A copy would make the pack unpack to ${mib(unpacked)}; packs unpack to at most 16 MiB.`;
  const zip = (await zipped(all)) + manifest;
  if (zip > PACK.zip) return `A copy would make the pack about ${mib(zip)} zipped; packs are at most 4 MiB.`;
  return "";
}

/**
 * The new set's default from the author's files: { row, files } with the files under
 * assets/<set>/default, or { problem } saying why not.
 */
export function newSet(rows, set, picked, files) {
  if (!KEY.test(set)) return { problem: `"${set}" isn't a set name: use lowercase letters, digits or "_", starting with a letter (at most 24).` };
  if (setsOf(rows).includes(set)) return { problem: `The pack already has a set called ${set}.` };
  if (setsOf(rows).length >= LIMITS.sets) return { problem: `A pack has at most ${LIMITS.sets} sets.` };
  if (!picked.length) return { problem: "Pick the default's files: a set's folder needs one file at least." };
  const sounds = picked.every((p) => /\.(wav|wa2|ogg)$/i.test(p.name));
  const dir = variantFolder(set, "default", sounds ? "sounds" : "assets");
  if (files.some((f) => f.path.startsWith(`${dir}/`))) return { problem: `The pack already has a folder ${dir}.` };
  const out = [];
  for (const p of picked) {
    const path = `${dir}/${safeName(p.name)}`;
    const bad = pathProblem(path);
    if (bad) return { problem: bad.message };
    if (out.some((f) => f.path === path)) return { problem: `Two of the files would both be ${path}.` };
    out.push({ path, data: p.data });
  }
  return { row: { set, id: "default", name: "Default", dir }, files: out };
}

/** Renames set `from` to `to` in the variants and in the settings that pick from it: true when a setting changed. */
export function renameSet(vrows, srows, from, to) {
  for (const r of vrows) if (r?.set === from) r.set = to;
  let changed = false;
  for (const s of srows) if (s && s.type === "variant" && s.from === from) { s.from = to; changed = true; }
  return changed;
}

/**
 * Renames variant `from` of `set` to `to` where the settings name it: a variant setting's default
 * (a team's too) and a show_if that tests such a setting for it. True when a setting changed.
 */
export function renameId(srows, set, from, to) {
  let changed = false;
  const picks = srows.filter((s) => s && s.type === "variant" && s.from === set);
  for (const s of picks) {
    if (s.default === from) { s.default = to; changed = true; }
    else if (Array.isArray(s.default) && s.default.includes(from)) { s.default = s.default.map((d) => (d === from ? to : d)); changed = true; }
  }
  const keys = new Set(picks.map((s) => s.key));
  for (const s of srows) {
    const c = s?.show_if;
    if (c && typeof c === "object" && keys.has(c.key) && c.equals === from) { s.show_if = { ...c, equals: to }; changed = true; }
  }
  return changed;
}

/**
 * What a set's other variants lose when `next` becomes its default in place of `prev` (moved or
 * removed): the files they took from `prev` that `next`'s folder hasn't, so none is found now.
 * [{ name, by: [variant names] }], sorted by name.
 */
export function lostFallbacks(prev, next, others, rows, files) {
  const names = (v) => new Set(v ? ownFiles(v, rows, files).map((f) => f.path.slice(v.dir.length + 1)) : []);
  const had = names(prev), has = names(next);
  const out = new Map();
  // next's own lack is the warning's subject, not a loss of another's; prev loses nothing, having every file it had.
  for (const o of others) {
    if (o === next) continue;
    const mine = names(o);
    for (const n of had) if (!mine.has(n) && !has.has(n)) out.set(n, [...(out.get(n) ?? []), o.name || o.id]);
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, by]) => ({ name, by }));
}

/** "b.png (Blue, Green)", the files a new default lacks, for the panel's warning. */
const lostText = (lost) => lost.map((x) => `${x.name} (${x.by.join(", ")})`).join("; ");

/** Swaps row `i` with the row of its set before (-1) or after (+1) it; false when there is none. */
export function moveInSet(rows, i, by) {
  const list = setRows(rows, rows[i].set);
  const at = list.findIndex((x) => x.i === i);
  const other = list[at + by];
  if (!other) return false;
  [rows[i], rows[other.i]] = [rows[other.i], rows[i]];
  return true;
}

/** The variant a pack path belongs to, the deepest folder that holds it: { v, isDefault } or null. */
export function variantOf(path, variants) {
  let best = null;
  for (const v of variants) {
    if (typeof v.dir === "string" && path.startsWith(`${v.dir}/`) && (!best || v.dir.length > best.dir.length)) best = v;
  }
  if (!best) return null;
  return { v: best, isDefault: variants.find((x) => x.set === best.set) === best };
}

/** What the Assets list adds to a file's line: whose file it is, from the manifest's variant
 *  (any value, as it was read), or "" for a file of no variant. */
export function assetVariantWords(path, raw) {
  const rows = Array.isArray(raw) ? raw.filter((r) => r && typeof r === "object" && typeof r.set === "string" && typeof r.dir === "string") : [];
  const of = variantOf(path, rows);
  if (!of) return "";
  return of.isDefault ? ` · the default of set ${of.v.set}` : ` · variant ${of.v.id} of set ${of.v.set}`;
}

/** The look of the variant meters: { text, warn }, warn as a limit nears. */
export function limitsText(rows) {
  const sets = setsOf(rows);
  const n = rows.length;
  const fullest = sets.map((s) => ({ s, n: setRows(rows, s).length })).sort((a, b) => b.n - a.n)[0];
  // No warning of its own for the total: 128 is 8 sets of 16, so a pack can near it only with 7
  // sets or a set of 14, which warn already.
  const warn = sets.length >= LIMITS.sets - 1 || (fullest?.n ?? 0) >= LIMITS.perSet - 2;
  let text = `${plural(n, "variant")} of ${LIMITS.variants}, ${plural(sets.length, "set")} of ${LIMITS.sets}; at most ${LIMITS.perSet} in a set.`;
  if (fullest && fullest.n >= LIMITS.perSet - 2) text += ` ${fullest.s} has ${fullest.n}.`;
  return { text, warn };
}

/** A variant field's line of help. */
export const VARIANT_HELP = {
  id: "The name a variant setting stores, and the Lua's oss.variant_path reads: lowercase letters, digits, _ and -, at most 32, each its set's own.",
  name: "What the Look page calls it: 1 to 64 characters.",
  description: "A line under its name on the Look page: 1 to 280 characters; optional.",
  dir: "The folder of its files. A file it lacks is the default's, under the same name.",
  preview: "A still of it, a PNG of the pack, for the Look page's cards; optional.",
};

/**
 * The panel, drawn into the Look tab's left column. `rows()` are the variant rows as edited (null
 * when manifest.toml's variant isn't a list of tables), `look()` look.js's reading of them, and
 * `files()` the pack's files. `edit` has changed(rows) for every edit (the settings' `from` too, by
 * settingsChanged()), putFiles(list) and dropFiles(paths) for files, and captureStage() → a promise
 * of { png } or { problem }. `picture(v)` draws a preview, `redraw(focus)` draws the tab again.
 */
export function createVariantsPanel({ el, btn, rows, settings, look, files, edit, picture, redraw, redrawSoon = redraw }) {
  let opened = null; // the row (object) whose editor is open
  let renaming = null; // the set whose name is being edited
  let removed = null; // { row, at }: the last variant removed, to put back
  let msg = null; // { text, ok, set }: what the last action did, shown after its set's variants (or at the end)
  let adding = false; // the new-set form is open
  let copying = false; // Add a variant is measuring the pack
  let draft = { name: "", picked: [], rename: "" }; // what the author typed or picked, kept across redraws
  const local = new Map(); // "i:field" → a problem caught before look.js (a set name)

  const say = (text, ok = true, set = null) => { msg = { text, ok, set }; };
  const said = () => el("p", { class: `c2-msg${msg.ok ? "" : " err"}`, role: "status", id: "l-vdone", textContent: msg.text });
  const commit = (focus) => { edit.changed(rows()); redraw(focus); };
  // Every file the panel adds goes through here: a path the pack format refuses (a variant whose
  // folder is under scripts/ or sounds/, say) is said, and nothing is put. True when put.
  // `given` files came from the author (or the stage), so their bytes are checked as Assets
  // uploads are; copies of the default's files are the pack's already.
  const put = (list, set, advice = "Choose a folder under assets/ for this variant.", given = true) => {
    const bad = list.map((f) => pathProblem(f.path)).find(Boolean);
    if (bad) { say(`${bad.message} ${advice}`, false, set); return false; }
    const wrong = given ? list.map((f) => fileProblem(f.path, f.data)).find(Boolean) : null;
    if (wrong) { say(wrong, false, set); return false; }
    // Names that come out the same ("A.png" and "a.png") would be one path twice: [files] can't hold that.
    const twice = list.find((f, n) => list.findIndex((g) => g.path === f.path) !== n);
    if (twice) { say(`Two of the files would both be ${twice.path}. Rename one and pick them again.`, false, set); return false; }
    edit.putFiles(list);
    return true;
  };
  // A field's change: redrawn once focus has gone where Tab or a click sent it (look-page's redrawSoon).
  const commitSoon = () => { edit.changed(rows()); redrawSoon(); };
  // A file picker as the page has them: a button-like label around a hidden input (its focus shows on the label).
  const chooser = (id, text, cls, label, multiple, onPick, accept = "") => {
    const input = el("input", { type: "file", id, class: "c2-file", multiple, ...(accept ? { accept } : {}), "aria-label": label });
    input.addEventListener("change", async () => {
      const list = await Promise.all([...(input.files ?? [])].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      if (list.length) onPick(list);
    });
    return el("label", { class: `${cls} c2-choose` }, text, input);
  };

  function column() {
    const col = el("div", { class: "c2-lkcol c2-lkvariants", "aria-labelledby": "l-var-h" },
      el("h2", { class: "c2-sub", id: "l-var-h", textContent: "Variants" }),
      el("p", { class: "c2-note", textContent: "Folders of art, sound or fonts the pack ships, in sets. The first of each set is its default; a file another variant lacks is the default's, under the same name. A variant setting picks one." }),
      el("p", { class: "c2-note", id: "l-var-note", textContent: "Once a variant is changed here, manifest.toml's [[variant]] tables are written afresh, so comments inside them aren't kept." }));
    const all = rows();
    if (all === null) {
      col.append(el("p", { class: "c2-msg err", textContent: "manifest.toml's variant isn't a list of tables, so the game loads this pack without variants. Starting again leaves the rest of the manifest, and the pack's files, as they are." }),
        btn("Start again with no variants", () => { edit.changed([]); redraw("l-addset"); }, { id: "l-vrestart" }));
      return col;
    }
    const problem = look().problems.find((p) => p.code.startsWith("variant_"));
    if (problem) {
      const where = /^variant\.(\d+)\./.exec(problem.where);
      col.append(el("p", { class: "c2-msg err", role: "status", id: "l-vmsg", textContent: `${problem.message} With this problem the game loads the pack without its variants${where ? "; it's marked on the variant below" : ""}. The pack still saves.` }));
    }
    for (const set of setsOf(all)) {
      col.append(setSection(set, problem));
      if (msg?.set === set) col.append(said());
    }
    if (!all.length) col.append(el("p", { class: "c2-note", textContent: "No variants yet. Add a set: its default is a folder of the pack's files, and each other variant changes some of them." }));
    col.append(addSetBox());
    if (removed) {
      col.append(el("p", { class: "c2-msg", role: "status" }, `Removed ${removed.row.name || removed.row.id}; its files stay in the pack. `,
        btn("Put it back", () => {
          const list = rows();
          list.splice(Math.min(removed.at, list.length), 0, removed.row);
          removed = null;
          commit("l-addset");
        }, { id: "l-vputback" })));
    }
    if (msg && !setsOf(all).includes(msg.set)) col.append(said());
    const lim = limitsText(all);
    col.append(el("p", { class: "c2-note", id: "l-vlimits", "data-kind": lim.warn ? "warn" : "", textContent: lim.text }));
    msg = null;
    return col;
  }

  function setSection(set, problem) {
    const all = rows();
    const list = setRows(all, set);
    const n = all.indexOf(list[0].row);
    const section = el("section", { class: "c2-lkvset", "aria-label": `Variant set ${set}` });
    if (renaming === set) {
      const input = el("input", { class: "c2-in", id: `l-vset-${n}`, value: draft.rename, "aria-label": `New name of set ${set}`, spellcheck: false });
      input.addEventListener("input", () => { draft.rename = input.value; });
      const bad = local.get(`${n}:set`);
      section.append(el("div", { class: "c2-lkvhead" }, input,
        btn("Rename", () => {
          draft.rename = input.value;
          const to = input.value.trim();
          if (to === set) { renaming = null; redraw(`l-vren-${n}`); return; }
          const problem = !KEY.test(to) ? "Use lowercase letters, digits or \"_\", starting with a letter (at most 24)."
            : setsOf(all).includes(to) ? `The pack already has a set called ${to}.` : "";
          if (problem) { local.set(`${n}:set`, problem); redraw(`l-vset-${n}`); return; }
          local.delete(`${n}:set`);
          // The settings are written afresh only when one picks from the set.
          const picked = renameSet(all, settings(), set, to);
          // A variant of the set waiting to be put back comes back under the new name.
          if (removed?.row?.set === set) removed.row.set = to;
          renaming = null;
          say(`Renamed set ${set} to ${to}${picked ? ", and the settings that pick from it" : ""}. Its folders keep their names.`, true, to);
          if (picked) edit.settingsChanged();
          commit(`l-vren-${n}`);
        }, { id: `l-vrenok-${n}`, class: "btn btn-primary btn-sm" }),
        btn("Cancel", () => { renaming = null; local.delete(`${n}:set`); redraw(`l-vren-${n}`); }, { id: `l-vrenno-${n}` })),
        ...(bad ? [el("p", { class: "c2-msg err", role: "status", textContent: bad })] : []));
    } else {
      section.append(el("div", { class: "c2-lkvhead" },
        el("h3", { class: "c2-lkgname", textContent: set }),
        btn("Rename set", () => { renaming = set; draft.rename = set; redraw(`l-vset-${n}`); }, { id: `l-vren-${n}`, class: "c2-lact" })));
    }
    const def = list[0].row;
    section.append(el("ul", { class: "c2-lkvlist" }, ...list.map(({ row, i }, k) => variantItem(row, i, k, list, def, problem))));
    const full = list.length >= LIMITS.perSet || all.length >= LIMITS.variants;
    const canCopy = ownFiles(def, all, files()).length > 0;
    section.append(el("div", { class: "c2-lkadd" },
      btn("Add a variant", async () => {
        // The limits are measured before anything changes; a second click meanwhile does nothing.
        if (copying) return;
        const made = newVariant(rows(), set, files());
        if (!made) return;
        copying = true;
        const before = JSON.stringify(rows());
        let over;
        try { over = await copyProblem({ files: await edit.packFiles(), copies: made.copies }); }
        catch (e) { over = `The pack couldn't be measured for the copy: ${e.message}`; }
        finally { copying = false; }
        if (over) { say(over, false, set); redraw(`l-vadd-${n}`); return; }
        // Measuring takes a moment: if the set changed meanwhile, this copy is no longer the one to add.
        const now = newVariant(rows(), set, files());
        if (JSON.stringify(rows()) !== before || !now || now.copies.length !== made.copies.length || now.copies.some((c, k) => c.path !== made.copies[k].path || c.data !== made.copies[k].data)) {
          say("The set changed while the copy was measured: press Add a variant again.", false, set);
          redraw(`l-vadd-${n}`);
          return;
        }
        if (!put(made.copies, set, "The default's files can't be copied there: keep the set's art under assets/ and its sounds under sounds/.", false)) { redraw(`l-vadd-${n}`); return; }
        const list2 = rows();
        const last = setRows(list2, set).at(-1).i;
        list2.splice(last + 1, 0, made.row);
        opened = made.row;
        say(`Added ${made.row.dir}, a copy of the default's ${plural(made.copies.length, "file")}. Replace the ones it changes; the copies left can go back to the default's.`, true, set);
        commit(`l-${last + 1}-vname`);
      }, { id: `l-vadd-${n}`, class: "btn btn-secondary btn-sm", disabled: full || !canCopy }),
      full ? el("span", { class: "c2-note", textContent: list.length >= LIMITS.perSet ? `A set has at most ${LIMITS.perSet} variants.` : `A pack has at most ${LIMITS.variants} variants.` })
        : canCopy ? el("span", { class: "c2-note", textContent: "A copy of the default's folder." })
          : el("span", { class: "c2-note", textContent: "The default's folder has no files to copy." })));
    return section;
  }

  function variantItem(row, i, k, list, def, problem) {
    const id = `l-${i}-v`;
    const mine = problem && new RegExp(`^variant\\.${i + 1}\\.`).test(problem.where) ? problem : null;
    const isOpen = opened === row;
    const fl = variantFiles(row, k === 0 ? null : def, files(), rows());
    const summary = k === 0 ? `The default: ${plural(fl.length, "file")}` : changesText(fl);
    const li = el("li", { class: `c2-lkvar${mine ? " c2-bad" : ""}${isOpen ? " c2-open" : ""}` },
      picture(row, "c2-lkvpic") ?? el("span", { class: "c2-lkvpic c2-lkvnone", "aria-hidden": "true" }),
      el("span", { class: "c2-lkvtext" },
        el("span", { class: "c2-lkvname", textContent: typeof row.name === "string" && row.name ? row.name : String(row.id ?? "A variant") }),
        el("code", { class: "c2-lkvdir", textContent: typeof row.dir === "string" ? row.dir : "" }),
        el("span", { class: "c2-lkvsum", textContent: summary })),
      k === 0 ? el("span", { class: "c2-lktag", textContent: "Default" }) : el("span", { class: "c2-lknotag" }),
      el("span", { class: "c2-lkvacts" },
        btn(isOpen ? "Done" : "Edit", () => { opened = isOpen ? null : row; redraw(isOpen ? `${id}edit` : `l-${i}-vname`); },
          { id: `${id}edit`, class: "c2-lact", "aria-expanded": isOpen ? "true" : "false", "aria-label": `${isOpen ? "Close" : "Edit"} ${row.name || row.id}` }),
        btn("↑", () => {
          if (!moveInSet(rows(), i, -1)) return;
          if (k === 1) newDefault(def, row, list);
          commit([`l-${list[k - 1].i}-vup`, `l-${list[k - 1].i}-vdown`]); // its ↑ is off once it is the default
        }, { id: `${id}up`, class: "c2-lact", disabled: k === 0, "aria-label": k === 1 ? `Make ${row.name || row.id} the default` : `Move ${row.name || row.id} up` }),
        btn("↓", () => {
          if (!moveInSet(rows(), i, 1)) return;
          if (k === 0) newDefault(row, list[1].row, list);
          commit([`l-${list[k + 1].i}-vdown`, `l-${list[k + 1].i}-vup`]); // its ↓ is off in the last place
        }, { id: `${id}down`, class: "c2-lact", disabled: k === list.length - 1, "aria-label": `Move ${row.name || row.id} down` }),
        btn("Remove", () => {
          const all = rows();
          removed = { row, at: i };
          all.splice(i, 1);
          if (opened === row) opened = null;
          if (k === 0 && list[1]) newDefault(row, list[1].row, list, true);
          commit("l-vputback");
        }, { id: `${id}remove`, class: "c2-lact", "aria-label": `Remove ${row.name || row.id}` })));
    if (mine) li.append(el("p", { class: "c2-msg err", role: "status", textContent: mine.message }));
    if (isOpen) li.append(editor(row, i, k, fl, mine));
    return li;
  }

  // A set's default changed: say so, and warn of the files the others took from the old one that
  // the new one's folder hasn't (they now find none). The move or removal still stands; ↑/↓ or
  // Put it back undoes it.
  function newDefault(prev, next, list, gone = false) {
    const lost = lostFallbacks(prev, next, list.map((x) => x.row).filter((r) => !gone || r !== prev), rows(), files());
    const who = next.name || next.id;
    if (lost.length) say(`${who} is the set's default now, but its folder lacks what the others took from ${prev.name || prev.id}: ${lostText(lost)}. Add those files to ${who}, or put the default back.`, false, next.set);
    else if (!removed || removed.row !== prev) say(`${who} is the set's default now: the others fall back to its files.`, true, next.set);
  }

  function vfield(i, f, label, control, problem) {
    const bad = problem && problem.where === `variant.${i + 1}.${f}` ? problem.message : "";
    control.setAttribute?.("aria-invalid", bad ? "true" : "false");
    control.setAttribute?.("aria-describedby", `l-${i}-v${f}-hint`);
    return el("div", { class: "c2-field" },
      el("div", { class: "c2-irow" }, el("label", { class: "c2-ik", htmlFor: control.id, textContent: label }), control),
      el("p", { class: `c2-msg${bad ? " err" : ""}`, id: `l-${i}-v${f}-hint`, role: "status", textContent: bad || VARIANT_HELP[f] }));
  }

  function editor(row, i, k, fl, problem) {
    const text = (f, opts = {}) => {
      const input = el("input", { class: "c2-in", id: `l-${i}-v${f}`, value: typeof row[f] === "string" ? row[f] : "", spellcheck: false, ...opts });
      input.addEventListener("change", () => {
        const v = input.value;
        if (f === "description" && v === "") delete row.description;
        else if (f === "id") {
          const was = row.id;
          row.id = v.trim();
          // The settings that name it follow, unless another variant of the set still has the old id.
          // ...and not onto an id the set already has (look.js then says it's taken).
          const kept = rows().some((r) => r !== row && r?.set === row.set && r.id === was);
          const taken = rows().some((r) => r !== row && r?.set === row.set && r.id === row.id);
          if (typeof was === "string" && was !== row.id && !kept && !taken && renameId(settings(), row.set, was, row.id)) {
            say(`The settings that named ${was} now name ${row.id}.`, true, row.set);
            edit.settingsChanged();
          }
        } else row[f] = v;
        commitSoon();
      });
      return input;
    };
    const folders = foldersOf(files());
    const dir = el("select", { class: "c2-in", id: `l-${i}-vdir` },
      ...[...new Set([row.dir, ...folders])].filter((d) => typeof d === "string").map((d) => el("option", { value: d, textContent: d, selected: d === row.dir })));
    dir.addEventListener("change", () => { row.dir = dir.value; commitSoon(); });
    const pngs = files().map((f) => f.path).filter((p) => p.endsWith(".png"));
    const mineFirst = [...pngs.filter((p) => p.startsWith(`${row.dir}/`)), ...pngs.filter((p) => !p.startsWith(`${row.dir}/`))];
    const preview = el("select", { class: "c2-in", id: `l-${i}-vpreview` },
      el("option", { value: "", textContent: "None", selected: !row.preview }),
      ...[...new Set([...(typeof row.preview === "string" && row.preview ? [row.preview] : []), ...mineFirst])].map((p) => el("option", { value: p, textContent: p, selected: p === row.preview })));
    preview.addEventListener("change", () => {
      if (preview.value) row.preview = preview.value; else delete row.preview;
      commitSoon();
    });
    const shotPath = `${row.dir}/preview.png`;
    // The preview goes in the variant's folder, so that folder must take a PNG (assets/, not scripts/ or sounds/).
    const shotBad = typeof row.dir !== "string" || !row.dir ? "Choose the variant's folder first: the preview is saved in it."
      : pathProblem(shotPath) ? `A preview can't go in ${row.dir}: ${pathProblem(shotPath).message}`
        : "";
    const putPreview = (data, how) => {
      if (shotBad) { say(shotBad, false, row.set); redraw(`l-${i}-vpreview`); return; }
      if (!put([{ path: shotPath, data }], row.set)) { redraw(`l-${i}-vpreview`); return; }
      row.preview = shotPath;
      say(`${how} as ${shotPath}.`, true, row.set);
      commit(`l-${i}-vpreview`);
    };
    const pick = chooser(`l-${i}-vpickpic`, "Pick an image", "btn btn-secondary btn-sm", `A preview image for ${row.name || row.id}`, false, ([f]) => {
      if (!/\.png$/i.test(f.name)) { say(`${f.name} isn't a PNG: a preview is a .png file.`, false, row.set); redraw(`l-${i}-vpickpic`); return; }
      putPreview(f.data, `Saved ${f.name}`);
    }, "image/png");
    const shot = btn("Use the stage", async () => {
      let r;
      try { r = await edit.captureStage(); } catch { r = { problem: "The stage's frame couldn't be read: try again while it runs." }; }
      if (r.png) putPreview(r.png, "Saved the stage's frame");
      else { say(r.problem, false, row.set); redraw(`l-${i}-vshot`); }
    }, { id: `l-${i}-vshot`, class: "btn btn-secondary btn-sm" });
    const box = el("div", { class: "c2-lkvedit" },
      vfield(i, "id", "Id", text("id"), problem),
      vfield(i, "name", "Name", text("name"), problem),
      vfield(i, "description", "Description", text("description", { placeholder: "None" }), problem),
      vfield(i, "dir", "Folder", dir, problem),
      vfield(i, "preview", "Preview", preview, problem),
      el("div", { class: "c2-lkadd" }, pick, shot,
        el("span", { class: "c2-note", textContent: `Either is saved as ${shotPath}.` })));
    box.append(filesBox(row, i, k, fl));
    return box;
  }

  function filesBox(row, i, k, fl) {
    const box = el("div", { class: "c2-lkvfiles", "aria-label": `Files of ${row.name || row.id}` },
      el("h4", { class: "c2-lkgname", textContent: k === 0 ? "Its files: every variant of the set falls back to them" : "Its files, against the default's" }));
    const ownCount = fl.filter((x) => x.status !== "default").length;
    const word = { own: "", changed: "Changed", same: "Same as the default's", only: "Only in this variant", default: "The default's" };
    box.append(el("ul", { class: "c2-lkvflist" }, ...fl.map((x, n) => {
      const acts = [];
      if (x.status === "same" || x.status === "changed") {
        acts.push(btn("Use the default's", () => {
          edit.dropFiles([x.path]);
          // Its preview, when that was the file, is the default's now: a preview must be a file of the pack.
          if (row.preview === x.path) row.preview = x.defPath;
          say(`${x.name} is now the default's.`, true, row.set);
          commit([`l-${i}-vfile-${n}`, `l-${i}-vrep-${n}`]); // the file is the default's now: its Replace
        }, { id: `l-${i}-vfile-${n}`, class: "c2-lact", disabled: ownCount <= 1, title: ownCount <= 1 ? "A variant's folder needs one file at least" : "", "aria-label": `Use the default's ${x.name}` }));
      }
      if (x.status !== "only" && x.status !== "own") {
        acts.push(chooser(`l-${i}-vrep-${n}`, "Replace", "c2-lact", `Replace ${x.name} in ${row.name || row.id}`, false, ([f]) => {
            if (!put([{ path: x.path, data: f.data }], row.set)) { redraw(`l-${i}-vrep-${n}`); return; }
            say(`Replaced ${x.name} in ${row.name || row.id} with ${f.name}.`, true, row.set);
            commit(`l-${i}-vrep-${n}`);
          }));
      }
      return el("li", {},
        el("span", { class: "c2-lkvfname" }, el("code", { textContent: x.name }), x.status === "own" ? null : el("span", { class: `c2-lkvst c2-lkv-${x.status}`, textContent: word[x.status] })),
        acts.length ? el("span", { class: "c2-lkvfacts" }, ...acts) : null);
    })));
    box.append(el("div", { class: "c2-lkadd" },
      chooser(`l-${i}-vaddf`, "Add files", "btn btn-secondary btn-sm", `Add files to ${row.name || row.id}`, true, (list) => {
        const adds = [];
        for (const f of list) {
          const path = `${row.dir}/${safeName(f.name)}`;
          const bad = pathProblem(path);
          if (bad) { say(bad.message, false, row.set); redraw(`l-${i}-vaddf`); return; }
          adds.push({ path, data: f.data });
        }
        if (!put(adds, row.set)) { redraw(`l-${i}-vaddf`); return; }
        say(`Added ${plural(adds.length, "file")} to ${row.dir}${k === 0 ? "" : ": the other variants of the set fall back to the default's, not these"}.`, true, row.set);
        commit(`l-${i}-vaddf`);
      }),
      el("span", { class: "c2-note", textContent: k === 0 ? "A file named as one here replaces it in the folder." : "Name a file as the default's to change it." })));
    return box;
  }

  function addSetBox() {
    const all = rows();
    const full = setsOf(all).length >= LIMITS.sets || all.length >= LIMITS.variants;
    if (!adding) {
      return el("div", { class: "c2-lkadd" },
        btn("Add a set", () => { adding = true; redraw("l-newset"); }, { id: "l-addset", class: "btn btn-secondary btn-sm", disabled: full }),
        full ? el("span", { class: "c2-note", textContent: all.length >= LIMITS.variants ? `A pack has at most ${LIMITS.variants} variants.` : `A pack has at most ${LIMITS.sets} sets.` }) : null);
    }
    const name = el("input", { class: "c2-in", id: "l-newset", value: draft.name, placeholder: "banner", spellcheck: false, "aria-describedby": "l-newset-hint" });
    name.addEventListener("input", () => { draft.name = name.value; });
    const pickedText = () => (draft.picked.length ? `${plural(draft.picked.length, "file")}: ${draft.picked.map((f) => f.name).join(", ")}` : "No files picked.");
    const chosen = el("span", { class: "c2-note", id: "l-newset-files", textContent: pickedText() });
    const pick = chooser("l-newset-pick", "Pick the default's files", "btn btn-secondary btn-sm", "The new set's default files", true, (list) => {
      draft.picked = list;
      chosen.textContent = pickedText();
    });
    const bad = local.get("new:set");
    return el("div", { class: "c2-lkvnew", role: "group", "aria-labelledby": "l-newset-h" },
      el("h3", { class: "c2-lkgname", id: "l-newset-h", textContent: "A new set" }),
      el("div", { class: "c2-field" }, el("div", { class: "c2-irow" }, el("label", { class: "c2-ik", htmlFor: "l-newset", textContent: "Set name" }), name),
        el("p", { class: `c2-msg${bad ? " err" : ""}`, id: "l-newset-hint", role: "status", textContent: bad || "Lowercase letters, digits and _, starting with a letter; at most 24. A variant setting picks from it by this name." })),
      el("div", { class: "c2-lkadd" }, pick, chosen),
      el("div", { class: "c2-lkadd" },
        btn("Add the set", () => {
          draft.name = name.value;
          const made = newSet(rows(), name.value.trim(), draft.picked, files());
          if (made.problem) { local.set("new:set", made.problem); redraw("l-newset"); return; }
          local.delete("new:set");
          if (!put(made.files, made.row.set)) { redraw("l-newset"); return; }
          adding = false;
          draft = { ...draft, name: "", picked: [] };
          rows().push(made.row);
          say(`Added set ${made.row.set}: its default is ${made.row.dir}, with ${plural(made.files.length, "file")}.`, true, made.row.set);
          commit(`l-vadd-${rows().length - 1}`);
        }, { id: "l-newset-ok", class: "btn btn-primary btn-sm" }),
        btn("Cancel", () => { adding = false; draft = { ...draft, name: "", picked: [] }; local.delete("new:set"); redraw("l-addset"); }, { id: "l-newset-no" })));
  }

  return {
    column,
    /** Forgets the panel's state, for another pack. */
    reset() { opened = null; renaming = null; removed = null; msg = null; adding = false; draft = { name: "", picked: [], rename: "" }; local.clear(); },
  };
}
