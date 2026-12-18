// The map editor's LVZ layer (/create/map/), from the zone's map editor (Dare's lvz-layer.js): draws an
// .lvz's map objects on the map at their layer (under the tiles for BelowAll and AfterBackground, over
// them otherwise) and lets the pilot place images: pick an image (from their computer, the stock art,
// the Armory or another .lvz), click the map to place it, drag to move, Alt+drag or Ctrl/Cmd+D to copy,
// Del to delete. On the screen, images go on a game screen view (lvz-screen.js).
//
// Where it reads and keeps files, against the zone's editor:
//   the arena's .lvz files   arena_content names them with their size and SHA-256 (the zone link sends no
//                            bytes), so one opens from the copy in Your LVZ with the same hash (keptCopy)
//   Save LVZ                 a copy in Your LVZ (the Armory, kind lvz), noted as waiting for the picked
//                            arena's next Put on (with no arena picked, only kept). Saving again keeps a
//                            new copy (the Armory doesn't change a file's bytes) and removes the earlier
//                            draft, never the copy of an arena's own file or one opened from Your LVZ
//   the map's Put on         every .lvz waiting for the arena: uploaded, then add_arena_file with the
//                            hash and size of the bytes sent (publishPending)
// Text goes in with textContent only. mount() is the browser part; the rest runs in node tests.
import { Lvz } from "../lvz/lvz.js";
import { LvzScreen } from "../lvz/lvz-screen.js";
import * as Art from "../gamemode-art/index.js";
import { ARMORY } from "../armory-api.js";
import { LVZ_MAX, kb, tooBig, arenaSafe, lvzItems, arenaFiles, keptCopy } from "../lvz/studio-data.js";

export const NEW_NAME = "map-objects.lvz";
// files the panel doesn't open by itself: the arena's graphics and the game mode's own
export const AUTO_SKIP = new Set(["arena-graphics.lvz", "gamemode.lvz"]);
export const MODE_TEXT = ["always", "entering the zone", "entering the arena", "on a kill", "on death", "when turned on (*objon)"];
/** Armory kinds whose items can be images in an .lvz. */
export const PICTURE_KINDS = Object.freeze(["graphic", "banner"]);
// stock art offered, by kind; map objects (the Escort beacon) are placed and moved by their game mode
export const STOCK_KINDS = [["digit", "Digits"], ["countdown", "Countdowns"], ["banner", "Banners"], ["icon", "Team icons"]];

// ---- .lvz files waiting for the map's Put on, per arena ---------------------------------------------

/** The storage key for an arena's waiting .lvz files: one per arena, so another arena's aren't sent. */
export const pendingKey = (place) => `lvzPending:${place ? `${place.zoneId}/${place.arena}` : ""}`;

/** The waiting list in `store` (localStorage, or anything with getItem): [{ libId, name }]. */
export function readPending(store, key) {
  try {
    const v = JSON.parse(store.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.libId === "string" && p.libId && typeof p.name === "string" && p.name) : [];
  } catch { return []; }
}
/** Keeps the waiting list (an empty one is removed). Storage that refuses is let be: the page's own copy still works. */
export function writePending(store, key, list) {
  try { if (list.length) store.setItem(key, JSON.stringify(list)); else store.removeItem(key); } catch { /* the in-page list still works */ }
}
/** The waiting list without entries whose copy is no longer in Your LVZ (`items`, as listed): they
    could never be put on. Only when the listing came back (`listed`); otherwise it is kept as it is. */
export const stillKept = (list, items, listed) => (listed ? list.filter((p) => items.some((x) => x.id === p.libId)) : list);

/** The list with `name` now kept as `libId`: one entry a name (case aside), and none left on the old copy. */
export const withPending = (list, libId, name) =>
  [...list.filter((p) => p.name.toLowerCase() !== name.toLowerCase() && p.libId !== libId), { libId, name }];

/** Whether Save may remove `old`, the copy the file was kept in before: only a draft waiting for the
    arena (`waiting`) or one this page saved with no arena picked (`loose`), and never the copy of one of the arena's own files (`files`, with Your LVZ
    `items`): on this site that copy is the only way to open that file again. */
export function removableCopy(old, waiting, files, items, loose = []) {
  if (!old || !(waiting.some((p) => p.libId === old) || loose.includes(old))) return false;
  return !files.some((f) => { const k = keptCopy(f, items); return k && k.id === old; });
}

/** The waiting list after a Put on: what was sent and went on is gone; anything else, including a
    save made while it ran (`current`, the list as it is now), stays. `sent` is the list Put on read. */
export function afterPublish(current, sent, done) {
  const gone = sent.filter((p) => done.includes(p.name)).map((p) => p.libId);
  return current.filter((p) => !gone.includes(p.libId));
}

/** Puts every waiting .lvz on the arena `place` ({ zoneId, arena }). deps: { bytesOf(libId) -> Uint8Array
    or null, upload(bytes), sha256Hex, sameUpload, ops(zoneId, op, args) }. Answers { done, failed: [{ name,
    why }] }: what failed stays waiting. The zone is given the hash and size of the bytes sent from here. */
export async function publishPending(deps, place, list) {
  const done = [], failed = [];
  // one file's failure, thrown or answered, is that file's: the ones before it are on and say so
  for (const p of list) {
    try {
      let body;
      try { body = await deps.bytesOf(p.libId); } catch { body = null; }
      if (!body) { failed.push({ name: p.name, why: "its copy in Your LVZ couldn't be read" }); continue; }
      if (body.length > LVZ_MAX) { failed.push({ name: p.name, why: `it's ${kb(body.length)}, over 5 MB` }); continue; }
      const sha256 = await deps.sha256Hex(body);
      const up = await deps.upload(body);
      if (!up.ok) { failed.push({ name: p.name, why: "the upload failed", r: up }); continue; }
      if (!(await deps.sameUpload(up.data, sha256, body.length))) { failed.push({ name: p.name, why: "the site kept a different file" }); continue; }
      const r = await deps.ops(place.zoneId, "add_arena_file", { name: place.arena, file: p.name, url: up.data.url, sha256, size: body.length });
      if (r.ok) done.push(p.name); else failed.push({ name: p.name, why: "the zone refused it", r });
    } catch (err) {
      failed.push({ name: p.name, why: `it couldn't be sent (${(err && err.message) || "an error"})` });
    }
  }
  return { done, failed };
}

/** publishPending's answer in a sentence ("" when there was nothing). */
export function publishWords(place, { done, failed }) {
  return [done.length ? `LVZ on ${place.arena}: ${done.join(", ")}; players get it when the arena next restarts.` : "",
    failed.length ? `Not put on: ${failed.map((f) => `${f.name} (${f.why})`).join(", ")}; it stays saved with the map for the next Put on.` : ""].filter(Boolean).join(" ");
}

