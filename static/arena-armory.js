/* This arena's armory: the game's stock sheets (ships, bombs, bullets, explosions, the flag and so on)
   replaced for everyone in the arena, through a level file (website#338).

   The route is the one every zone already has: an arena's level files replace stock sheets for
   everyone in it (pack-format "Stock sheets", from the zone's level files). A client takes a level
   file's file named after a sheet (`ship3.bm2`, `bombs.bm2`; the extension is not read, and a .bm2 may
   hold a BMP or a PNG) as that sheet's replacement. So the part builds one level file, armory.lvz, with
   one file per slot replaced, and puts it on the arena with add_arena_file after the same upload check
   as any level file. Putting it on again replaces the arena's armory.lvz, never a second one beside
   it; Reset to stock removes it.

   Each slot's image comes from the pilot's Armory (its graphics of that sheet) or an upload, and must
   be the sheet's exact size, as the client takes it (sheet-preview.js reads its size). The built file
   must fit the zone's level file size; it is shown before it is added. A copy is kept in Your LVZ, so
   its slots open here again next time (the zone link names an arena's files but doesn't send them).
   Text from the zone, the Armory and files is only ever set as textContent. */

import { Lvz } from "./lvz/lvz.js";
import { detect, sheetNamed } from "./sheet-preview.js";
import { armory, armoryMessage } from "./armory-api.js";
import { lvzItems, keptCopy } from "./lvz/studio-data.js";
import { pilotName } from "./map/library.js";
import { SITE_MAX } from "./uploads.js";
import { restartOffer } from "./arena-look.js";
import { bytesWords } from "./zone-owner.js";

/** The level file the armory is. */
export const ARMORY_FILE = "armory.lvz";

/** The sheets a level file can replace, in the order the part shows them, with their words: ships
    one by one, the eight together, then weapons, explosions and the rest (as clients take them:
    oss-client game/art.rs OVERRIDABLE, and the pack format's stock sheet table). */
export const SLOTS = Object.freeze([
  ["ship1", "Warbird"], ["ship2", "Javelin"], ["ship3", "Spider"], ["ship4", "Leviathan"],
  ["ship5", "Terrier"], ["ship6", "Weasel"], ["ship7", "Lancaster"], ["ship8", "Shark"],
  ["ships", "All eight ships, on one sheet"],
  ["bullets", "Bullets"], ["bombs", "Bombs"], ["mines", "Mines"], ["shrapnel", "Shrapnel"],
  ["rocket", "Rocket"], ["repel", "Repel"], ["empburst", "EMP burst"], ["powerb", "Power ball"],
  ["explode0", "Small explosion"], ["explode1", "Explosion"], ["explode2", "Big explosion"],
  ["warp", "Warp"], ["exhaust", "Exhaust"], ["trail", "Trail"], ["shield", "Shield"], ["super", "Super"],
  ["prizes", "Prizes"], ["flag", "Flag"], ["goal", "Goal"], ["warppnt", "Warp point"], ["wall", "Wall"],
  ["over1", "Overlay 1"], ["over2", "Overlay 2"], ["over3", "Overlay 3"], ["over4", "Overlay 4"], ["over5", "Overlay 5"],
  ["gradient", "Gradient"],
].map(([name, words]) => { const s = sheetNamed(name); return Object.freeze({ name, words, width: s.width, height: s.height }); }));
export const slotNamed = (name) => SLOTS.find((s) => s.name === name) || null;

const isShip = (name) => /^ship[1-8]$/.test(name);

/** The name a slot's image has inside the level file. */
export const entryName = (slot) => `${slot}.bm2`;
/** The slot a level file's file replaces (its name without the extension), or null. */
export function slotOfEntry(name) {
  const stem = String(name).toLowerCase().replace(/\.[^.]*$/, "");
  return slotNamed(stem) ? stem : null;
}

/** What is wrong with `bytes` as slot `slot`'s image, in a sentence, or "": a BMP or PNG exactly the
    size of the sheet it replaces. */
export function slotProblem(slot, bytes) {
  const s = slotNamed(slot);
  if (!s) return `${slot} is not a sheet a level file can replace.`;
  const got = detect(bytes);
  // an image of no stock sheet's size: detect says its size in its words; say it against this sheet
  const odd = got.problem && /^This image is (\d+)×(\d+),/.exec(got.problem);
  if (odd) return `${s.words} (${s.name}) must be a ${s.width}×${s.height} image; this one is ${odd[1]}×${odd[2]}.`;
  if (got.problem) return got.problem;
  if (got.kind === "map") return "That's a map, not an image.";
  if (got.width !== s.width || got.height !== s.height) {
    return `${s.words} (${s.name}) must be a ${s.width}×${s.height} image; this one is ${got.width}×${got.height}.`;
  }
  return "";
}

