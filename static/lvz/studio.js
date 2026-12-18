// LVZ studio (/create/lvz/): the Dare zone's LVZ editor (lvz-studio.js), ported as an ES module;
// only the look and where files are kept differ. mount(root, { fetch }) builds it inside root.
// Open one of an arena's .lvz files, one of Your LVZ, an .lvz or a Toolkit .ini project (with its
// images) from disk, or start empty; manage files and images (animation frames, rows, columns,
// period); list and edit objects (map or screen, id, position, layer, mode, display time); see
// screen objects on a screen-sized preview and drag them; keep it in Your LVZ (the Armory's lvz
// kind); and publish it to an arena you own, which takes effect when the arena restarts.
//
// Where Dare's server kept things, this site has:
//   Your LVZ (/arena/api/lvzlib*)        the account's Armory, kind lvz (armory-api.js). Save is a new
//                                        copy that replaces the old one, as Your tilesets and maps do.
//   the arena (/arena/api/upload, /map)  the zone link (POST /api/me/zones/{id}/ops): arena_content
//                                        lists its level files and map, add_arena_file publishes (after
//                                        an owner upload, uploads.js), restart_arena restarts it.
//   an arena's .lvz bytes                the zone link names its files and their hashes but doesn't
//                                        send them: one opens when Your LVZ or Your maps keeps a copy
//                                        with the same SHA-256.
// Map objects are typed in here; placing them on the map itself is the map editor's (#337).
// opts: fetch; place, an arena picked up front ({ zoneId, zone, arena }, as on the arena page's
// Look tab), which the arena picker then shows alone; onPublished(files), told the arena's .lvz files
// after a Publish; restart, given with place: the zone's restart (() => { ok, words } | null), or null
// when this player may not restart the arena, so none is offered.
// Text goes in with textContent only.
import { Lvz } from "./lvz.js";
import { Lvl } from "../map/lvl.js";
import { Dlg } from "../map/dialogs.js";
import { api } from "../account.js";
import { armory, armoryMessage, ARMORY } from "../armory-api.js";
import { pilotName } from "../map/library.js";
import { myArenas, zoneOp } from "../map/arena-send.js";
import { upload, uploadWords } from "../uploads.js";
import { sha256Hex, sameUpload, ownerRefusal } from "../zone-owner.js";
import { zoneMessage } from "../zones.js";
import { LVZ_MAX, kb, tooBig, arenaSafe, lvzItems, arenaFiles, keptCopy, openGroups, arenaChoices, fixedArena } from "./studio-data.js";

const ask = (t, o) => Dlg.confirm(t, o);
const askText = (t, o) => Dlg.prompt(t, o);
const SIZES = [[1024, 768], [1280, 1024], [1920, 1080], [800, 600]];