// ---- the lists the panel offers ----------------------------------------------------------------------

/** The Armory items that can be images: [{ id, name, kind }]. */
export function pictureItems(r) {
  const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : [];
  return items.filter((x) => x && PICTURE_KINDS.includes(x.kind) && typeof x.id === "string")
    .map((x) => ({ id: x.id, name: typeof x.name === "string" && x.name ? x.name : x.kind, kind: x.kind }));
}

/** "Images from…": [[group label, [[value, text]]]]. The arena's files only where a copy is kept; the
    file being edited isn't offered as its own source. */
export function fromGroups({ arena = "", files = [], items = [], pictures = [], src = null }) {
  const groups = [];
  if (pictures.length) groups.push(["Your Armory", pictures.map((x) => ["arm:" + x.id, `${x.name} (${x.kind})`])]);
  const others = [
    ...files.filter((f) => keptCopy(f, items) && !(src && src.from === "arena" && f.name === src.name)).map((f) => ["arena:" + f.name, `${f.name} (on ${arena})`]),
    ...items.filter((x) => !(src && src.from === "lib" && x.id === src.libId)).map((x) => ["lib:" + x.id, `${x.name} (Your LVZ)`])];
  if (others.length) groups.push(["Images of another .lvz", others]);
  return groups;
}

/** "Kept in": the .lvz files the placements can be kept in. */
export function srcGroups({ arena = "", files = [], items = [] }) {
  const groups = [];
  if (files.length) groups.push([arena ? `On ${arena}` : "This arena", files.map((f) => ["arena:" + f.name, keptCopy(f, items) ? f.name : `${f.name} (no copy kept here)`])]);
  if (items.length) groups.push(["Your LVZ", items.map((x) => ["lib:" + x.id, x.name])]);
  groups.push(["New", [["new:", "a new .lvz file"]]]);
  return groups;
}

/** A name for a new file no arena file or Your LVZ copy has: map-objects.lvz, then map-objects-2.lvz… */
export function freeName(taken) {
  const t = new Set([...taken].map((n) => String(n).toLowerCase()));
  let name = NEW_NAME;
  for (let k = 2; t.has(name.toLowerCase()); k++) name = `map-objects-${k}.lvz`;
  return name;
}

/** The file opened first: a link's ?lvzlib= or ?lvz=, else the last one waiting for this arena, else
    the arena's first .lvz kept here (not the graphics or game mode's own), else a new one. */
export function firstOpen({ search = "", pending = [], files = [], items = [] }) {
  const p = new URLSearchParams(search);
  if (p.get("lvzlib")) return "lib:" + p.get("lvzlib");
  if (p.get("lvz")) return "arena:" + p.get("lvz");
  if (pending.length) return "lib:" + pending[pending.length - 1].libId;
  const f = files.find((x) => !AUTO_SKIP.has(x.name.toLowerCase()) && keptCopy(x, items));
  return f ? "arena:" + f.name : "new:";
}

/** A countdown shows once: its display time covers every frame (else LVZ loops it back to the start). */
export function showTimeOf(file, stock = Art.ITEMS) {
  const it = file && stock.find((x) => x.kind === "countdown" && x.file.toLowerCase() === String(file).toLowerCase());
  return it ? Math.min(4095, Math.ceil(it.frames * it.frameMs / 100)) : 0;
}

// ---- the keeper: what waits for Put on, Save and Put on, without the page ------------------------------

/**
 * Save LVZ and Put on, and the per-arena lists of .lvz waiting for Put on, with no page around them (so
 * they can be tested). deps: { store (localStorage or null), lib: { uploadFile, remove, fileBytes },
 * pilotName(), armoryMessage(r), upload(bytes), sha256Hex, sameUpload, ops, waitingChanged() }.
 *
 * - One waiting list per arena key, read from storage each time (another tab's changes are seen); the
 *   keeper holds its own copy of a list only while storage refuses it (full, or turned off).
 * - One save at a time: a second save for the same arena joins the one running; one for another arena
 *   waits for it. Put on waits for a running save before it reads the list.
 * - A listing (beginListing / finishListing) answered after a later one began is dropped.
 */