/** The Armory graphics (listAll's items) that can stand in slot `slot`: those of its sheet, and for
    one ship, those of any one ship (the eight share a layout). */
export function graphicsFor(slot, items) {
  return (Array.isArray(items) ? items : []).filter((x) => x && x.kind === "graphic" && typeof x.id === "string" && typeof x.sheet === "string"
    && (x.sheet === slot || (isShip(slot) && isShip(x.sheet))));
}

/** armory.lvz's bytes for `picks` (Map slot → image bytes), each checked first. Rejects with the first
    problem. */
export async function buildArmory(picks) {
  const lvz = Lvz.blank();
  for (const [slot, bytes] of picks) {
    const p = slotProblem(slot, bytes);
    if (p) throw new Error(p);
    Lvz.putFile(lvz, entryName(slot), bytes);
  }
  if (!lvz.files.length) throw new Error("Pick at least one sheet to replace.");
  return Lvz.write(lvz);
}

/** The picks in an armory.lvz's bytes: Map slot → image bytes, the files that replace no sheet left out. */
export async function readArmory(bytes) {
  const lvz = await Lvz.read(bytes);
  const picks = new Map();
  for (const f of lvz.files) {
    const slot = slotOfEntry(f.name);
    if (slot) picks.set(slot, await Lvz.fileData(f));
  }
  return picks;
}

/** What is wrong with adding a built armory.lvz of `size` bytes, or "": within `max`, and a place for
    it among the arena's `files` (an armory.lvz already there is replaced, so takes none). */
export function addProblem(size, max, files, filesMax) {
  if (size > max) return `armory.lvz would be ${bytesWords(size)}; a level file on this arena may be at most ${bytesWords(max)}. Replace fewer sheets, or use smaller images (a PNG is usually smaller than a BMP).`;
  const list = Array.isArray(files) ? files : [];
  if (!list.some((f) => f.name.toLowerCase() === ARMORY_FILE) && list.length >= filesMax) return "The arena has as many level files as the zone allows. Remove one first.";
  return "";
}

/** The name a kept copy of `arena`'s armory.lvz has in Your LVZ, within the Armory's 48 characters. */
export function keptName(arena) {
  const tail = ` ${ARMORY_FILE}`;
  return Array.from(String(arena)).slice(0, 48 - tail.length).join("") + tail; // by code points: no half emoji
}