const TEMPLATE = `
  <div class="lz-bar">
    <label class="lz-mini">Arena <select class="lz-arena" aria-label="Arena to publish to"><option value="">None</option></select></label>
    <select class="lz-open" aria-label="Open an .lvz"><option value="">Open…</option></select>
    <label class="button-like" title="An .lvz, or a Toolkit .ini project with its image files">File…<input type="file" class="lz-file sr-only" multiple></label>
    <button type="button" class="lz-new">New</button>
    <b class="lz-name"></b> <span class="lz-dirty" hidden>Unsaved</span>
    <span class="lz-grow"></span>
    <button type="button" class="button lz-save" title="Keep it in Your LVZ, in your Armory (the arena doesn't change)">Save</button>
    <button type="button" class="lz-saveas">Save as new</button>
    <button type="button" class="lz-dl">.lvz</button>
    <button type="button" class="lz-dlini" title="The .ini project (BuildLevel); the files are the .lvz's own">.ini</button>
    <button type="button" class="button lz-publish" title="Put it on the arena; players get it when the arena restarts">Publish to arena</button>
  </div>
  <p class="lz-msg" role="status"></p>
  <div class="lz-body">
    <aside class="lz-col">
      <section class="lz-card">
        <p class="kicker">Images <span class="hint lz-imgcount"></span></p>
        <ul class="lz-images"></ul>
        <label class="button-like">Add images…<input type="file" class="lz-addimg sr-only" accept=".png,.bmp,.bm2,.gif,.jpg,.jpeg" multiple></label>
        <p class="hint">PNG, BMP or GIF; pure black shows as see-through in game. An image can be a sheet of frames: set columns and rows, and the period for the whole run (1/100 s).</p>
      </section>
      <section class="lz-card">
        <p class="kicker">Files <span class="hint lz-filecount"></span></p>
        <ul class="lz-files"></ul>
        <label class="button-like" title="Any file the game should get: images, replacement graphics (.bm2), sounds (.wa2)…">Add files…<input type="file" class="lz-addfile sr-only" multiple></label>
      </section>
    </aside>
    <div class="lz-main">
      <div class="lz-tabs" role="tablist">
        <button type="button" role="tab" class="on" data-tab="screen" aria-selected="true">Screen objects</button>
        <button type="button" role="tab" data-tab="map" aria-selected="false">Map objects</button>
      </div>
      <section class="lz-pane" data-pane="screen">
        <div class="lz-row"><select class="lz-size" aria-label="Screen size"></select>
          <label class="lz-mini"><input type="checkbox" class="lz-anchors" checked> Reference points</label>
          <label class="lz-mini"><input type="checkbox" class="lz-anim" checked> Animate</label></div>
        <canvas class="lz-screen" aria-label="Screen preview: drag screen objects to move them"></canvas>
        <p class="hint">Reference points are where our client puts them on a default HUD, as measured against Continuum (they move with each player's HUD settings). Drag an object to move it; its offset from its reference point changes.</p>
      </section>
      <section class="lz-pane" data-pane="map" hidden>
        <canvas class="lz-mapview" width="512" height="512" aria-label="Where the map objects are on the arena's map"></canvas>
        <p class="hint lz-maphint"></p>
      </section>
    </div>
    <aside class="lz-col">
      <section class="lz-card">
        <p class="kicker">Objects <span class="hint lz-objcount"></span></p>
        <select class="lz-filter" aria-label="Which objects"><option value="all">all</option><option value="screen">screen</option><option value="map">map</option></select>
        <ul class="lz-objs"></ul>
        <div class="lz-row">
          <button type="button" class="lz-addscreen">+ Screen object</button>
          <button type="button" class="lz-addmap">+ Map object</button></div>
        <div class="lz-row">
          <button type="button" class="lz-dup">Duplicate</button>
          <button type="button" class="lz-danger lz-del">Delete</button></div>
      </section>
      <section class="lz-card lz-form" hidden>
        <p class="kicker">Object</p>
        <label class="lz-f">Kind <select data-f="map"><option value="false">screen</option><option value="true">map</option></select></label>
        <label class="lz-f">Image <select data-f="image"></select></label>
        <label class="lz-f" title="For *objon / *objoff and bots">Id <input type="number" data-f="id" min="0" max="32767"></label>
        <label class="lz-f lz-scr">X from <select data-f="xRef"></select></label>
        <label class="lz-f">X <input type="number" data-f="x"></label>
        <label class="lz-f lz-scr">Y from <select data-f="yRef"></select></label>
        <label class="lz-f">Y <input type="number" data-f="y"></label>
        <label class="lz-f">Layer <select data-f="layer"></select></label>
        <label class="lz-f">Shown <select data-f="mode"></select></label>
        <label class="lz-f" title="How long it stays up after it is shown; 0 = until turned off">Seconds <input type="number" data-f="time" min="0" max="409.5" step="0.1"></label>
        <p class="hint lz-warn lz-gmnote" hidden>Set by the game mode: ids 2000–2999 belong to game modes, which turn these objects on and off (and may rebuild them).</p>
        <p class="hint lz-mapnote" hidden>Map coordinates are pixels: 16 per tile, 0–16384 across.</p>
      </section>
    </aside>
  </div>`;
const MODE_TEXT = ["always", "on entering the zone", "on entering the arena", "on a kill", "on death", "when turned on (*objon)"];