export function keeper(deps) {
  const store = deps.store || null, mem = new Map();
  const changed = () => { if (deps.waitingChanged) deps.waitingChanged(); };
  const listFor = (key) => (mem.has(key) ? mem.get(key) : store ? readPending(store, key) : []);
  const setListFor = (key, list) => {
    let held = false;
    if (store) {
      writePending(store, key, list);
      try { const now = store.getItem(key); held = list.length ? now === JSON.stringify(list) : now === null; } catch { held = false; }
    }
    if (held) mem.delete(key); else mem.set(key, list);
    changed();
  };
  const loose = []; // copies saved with no arena picked: drafts, removed when saved again
  const publishing = new Set(); // arena keys a Put on is sending from: their drafts aren't removed meanwhile
  let listedKey = null, listSeq = 0, running = null; // running: { key, p }

  /** Save `src`'s placements (bytes()) as a new copy in Your LVZ; with a place, it waits for that arena's
      Put on. The copy before is removed only when it was a draft (waiting for this arena, or saved with
      no arena), never a copy of one of the arena's own files or one opened from Your LVZ (removableCopy),
      and only once this arena's files are listed and while no Put on sends from it.
      Answers { ok, src, warning } or { ok: false, message }. */
  async function keep({ place, src, files, items, bytes, rev, file }) {
    const key = pendingKey(place);
    try {
      const name = arenaSafe(src.name);
      const same = (x) => x.name.toLowerCase() === name.toLowerCase();
      const old = src.from === "lib" ? src.libId : (listFor(key).find(same) || {}).libId || null;
      const drop = place !== null && listedKey === key && !publishing.has(key) && removableCopy(old, listFor(key), files, items, loose)
        || place === null && loose.includes(old);
      const madeBy = await deps.pilotName();
      const at = rev ? rev() : 0, of = file ? file() : 0; // the edits these bytes have, and whose file
      const r = await deps.lib.uploadFile("lvz", await bytes(), { name, madeBy });
      if (!r.ok || !r.data || typeof r.data.id !== "string") return { ok: false, message: deps.armoryMessage(r) };
      let warning = "";
      if (drop && old !== r.data.id) {
        const gone = await deps.lib.remove(old);
        if (!gone.ok) warning = ` The earlier copy is still in Your LVZ too: ${deps.armoryMessage(gone)}`;
      }
      if (drop && loose.includes(old)) loose.splice(loose.indexOf(old), 1);
      // with no arena picked it is only kept: nothing waits without an arena to wait for
      if (place) setListFor(key, withPending(listFor(key).filter((p) => !(drop && p.libId === old)), r.data.id, name));
      else loose.push(r.data.id);
      return { ok: true, src: { name, from: "lib", libId: r.data.id }, warning, rev: at, file: of };
    } catch (err) { return { ok: false, message: err.message }; }
  }
  async function save(args) {
    const key = pendingKey(args.place);
    if (running && running.key === key) return running.p;
    while (running) await running.p;
    // cleared as the save settles, before anyone waiting on it carries on
    const me = { key, p: null };
    me.p = keep(args).finally(() => { if (running === me) running = null; });
    running = me;
    return me.p;
  }

  /** Save LVZ as the panel does it: save, and save again while edits were made after the bytes were
      taken (a save joined mid-way, such as Put on's, has the running save's bytes: it mustn't mark a
      later edit saved). state() gives { src, files, items } now; saved(r) takes each copy's src; rev()
      counts edits; file() names the open file: if another file was opened meanwhile, the save stops
      there (moved), leaving that file as it is. Then refresh() (the panel's lists); its throw is
      reported, not a failed save. Answers keep's answer, with rev the edits saved, moved, behind
      (edits still came in after the last try), and refreshFailed when the refresh threw. */
  async function saveLatest({ place, state, bytes, rev, file = () => 0, saved, refresh }) {
    let r;
    for (let tries = 0; tries < 5; tries++) {
      r = await save({ place, ...state(), bytes, rev, file });
      if (!r.ok) return r;
      // the bytes saved were another file's (opened since, or a joined save's): leave the open one be
      if (r.file !== file()) { r = { ...r, moved: true }; break; }
      if (saved) saved(r);
      if (r.rev === rev()) break;
    }
    // edits came in during every try: kept, but not fully saved (the panel stays dirty)
    if (r.ok && !r.moved && r.rev !== rev()) r = { ...r, behind: true };
    if (refresh) { try { await refresh(); } catch (err) { r = { ...r, refreshFailed: (err && err.message) || "an error" }; } }
    return r;
  }

  /** Put on `place`: every .lvz waiting for it, after any save running. Answers publishPending's
      { done, failed }; what went on stops waiting, anything else (and any save made meanwhile) stays. */
  async function publish(place) {
    while (running) await running.p;
    const key = pendingKey(place), list = listFor(key);
    if (!list.length) return { done: [], failed: [] };
    publishing.add(key);
    let res;
    try {
      res = await publishPending({
        bytesOf: async (libId) => { const f = await deps.lib.fileBytes(libId); return f.ok ? f.bytes : null; },
        upload: (b) => deps.upload(b), sha256Hex: deps.sha256Hex, sameUpload: deps.sameUpload, ops: deps.ops,
      }, place, list);
    } finally { publishing.delete(key); }
    setListFor(key, afterPublish(listFor(key), list, res.done));
    return res;
  }

  return {
    listFor, setListFor, save, saveLatest, publish, loose,
    saving: () => Boolean(running),
    beginListing: () => ++listSeq,
    /** The listing `n` for `place` arrived: false when a later one began (drop it). Otherwise notes whose
        files are known, and drops waiting entries whose copy left Your LVZ (libOk: Your LVZ was read). */
    finishListing(n, place, items, libOk) {
      if (n !== listSeq) return false;
      const key = pendingKey(place);
      listedKey = key;
      if (libOk) { const now = listFor(key), kept = stillKept(now, items, true); if (kept.length !== now.length) setListFor(key, kept); }
      return true;
    },
  };
}

// ---- the panel (browser) -----------------------------------------------------------------------------

/**
 * Mounts the panel in `panel`. mv, from the map page: { view, cam (live), place() (the picked arena or
 * null), redraw(), waitingChanged() (what waits for Put on changed), placingOn() (another panel must let
 * go of the map), fetchImpl, api, lib (armory()), ops(zoneId, op, args), pilotName(), say? }.
 * Returns { overlay(phase, ctx, s, ox, oy), stopPlacing(note), placing(), pending(), publish(place),
 * placeChanged(), ready }.
 */
