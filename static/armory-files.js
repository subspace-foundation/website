/* My Armory's files (website#145, #296): maps, tilesets, graphics, banners and map objects an
   account keeps, in the page's sections (armory-wear.js SECTIONS): graphics by the sheet they stand
   in for, a group per sheet with the stock one first. armory.js mounts this with the page's own
   helpers and `ctx.wear` (armory-sets.js: badges, wearing, sets, Watch it fly); the Foundry uses
   `fileWords` for its shared files.

   Upload says what a file is in the browser (sheet-preview.js, the service's own rules) before it
   is sent, and asks which stock sheet a graphic stands in for only where its size fits several.
   Each card shows a preview drawn from the file's bytes, read on the site's own origin
   (/api/me/armory/{id}/file). A map can go to an arena you own (the zone's set_arena_map, given
   the file's /a/ address, hash and size) or open in the map editor. Text from the service is only
   ever set as textContent. */

import { api, messageFor, dateWords } from "./account.js";
import { armoryMessage } from "./armory-api.js";
import { FILE_KINDS, kindOf, detect, sizeProblem, sheetNamed, bytesWords, preview, readBmpRgba } from "./sheet-preview.js";
import { myArenas } from "./map/arena-send.js";
import { SECTIONS, KINDS, kindsIn, sectionOf, sectionNamed, slotOf, labHref } from "./armory-wear.js";

/** The sections that list files, and the sheet groups in each (`ship` for the ships). */
export const FILE_SECTIONS = Object.freeze(SECTIONS.filter((s) => s.id !== "sets" && s.id !== "modes")
  .map((s) => Object.freeze({ ...s, slots: s.id === "ships" ? ["ship"] : s.group ? kindsIn(s.group) : null })));
/** Whether the page lists an item of this kind as a file. */
export const isFile = (item) => !!item && item.kind !== "mode" && !!sectionOf(item);

export const EDITOR_PATH = "/create/map/";
export const STANDARD_TILESET = "/create/map/tiles.bm2";
/** Whether file items show Rename (PATCH /api/me/armory/{id}, site-service#55). On; mount's
    env.renameFiles can turn it off. */
export const RENAME_FILES = true;
/** Where a map of yours opens in the map editor. */
export const editorHref = (id) => `${EDITOR_PATH}?${new URLSearchParams({ armory: id })}`;

/** The name a file saves under on your computer: its name, with its kind's extension. */
export function saveName(item) {
  const ext = /\.([a-z0-9]{2,4})$/i.exec(String(item.file || ""));
  const e = ext ? ext[1].toLowerCase() : item.kind === "map" ? "lvl" : "bmp";
  const base = String(item.name || item.kind || "file").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").trim() || "file";
  return `${base}.${e}`;
}

/** What a refused rename says: the service's reason for a name it won't take, else the Armory's
    words for a file. */
export function renameMessage(r) {
  if (r && r.error && r.error.code === "invalid_item") {
    return r.error.message ? `The service refused the name: ${r.error.message}` : "The service refused the name.";
  }
  return armoryMessage({ ...r, file: true });
}