export function mount(root, opts = {}) {
  const fetchImpl = opts.fetch || globalThis.fetch.bind(globalThis);
  const lib = armory(fetchImpl);
  root.classList.add("lvzstudio");
  root.innerHTML = TEMPLATE; // fixed markup; data goes in with textContent
  const q = (c) => root.querySelector("." + c);
  // the picked arena: { zoneId, zone, arena } from myArenas, its .lvz files and map (arenaFiles)
  // with opts.place, `place` is set once the arena has been read (so a Publish knows its files)
  let place = null, levelFiles = [], arenaMap = null, arenas = [];
  let lvz = Lvz.blank(), pics = [], src = { name: "graphics.lvz", from: "new", libId: null };
  let sel = -1, dirty = false, tab = "screen", drag = null, mapGrid = null;
  const arena = () => (place ? place.arena : "");
  const say = (t, ok) => { const m = q("lz-msg"); m.textContent = t || ""; m.className = "lz-msg " + (ok ? "ok" : "bad"); };
  const setDirty = (d) => { dirty = d; q("lz-dirty").hidden = !d; };
  window.addEventListener("beforeunload", (e) => { if (dirty && root.isConnected) { e.preventDefault(); e.returnValue = ""; } });

  // fixed option lists
  for (const [w, h] of SIZES) q("lz-size").append(new Option(`${w} × ${h}`, `${w}x${h}`));
  const form = q("lz-form"), F = (k) => form.querySelector(`[data-f=${k}]`);
  Lvz.REFS.forEach(([p, d], i) => { F("xRef").append(new Option(`${p || "–"} ${d}`, i)); F("yRef").append(new Option(`${p || "–"} ${d}`, i)); });
  Lvz.LAYERS.forEach((l, i) => F("layer").append(new Option(l.replace(/([a-z])([A-Z])/g, "$1 $2"), i)));
  MODE_TEXT.forEach((m, i) => F("mode").append(new Option(m, i)));

  // ---- lists -------------------------------------------------------------------------------------
  const imageLabel = (i) => { const im = lvz.images[i]; return im ? `${i}: ${im.file}` : `${i}: (none)`; };
  const small = (text, cls) => { const b = document.createElement("button"); b.type = "button"; if (cls) b.className = cls; b.textContent = text; return b; };
  function renderImages() {
    const ul = q("lz-images"); ul.replaceChildren();
    q("lz-imgcount").textContent = `${lvz.images.length}`;
    lvz.images.forEach((im, i) => {
      const li = document.createElement("li");
      const c = document.createElement("canvas"); c.width = 40; c.height = 40; c.className = "lz-thumb";
      const p = pics[i], ctx = c.getContext("2d");
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 40, 40);
      if (p && p.canvas) { const z = Math.min(40 / p.fw, 40 / p.fh, 4); Lvz.drawFrame(ctx, p, im, 0, (40 - p.fw * z) / 2, (40 - p.fh * z) / 2, z); }
      else Lvz.drawFrame(ctx, null, im, 0, 4, 4, 1, "?");
      const info = document.createElement("div"); info.className = "lz-iminfo";
      const n = document.createElement("b"); n.textContent = `${i}: ${im.file}`; n.title = p && p.missing ? "This file isn't in the .lvz (it may come from another one)" : "";
      if (p && p.missing) n.classList.add("missing");
      const num = (label, key, min, max, title) => {
        const l = document.createElement("label"); l.className = "lz-mini"; l.title = title || "";
        l.append(label + " ");
        const inp = document.createElement("input"); inp.type = "number"; inp.min = min; inp.max = max; inp.value = im[key];
        inp.addEventListener("change", async () => { im[key] = Math.max(min, Math.min(max, Math.round(+inp.value || min))); inp.value = im[key]; setDirty(true); await refreshPics(); });
        l.append(inp); return l;
      };
      const row = document.createElement("div"); row.className = "lz-row";
      row.append(num("cols", "cols", 1, 64, "Frames across"), num("rows", "rows", 1, 64, "Frames down"), num("period", "time", 0, 32767, "Time for the whole animation, 1/100 s"));
      const uses = lvz.objects.filter((o) => o.image === i).length;
      const del = small("Remove", "lz-danger");
      del.setAttribute("aria-label", `Remove image ${im.file}`);
      del.addEventListener("click", async () => {
        if (uses && !(await ask(`Remove image ${i} (${im.file})? ${uses} object${uses === 1 ? "" : "s"} using it go too.`, { ok: "Remove", danger: true }))) return;
        Lvz.removeImage(lvz, i); sel = -1; setDirty(true); await refreshPics(); renderAll();
      });
      const u = document.createElement("span"); u.className = "hint"; u.textContent = `${p && p.canvas ? `${p.fw}×${p.fh}` : "?"} · ${uses} object${uses === 1 ? "" : "s"}`;
      info.append(n, row, u, del);
      li.append(c, info); ul.append(li);
    });
    if (!lvz.images.length) { const li = document.createElement("li"); li.className = "hint"; li.textContent = "No images yet: add some, then objects that show them."; ul.append(li); }
    F("image").replaceChildren(...lvz.images.map((_, i) => new Option(imageLabel(i), i)));
  }
  function renderFiles() {
    const ul = q("lz-files"); ul.replaceChildren();
    q("lz-filecount").textContent = `${lvz.files.length}`;
    for (const f of lvz.files) {
      const li = document.createElement("li");
      const n = document.createElement("span"); n.className = "lz-fname"; n.textContent = f.name;
      const size = document.createElement("span"); size.className = "hint"; size.textContent = kb(f.data ? f.data.length : f._sec ? f._sec.size : 0);
      const dl = small("↓", "lz-icon"); dl.title = `Download ${f.name}`; dl.setAttribute("aria-label", `Download ${f.name}`);
      dl.addEventListener("click", async () => download(await Lvz.fileData(f), f.name, "application/octet-stream"));
      const rm = small("×", "lz-icon lz-danger"); rm.title = `Remove ${f.name}`; rm.setAttribute("aria-label", `Remove ${f.name}`);
      rm.addEventListener("click", async () => {
        const used = lvz.images.some((im) => im.file.toLowerCase() === f.name.toLowerCase());
        if (!(await ask(`Remove ${f.name} from the .lvz?${used ? " Images that use it will show nothing in game unless another .lvz has it." : ""}`, { ok: "Remove", danger: true }))) return;
        lvz.files = lvz.files.filter((x) => x !== f); setDirty(true); await refreshPics(); renderAll();
      });
      li.append(n, size, dl, rm); ul.append(li);
    }
  }
  function objLabel(o) {
    const im = lvz.images[o.image];
    const where = o.map ? `map ${o.x}, ${o.y}` : `screen ${(Lvz.REFS[o.xRef] || [""])[0]}${o.x}, ${(Lvz.REFS[o.yRef] || [""])[0]}${o.y}`;
    return `${Lvz.isReserved(o.id) ? "⚙ " : ""}#${o.id} ${im ? im.file : "image " + o.image} · ${where}`;
  }
  function renderObjects() {
    const ul = q("lz-objs"), filter = q("lz-filter").value; ul.replaceChildren();
    const maps = lvz.objects.filter((o) => o.map).length;
    q("lz-objcount").textContent = `${lvz.objects.length} (${lvz.objects.length - maps} screen, ${maps} map)`;
    let shown = 0;
    lvz.objects.forEach((o, i) => {
      if ((filter === "map" && !o.map) || (filter === "screen" && o.map)) return;
      if (shown++ >= 400) return;
      const li = document.createElement("li");
      const b = small(objLabel(o), "open" + (i === sel ? " on" : ""));
      b.title = `${Lvz.LAYERS[o.layer] || ""} · ${MODE_TEXT[o.mode] || ""}${Lvz.isReserved(o.id) ? " · set by the game mode" : ""}`;
      b.addEventListener("click", () => { select(i); if (o.map !== (tab === "map")) setTab(o.map ? "map" : "screen"); });
      li.append(b); ul.append(li);
    });
    if (shown > 400) { const li = document.createElement("li"); li.className = "hint"; li.textContent = `…and ${shown - 400} more.`; ul.append(li); }
    if (!lvz.objects.length) { const li = document.createElement("li"); li.className = "hint"; li.textContent = "No objects."; ul.append(li); }
  }
  function renderForm() {
    const o = lvz.objects[sel];
    form.hidden = !o;
    if (!o) return;
    F("map").value = String(o.map); F("image").value = o.image; F("id").value = o.id;
    F("xRef").value = o.xRef; F("yRef").value = o.yRef; F("x").value = o.x; F("y").value = o.y;
    F("layer").value = o.layer; F("mode").value = o.mode; F("time").value = (o.time / 10).toFixed(1);
    for (const el of form.querySelectorAll(".lz-scr")) el.hidden = o.map;
    q("lz-mapnote").hidden = !o.map;
    q("lz-gmnote").hidden = !Lvz.isReserved(o.id);
    F("x").min = o.map ? 0 : -2048; F("x").max = o.map ? 16384 : 2047; F("y").min = F("x").min; F("y").max = F("x").max;
  }
  form.addEventListener("change", (e) => {
    const o = lvz.objects[sel], k = e.target.dataset.f;
    if (!o || !k) return;
    const v = e.target.value;
    if (k === "map") { o.map = v === "true"; if (o.map) { o.x = 8192; o.y = 8192; } else { o.xRef = 1; o.yRef = 1; o.x = 0; o.y = 0; } }
    else if (k === "time") o.time = Math.max(0, Math.min(4095, Math.round(+v * 10)));
    else if (k === "id") o.id = Math.max(0, Math.min(32767, Math.round(+v) || 0));
    else o[k] = Math.round(+v) || 0;
    setDirty(true); renderAll();
  });
  function select(i) { sel = i; renderObjects(); renderForm(); drawScreen(); drawMap(); }
  function renderAll() {
    q("lz-name").textContent = src.name + (src.from === "arena" ? ` (on ${arena()})` : src.from === "lib" ? " (Your LVZ)" : "");
    renderImages(); renderFiles(); renderObjects(); renderForm(); drawScreen(); drawMap();
    q("lz-publish").disabled = !place;
    q("lz-publish").title = place ? `Put it on ${place.arena}; players get it when the arena restarts` : "Pick one of your arenas first";
  }
  async function refreshPics() { pics = await Lvz.pictures(lvz); }

  // ---- screen preview ----------------------------------------------------------------------------
  const screen = q("lz-screen");
  const screenSize = () => q("lz-size").value.split("x").map(Number);
  function screenPos(o) { const [w, h] = screenSize(), [ax] = Lvz.anchor(o.xRef, w, h), [, by] = Lvz.anchor(o.yRef, w, h); return [ax + o.x, by + o.y]; }
  function objSize(o) { const p = pics[o.image]; return p ? [p.fw, p.fh] : [32, 32]; }
  function drawScreen() {
    if (tab !== "screen") return;
    const [w, h] = screenSize();
    if (screen.width !== w) screen.width = w;
    if (screen.height !== h) screen.height = h;
    const ctx = screen.getContext("2d"), t = performance.now();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#03060c"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#ffffff10"; for (let x = 0; x < w; x += 64) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke(); }
    const anim = q("lz-anim").checked;
    const order = lvz.objects.map((o, i) => [o, i]).filter(([o]) => !o.map).sort((a, b) => a[0].layer - b[0].layer);
    for (const [o, i] of order) {
      const [x, y] = screenPos(o), im = lvz.images[o.image];
      Lvz.drawFrame(ctx, pics[o.image], im || {}, anim && im ? Lvz.frameAt(im, t) : 0, x, y, 1, im ? im.file : "?");
      if (i === sel) { const [fw, fh] = objSize(o); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.strokeRect(x - 1, y - 1, fw + 2, fh + 2); ctx.lineWidth = 1; }
    }
    if (q("lz-anchors").checked) {
      ctx.font = "bold 13px sans-serif";
      Lvz.REFS.forEach(([p], r) => {
        const [ax, ay] = Lvz.anchor(r, w, h);
        ctx.fillStyle = "#46e0ee"; ctx.fillRect(ax - 2, ay - 2, 4, 4);
        ctx.fillText(p || "0", Math.min(w - 12, Math.max(2, ax + 4)), Math.min(h - 4, Math.max(14, ay + 14)));
      });
      const o = lvz.objects[sel];
      if (o && !o.map) { // a line from the selected object's reference points to it
        const [x, y] = screenPos(o), [ax] = Lvz.anchor(o.xRef, w, h), [, by] = Lvz.anchor(o.yRef, w, h);
        ctx.strokeStyle = "#f5b94a"; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(ax, by); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }
  const screenAt = (e) => { const r = screen.getBoundingClientRect(); return [((e.clientX - r.left) * screen.width) / r.width, ((e.clientY - r.top) * screen.height) / r.height]; };
  function hitScreen(px, py) {
    const list = lvz.objects.map((o, i) => [o, i]).filter(([o]) => !o.map).sort((a, b) => b[0].layer - a[0].layer || b[1] - a[1]);
    for (const [o, i] of list) { const [x, y] = screenPos(o), [fw, fh] = objSize(o); if (px >= x && py >= y && px < x + fw && py < y + fh) return i; }
    return -1;
  }
  screen.addEventListener("pointerdown", (e) => {
    const [px, py] = screenAt(e), i = hitScreen(px, py);
    select(i);
    if (i < 0) return;
    const o = lvz.objects[i];
    drag = { i, sx: px, sy: py, ox: o.x, oy: o.y };
    screen.setPointerCapture(e.pointerId);
  });
  screen.addEventListener("pointermove", (e) => {
    if (!drag) { const [px, py] = screenAt(e); screen.style.cursor = hitScreen(px, py) >= 0 ? "move" : "default"; return; }
    const [px, py] = screenAt(e), o = lvz.objects[drag.i];
    o.x = Math.max(-2048, Math.min(2047, Math.round(drag.ox + px - drag.sx))); o.y = Math.max(-2048, Math.min(2047, Math.round(drag.oy + py - drag.sy)));
    setDirty(true); drawScreen(); renderForm();
  });
  screen.addEventListener("pointerup", () => { if (drag) { drag = null; renderObjects(); } });
  screen.tabIndex = 0;
  screen.addEventListener("keydown", (e) => {
    const o = lvz.objects[sel]; if (!o || o.map) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) { e.preventDefault(); const k = e.shiftKey ? 10 : 1; o.x += d[0] * k; o.y += d[1] * k; setDirty(true); drawScreen(); renderForm(); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); q("lz-del").click(); }
  });
  for (const c of ["lz-size", "lz-anchors"]) q(c).addEventListener("change", drawScreen);
  // Animation: redraws while the studio is on the page; once it is taken off, it stops.
  let ticks = 0; // whether the studio has been on the page yet (a mount before insertion waits)
  (function tick() {
    if (root.isConnected) ticks++;
    else if (ticks) return;
    if (root.isConnected && tab === "screen" && q("lz-anim").checked && root.getClientRects().length && lvz.images.some((im) => (im.cols || 1) * (im.rows || 1) > 1)) drawScreen();
    setTimeout(tick, 100);
  })();

  // ---- map overview -------------------------------------------------------------------------------
  // The arena's map, when Your maps keeps a copy with its hash (the zone link names it, no more).
  const mapCanvas = q("lz-mapview");
  let mapNote = "";
  async function loadMapGrid() {
    mapGrid = null; mapNote = "";
    if (!place || !arenaMap) { drawMap(); return; }
    const r = await api(`${ARMORY}?kind=map`, {}, fetchImpl);
    const item = keptCopy(arenaMap, r.ok && r.data && Array.isArray(r.data.items) ? r.data.items.filter((x) => x && typeof x.sha256 === "string").map((x) => ({ id: x.id, sha256: x.sha256.toLowerCase() })) : []);
    if (item) {
      const f = await lib.fileBytes(item.id);
      if (f.ok) { try { mapGrid = Lvl.parse(f.bytes).grid; } catch { mapGrid = null; } }
    }
    if (!mapGrid) mapNote = ` ${place.arena}'s map isn't kept in Your maps, so it isn't drawn under them.`;
    drawMap();
  }
  function drawMap() {
    if (tab !== "map") return;
    const ctx = mapCanvas.getContext("2d"), W = mapCanvas.width, k = W / Lvz.MAP_PIXELS;
    if (mapGrid) Lvl.drawOverview(mapCanvas, mapGrid); else { ctx.fillStyle = "#04070e"; ctx.fillRect(0, 0, W, W); }
    lvz.objects.forEach((o, i) => {
      if (!o.map) return;
      const [fw, fh] = objSize(o);
      ctx.fillStyle = i === sel ? "#ffffff" : "#f5b94a";
      ctx.fillRect(Math.floor(o.x * k), Math.floor(o.y * k), Math.max(2, fw * k), Math.max(2, fh * k));
    });
    const n = lvz.objects.filter((o) => o.map).length;
    q("lz-maphint").textContent = (n
      ? `${n} map object${n === 1 ? "" : "s"}, shown in yellow on ${mapGrid ? arena() + "'s" : "the"} map. Select one to type where it goes.`
      : "No map objects yet. Add one, then type where it goes: pixels, 16 to a tile.") + mapNote;
  }
  function setTab(t) {
    tab = t;
    for (const b of root.querySelectorAll(".lz-tabs button")) { const on = b.dataset.tab === t; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
    for (const p of root.querySelectorAll(".lz-pane")) p.hidden = p.dataset.pane !== t;
    drawScreen(); drawMap();
  }
  for (const b of root.querySelectorAll(".lz-tabs button")) b.addEventListener("click", () => setTab(b.dataset.tab));
  q("lz-filter").addEventListener("change", renderObjects);

  // ---- objects ------------------------------------------------------------------------------------
  const nextId = () => Lvz.nextId(lvz);
  function needImage() { if (lvz.images.length) return true; say("Add an image first: objects show one.", false); return false; }
  q("lz-addscreen").addEventListener("click", () => {
    if (!needImage()) return;
    const img = lvz.objects[sel] ? lvz.objects[sel].image : 0;
    lvz.objects.push(Lvz.newObject({ map: false, xRef: 1, yRef: 1, x: -16, y: -16, image: img, layer: 6, mode: 0, id: nextId() }));
    setDirty(true); setTab("screen"); select(lvz.objects.length - 1);
  });
  q("lz-addmap").addEventListener("click", () => {
    if (!needImage()) return;
    const img = lvz.objects[sel] ? lvz.objects[sel].image : 0;
    lvz.objects.push(Lvz.newObject({ map: true, x: 8192, y: 8192, image: img, layer: 2, id: nextId() }));
    setDirty(true); setTab("map"); select(lvz.objects.length - 1);
    say("Added at the map's centre (8192, 8192). Type its position to move it.", true);
  });
  q("lz-dup").addEventListener("click", () => {
    const o = lvz.objects[sel]; if (!o) return;
    const c = Object.assign({}, o, { id: nextId() }); delete c.fromClv1;
    if (c.map) { c.x += 16; c.y += 16; } else { c.x += 8; c.y += 8; }
    lvz.objects.push(c); setDirty(true); select(lvz.objects.length - 1);
  });
  q("lz-del").addEventListener("click", () => {
    if (!lvz.objects[sel]) return;
    lvz.objects.splice(sel, 1); sel = Math.min(sel, lvz.objects.length - 1); setDirty(true); renderAll();
  });

  // ---- images and files ---------------------------------------------------------------------------
  q("lz-addimg").addEventListener("change", async (e) => {
    const files = [...e.target.files]; e.target.value = "";
    const big = tooBig(files); if (big) { say(big, false); return; }
    for (const f of files) {
      const name = Lvz.safeName(f.name), bytes = new Uint8Array(await f.arrayBuffer());
      try { await Lvz.imageCanvas(name, bytes); } catch { say(`${f.name} couldn't be read as an image.`, false); continue; }
      Lvz.putFile(lvz, name, bytes);
      if (!lvz.images.some((im) => im.file.toLowerCase() === name.toLowerCase())) lvz.images.push({ file: name, cols: 1, rows: 1, time: 100 });
    }
    if (lvz.images.length > 256) say("Objects can only use the first 256 images.", false);
    setDirty(true); await refreshPics(); renderAll();
  });
  q("lz-addfile").addEventListener("change", async (e) => {
    const files = [...e.target.files]; e.target.value = "";
    const big = tooBig(files); if (big) { say(big, false); return; }
    for (const f of files) Lvz.putFile(lvz, Lvz.safeName(f.name), new Uint8Array(await f.arrayBuffer()));
    setDirty(true); await refreshPics(); renderAll();
  });

  // ---- open ---------------------------------------------------------------------------------------
  async function confirmDiscard() { return !dirty || ask("Discard the unsaved changes to this .lvz?", { ok: "Discard", danger: true }); }
  async function useLvz(next, from) {
    lvz = next; src = from; sel = -1; setDirty(false);
    await refreshPics(); renderAll();
    const w = lvz.warnings || [];
    say(`Opened ${src.name}: ${lvz.files.length} files, ${lvz.images.length} images, ${lvz.objects.length} objects.${w.length ? " " + w.join(" ") : ""}`, !w.length);
  }
  async function openChoice(v) {
    const kind = v.slice(0, v.indexOf(":")), id = v.slice(v.indexOf(":") + 1);
    try {
      if (kind === "arena") {
        const file = levelFiles.find((f) => f.name === id), item = keptCopy(file, libList);
        if (!item) { say(`${id} is on ${arena()}, but the zone doesn't send its files and Your LVZ keeps no copy of it. Open it from your computer instead, or keep a copy in Your LVZ when you publish one.`, false); return; }
        const f = await lib.fileBytes(item.id);
        if (!f.ok) { say(`Couldn't read ${id}: ${armoryMessage(f)}`, false); return; }
        await useLvz(await Lvz.read(f.bytes), { name: id, from: "arena", libId: null });
      } else if (kind === "lib") {
        const item = libList.find((x) => x.id === id);
        const f = await lib.fileBytes(id);
        if (!f.ok || !item) { say("Couldn't open that .lvz from Your LVZ.", false); return; }
        await useLvz(await Lvz.read(f.bytes), { name: arenaSafe(item.name), from: "lib", libId: id });
      }
    } catch (err) { say(err.message, false); }
  }
  q("lz-open").addEventListener("change", async (e) => { const v = e.target.value; e.target.value = ""; if (v && (await confirmDiscard())) openChoice(v); });
  q("lz-file").addEventListener("change", async (e) => {
    const files = [...e.target.files]; e.target.value = "";
    if (!files.length) return;
    const big = tooBig(files); if (big) { say(big, false); return; } // before reading any of them
    if (!(await confirmDiscard())) return;
    try {
      const lvzFile = files.find((f) => /\.lvz$/i.test(f.name)), ini = files.find((f) => /\.ini$/i.test(f.name));
      if (lvzFile) { await useLvz(await Lvz.read(new Uint8Array(await lvzFile.arrayBuffer())), { name: arenaSafe(lvzFile.name), from: "file", libId: null }); setDirty(true); return; }
      if (!ini) { say("Choose an .lvz, or an .ini project together with its image files.", false); return; }
      const map = new Map();
      for (const f of files) if (f !== ini) map.set(f.name.toLowerCase(), new Uint8Array(await f.arrayBuffer()));
      const r = Lvz.fromIni(await ini.text(), map);
      await useLvz(r.lvz, { name: arenaSafe(r.outFile || ini.name.replace(/\.ini$/i, ".lvz")), from: "file", libId: null });
      setDirty(true);
      const notes = [...r.errors.slice(0, 4)];
      if (r.missing.length) notes.push(`Not chosen with it: ${r.missing.slice(0, 6).join(", ")}${r.missing.length > 6 ? "…" : ""} (choose them too, or add them under Files).`);
      say(`${ini.name}: ${r.lvz.images.length} images, ${r.lvz.objects.length} objects.${notes.length ? " " + notes.join(" ") : ""}`, !notes.length);
    } catch (err) { say(err.message, false); }
  });
  q("lz-new").addEventListener("click", async () => {
    if (!(await confirmDiscard())) return;
    const n = await askText("Name of the new .lvz", { value: "decor.lvz", ok: "Make it" });
    if (!n) return;
    await useLvz(Lvz.blank(), { name: arenaSafe(n), from: "new", libId: null });
    say("A new, empty .lvz: add images, then objects.", true);
  });

  // ---- lists of what can be opened ----------------------------------------------------------------
  let libList = [], signedIn = true;
  async function loadLists() {
    const r = await api(`${ARMORY}?kind=lvz`, {}, fetchImpl);
    libList = lvzItems(r);
    signedIn = !(r.status === 401 || (r.error && r.error.code === "not_signed_in"));
    const open = q("lz-open"); open.replaceChildren(new Option("Open…", ""));
    for (const [label, items] of openGroups({ arena: arena(), files: levelFiles, items: libList })) {
      const g = document.createElement("optgroup"); g.label = label;
      for (const [v, t] of items) g.append(new Option(t, v));
      open.append(g);
    }
    q("lz-save").disabled = !r.ok;
    q("lz-saveas").disabled = !r.ok;
    if (!signedIn) say("Sign in to keep .lvz files in Your LVZ and publish them to your arenas.", false);
  }

  // ---- the arena ----------------------------------------------------------------------------------
  async function loadArenas() {
    if (opts.place) { // picked up front: the picker shows it alone
      const [v, t] = fixedArena(opts.place);
      const sel = q("lz-arena");
      sel.replaceChildren(new Option(t, v));
      sel.disabled = true;
      sel.title = "The arena this page is for";
      return;
    }
    const r = await myArenas(fetchImpl);
    arenas = r.arenas || [];
    const sel = q("lz-arena");
    sel.replaceChildren(new Option(arenas.length ? "None" : "None of yours", ""));
    for (const [v, t] of arenaChoices(arenas)) sel.append(new Option(t, v));
    sel.disabled = !arenas.length;
    sel.title = arenas.length ? "" : "An arena you own on a linked zone, open now";
  }
  async function readArena() {
    levelFiles = []; arenaMap = null;
    if (!place) return true;
    const r = await zoneOp(fetchImpl, place.zoneId, "arena_content", { name: place.arena });
    if (!r.ok) { say(`Couldn't read ${place.arena}: ${ownerRefusal(r, zoneMessage)}`, false); return false; }
    const a = arenaFiles(r.data && r.data.ok);
    levelFiles = a.files; arenaMap = a.map;
    return true;
  }
  q("lz-arena").addEventListener("change", async (e) => {
    if (opts.place) return; // picked up front
    const a = arenas[+e.target.value];
    place = e.target.value === "" || !a ? null : a;
    await setArena();
  });
  async function setArena() {
    const read = await readArena();
    await loadLists();
    await loadMapGrid();
    if (read && place && !dirty && src.from !== "lib") { // Dare opened the arena's first .lvz; here, when a copy is kept
      const first = levelFiles.find((f) => keptCopy(f, libList));
      if (first) { await openChoice("arena:" + first.name); return; }
    }
    renderAll();
    if (read && place) say(`${place.arena} has ${levelFiles.length} .lvz file${levelFiles.length === 1 ? "" : "s"} of yours.`, true);
  }

  // ---- save, download, publish ------------------------------------------------------------------------
  function download(bytes, name, type) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function bytes() {
    const b = await Lvz.write(lvz);
    if (b.length > LVZ_MAX) throw new Error(`It's ${kb(b.length)}; an arena's .lvz files must be 5 MB or smaller.`);
    return b;
  }
  /** Keeps the .lvz in Your LVZ: a new copy, and with `replaces` the copy it replaces is removed
      (the Armory has no way to change a file's bytes). { id, warning } for the copy now being
      edited, the warning set when the old copy couldn't be removed; or null, with the reason said. */
  async function keep(name, body, replaces) {
    const madeBy = await pilotName(fetchImpl);
    const r = await lib.uploadFile("lvz", body, { name, madeBy });
    if (!r.ok || !r.data || typeof r.data.id !== "string") { say(armoryMessage(r), false); return null; }
    let warning = "";
    if (replaces) {
      const gone = await lib.remove(replaces);
      if (!gone.ok) warning = `The earlier copy is still in Your LVZ too: ${armoryMessage(gone)}`;
    }
    return { id: r.data.id, warning };
  }
  async function save(asNew) {
    let name = src.name;
    const id = asNew ? null : src.from === "lib" ? src.libId : null;
    if (asNew || !id) { const n = await askText("Save in Your LVZ as", { value: name, ok: "Save" }); if (!n) return; name = arenaSafe(n); }
    try {
      const kept = await keep(name, await bytes(), id);
      if (!kept) return;
      src = { name, from: "lib", libId: kept.id }; setDirty(false);
      await loadLists(); renderAll();
      if (kept.warning) say(`Saved ${name} in Your LVZ. ${kept.warning}`, false);
      else say(`Saved ${name} in Your LVZ. It's a draft: ${arena() || "an arena"} doesn't change until you Publish.`, true);
    } catch (err) { say(err.message, false); }
  }
  q("lz-save").addEventListener("click", () => save(false));
  q("lz-saveas").addEventListener("click", () => save(true));
  q("lz-dl").addEventListener("click", async () => { try { download(await bytes(), src.name, "application/octet-stream"); } catch (err) { say(err.message, false); } });
  q("lz-dlini").addEventListener("click", () => download(new TextEncoder().encode(Lvz.toIni(lvz, src.name)), src.name.replace(/\.lvz$/i, ".ini"), "text/plain"));
  q("lz-publish").addEventListener("click", async () => {
    if (!place) return;
    const at = place, replaces = levelFiles.some((f) => f.name.toLowerCase() === src.name.toLowerCase());
    if (!(await ask(`Publish ${src.name} to ${at.arena}? ${replaces ? "It replaces the arena's file of that name." : "It's added to the arena's .lvz files."} Players get it when the arena restarts.`, { title: "Publish .lvz", ok: "Publish" }))) return;
    try {
      const body = await bytes(), sha256 = await sha256Hex(body);
      say("Uploading…", true);
      const up = await upload(fetchImpl, "file", body);
      if (!up.ok) { say(uploadWords(up), false); return; }
      // The zone is given the hash and size of the bytes sent from here, never the site's own word.
      if (!sameUpload(up.data, sha256, body.length)) { say("The site kept a different file from the one sent, so the zone was not asked. Try again.", false); return; }
      say("Asking the zone… It fetches and checks the file, which can take a little while.", true);
      const r = await zoneOp(fetchImpl, at.zoneId, "add_arena_file", { name: at.arena, file: src.name, url: up.data.url, sha256, size: body.length });
      if (!r.ok) { say(ownerRefusal(r, zoneMessage), false); return; }
      const done = arenaFiles(r.data && r.data.ok);
      if (place === at) levelFiles = done.files;
      if (opts.onPublished) opts.onPublished(done.files);
      if (src.from !== "lib") { src = { name: src.name, from: "arena", libId: null }; setDirty(false); }
      await loadLists(); renderAll();
      say(`Published ${src.name} to ${at.arena}. Players get it when the arena restarts.`, true);
      if ("restart" in opts && !opts.restart) return; // this zone doesn't let this player restart it
      if (await ask(`Restart ${at.arena} now, so players get ${src.name}? Everyone in it re-enters and the scores start over.`, { title: "Restart the arena", ok: "Restart now" })) {
        if (opts.restart) {
          const rs = await opts.restart();
          if (rs) say(rs.ok ? `Published ${src.name}; ${at.arena} is restarting.` : `Published ${src.name}, but the restart didn't go through: ${rs.words}`, rs.ok);
          return;
        }
        const rs = await zoneOp(fetchImpl, at.zoneId, "restart_arena", { name: at.arena });
        say(rs.ok ? `Published ${src.name}; ${at.arena} is restarting.` : `Published ${src.name}, but the restart didn't go through: ${ownerRefusal(rs, zoneMessage)}`, rs.ok);
      }
    } catch (err) { say(err.message, false); }
  });

  renderAll();
  const ready = Promise.all([loadLists(), loadArenas()]).then(() => {
    if (!opts.place) return undefined;
    place = opts.place;
    return setArena();
  });
  return { ready, get dirty() { return dirty; } };
}