export function mount(panel, mv) {
  const doc = panel.ownerDocument, win = doc.defaultView;
  panel.classList.add("lvzpanel");
  panel.innerHTML = `
    <p class="hint lzp-count"></p>
    <p class="hint lzp-tip">Select an LVZ image, then click the map to place it.</p>
    <div class="lzp-where" role="radiogroup" aria-label="Where new images go">
      <label class="hint"><input type="radio" name="lzpwhere" value="map" checked> <b>On the map</b>: at a spot in the arena; it scrolls with the map</label>
      <label class="hint"><input type="radio" name="lzpwhere" value="screen"> <b>On the screen</b>: fixed on every pilot's screen; place it on a game screen</label>
    </div>
    <div class="lzp-pal" aria-label="Images: select one, then click the map to place it"></div>
    <div class="row"><label class="button-like">Add images<input type="file" class="lzp-addimg sr-only" accept=".png,.bmp,.bm2,.gif,.jpg,.jpeg" multiple></label>
      <select class="lzp-from" aria-label="Add images from your Armory or another .lvz"><option value="">From your Armory…</option></select></div>
    <details class="lzp-stock" hidden><summary class="hint">Stock images</summary><div class="lzp-stockgrid"></div></details>
    <label class="hint lzp-editrow"><input type="checkbox" class="lzp-edit"> Place and move LVZ (instead of drawing walls)</label>
    <div class="row"><label class="hint" title="Hide them to work on the map underneath; nothing is removed"><input type="checkbox" class="lzp-show" checked> Show LVZ</label>
      <label class="hint"><input type="checkbox" class="lzp-snap" checked> Snap to tiles</label>
      <select class="lzp-layer" aria-label="Layer for new images" title="Layer for new images"></select></div>
    <div class="lzp-sel" hidden>
      <label class="lzp-f">X <input type="number" data-f="x" min="0" max="16384"></label>
      <label class="lzp-f">Y <input type="number" data-f="y" min="0" max="16384"></label>
      <p class="hint lzp-scr lzp-refhint"></p>
      <label class="lzp-f">Layer <select data-f="layer"></select></label>
      <label class="lzp-f">Shown <select data-f="mode"></select></label>
      <label class="lzp-f" title="Seconds it stays up once shown; 0 = until turned off">Seconds <input type="number" data-f="time" min="0" max="409.5" step="0.1"></label>
      <label class="lzp-f" title="For *objon / *objoff">Id <input type="number" data-f="id" min="0" max="32767"></label>
      <p class="hint warnnote lzp-gm" hidden>Set by the game mode (id 2000–2999): the game mode turns it on and off, and may rebuild it.</p>
      <div class="row"><button type="button" class="lzp-dup">Copy</button><button type="button" class="lzp-del">Delete</button></div>
    </div>
    <details class="lzp-placed"><summary class="hint">Placed <span class="lzp-pn"></span></summary><ul class="lzp-list"></ul></details>
    <div class="row"><button type="button" class="lzp-save" title="Keep these placements with the map; the map's Put on puts them on the arena">Save LVZ</button>
      <a class="button lzp-full" href="/create/lvz/" title="Image timing, .ini import and export, and more in the LVZ studio">LVZ studio</a></div>
    <p class="lzp-msg" role="status"></p>
    <details class="lzp-more"><summary class="hint">Kept in <b class="lzp-fname"></b></summary>
      <select class="lzp-src" aria-label="Which .lvz file the placements are kept in"></select>
      <p class="hint">An arena can have several .lvz files; the placements above are kept in this one. Switching keeps your changes.</p></details>
    <p class="hint">Drag to move, Alt+drag to copy, Del deletes, arrows nudge, Esc or a drawing tool goes back to walls. On the screen, drag an image from above onto the game screen: pink guides line it up with the centre, the HUD and other images, or space it evenly (Shift: no guides); it keeps its place at every window size. Map images don't block ships.</p>`;
  const q = (c) => panel.querySelector("." + c), F = (k) => q("lzp-sel").querySelector(`[data-f=${k}]`);
  Lvz.LAYERS.forEach((l, i) => { const t = l.replace(/([a-z])([A-Z])/g, "$1 $2"); q("lzp-layer").append(new Option(t, i)); F("layer").append(new Option(t, i)); });
  MODE_TEXT.forEach((m, i) => F("mode").append(new Option(m, i)));
  q("lzp-layer").value = 2;

  let lvz = null, pics = [], src = null, sel = -1, img = -1, dirty = false, drag = null, space = false;
  let files = [], items = [], pictures = [], signedIn = true;
  const say = (t, ok) => { const m = q("lzp-msg"); m.textContent = t || ""; m.className = "lzp-msg " + (ok ? "ok" : "bad"); };
  const store = (() => { try { return win.localStorage; } catch { return null; } })();
  const k = keeper({ store, lib: mv.lib, pilotName: mv.pilotName, armoryMessage: mv.armoryMessage, upload: mv.upload,
    sha256Hex: mv.sha256Hex, sameUpload: mv.sameUpload, ops: mv.ops, waitingChanged: () => { if (mv.waitingChanged) mv.waitingChanged(); } });
  const listFor = k.listFor, loose = k.loose;
  const pending = () => listFor(pendingKey(mv.place()));
  let edits = 0; // counts edits, so a save knows whether it has the latest
  let fileNo = 0; // counts files opened, so a save knows whether it is still the open file's
  const setDirty = (d) => {
    if (d) edits++;
    const was = dirty; dirty = d; q("lzp-save").textContent = d ? "Save LVZ •" : "Save LVZ"; q("lzp-save").classList.toggle("lit", d);
    if (was !== d && mv.waitingChanged) mv.waitingChanged();
  };
  win.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  // ---- drawing on the map -----------------------------------------------------------------------------
  const size = (o) => { const p = pics[o.image]; return p ? [p.fw, p.fh] : [32, 32]; };
  let animating = false;
  function overlay(phase, ctx, s, ox, oy) {
    if (!lvz || !q("lzp-show").checked) return;
    const z = s / 16, t = win.performance.now(), below = phase === "below";
    let anim = false;
    const list = lvz.objects.map((o, i) => [o, i]).filter(([o]) => o.map && (o.layer <= 1) === below).sort((a, b) => a[0].layer - b[0].layer);
    for (const [o, i] of list) {
      const x = ox + o.x * z, y = oy + o.y * z, [fw, fh] = size(o);
      if (x > ctx.canvas.width || y > ctx.canvas.height || x + fw * z < 0 || y + fh * z < 0) continue;
      const im = lvz.images[o.image];
      if (im && (im.cols || 1) * (im.rows || 1) > 1) anim = true;
      ctx.imageSmoothingEnabled = false;
      Lvz.drawFrame(ctx, pics[o.image], im || {}, im ? Lvz.frameAt(im, t) : 0, x, y, z, im ? im.file : "?");
      if (q("lzp-edit").checked) { ctx.strokeStyle = i === sel ? "#ffffff" : Lvz.isReserved(o.id) ? "#c084fc99" : "#ffcf7a66"; ctx.lineWidth = i === sel ? 2 : 1; ctx.strokeRect(x - 0.5, y - 0.5, fw * z + 1, fh * z + 1); }
    }
    // animate while the studio's map is on the page; taken off, it stops
    if (!below && anim && !animating && panel.isConnected) { animating = true; setTimeout(() => { animating = false; mv.redraw(); }, 100); }
  }
  const redraw = () => mv.redraw();

  // ---- pointer: capture phase, so wall drawing doesn't also happen ---------------------------------------
  const view = mv.view;
  function mapPx(e) {
    const cam = mv.cam, r = view.getBoundingClientRect(), sx = ((e.clientX - r.left) * view.width) / r.width, sy = ((e.clientY - r.top) * view.height) / r.height;
    return [(sx - view.width / 2) / cam.z + cam.x, (sy - view.height / 2) / cam.z + cam.y];
  }
  function hit(px, py) {
    const list = lvz.objects.map((o, i) => [o, i]).filter(([o]) => o.map).sort((a, b) => b[0].layer - a[0].layer || b[1] - a[1]);
    for (const [o, i] of list) { const [fw, fh] = size(o); if (px >= o.x && py >= o.y && px < o.x + fw && py < o.y + fh) return i; }
    return -1;
  }
  const snap = (v) => (q("lzp-snap").checked ? Math.round(v / 16) * 16 : Math.round(v));
  const clamp = (v) => Math.max(0, Math.min(16384, v));
  const editing = (e) => lvz && view.getBoundingClientRect().width > 0 && q("lzp-edit").checked && q("lzp-show").checked && e.button === 0 && !space && !e.ctrlKey && !e.metaKey;
  view.addEventListener("pointerdown", (e) => {
    if (!editing(e)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    view.setPointerCapture(e.pointerId);
    const [px, py] = mapPx(e);
    let i = hit(px, py);
    if (i >= 0 && e.altKey) { const c = { ...lvz.objects[i], id: nextId() }; delete c.fromClv1; lvz.objects.push(c); i = lvz.objects.length - 1; setDirty(true); }
    if (i < 0) {
      if (!lvz.images.length || !lvz.images[img]) { say(lvz.images.length ? "Select an LVZ image, then click the map to place it." : "Add an image (from your computer, the stock images or your Armory) first, then click the map to place it.", false); return; }
      const p = pics[img], fw = p ? p.fw : 32, fh = p ? p.fh : 32;
      lvz.objects.push(Lvz.newObject({ map: true, image: img, x: clamp(snap(px - fw / 2)), y: clamp(snap(py - fh / 2)), layer: +q("lzp-layer").value, id: nextId(), time: showTime(img) }));
      i = lvz.objects.length - 1; setDirty(true);
    }
    const o = lvz.objects[i];
    sel = i; drag = { i, sx: px, sy: py, ox: o.x, oy: o.y };
    showSel(); count(); redraw();
  }, true);
  view.addEventListener("pointermove", (e) => {
    if (!drag) return;
    e.stopImmediatePropagation();
    const [px, py] = mapPx(e), o = lvz.objects[drag.i];
    const nx = clamp(snap(drag.ox + px - drag.sx)), ny = clamp(snap(drag.oy + py - drag.sy));
    if (nx !== o.x || ny !== o.y) { o.x = nx; o.y = ny; setDirty(true); showSel(); redraw(); }
  }, true);
  const up = (e) => { if (!drag) return; e.stopImmediatePropagation(); drag = null; count(); };
  view.addEventListener("pointerup", up, true);
  view.addEventListener("pointercancel", up, true);
  win.addEventListener("keyup", (e) => { if (e.key === " ") space = false; }, true);
  win.addEventListener("keydown", (e) => {
    if (e.key === " ") space = true;
    if (!q("lzp-edit").checked || e.target.closest?.("input, select, textarea, dialog")) return;
    if (e.key === "Escape" && !doc.querySelector("dialog[open]")) { e.preventDefault(); e.stopImmediatePropagation(); setPlacing(false, "Placement off: back to drawing walls."); return; }
    if (!lvz || sel < 0) return;
    const o = lvz.objects[sel]; if (!o || !o.map) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (d) { stop(); const k = e.shiftKey ? 16 : 1; o.x = clamp(o.x + d[0] * k); o.y = clamp(o.y + d[1] * k); setDirty(true); showSel(); redraw(); }
    else if (e.key === "Delete" || e.key === "Backspace") { stop(); q("lzp-del").click(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { stop(); q("lzp-dup").click(); }
  }, true);

  // ---- placement: on while placing objects; off on Esc, Done, a drawing tool, or Game labels taking the map
  const badge = doc.createElement("div");
  badge.className = "lzp-badge"; badge.hidden = true; badge.setAttribute("role", "status");
  const badgeText = Object.assign(doc.createElement("span"), { textContent: "LVZ placement: clicks place and move objects, not walls" });
  const done = Object.assign(doc.createElement("button"), { type: "button", textContent: "Done (Esc)", title: "Back to drawing walls" });
  badge.append(badgeText, done);
  view.parentElement.append(badge);
  done.addEventListener("click", () => setPlacing(false, "Placement off: back to drawing walls."));
  function setPlacing(on, note, keepPalette) {
    const was = q("lzp-edit").dataset.on === "1";
    on = !!on && q("lzp-show").checked;
    q("lzp-edit").checked = on; q("lzp-edit").dataset.on = on ? "1" : "";
    badge.hidden = !on;
    doc.body.classList.toggle("lvzplacing", on);
    q("lzp-editrow").classList.toggle("lzp-on", on);
    if (!on) { drag = null; if (sel >= 0) { sel = -1; showSel(); showList(); } }
    showScreen(on && where() === "screen");
    if (on && !was && mv.placingOn) mv.placingOn(); // the labels let go of the map
    if (!keepPalette) showPalette(); // not mid-drag: rebuilding would drop the image being dragged
    if (note) say(note, true);
    redraw();
  }

  // ---- on the screen: a game screen view over the map (lvz-screen.js) ----------------------------------
  const where = () => (panel.querySelector("input[name=lzpwhere]:checked") || {}).value || "map";
  const setWhere = (w) => { const r = panel.querySelector(`input[name=lzpwhere][value=${w}]`); if (r) r.checked = true; };
  const screen = LvzScreen.mount(view.parentElement, {
    lvz: () => lvz, pics: () => pics, image: () => img, visible: () => q("lzp-show").checked,
    selected: () => sel, select: (i) => { sel = i; showSel(); showList(); },
    make: (f) => Lvz.newObject({ id: nextId(), mode: 0, time: showTime(f.image), ...f }),
    changed: (live) => { setDirty(true); showSel(); if (!live) count(); },
    say,
  });
  function showScreen(on) {
    screen.show(on);
    badgeText.textContent = on ? "LVZ on the screen: drop or click images onto the game screen" : "LVZ placement: clicks place and move objects, not walls";
  }
  for (const r of panel.querySelectorAll("input[name=lzpwhere]")) r.addEventListener("change", () => {
    if (sel >= 0) { sel = -1; showSel(); showList(); }
    setPlacing(true, where() === "screen" ? "Drag an image onto the game screen, or select one and click there." : "Select an LVZ image, then click the map to place it.");
  });

  // ---- panel ------------------------------------------------------------------------------------------
  const nextId = () => Lvz.nextId(lvz);
  const showTime = (image) => showTimeOf(lvz && lvz.images[image] && lvz.images[image].file);
  function count() {
    const m = lvz ? lvz.objects.filter((o) => o.map).length : 0, s = lvz ? lvz.objects.length - m : 0;
    q("lzp-count").textContent = lvz ? `${m} on the map${s ? `, ${s} on the screen` : ""}` : "";
    q("lzp-pn").textContent = lvz ? `(${lvz.objects.length})` : "";
    showList();
    screen.redraw();
  }
  // every placed object: map ones select and jump there; screen ones select on the game screen
  function showList() {
    const ul = q("lzp-list"); ul.replaceChildren();
    if (!lvz) return;
    const head = (t) => { const li = doc.createElement("li"); li.className = "lzp-lh"; li.textContent = t; ul.append(li); };
    const map = lvz.objects.map((o, i) => [o, i]).filter(([o]) => o.map), scr = lvz.objects.map((o, i) => [o, i]).filter(([o]) => !o.map);
    const name = (o) => (lvz.images[o.image] ? lvz.images[o.image].file : `image ${o.image}`);
    const item = (o, i, text, title, click) => {
      const li = doc.createElement("li"), b = doc.createElement("button");
      b.type = "button"; b.className = "link" + (i === sel ? " on" : "");
      b.textContent = text + (Lvz.isReserved(o.id) ? " ⚙" : ""); b.title = title;
      b.addEventListener("click", click);
      li.append(b); ul.append(li);
    };
    if (map.length) head("On the map");
    for (const [o, i] of map) item(o, i, `${name(o)} · ${o.x}, ${o.y}`, `Id ${o.id}, ${Lvz.LAYERS[o.layer] || "layer " + o.layer}: select it and show it on the map`, () => {
      sel = i; const [fw, fh] = size(o), cam = mv.cam; cam.x = o.x + fw / 2; cam.y = o.y + fh / 2;
      if (!q("lzp-edit").checked) setPlacing(true); showSel(); showList(); redraw();
    });
    if (scr.length) head("On the screen");
    for (const [o, i] of scr) {
      const [sx, sy] = screen.position(o);
      item(o, i, `${name(o)} · ${sx}, ${sy}`, `Id ${o.id}: select it on the game screen`, () => {
        if (where() !== "screen" || !q("lzp-edit").checked) { setWhere("screen"); setPlacing(true); }
        sel = i; showSel(); showList(); screen.redraw();
      });
    }
    if (!map.length && !scr.length) { const li = doc.createElement("li"); li.className = "hint"; li.textContent = "Nothing placed yet."; ul.append(li); }
  }
  function showPalette() {
    const box = q("lzp-pal"); box.replaceChildren();
    if (!lvz || !lvz.images.length) { const p = doc.createElement("p"); p.className = "hint"; p.textContent = "No images yet: add one from your computer, the stock images or your Armory."; box.append(p); return; }
    lvz.images.forEach((im, i) => {
      const b = doc.createElement("button"); b.type = "button"; b.title = `${im.file}: select, then click the map`; b.setAttribute("aria-label", `Place ${im.file}`);
      if (i === img && q("lzp-edit").checked) b.className = "on";
      const c = doc.createElement("canvas"); c.width = 40; c.height = 40;
      const ctx = c.getContext("2d"), p = pics[i];
      ctx.imageSmoothingEnabled = false;
      if (p && p.canvas) { const z = Math.min(40 / p.fw, 40 / p.fh, 4); Lvz.drawFrame(ctx, p, im, 0, (40 - p.fw * z) / 2, (40 - p.fh * z) / 2, z); }
      else Lvz.drawFrame(ctx, null, im, 0, 4, 4, 1, "?");
      b.append(c);
      b.draggable = true;
      b.addEventListener("dragstart", (e) => { e.dataTransfer.setData("application/x-lvz-image", String(i)); e.dataTransfer.effectAllowed = "copy"; img = i; if (where() !== "screen" || !q("lzp-edit").checked) { setWhere("screen"); setPlacing(true, "Drop it on the game screen.", true); } });
      b.addEventListener("click", () => {
        img = i;
        if (sel >= 0) { sel = -1; showSel(); showList(); }
        setPlacing(true, where() === "screen" ? `Placing ${im.file}: click the game screen, or drag it there. Esc or Done when finished.` : `Placing ${im.file}: click the map. Esc or Done when finished.`); showPalette();
      });
      box.append(b);
    });
  }
  function showSel() {
    const o = lvz && lvz.objects[sel];
    q("lzp-sel").hidden = !o;
    if (!o) return;
    q("lzp-gm").hidden = !Lvz.isReserved(o.id);
    for (const l of panel.querySelectorAll(".lzp-scr")) l.hidden = o.map;
    // screen objects: their place on the screen shown (the reference point stays an inner detail)
    const at = !o.map ? screen.position(o) : [o.x, o.y];
    for (const k of ["x", "y"]) { F(k).min = o.map ? 0 : -4096; F(k).max = o.map ? 16384 : 8192; F(k).title = o.map ? "Map pixels" : "Screen pixels, at the size shown"; }
    q("lzp-refhint").textContent = !o.map ? screen.hint(o) + "." : "";
    F("x").value = at[0]; F("y").value = at[1]; F("layer").value = o.layer; F("mode").value = o.mode; F("time").value = (o.time / 10).toFixed(1); F("id").value = o.id;
  }
  q("lzp-sel").addEventListener("change", (e) => {
    const o = lvz && lvz.objects[sel], k = e.target.dataset.f; if (!o || !k) return;
    const v = +e.target.value;
    if (k === "time") o.time = Math.max(0, Math.min(4095, Math.round(v * 10)));
    else if ((k === "x" || k === "y") && !o.map) { screen.moveTo(o, +F("x").value || 0, +F("y").value || 0); showSel(); }
    else if (k === "x" || k === "y") o[k] = clamp(Math.round(v) || 0);
    else if (k === "id") o.id = Math.max(0, Math.min(32767, Math.round(v) || 0));
    else o[k] = Math.round(v) || 0;
    setDirty(true); showList(); redraw(); screen.redraw();
  });
  q("lzp-dup").addEventListener("click", () => {
    const o = lvz && lvz.objects[sel]; if (!o) return;
    const c = { ...o, id: nextId(), x: o.map ? clamp(o.x + 16) : Math.min(2047, o.x + 16), y: o.map ? clamp(o.y + 16) : Math.min(2047, o.y + 16) }; delete c.fromClv1;
    lvz.objects.push(c); sel = lvz.objects.length - 1; setDirty(true); showSel(); count(); redraw();
  });
  q("lzp-del").addEventListener("click", () => {
    if (!lvz || !lvz.objects[sel]) return;
    lvz.objects.splice(sel, 1); sel = -1; setDirty(true); showSel(); count(); redraw();
  });
  q("lzp-show").addEventListener("change", () => { if (!q("lzp-show").checked) setPlacing(false); redraw(); });
  q("lzp-edit").addEventListener("change", () => { setPlacing(q("lzp-edit").checked); });

  // ---- adding images: from the computer, the Armory, another .lvz, the stock art -------------------------
  function ensureLvz() { if (!lvz) { lvz = Lvz.blank(); src = { name: NEW_NAME, from: "new" }; showFile(); } }
  async function addImage(fileName, bytes, frames) {
    const name = Lvz.safeName(fileName);
    await Lvz.imageCanvas(name, bytes); // throws when it isn't a picture
    Lvz.putFile(lvz, name, bytes);
    let i = lvz.images.findIndex((im) => im.file.toLowerCase() === name.toLowerCase());
    if (i < 0) { lvz.images.push({ file: name, cols: 1, rows: 1, time: 100, ...(frames || {}) }); i = lvz.images.length - 1; }
    return i;
  }
  async function afterAdd(i, what) {
    pics = await Lvz.pictures(lvz); setDirty(true);
    if (i >= 0) { img = i; setPlacing(true, `${what} Click the map to place it.`); }
    showPalette();
  }
  q("lzp-addimg").addEventListener("change", async (e) => {
    const chosen = [...e.target.files]; e.target.value = "";
    const big = tooBig(chosen); if (big) { say(big, false); return; } // before reading any of them
    ensureLvz();
    let last = -1;
    for (const f of chosen) {
      try { last = await addImage(f.name, new Uint8Array(await f.arrayBuffer())); }
      catch { say(`${f.name} couldn't be read as an image.`, false); }
    }
    if (last >= 0) await afterAdd(last, chosen.length > 1 ? `Added ${chosen.length} images.` : `Added ${chosen[0].name}.`);
  });
  /** The bytes of a Your LVZ or Armory item, or null (said). */
  async function itemBytes(id, what) {
    const f = await mv.lib.fileBytes(id);
    if (!f.ok) { say(`Couldn't read ${what}.`, false); return null; }
    return f.bytes;
  }
  q("lzp-from").addEventListener("change", async (e) => {
    const v = e.target.value; e.target.value = ""; if (!v) return;
    const kind = v.slice(0, v.indexOf(":")), id = v.slice(v.indexOf(":") + 1);
    ensureLvz();
    try {
      if (kind === "arm") {
        const it = pictures.find((x) => x.id === id); if (!it) return;
        const bytes = await itemBytes(id, "that Armory item"); if (!bytes) return;
        const ext = bytes[0] === 0x42 && bytes[1] === 0x4d ? ".bmp" : bytes[0] === 0x47 ? ".gif" : ".png";
        await afterAdd(await addImage(it.name.replace(/\.[a-z0-9]+$/i, "") + ext, bytes), `Added ${it.name} from your Armory.`);
      } else {
        // every image of another .lvz, added to this one (the other file isn't changed)
        const libId = kind === "arena" ? (keptCopy(files.find((f) => f.name === id), items) || {}).id : id;
        const bytes = libId ? await itemBytes(libId, "that .lvz") : null; if (!bytes) return;
        const other = await Lvz.read(bytes);
        let last = -1, n = 0;
        for (const im of other.images) {
          const file = other.files.find((x) => x.name.toLowerCase() === im.file.toLowerCase()); if (!file) continue;
          try { last = await addImage(im.file, await Lvz.fileData(file), { cols: im.cols, rows: im.rows, time: im.time }); n++; } catch { /* not a picture */ }
        }
        if (last < 0) { say("That .lvz has no images to add.", false); return; }
        await afterAdd(last, `Added ${n} image${n === 1 ? "" : "s"}.`);
      }
    } catch (err) { say(err.message, false); }
  });
  function showStock() {
    const box = q("lzp-stockgrid"); box.replaceChildren();
    q("lzp-stock").hidden = !Art.ITEMS.length;
    for (const [kind, title] of STOCK_KINDS) {
      const list = Art.ITEMS.filter((x) => x.kind === kind); if (!list.length) continue;
      const h = doc.createElement("p"); h.className = "lzp-sh"; h.textContent = title; box.append(h);
      const row = doc.createElement("div"); row.className = "lzp-srow";
      for (const it of list) {
        const b = doc.createElement("button"); b.type = "button";
        b.title = `${it.label} (${it.use === "both" ? "screen or map" : it.use === "map" ? "map" : "screen"}${it.frames ? `, ${it.frames} frames` : ""})`;
        b.setAttribute("aria-label", `Add ${it.label}`);
        const im = doc.createElement("img"); im.alt = ""; im.src = Art.url(it); im.loading = "lazy";
        if (it.frames) { im.style.objectFit = "cover"; im.style.objectPosition = "left"; im.style.aspectRatio = `${it.frameW} / ${it.h}`; }
        b.append(im);
        b.addEventListener("click", () => addStock(it));
        row.append(b);
      }
      box.append(row);
    }
  }
  async function addStock(it) {
    ensureLvz();
    try {
      let i = lvz.images.findIndex((x) => x.file.toLowerCase() === it.file.toLowerCase());
      if (i < 0) {
        const r = await mv.fetchImpl(Art.url(it), { credentials: "same-origin" }).catch(() => null);
        if (!r || !r.ok) { say(`Couldn't load ${it.label}.`, false); return; }
        Lvz.putFile(lvz, it.file, new Uint8Array(await r.arrayBuffer()));
        lvz.images.push(Art.lvzImage(it)); i = lvz.images.length - 1;
        pics = await Lvz.pictures(lvz); setDirty(true);
      }
      img = i;
      if (it.use === "screen" && where() !== "screen") setWhere("screen");
      else if (it.use === "map" && where() !== "map") setWhere("map");
      const on = where() === "screen";
      setPlacing(true, `${it.label}: ${on ? "click the game screen, or drag it from the images above" : "click the map"} to place it.${it.kind === "countdown" ? " It shows once, then goes." : ""}`);
    } catch (err) { say(err.message, false); }
  }
  showStock();

  // ---- which file, save, publish ------------------------------------------------------------------------------
  const srcValue = () => (!src ? "" : src.from === "lib" ? "lib:" + src.libId : src.from === "arena" ? "arena:" + src.name : "new:");
  function showFile() { q("lzp-fname").textContent = src ? src.name : NEW_NAME; if (q("lzp-src").options.length) q("lzp-src").value = srcValue(); }
  async function useLvz(next, from) {
    fileNo++; // another file is open: a save still running for the one before stops there
    lvz = next; src = from; sel = -1; img = lvz.images.length ? 0 : -1; setDirty(false);
    pics = await Lvz.pictures(lvz);
    showPalette(); showSel(); count(); showFile(); redraw();
  }
  async function open(v) {
    const kind = v.slice(0, v.indexOf(":")), id = v.slice(v.indexOf(":") + 1);
    try {
      if (kind === "arena") {
        const item = keptCopy(files.find((f) => f.name === id), items);
        if (!item) { say(`${id} is on ${(mv.place() || {}).arena || "the arena"}, but the zone doesn't send its files and Your LVZ keeps no copy of it. Open it in the LVZ studio from your computer instead.`, false); return false; }
        const bytes = await itemBytes(item.id, id); if (!bytes) return false;
        await useLvz(await Lvz.read(bytes), { name: id, from: "arena" });
      } else if (kind === "lib") {
        const item = items.find((x) => x.id === id);
        const bytes = item ? await itemBytes(id, "that .lvz from Your LVZ") : null; if (!bytes) return false;
        await useLvz(await Lvz.read(bytes), { name: arenaSafe(item.name), from: "lib", libId: id });
      } else {
        await useLvz(Lvz.blank(), { name: freeName([...files.map((f) => f.name), ...items.map((x) => x.name)]), from: "new" });
      }
      return true;
    } catch (err) { say(err.message, false); return false; }
  }
  // switching files never asks: unsaved placements are saved with the map first
  q("lzp-src").addEventListener("change", async (e) => {
    const v = e.target.value; if (!v || v === srcValue()) return;
    if (dirty && !(await save(true))) { showFile(); return; }
    if (await open(v)) say(`Now placing into ${src.name}.`, true);
  });
  const group = (select, groups) => { for (const [label, list] of groups) { const g = doc.createElement("optgroup"); g.label = label; for (const [v, t] of list) g.append(new Option(t, v)); select.append(g); } };
  async function lists() {
    const my = k.beginListing(), place = mv.place();
    const [content, lib, all] = await Promise.all([
      place ? mv.ops(place.zoneId, "arena_content", { name: place.arena }) : null,
      mv.api(`${ARMORY}?kind=lvz`),
      mv.api(ARMORY),
    ]);
    const listed = lvzItems(lib);
    // a later listing (another arena, or after a save) is the one shown
    if (!k.finishListing(my, place, listed, Boolean(lib && lib.ok))) return;
    files = content && content.ok ? arenaFiles(content.data && content.data.ok).files : [];
    items = listed; pictures = pictureItems(all);
    signedIn = !(lib && (lib.status === 401 || (lib.error && lib.error.code === "not_signed_in")));
    const from = q("lzp-from"); from.replaceChildren(new Option(pictures.length ? "From your Armory…" : "From another .lvz…", ""));
    group(from, fromGroups({ arena: place ? place.arena : "", files, items, pictures, src }));
    const s2 = q("lzp-src"); s2.replaceChildren();
    group(s2, srcGroups({ arena: place ? place.arena : "", files, items }));
    if (src && ![...s2.options].some((o) => o.value === srcValue())) s2.append(new Option(src.name, srcValue()));
    q("lzp-save").disabled = !signedIn || k.saving();
    q("lzp-save").title = signedIn ? "Keep these placements with the map; the map's Put on puts them on the arena" : "Sign in to keep .lvz files in Your LVZ";
    showFile();
  }
  async function bytes() {
    const b = await Lvz.write(lvz);
    if (b.length > LVZ_MAX) throw new Error(`It's ${kb(b.length)}; an arena's .lvz files must be 5 MB or smaller.`);
    return b;
  }
  // Save LVZ, through the keeper: one save at a time, and Save LVZ is off while one runs (a double click
  // can't make two copies of the same file). Nothing on the map or in the list resets.
  async function save(quiet, place = mv.place()) {
    if (!lvz) return true;
    const btn = q("lzp-save");
    btn.disabled = true;
    try {
      const named = src.name; // a rename made while the save runs (picking an arena) is kept
      const r = await k.saveLatest({ place, state: () => ({ src, files, items }), bytes, rev: () => edits, file: () => fileNo,
        saved: (x) => { src = src.name !== named ? { ...x.src, name: src.name } : x.src; }, refresh: lists });
      if (!r.ok) { say(r.message, false); return false; }
      if (r.moved) { if (!quiet) say(`${r.src.name} ${place ? "saved with the map" : "saved in Your LVZ"}; now placing into ${src.name}.`, true); return true; }
      if (r.rev === edits) setDirty(false); // else edits are still coming in: Save LVZ stays lit
      const name = r.src.name;
      if (r.rev !== edits) {
        say(`A copy of ${name} is kept, but edits were still coming in: it isn't fully saved yet. Save LVZ again once you stop.`, false);
        return true;
      }
      const warning = r.warning + (r.refreshFailed ? ` The lists didn't refresh: ${r.refreshFailed}` : "");
      if (!quiet || warning) say((place ? `Saved with the map. Put on ${place.arena} puts ${name} on it along with the map.` : `Saved in Your LVZ. To put it on an arena, pick one of your arenas and Save LVZ again.`) + warning, !warning);
      return true;
    } finally { btn.disabled = !signedIn || k.saving(); }
  }
  q("lzp-save").addEventListener("click", () => save(false));

  /** The map's Put on, once the map is on `place`: every .lvz waiting for it is put on too (unsaved
      placements in the open file are saved first so they aren't left behind). Answers a sentence. */
  async function publish(place) {
    if (dirty && !(await save(true, place))) return "The LVZ couldn't be saved, so it wasn't put on.";
    const res = await k.publish(place);
    if (res.done.length) lists();
    const later = dirty ? ` Placements made since ${src.name} was saved aren't on ${place.arena} yet: Save LVZ, then Put on.` : "";
    return (publishWords(place, res) + later).trim();
  }

  /** Another arena was picked: its own waiting list and files. An untouched new file gives way to what
      that arena has (as on opening the page); placements made meanwhile stay open. */
  async function placeChanged() {
    const place = mv.place();
    if (mv.waitingChanged) mv.waitingChanged();
    await lists();
    // a new file, named before this arena's files were known, takes a name none of them has: its Put on
    // must not replace one of the arena's files by chance
    // (also a draft saved here with no arena picked: the name was picked without this arena's files too)
    if (src && (src.from === "new" || (src.from === "lib" && loose.includes(src.libId)))) {
      const name = freeName([...files.map((f) => f.name), ...items.map((x) => x.name)]);
      if (name !== src.name) { src = { ...src, name }; showFile(); }
    }
    if (!dirty && (!src || src.from === "new") && !(lvz && lvz.objects.length)) {
      const v = firstOpen({ pending: pending(), files, items });
      if (v !== "new:" && (await open(v))) { await lists(); if (pending().length) say(`${pending().map((x) => x.name).join(", ")} saved with the map, not put on yet.`, true); }
    } else if (place && src && src.from === "arena") {
      say(`Still placing into ${src.name}, opened from another arena: Save LVZ keeps it for ${place.arena}, and Put on would replace ${place.arena}'s file of that name.`, true);
    }
  }

  const ready = (async () => {
    await lists();
    const v = firstOpen({ search: win.location.search, pending: pending(), files, items });
    const ok = await open(v);
    if (!ok) await open("new:");
    else if (v.startsWith("lib:") && pending().length && !new URLSearchParams(win.location.search).get("lvzlib")) {
      say(`${pending().map((x) => x.name).join(", ")} saved with the map, not put on yet.`, true);
    }
    await lists();
    if (mv.waitingChanged) mv.waitingChanged();
    const p = new URLSearchParams(win.location.search);
    if (p.get("lvz") || p.get("lvzlib")) { setPlacing(true); panel.scrollIntoView({ block: "nearest" }); }
  })();

  return {
    overlay, ready, publish, placeChanged,
    /** Whether the open arena has .lvz waiting (or unsaved placements): the map's Put on stays on for them. */
    pending: () => pending().length > 0 || dirty,
    placing: () => q("lzp-edit").checked,
    stopPlacing: (note) => { if (q("lzp-edit").checked) setPlacing(false, note); },
  };
}