/** A list in words: "a", "a or b", "a, b or c". */
export const orWords = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`);

/** "a" or "an" before a word. */
export const an = (word) => (/^[aeiou]/i.test(String(word)) ? "an" : "a");

/** A file card's line: who made it, what it is, its size and when it changed (or was shared). */
export function fileWords(item, { shared = false } = {}) {
  const k = kindOf(item.kind);
  const sheet = item.kind === "graphic" && item.sheet ? `${an(item.sheet)} ${item.sheet} graphic` : k ? `a ${k.one}` : "";
  const when = shared ? (item.shared_at ? `shared ${dateWords(item.shared_at)}` : "") : item.updated_at ? `changed ${dateWords(item.updated_at)}` : "";
  return [`Made by ${item.made_by}`, sheet, typeof item.size === "number" ? bytesWords(item.size) : "", when].filter(Boolean).join(" · ");
}

/** A file's name from its file name: no folder, no extension, at most `max` characters. */
export function nameFromFile(fileName, max = 48) {
  const base = String(fileName || "").split(/[\\/]/).pop().replace(/\.[^.]*$/, "").trim();
  return [...(base || "file")].slice(0, max).join("");
}

/** The standard tileset's pixels, read once per page; null when it can't be. */
export function standardTileset(fetchImpl) {
  let p = null;
  return () => (p ||= fetchImpl(STANDARD_TILESET, { credentials: "same-origin" })
    .then(async (r) => (r.ok ? readBmpRgba(new Uint8Array(await r.arrayBuffer())) : null))
    .catch(() => null));
}

/** Previews, a few at a time, so a long list doesn't read every file at once. */
export function previewQueue(n = 3) {
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < n && waiting.length) {
      const job = waiting.shift();
      running++;
      Promise.resolve().then(job).catch(() => {}).finally(() => { running--; next(); });
    }
  };
  return (job) => { waiting.push(job); next(); };
}

/** A preview box that fills itself: `bytesOf()` resolves to { ok, bytes }. */
export function previewBox(doc, item, bytesOf, { queue, tileset, decodePng } = {}) {
  const box = doc.createElement("div");
  box.className = `am-pv am-pv-${item.kind}`;
  const wait = doc.createElement("p");
  wait.className = "pv-none";
  wait.textContent = "Drawing the preview…";
  box.append(wait);
  const job = async () => {
    const r = await bytesOf();
    if (!r || !r.ok) { wait.textContent = "Can't preview this file."; return; }
    const ts = item.kind === "map" && tileset ? await tileset() : null;
    const label = `${kindOf(item.kind) ? kindOf(item.kind).one : "file"} ${item.name}`;
    box.replaceChildren(await preview(doc, item.kind, r.bytes, { sheet: item.sheet || "", tileset: ts, decodePng, label: `Preview of the ${label}` }));
  };
  (queue || ((j) => j()))(job);
  return box;
}

/** Mounts the file sections in `ctx.home` (My Armory). `ctx`: { doc, fetchImpl, client, el, say,
    button, out, sharing, download, readBytes, names(), limits(), msg }. Returns { show(items) }. */
export function mountFiles(ctx) {
  const { doc, fetchImpl, client, el, say, button, out, download, readBytes } = ctx;
  const home = ctx.home;
  const queue = previewQueue(3);
  const tileset = standardTileset(fetchImpl);
  let files = [];
  const sections = new Map();
  // a file's bytes, read once per page and version: the page draws again after each wear or set change
  const read = new Map();
  const bytesOf = (item) => {
    const key = `${item.id}:${item.sha256 || item.updated_at || ""}`;
    if (!read.has(key)) read.set(key, client.fileBytes(item.id).then((r) => { if (!r || !r.ok) read.delete(key); return r; }));
    return read.get(key);
  };

  // --- the upload: one picker for every kind
  const up = el("section", "set-sec am-upload");
  up.setAttribute("aria-labelledby", "am-up-h");
  const upHead = el("div", "sec-head");
  const upH = el("h2", "h2", "Files");
  upH.id = "am-up-h";
  const total = el("span", "aside num am-files-count");
  upHead.append(upH, total);
  const upHint = el("p", "hint", "Ships and graphics (a BMP or PNG the size of a stock sheet, like ship1 or bombs), banners (a 12×8 BMP), tilesets (a 304×160 BMP) and maps (.lvl). Pick a file and the Armory says what it is and where it goes before it keeps it.");
  const pickLabel = el("label", "btn btn-secondary", "Upload a file");
  const input = el("input", "sr-only");
  input.type = "file";
  input.id = "am-upfile";
  input.setAttribute("accept", ".lvl,.bmp,.bm2,.png,image/bmp,image/png");
  pickLabel.append(input);
  const form = el("div", "am-upform");
  const upMsg = el("p", "formmsg");
  upMsg.id = "am-up-msg";
  upMsg.setAttribute("role", "status");
  up.append(upHead, upHint, pickLabel, form, upMsg);
  home.append(up);

  for (const k of FILE_SECTIONS) {
    const sec = el("section", "set-sec am-files");
    sec.dataset.sec = k.id;
    const h = el("h2", "h2", k.label);
    h.id = `am-${k.id}-h`;
    sec.setAttribute("aria-labelledby", h.id);
    const head = el("div", "sec-head");
    const n = el("span", "aside num");
    head.append(h, n);
    const empty = el("p", "hint", `No ${k.label.toLowerCase()} yet.`);
    const list = el(k.slots ? "div" : "ul", k.slots ? "am-groups" : "am-list am-filelist");
    list.id = `am-${k.id}-list`;
    sec.append(head, empty, list);
    home.append(sec);
    sections.set(k.id, { sec, n, empty, list });
  }

  /** One sheet's group: its name, where to make one, the stock sheet, then yours. */
  function group(slot, mine) {
    const g = el("section", "am-group");
    g.dataset.slot = slot;
    const head = el("div", "am-gtop");
    const lab = el("a", "link am-lab", "Make one in the Ship Lab");
    lab.href = labHref(slot);
    if (slot === "ship") {
      // the section is the group: no second "Ships" heading
      g.setAttribute("aria-labelledby", "am-ships-h");
      head.append(lab);
    } else {
      const h = el("h3", "h3 am-ghead", KINDS[slot].label);
      h.id = `am-g-${slot}`;
      g.setAttribute("aria-labelledby", h.id);
      head.append(h, lab);
    }
    const list = el("ul", "am-list am-filelist am-grid");
    const first = ctx.wear && slot !== "ship" ? ctx.wear.defaultCard(slot) : null;
    list.append(...[first, ...mine.map(card)].filter(Boolean));
    g.append(head, ...(ctx.wear ? ctx.wear.groupExtras(slot, mine) : []), list);
    return g;
  }

  function render() {
    const lim = ctx.limits();
    const bytes = files.reduce((s, f) => s + (f.size || 0), 0);
    total.textContent = `${files.length} of ${lim.files} files · ${bytesWords(bytes)} of ${bytesWords(lim.file_bytes)}`;
    for (const k of FILE_SECTIONS) {
      const s = sections.get(k.id);
      const mine = files.filter((f) => sectionOf(f) === k.id);
      s.n.textContent = mine.length ? String(mine.length) : "";
      if (k.slots) {
        // a sheet's group shows when you have one of it, or always where the stock one can be worn
        const groups = k.slots.map((slot) => [slot, mine.filter((f) => (slot === "ship" ? true : slotOf(f) === slot))])
          .filter(([slot, list]) => list.length || (ctx.wear && slot !== "ship"));
        s.empty.hidden = mine.length > 0 || groups.length > 0;
        s.list.replaceChildren(...groups.map(([slot, list]) => group(slot, list)));
      } else {
        s.empty.hidden = mine.length > 0;
        s.list.replaceChildren(...mine.map(card));
      }
    }
    if (ctx.onRender) ctx.onRender(files);
  }

  function card(item) {
    const li = el("li", "am-card am-filecard");
    const note = el("p", "formmsg am-note");
    note.setAttribute("role", "status");
    li.dataset.item = item.id;
    const pv = previewBox(doc, item, () => bytesOf(item), { queue, tileset, decodePng: ctx.decodePng });
    const words = el("div", "am-fwords");
    const wear = ctx.wear ? ctx.wear.cardBits(item, note) : null;
    words.append(el("h3", "am-name", item.name), ...(wear ? wear.badges : []), el("p", "am-meta", fileWords(item)), ...(wear ? wear.lines : []));
    const top = el("div", "am-ftop");
    top.append(pv, words);
    const acts = el("div", "acts am-acts");
    const extra = el("div", "am-extra");
    if (item.kind === "map") {
      const add = button("Add to my arena");
      add.className = "btn btn-primary btn-sm";
      add.addEventListener("click", () => addToArena(item, extra, note));
      const edit = el("a", "btn btn-secondary btn-sm", "Open in the map editor");
      edit.href = editorHref(item.id);
      acts.append(add, edit);
    }
    if (wear) acts.append(...wear.buttons);
    const shareBits = ctx.sharing(item, acts, note);
    const dl = button("Download");
    const rn = ctx.renameFiles ? button("Rename") : null;
    const del = button("Delete");
    acts.append(...[dl, rn, del].filter(Boolean));
    li.append(top, ...shareBits, acts, extra, note);

    dl.addEventListener("click", async () => {
      dl.disabled = true;
      const r = await client.fileBytes(item.id);
      dl.disabled = false;
      if (out(r)) return;
      if (!r.ok) { say(note, armoryMessage({ ...r, file: true })); return; }
      download({ name: saveName(item), bytes: r.bytes, type: "application/octet-stream" });
      say(note, "");
    });
    if (rn) rn.addEventListener("click", () => renameForm(item, extra, note));
    del.addEventListener("click", () => {
      const sure = el("div", "am-sure");
      sure.append(el("p", "", `Delete ${item.name}? It goes from your Armory for good${item.shared ? ", and from the Foundry" : ""}; download it first to keep a copy. An arena already using it keeps its own copy.`));
      const yes = el("button", "btn btn-secondary btn-sm am-danger", "Delete it");
      yes.type = "button";
      const no = button("Keep it");
      no.addEventListener("click", () => extra.replaceChildren());
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        const r = await client.remove(item.id);
        yes.disabled = false;
        if (out(r)) return;
        if (!r.ok && r.error.code !== "no_such_item") { say(note, armoryMessage({ ...r, file: true })); return; }
        files = files.filter((x) => x !== item);
        render();
        say(ctx.msg, `Deleted ${item.name}.`, "ok");
      });
      const row = el("div", "acts");
      row.append(yes, no);
      sure.append(row);
      extra.replaceChildren(sure);
    });
    return li;
  }

  function renameForm(item, extra, note) {
    const lim = ctx.limits();
    const f = el("form", "acct-form am-rename");
    f.setAttribute("novalidate", "");
    const id = `am-rn-${item.id}`;
    const label = el("label", "sr-only", `New name for ${item.name}`);
    label.setAttribute("for", id);
    const i = el("input", "input");
    i.id = id;
    i.value = item.name;
    i.setAttribute("maxlength", String(lim.name_chars));
    i.setAttribute("autocomplete", "off");
    const ok = el("button", "btn btn-primary btn-sm", "Save name");
    ok.type = "submit";
    const cancel = button("Cancel");
    cancel.addEventListener("click", () => { extra.replaceChildren(); say(note, ""); });
    f.append(label, i, ok, cancel);
    extra.replaceChildren(f);
    i.focus?.();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = i.value.trim();
      if (!name) { say(note, "A file needs a name."); return; }
      if ([...name].length > lim.name_chars) { say(note, `At most ${lim.name_chars} characters.`); return; }
      if (name === item.name) { extra.replaceChildren(); return; }
      ok.disabled = true;
      const r = await client.rename(item.id, name);
      ok.disabled = false;
      if (out(r)) return;
      if (!r.ok) { say(note, renameMessage(r)); return; }
      const shared = item.shared && item.shared.state === "shared";
      Object.assign(item, r.data && typeof r.data === "object" ? r.data : {}, { name });
      render();
      say(ctx.msg, `Renamed to ${name}.${shared ? " The Foundry shows the old name until you share it again." : ""}`, "ok");
    });
  }

  /** Add to my arena: pick one of your open arenas, and the zone puts the map in it. */
  async function addToArena(item, extra, note) {
    extra.replaceChildren(el("p", "hint", "Reading your arenas…"));
    const mine = await myArenas(fetchImpl);
    if (mine.error) {
      if (out({ error: mine.error })) return;
      extra.replaceChildren(el("p", "hint", `Your arenas could not be read: ${messageFor({ ok: false, error: mine.error })}`));
      return;
    }
    if (!mine.arenas.length) {
      const p = el("p", "hint", "You have no open arena in a linked zone yet. Open one on ");
      const a = el("a", "link", "My zones");
      a.href = "/zones/";
      p.append(a, ".");
      extra.replaceChildren(p);
      return;
    }
    const box = el("div", "am-sure am-toarena");
    const id = `am-ar-${item.id}`;
    const l = el("label", "", `Put ${item.name} in`);
    l.setAttribute("for", id);
    const pick = el("select", "select");
    pick.id = id;
    mine.arenas.forEach((a, n) => { const o = el("option", "", `${a.arena} · ${a.zone}`); o.value = String(n); pick.append(o); });
    const sw = el("span", "select-wrap");
    sw.append(pick);
    const go = el("button", "btn btn-primary btn-sm", "Use this map");
    go.type = "button";
    const no = button("Cancel");
    no.addEventListener("click", () => extra.replaceChildren());
    const row = el("div", "acts");
    row.append(go, no);
    box.append(l, sw, el("p", "hint", "The arena's players see the new map after its next restart."), row);
    extra.replaceChildren(box);
    go.addEventListener("click", async () => {
      const a = mine.arenas[+pick.value];
      if (!a || !item.url || !item.sha256) { say(note, "This map has no address to give the zone. Reload the page and try again."); return; }
      go.disabled = true;
      say(note, "Asking the zone… It fetches and checks the map, which can take a little while.", "info");
      const r = await api(`/api/me/zones/${encodeURIComponent(a.zoneId)}/ops`, {
        method: "POST", body: { op: "set_arena_map", args: { name: a.arena, file: "map.lvl", url: item.url, sha256: item.sha256, size: item.size } },
      }, fetchImpl);
      go.disabled = false;
      if (out(r)) return;
      if (!r.ok) { say(note, `${a.arena} kept its map: ${messageFor(r)}`); return; }
      extra.replaceChildren();
      say(note, `${item.name} is ${a.arena}'s map now.`, "ok");
    });
  }

  // --- upload
  input.addEventListener("change", async () => {
    const f = input.files && input.files[0];
    input.value = "";
    form.replaceChildren();
    say(upMsg, "");
    if (!f) return;
    let bytes;
    try { bytes = await readBytes(f); } catch { say(upMsg, "The file could not be read."); return; }
    const got = detect(bytes);
    if (got.problem) { say(upMsg, `${f.name}: ${got.problem}`); return; }
    const big = sizeProblem(got, bytes.length);
    if (big) { say(upMsg, `${f.name}: ${big}`); return; }
    const lim = ctx.limits();
    if (files.length >= lim.files) { say(upMsg, armoryMessage({ error: { code: "armory_full" }, file: true })); return; }
    uploadForm(f, bytes, got);
  });

  function uploadForm(f, bytes, got) {
    const k = kindOf(got.kind);
    const lim = ctx.limits();
    const fm = el("form", "acct-form am-upfields");
    fm.setAttribute("novalidate", "");
    const what = got.kind === "graphic" && got.sheets.length === 1 ? `${an(got.sheets[0])} ${got.sheets[0]} graphic` : `a ${k.one}`;
    fm.append(el("p", "", `${f.name} is ${what}${got.width ? ` (${got.width}×${got.height})` : ""}, ${bytesWords(bytes.length)}.`));
    const pv = el("div", `am-pv am-pv-${got.kind}`);
    fm.append(pv);
    const field = (labelText, control, hint) => {
      const w = el("div", "field");
      const l = el("label", "", labelText);
      l.setAttribute("for", control.id);
      if (control.tagName === "SELECT") { const sw = el("span", "select-wrap"); sw.append(control); w.append(l, sw); } else w.append(l, control);
      if (hint) w.append(el("p", "hint", hint));
      fm.append(w);
    };
    let sheet = null;
    if (got.kind === "graphic" && got.sheets.length > 1) {
      sheet = el("select", "select");
      sheet.id = "am-up-sheet";
      const none = el("option", "", "Pick one");
      none.value = "";
      sheet.append(none);
      for (const s of got.sheets) { const o = el("option", "", s); o.value = s; sheet.append(o); }
      field("Which graphic is it?", sheet, `A ${got.width}×${got.height} image can stand in for ${orWords(got.sheets)}: say which, so it shows the right frames.`);
    }
    const name = el("input", "input");
    name.id = "am-up-name";
    name.value = nameFromFile(f.name, lim.name_chars);
    name.setAttribute("maxlength", String(lim.name_chars));
    name.setAttribute("autocomplete", "off");
    field("Name", name);
    const names = ctx.names();
    let by = null;
    if (names.length > 1) {
      by = el("select", "select");
      by.id = "am-up-by";
      for (const n of names) { const o = el("option", "", n); o.value = n; by.append(o); }
      field("Made by", by, "Which of your pilots made it. The Foundry shows this name if you share it.");
    }
    const keep = el("button", "btn btn-primary btn-sm", `Keep this ${k.one}`);
    keep.type = "submit";
    const cancel = button("Cancel");
    cancel.addEventListener("click", () => { form.replaceChildren(); say(upMsg, ""); });
    const row = el("div", "acts");
    row.append(keep, cancel);
    fm.append(row);
    form.replaceChildren(fm);
    const draw = async () => {
      const s = sheet ? sheet.value || got.sheets[0] : got.sheets ? got.sheets[0] : "";
      const ts = got.kind === "map" ? await tileset() : null;
      pv.replaceChildren(await preview(doc, got.kind, bytes, { sheet: s, tileset: ts, decodePng: ctx.decodePng, label: `Preview of ${f.name}` }));
    };
    draw();
    if (sheet) sheet.addEventListener("change", draw);

    fm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const n = name.value.trim();
      if (!n) { say(upMsg, "A file needs a name."); return; }
      if ([...n].length > lim.name_chars) { say(upMsg, `At most ${lim.name_chars} characters.`); return; }
      if (sheet && !sheetNamed(sheet.value)) { say(upMsg, "Say which graphic it is first."); return; }
      const madeBy = (by && by.value) || names[0];
      if (!madeBy) { say(upMsg, "Add a pilot name to your account first: a file is credited to one."); return; }
      keep.disabled = true;
      say(upMsg, `Keeping ${n}…`, "info");
      const r = await client.uploadFile(got.kind, bytes, { name: n, madeBy, sheet: sheet ? sheet.value : "" });
      keep.disabled = false;
      if (out(r)) return;
      if (!r.ok) { say(upMsg, armoryMessage({ ...r, file: true })); return; }
      files.unshift(r.data);
      form.replaceChildren();
      render();
      const sec = sectionNamed(sectionOf(r.data) || "");
      say(upMsg, `Kept ${n} in ${sec ? sec.label : k.many}.`, "ok");
    });
  }

  return { show(items) { files = items.filter(isFile); render(); }, render, files: () => files };
}