/** Appends the This arena's armory part for arena `kit.name` to `box` (kit as showFilesPart's). */
export function showArmoryPart(box, kit) {
  const { el, say, name, st, limits, part, button, status, sendFile, askZone, fileArgs, fetchImpl } = kit;
  const sec = part("This arena's armory", "armory");
  const max = Math.min(limits.file, SITE_MAX.file);
  const lib = armory(fetchImpl);
  sec.append(el("p", "hint", `Replace the game's ships, weapons and effects for everyone in ${name}. Each image is from your Armory or a file, exactly its sheet's size. They go on the arena as one level file, ${ARMORY_FILE}; players get it when the arena restarts.`));
  const now = el("p", "ow-now");
  const grid = el("div", "aa-slots");
  const size = el("p", "hint aa-size");
  size.setAttribute("role", "status");
  const msg = status();
  const put = button(`Put ${ARMORY_FILE} on ${name}`, "btn btn-primary btn-sm");
  put.disabled = true; // until the picks are read and measured
  const reset = button("Reset to stock", "btn btn-secondary btn-sm");
  const confirm = el("div", "os-confirm");
  const acts = el("div", "acts");
  acts.append(put, reset);
  const again = kit.restart ? restartOffer({ el, button, status, say, name, note: "Players get the armory when the arena restarts.", restart: kit.restart }) : null;

  // slot → { bytes, id (the Armory item, or ""), label (the picker's words for it), note }
  const picks = new Map();
  let graphics = [], built = null, seq = 0, busy = false;
  const current = () => (Array.isArray(st.content.files) ? st.content.files : []).find((f) => f.name.toLowerCase() === ARMORY_FILE) || null;
  /** Put and Reset wait for each other: one change to the arena's armory.lvz at a time. */
  const setBusy = (b) => { busy = b; put.disabled = b || !built; reset.disabled = b; };

  function showNow() {
    const f = current();
    now.textContent = f ? `${name} has an ${ARMORY_FILE} (${bytesWords(f.size)}). Putting one on replaces it.` : `${name} uses the stock sheets: no ${ARMORY_FILE} yet.`;
    reset.hidden = !f;
    if (!f) confirm.replaceChildren();
  }
  /** Builds armory.lvz from the picks and says its size against the zone's limit. */
  async function measure() {
    const my = ++seq;
    built = null;
    put.disabled = true;
    if (!picks.size) { say(size, "Pick at least one sheet to replace.", "info"); return; }
    let bytes;
    try { bytes = await buildArmory(new Map([...picks].map(([k, v]) => [k, v.bytes]))); } catch (err) { if (my === seq) say(size, err.message); return; }
    if (my !== seq) return;
    const why = addProblem(bytes.length, max, st.content.files, limits.filesMax);
    say(size, why || `${ARMORY_FILE}: ${picks.size} ${picks.size === 1 ? "sheet" : "sheets"}, ${bytesWords(bytes.length)} of the ${bytesWords(max)} a level file may be.`, why ? "err" : "info");
    built = why ? null : bytes;
    put.disabled = !built || busy;
  }

  const rows = new Map(); // slot → { choose, note, row, seq }
  /** Row `slot`'s picker and note as its pick is: Stock, an Armory graphic, or what else was picked. */
  function showRow(slot) {
    const r = rows.get(slot);
    const p = picks.get(slot);
    r.choose.replaceChildren();
    const opt = (value, text) => { const o = el("option", "", text); o.value = value; r.choose.append(o); };
    opt("", "Stock");
    const fits = graphicsFor(slot, graphics);
    for (const g of fits) opt(g.id, `${g.name}${g.sheet !== slot ? ` (${g.sheet})` : ""}`);
    if (p && !(p.id && fits.some((g) => g.id === p.id))) opt("picked", p.label);
    r.choose.value = p ? (p.id && fits.some((g) => g.id === p.id) ? p.id : "picked") : "";
    r.row.className = p ? "aa-slot aa-on" : "aa-slot";
  }
  /** Sets (or with null bytes, clears) slot `slot`'s pick; a refused image keeps the pick there was. */
  function setPick(slot, bytes, pick) {
    const r = rows.get(slot);
    if (bytes) {
      const problem = slotProblem(slot, bytes);
      if (problem) { showRow(slot); say(r.note, problem); return; }
      picks.set(slot, { bytes, ...pick });
      say(r.note, pick.note, "ok");
    } else {
      picks.delete(slot);
      say(r.note, "");
    }
    showRow(slot);
    measure();
  }

  for (const s of SLOTS) {
    const row = el("div", "aa-slot");
    const label = el("span", "aa-name", s.words);
    const dims = el("span", "aa-dims", `${s.name} · ${s.width}×${s.height}`);
    const choose = el("select", "input aa-pick");
    choose.setAttribute("aria-label", `${s.words}: replace with`);
    const file = el("input", "sr-only");
    file.type = "file";
    file.setAttribute("accept", ".png,.bmp,.bm2");
    file.setAttribute("aria-label", `${s.words}: replace with a file`);
    const up = el("label", "btn btn-text btn-sm aa-up", "File…");
    up.append(file);
    const note = el("span", "aa-note");
    note.id = `aa-note-${s.name}`;
    note.setAttribute("role", "status");
    choose.setAttribute("aria-describedby", note.id);
    row.append(label, dims, choose, up, note);
    grid.append(row);
    const r = { choose, note, row, seq: 0 };
    rows.set(s.name, r);

    choose.addEventListener("change", async () => {
      const v = choose.value;
      const my = ++r.seq; // a later choice wins over a slow read
      if (v === "") { setPick(s.name, null); return; }
      if (v === "picked") { const p = picks.get(s.name); say(note, p ? p.note : "", p ? "ok" : ""); return; } // back to the pick there was
      const item = graphics.find((g) => g.id === v);
      say(note, "Reading it…", "info");
      const f = await lib.fileBytes(v);
      if (my !== r.seq) return;
      if (!f.ok) { showRow(s.name); say(note, armoryMessage(f)); return; }
      const words = item ? item.name : "From your Armory";
      setPick(s.name, f.bytes, { id: v, label: words, note: `${words}, from your Armory` });
    });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      const my = ++r.seq;
      if (f.size > SITE_MAX.file) { showRow(s.name); say(note, `${f.name} is ${bytesWords(f.size)}; an image here may be at most ${bytesWords(SITE_MAX.file)}.`); return; }
      let bytes;
      try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { if (my === r.seq) { showRow(s.name); say(note, `${f.name} couldn't be read.`); } return; }
      if (my !== r.seq) return;
      setPick(s.name, bytes, { id: "", label: f.name, note: `${f.name}, a file` });
    });
  }

  async function load() {
    const asked = new Map([...rows].map(([slot, row]) => [slot, row.seq])); // a choice made while loading wins
    const r = await lib.listAll();
    const items = r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : [];
    graphics = items.filter((x) => x && x.kind === "graphic");
    // the arena's armory.lvz, when Your LVZ keeps the very same bytes: its slots open here
    const f = current();
    const kept = f ? keptCopy(f, lvzItems(r)) : null;
    let opened = false;
    if (kept) {
      const b = await lib.fileBytes(kept.id);
      if (b.ok) {
        try {
          for (const [slot, bytes] of await readArmory(b.bytes)) {
            if (picks.has(slot) || rows.get(slot).seq !== asked.get(slot)) continue; // picked (or set to Stock) while this was read
            picks.set(slot, { bytes, id: "", label: `From the arena's ${ARMORY_FILE}`, note: "On the arena now" });
            say(rows.get(slot).note, "On the arena now", "ok");
          }
          opened = true;
        } catch { /* a copy that doesn't read opens nothing */ }
      }
    }
    for (const s of SLOTS) showRow(s.name);
    if (!r.ok && r.status === 401) say(msg, "Sign in to pick graphics from your Armory. You can still use files.", "info");
    else if (!r.ok) say(msg, `Your Armory couldn't be read (${armoryMessage(r)}). You can still use files.`, "info");
    else if (f && !opened) say(msg, `${name}'s ${ARMORY_FILE} isn't kept in Your LVZ, so its slots don't open here: start again from stock, or from what you pick now.`, "info");
    measure();
  }

  /** Keeps `bytes` in Your LVZ as this arena's armory. The copy of the armory it replaces (`was`, the
      arena's earlier armory.lvz) goes, if it's under this name; nothing else is removed. */
  async function keepCopy(bytes, was) {
    const call = keptName(name);
    const madeBy = await pilotName(fetchImpl);
    if (!madeBy) return "No copy is kept in Your LVZ (no pilot name could be read for your account), so its slots won't open here next time.";
    const r = await lib.listAll();
    const old = was && was.sha256 ? lvzItems(r).filter((x) => x.name === call && x.sha256 === String(was.sha256).toLowerCase()) : [];
    const k = await lib.uploadFile("lvz", bytes, { name: call, madeBy });
    if (!k.ok) return `No copy is kept in Your LVZ (${armoryMessage(k)}), so its slots won't open here next time.`;
    const newId = k.data && k.data.id;
    for (const o of old) if (o.id !== newId) await lib.remove(o.id);
    return "";
  }

  put.addEventListener("click", async () => {
    if (!built || busy) return;
    const bytes = built;
    const was = current();
    setBusy(true);
    try {
      const fileLike = { name: ARMORY_FILE, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
      let done = null;
      try { done = await sendFile(fileLike, "file", max, "add_arena_file", fileArgs(ARMORY_FILE), msg); }
      catch { say(msg, `${ARMORY_FILE} couldn't be sent. Try again.`); return; }
      if (!done) return;
      st.content = { ...st.content, files: Array.isArray(done.files) ? done.files : [] };
      if (kit.showFiles) kit.showFiles(); else showNow();
      for (const [slot, p] of picks) { p.note = "On the arena now"; say(rows.get(slot).note, p.note, "ok"); }
      const note = await keepCopy(bytes, was);
      say(msg, `Put ${ARMORY_FILE} on ${name}.${again ? "" : " Players get it when the arena restarts."}${note ? ` ${note}` : ""}`, note ? "info" : "ok");
      if (again) again.show();
    } finally {
      setBusy(false);
    }
  });
  reset.addEventListener("click", () => {
    if (busy || confirm.children.length || !current()) return;
    const yes = button(`Remove ${ARMORY_FILE}`, "btn btn-primary btn-sm");
    const no = button("Cancel", "btn btn-text btn-sm");
    const a = el("div", "acts");
    a.append(yes, no);
    confirm.replaceChildren(el("p", "", `Remove ${ARMORY_FILE} from ${name}? Its ships, weapons and effects go back to the stock sheets when the arena restarts.`), a);
    no.addEventListener("click", () => confirm.replaceChildren());
    yes.addEventListener("click", async () => {
      const f = current();
      if (busy || !f) { confirm.replaceChildren(); return; }
      yes.disabled = true;
      setBusy(true);
      let done = null;
      try { done = await askZone("remove_arena_file", { name, file: f.name }, msg); } finally { setBusy(false); confirm.replaceChildren(); }
      if (!done) return;
      st.content = { ...st.content, files: Array.isArray(done.files) ? done.files : [] };
      if (kit.showFiles) kit.showFiles(); else showNow();
      for (const [slot, p] of picks) if (p.note === "On the arena now") { p.note = "Was on the arena; put it on again to use it"; say(rows.get(slot).note, p.note, "info"); }
      say(msg, `Removed ${ARMORY_FILE}: ${name} is back to the stock sheets${again ? "" : " when it restarts"}.`, "ok");
      if (again) again.show();
    });
  });

  for (const s of SLOTS) showRow(s.name); // Stock at least, until the Armory is read
  // the Level files part adds and removes level files too, armory.lvz among them
  kit.onFilesChanged = () => { showNow(); measure(); };
  showNow();
  sec.append(now, grid, size, acts, confirm, msg);
  if (again) sec.append(again.box);
  box.append(sec);
  return load();
}
