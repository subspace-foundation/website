// The map editor's page, opened from an arena (website#384): the arena's map opens at once, a change
// makes it a draft, and Put on sends it, keeps a copy in Your maps and sets the spawn labels, as
// Publish does on the Foundation zone's own map editor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { openEditor, ROOT } from "./page-dom.mjs";
import { Lvl } from "../../static/map/lvl.js";
import { Bmp, LvlFile } from "../../static/map/tiles.js";
import * as Labels from "../../static/map/labels.js";
import { Dlg } from "../../static/map/dialogs.js";

const FOUNDRY_BMP = readFileSync(join(ROOT, "static/tiles/themes/foundry.bmp"));
const ZONE = "zlocal1";

test("opening a .lvl draws its embedded tilegen art and marks unused slots", async () => {
  const img = Bmp.read(new Uint8Array(readFileSync(join(ROOT, "static/tiles/themes/ruins.bmp"))));
  // Paint slot 1 flat, leaving slot 21 (second row, second column) intact.
  for (let y = 0; y < 16; y++) img.pixels.fill(1, y * 304, y * 304 + 16);
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  grid[512 * Lvl.N + 512] = 21;
  grid[512 * Lvl.N + 513] = 1;
  const prefix = Labels.prefixWith(null, [Labels.create("base", 10, 10)], Bmp.write(img));
  const { bmp, elvl } = LvlFile.split(prefix);
  const bytes = LvlFile.join(bmp, elvl, Lvl.serialize(grid, null));
  const { $, settle } = await openEditor(site().fetch);
  const draws = [], ctx = $("view").getContext("2d");
  ctx.drawImage = (...args) => draws.push(args);
  $("openfile").files = [new File([bytes], "ruins.lvl")];
  await $("openfile").fire("change");
  await settle();
  assert.equal($("tilesetpick").value, "own");
  assert.ok(draws.length);
  for (const [sheet, ...args] of draws) {
    assert.deepEqual(args.slice(0, 4), [16, 16, 16, 16]);
    const { data } = sheet.getContext("2d").getImageData(0, 0, 304, 160);
    for (let y = 16; y < 32; y++) for (let x = 16; x < 32; x++) {
      const i = y * 304 + x, p = img.pixels[i] * 3;
      assert.deepEqual([...data.slice(i * 4, i * 4 + 4)], [...img.palette.slice(p, p + 3), 255]);
    }
  }
  assert.equal($("blanknote").hidden, false);
  assert.match($("blanknote").textContent, /unused slots \(1\)/);
});

test("a tile-only .lvl opens with the standard Continuum sheet", async () => {
  const { $, settle } = await openEditor(site().fetch);
  const draws = [];
  $("view").getContext("2d").drawImage = (...args) => draws.push(args);
  $("openfile").files = [new File([arenaMap()], "walls.lvl")];
  await $("openfile").fire("change");
  await settle();
  assert.equal($("tilesetpick").value, "classic");
  assert.ok(draws.length);
  assert.deepEqual(draws[0].slice(1, 5), [0, 0, 16, 16]);
});

/** An arena map: a few walls, and with `spawns` a spawn label for team 0 kept as an eLVL region. */
function arenaMap(spawns = false) {
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  for (let x = 500; x < 520; x++) grid[500 * Lvl.N + x] = 1;
  const labels = spawns ? [{ ...Labels.create("spawn", 510, 510, []), team: 0, r: 5 }] : [];
  const prefix = spawns ? Labels.prefixWith(null, labels, new Uint8Array(FOUNDRY_BMP)) : null;
  return Lvl.serialize(grid, prefix);
}

/** The site and one linked zone, answering as site-service and zone-link do. `opts`: { map, pending,
    features (arena_content's bundles), catalogue (the zone's catalogue entries),
    slowArenas, directory, refuseRename } (refuseRename: an item id whose renames are refused) (directory: the public arena directory's pages, each a list of entries). `calls` logs [what, detail] in the order asked. */
function site(opts = {}) {
  const calls = [], dirCalls = [];
  let release = () => {}, releaseMap = () => {};
  const arenasHeld = opts.slowArenas ? new Promise((r) => { release = r; }) : Promise.resolve();
  const mapHeld = opts.slowMap ? new Promise((r) => { releaseMap = r; }) : Promise.resolve();
  let releasePut = () => {};
  const putHeld = opts.slowPut ? new Promise((r) => { releasePut = r; }) : Promise.resolve();
  let releaseContent = () => {};
  let contentCalls = 0;
  const contentHeld = opts.slowContent ? new Promise((r) => { releaseContent = r; }) : Promise.resolve();
  let lib = (opts.items || []).map((m) => ({ ...m })); // copies: a rename here never changes the test's own items
  const held = { me: null, rename: null, list: null }, letGo = {};
  const hold = (what) => { held[what] = new Promise((r) => { letGo[what] = () => { held[what] = null; r(); }; }); };
  let keepCalls = 0, kept = 0, releaseKeep = () => {};
  const keepHeld = opts.slowKeep ? new Promise((r) => { releaseKeep = r; }) : Promise.resolve();
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const uploads = [];
  const fetch = async (url, init = {}) => {
    const u = String(url), method = (init.method || "GET").toUpperCase();
    if (u === "/create/map/tiles.bm2") return new Response(FOUNDRY_BMP);
    if (u.startsWith("/static/tiles/themes/")) {
      try { return new Response(readFileSync(join(ROOT, u))); } catch { return new Response("", { status: 404 }); }
    }
    if (u === "/api/me/uploads" && method === "GET") return json({ uploads: [], limits: {} });
    if (u.startsWith("/api/me/uploads?kind=map") && method === "POST" && opts.uploadRefused) {
      calls.push(["upload", 0]);
      return json({ error: { code: "not_an_owner", message: "" } }, 403);
    }
    if (u.startsWith("/api/me/uploads?kind=map") && method === "POST") {
      const bytes = new Uint8Array(init.body.buffer ? init.body.buffer.slice(init.body.byteOffset, init.body.byteOffset + init.body.byteLength) : init.body);
      const sha256 = opts.otherBytes ? "0".repeat(64) : createHash("sha256").update(bytes).digest("hex");
      uploads.push(bytes);
      calls.push(["upload", bytes.length]);
      return json({ name: "u.lvl", kind: "map", url: `https://site.test/u/${uploads.length}`, size: bytes.length, sha256 });
    }
    if (u.startsWith("/api/arenas?")) {
      const qs = new URLSearchParams(u.split("?")[1]);
      dirCalls.push(Object.fromEntries(qs));
      const pages = opts.directory || [[]];
      // name= (site-service#97): that arena of exactly the name, any case, from every page; a site
      // from before it refuses the field it doesn't know
      if (qs.has("name")) {
        if (opts.oldSite) return json({ error: { code: "bad_request", message: "" } }, 400);
        const want = qs.get("name").toLowerCase();
        return json({ arenas: pages.flat().filter((d) => (!qs.get("zone") || d.zone.id === qs.get("zone")) && d.arena.toLowerCase() === want), next: null });
      }
      const i = Number(qs.get("after") || 0);
      return json({ arenas: pages[i] || [], next: i + 1 < pages.length ? String(i + 1) : null });
    }
    if (u === "/api/me") { await held.me; return json({ names: [{ name: "Pilot" }] }); }
    if (u === "/api/me/zones") return json({ zones: [{ zone_id: ZONE, online: true, bindings: [{}] }] });
    if (u === "/api/me/armory" && method === "GET") { const body = json({ items: lib }); await held.list; return body; }
    if (u.startsWith("/api/me/armory/") && method === "PATCH") {
      const id = decodeURIComponent(u.split("/").pop());
      const { name } = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
      calls.push(["rename", id, name]);
      await held.rename;
      if (opts.refuseRename === id) return json({ error: { code: "conflict", message: "" } }, 409);
      for (const m of lib) if (m.id === id) m.name = name;
      return json({ id, kind: "map", name });
    }
    const item = /^\/api\/me\/armory\/([^/?]+)(\/file)?$/.exec(u);
    const m = item && method === "GET" ? lib.find((x) => x.id === decodeURIComponent(item[1])) : null;
    if (m && item[2]) return new Response(arenaMap());
    if (m) return json({ id: m.id, kind: "map", name: m.name });
    if (u.startsWith("/api/me/armory/") && method === "DELETE") {
      const id = decodeURIComponent(u.split("/").pop());
      calls.push(["remove", id]);
      lib = lib.filter((m) => m.id !== id);
      return json({});
    }
    if (u.startsWith("/api/me/armory/files?") && method === "POST") {
      calls.push(["keep", new URLSearchParams(u.split("?")[1]).get("name")]);
      if (++keepCalls >= (opts.holdFrom || 1)) await keepHeld;
      kept++;
      const name = new URLSearchParams(u.split("?")[1]).get("name");
      lib = [...lib, { id: `m${kept}`, kind: "map", name, size: 1, updated_at: kept }];
      return json({ id: `m${kept}`, kind: "map", name });
    }
    if (u === `/api/me/zones/${ZONE}/catalogue` && opts.catalogue) return json({ features: opts.catalogue });
    if (u === `/api/me/zones/${ZONE}/ops`) {
      const { op, args } = JSON.parse(init.body);
      calls.push([op, args]);
      if (op === "zone_info") return json({ ok: { name: "Local Test Zone" } });
      if (op === "list_my_arenas") { await arenasHeld; return json({ ok: { arenas: [{ name: "duel-pit", state: "active" }, { name: "ctf", state: "active" }] } }); }
      if (op === "get_map") await mapHeld;
      if (op === "get_map") return json({ ok: { map: { name: "duel-pit.lvl", data: Buffer.from(opts.map || arenaMap()).toString("base64") } } });
      if (op === "set_arena_map" && opts.refuse) return json({ error: { code: "zone_error", message: "The zone refused the map." } }, 409);
      if (op === "set_arena_map") await putHeld;
      if (op === "set_arena_map") return json({ ok: { map: { name: args.file, size: args.size }, pending: !!opts.pending } });
      if (op === "arena_content" && ++contentCalls === 1) await contentHeld; // slowContent: only the first read
      if (op === "arena_content") return json({ ok: { features: opts.features || [], map: opts.zoneMap ? null : { name: "duel-pit.lvl", size: 1, sha256: "ab".repeat(32) }, pending_map: opts.pendingMap ? { name: "duel-pit.lvl", size: 1, sha256: "cd".repeat(32) } : null, settings: opts.settings ?? ["X", "Y", "Radius"].map((k) => ({ section: "Spawn", key: `Team0-${k}` })) } });
      if (op === "set_arena_settings") return json({ ok: {} });
      return json({ error: { code: "unknown_op", message: "" } }, 400);
    }
    return new Response("", { status: 404 });
  };
  // drop: an item removed as if in another tab, with no call logged
  return { fetch, calls, dirCalls, release, releaseMap: () => releaseMap(), releasePut: () => releasePut(), releaseContent: () => releaseContent(), releaseKeep: () => releaseKeep(), hold, letGo: (what) => letGo[what](), drop: (id) => { lib = lib.filter((m) => m.id !== id); }, names: () => lib.map((m) => m.name), ops: () => calls.map(([w]) => w) };
}

/** Records every confirm the page asks, and answers yes. */
function confirms() {
  const asked = [];
  Dlg.confirm = async (text) => { asked.push(text); return true; };
  return asked;
}

/** Draws one wall tile on the map with the pencil, as a click on the canvas would. */
async function drawTile(ed) {
  const view = ed.$("view");
  const at = { offsetX: 120, offsetY: 90, clientX: 120, clientY: 90, button: 0, pointerId: 1 };
  await view.fire("pointerdown", at); await view.fire("pointerup", at);
  await ed.settle(4);
}

const words = (ed) => ed.$("editingtext").textContent;

test("an arena's map is asked for at once, before the arena list answers, and opens unchanged", async () => {
  const s = site({ slowArenas: true });
  const asked = confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  assert.ok(s.ops().includes("get_map"), "get_map was asked for while list_my_arenas is still waiting");
  s.release();
  await ed.settle();
  assert.equal(ed.$("editing").hidden, false);
  assert.equal(words(ed), "Editing the map for duel-pit in Local Test Zone. Its current map, duel-pit.lvl, is open.");
  assert.equal(ed.$("drafttag").hidden, true, "no Draft tag: the map is the arena's own");
  assert.equal(ed.$("publish").disabled, true, "nothing to put on yet");
  assert.equal(ed.$("publish").title, "duel-pit has this map already: change it first.");
  assert.equal(ed.$("backarena").href, `/my-arenas/#zone=${ZONE}&arena=duel-pit&tab=map`);
  assert.equal(ed.$("backarena").textContent, "Back to the arena builder");
  assert.equal(ed.$("backarena").getAttribute("aria-label"), "Back to the arena builder for duel-pit");
  assert.equal(ed.$("libtoggle").getAttribute("aria-expanded"), "false", "Your maps folds away once the map is open");
  assert.ok(ed.$("libpanel").classList.contains("folded"));
  assert.deepEqual(asked, [], "opening the arena's map asks nothing");
  assert.equal(ed.$("mapname").value, "duel-pit.lvl");
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, false, "nothing to lose yet");
});

test("a change makes a draft; Put on sends it, keeps a copy, sets the spawns, and the draft is gone", async () => {
  const s = site({ map: arenaMap(true) });
  const asked = confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  assert.equal(ed.$("drafttag").hidden, false, "the Draft tag shows");
  assert.equal(words(ed), "Editing the map for duel-pit in Local Test Zone. Draft: duel-pit keeps its map until you Put this one on.");
  assert.equal(ed.$("publish").disabled, false);
  assert.equal(ed.$("publish").textContent, "Put on duel-pit");
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, true, "leaving asks first");

  const before = s.calls.length;
  ed.$("publish").click();
  await ed.settle();
  const after = s.ops().slice(before);
  assert.deepEqual(after, ["upload", "set_arena_map", "keep", "arena_content", "set_arena_settings"]);
  assert.equal(s.calls.find(([w]) => w === "keep")[1], "duel-pit", "kept under the Name field");
  const set = s.calls.find(([w]) => w === "set_arena_settings")[1];
  assert.deepEqual(set.changes.map((c) => `${c.section}:${c.key}=${c.value}`), ["Spawn:Team0-X=510", "Spawn:Team0-Y=510", "Spawn:Team0-Radius=5"]);
  assert.equal(ed.$("msg").textContent, "duel-pit now uses duel-pit.lvl. A copy is in Your maps. Set 3 spawn settings in duel-pit.");
  assert.equal(ed.$("drafttag").hidden, true, "no longer a draft");
  assert.equal(ed.$("publish").disabled, true);
  assert.equal(words(ed), "Editing the map for duel-pit in Local Test Zone. Its current map, duel-pit.lvl, is open.");
  assert.equal(ed.$("spawnsend").hidden, true, "no separate spawns box: they went with the map");
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, false);
  assert.deepEqual(asked, [], "Put on asks nothing: the zone keeps players on the old map until the arena empties");
});

async function putWithoutLabels(settings, pending = false) {
  const s = site({ map: arenaMap(), settings, pending });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  ed.$("publish").click();
  await ed.settle();
  return { s, ed };
}

const oldSpawn = { section: "spawn", key: "team2-x", value: "321" };

test("Put on resets a removed team spawn and old flag and ball settings", async () => {
  const { s } = await putWithoutLabels([oldSpawn, { section: "Flag", key: "SpawnRadius", value: "7" },
    { section: "Soccer", key: "SpawnX", value: "33" }, { section: "Soccer", key: "SpawnRadius7", value: "4" }]);
  const set = s.calls.find(([w]) => w === "set_arena_settings")?.[1];
  assert.deepEqual(set?.changes.map((c) => `${c.section}:${c.key}=${c.value}`).sort(),
    ["Flag:SpawnRadius=50", "Soccer:SpawnRadius7=20", "Soccer:SpawnX=512", "spawn:team2-x=0"]);
});

test("Put on checks an arena that never had spawns and leaves it clean", async () => {
  const { s } = await putWithoutLabels([null, "", undefined].map((value, i) => ({ section: "Spawn", key: `Team${i}-X`, value })));
  assert.ok(s.ops().includes("arena_content"));
  assert.ok(!s.ops().includes("set_arena_settings"));
});

test("a pending map without labels offers the reset for later", async () => {
  const { s, ed } = await putWithoutLabels([oldSpawn], true);
  assert.ok(!s.ops().includes("set_arena_settings"));
  assert.match(ed.$("msg").textContent, /spawn settings wait/);
  assert.equal(ed.$("spawnsend").hidden, false);
  assert.match(ed.$("spawnsend").textContent, /reset/i);
});

test("a map that is pending keeps its spawns for later: they are offered, not set", async () => {
  const s = site({ map: arenaMap(true), pending: true });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  ed.$("publish").click();
  await ed.settle();
  assert.ok(!s.ops().includes("set_arena_settings"), "the old map's players keep its spawns");
  assert.match(ed.$("msg").textContent, /is pending until duel-pit is empty, then it goes in\. A copy is in Your maps\. Its spawn settings wait for the new map: set them below once it's in\.$/);
  assert.equal(ed.$("spawnsend").hidden, false);
  assert.match(ed.$("spawnsend").textContent, /Set the spawn labels in duel-pit once the new map is in/);
});

test("Save to my maps leaves nothing unsaved, but the draft still asks before leaving", async () => {
  const s = site();
  const asked = confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  assert.equal(ed.$("libsave").disabled, false);
  ed.$("libsave").click();
  await ed.settle();
  assert.equal(ed.$("libsave").disabled, true, "Your maps has it");
  assert.match(ed.$("msg").textContent, /^Saved duel-pit in Your maps\. duel-pit keeps its map until you Put it on\.$/);
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, true, "still a draft for duel-pit");
  ed.$("newmap").click();
  await ed.settle();
  assert.deepEqual(asked, ["Replace the map you're editing? Undo brings its tiles back."], "replacing a draft asks");
});

test("picking another arena makes the open map a draft there; picking its own arena again does not", async () => {
  const s = site();
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  const pick = ed.$("arenapick");
  const ctf = pick.options.find((o) => o.textContent.startsWith("ctf"));
  pick.value = ctf.value;
  await pick.fire("change");
  assert.equal(ed.$("publish").textContent, "Put on ctf");
  assert.equal(ed.$("publish").disabled, false, "duel-pit's map isn't ctf's");
  assert.equal(ed.$("drafttag").hidden, false);
  assert.equal(ed.$("backarena").href, `/my-arenas/#zone=${ZONE}&arena=ctf&tab=map`);
  pick.value = pick.options.find((o) => o.textContent.startsWith("duel-pit")).value;
  await pick.fire("change");
  assert.equal(ed.$("drafttag").hidden, true, "back on duel-pit, whose map it is");
  assert.equal(ed.$("publish").disabled, true);
});

test("picking another arena while the arena's map loads keeps that choice; the map isn't opened over it", async () => {
  const s = site({ slowArenas: true, slowMap: true });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  s.release();
  await ed.settle();
  const pick = ed.$("arenapick");
  pick.value = "";
  await pick.fire("change");
  s.releaseMap();
  await ed.settle();
  assert.equal(ed.$("msg").textContent, "duel-pit's map wasn't opened: you picked no arena meanwhile.");
  assert.equal(ed.$("editing").hidden, true);
  assert.equal(ed.$("mapname").value, "map.lvl");
});

test("a refused Put on says so, keeps the draft and turns the button back on", async () => {
  const s = site({ refuse: true });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  const going = ed.$("publish").click();
  for (let i = 0; i < 3; i++) await Promise.resolve(); // past the checks before sending, before any answer
  assert.equal(ed.$("publish").disabled, true, "off while sending");
  await going; await ed.settle();
  assert.match(ed.$("msg").textContent, /^duel-pit kept its map: /);
  assert.ok(!s.ops().includes("keep") && !s.ops().includes("set_arena_settings"));
  assert.equal(ed.$("drafttag").hidden, false);
  assert.equal(ed.$("publish").disabled, false);
});

test("with no arena, a map kept in Your maps has nothing left to lose", async () => {
  const s = site();
  const asked = confirms();
  const ed = await openEditor(s.fetch, "");
  await ed.settle();
  await drawTile(ed);
  assert.equal(ed.$("editing").hidden, true);
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, true, "an unsaved change asks");
  ed.$("libsave").click();
  await ed.settle();
  assert.match(ed.$("msg").textContent, /^Saved map in Your maps\.$/);
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, false, "Your maps has it: as on the zone's editor, nothing unsaved");
  ed.$("newmap").click();
  await ed.settle();
  assert.deepEqual(asked, [], "so New replaces it without asking");
});

test("Put on of a version Your maps holds says so, and keeps no second copy", async () => {
  const s = site();
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  ed.$("libsave").click();
  await ed.settle();
  ed.$("publish").click();
  await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 1, "only Save's copy");
  assert.equal(ed.$("msg").textContent, "duel-pit now uses duel-pit.lvl. It's in Your maps already.");
});

test("a Save made while Put on sends stays: the older copy doesn't replace it", async () => {
  const s = site({ slowPut: true });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  ed.$("publish").click();
  await ed.settle(4);
  assert.ok(s.ops().includes("set_arena_map") && !s.ops().includes("keep"), "the zone is still taking it");
  const view = ed.$("view"), at = { offsetX: 160, offsetY: 90, clientX: 160, clientY: 90, button: 0, pointerId: 1 };
  await view.fire("pointerdown", at); await view.fire("pointerup", at);
  ed.$("mapname").value = "newer.lvl";
  ed.$("libsave").click();
  await ed.settle();
  s.releasePut();
  await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["newer"], "one copy, Save's");
  assert.equal(ed.$("msg").textContent, "duel-pit now uses duel-pit.lvl. Your maps has a newer version already.");
  assert.equal(ed.$("libsave").disabled, true, "nothing unsaved: the newer version is kept");
  assert.equal(ed.$("drafttag").hidden, false, "the newer edit isn't on duel-pit");
});

test("Put on keeps its copy under the name it was sent with, though the Name changes meanwhile", async () => {
  const s = site({ slowPut: true });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  ed.$("publish").click();
  await ed.settle(4);
  ed.$("mapname").value = "renamed.lvl";
  s.releasePut();
  await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["duel-pit"]);
});

test("declining to replace your own work with the arena's map keeps it, and its arena state", async () => {
  const s = site({ slowMap: true });
  const asked = [];
  Dlg.confirm = async (text) => { asked.push(text); return false; };
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  s.releaseMap();
  await ed.settle();
  assert.deepEqual(asked, ["Replace the map you're editing? Undo brings its tiles back."]);
  assert.equal(ed.$("mapname").value, "map.lvl", "duel-pit's map wasn't opened");
  assert.equal(ed.$("drafttag").hidden, false, "your own map is a draft for duel-pit, as before");
  assert.equal(ed.$("publish").disabled, false);
});

test("opening another of Your maps while Put on sends: a copy of what was sent is kept, and the open map stays", async () => {
  const s = site({ slowPut: true, items: [{ id: "other", kind: "map", name: "other", size: 1, updated_at: 1 }] });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  ed.$("publish").click();
  await ed.settle(4);
  const open = ed.$("libmaps").querySelectorAll("button").find((b) => b.textContent === "Open");
  await open.click();
  await ed.settle();
  assert.equal(ed.$("mapname").value, "other.lvl");
  s.releasePut();
  await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["duel-pit"], "what was sent, under its name then");
  assert.match(ed.$("msg").textContent, /^duel-pit now uses duel-pit\.lvl\. A copy is in Your maps\.$/);
  assert.equal(ed.$("libsave").disabled, true, "other is still the open map, unchanged");
});

// ---- website#382: Put on's refusals, a Name-only change, Download's double click -----------------

/** Opens duel-pit's map and draws on it: a draft, Put on on. */
async function draftOn(s) {
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  return ed;
}

for (const [what, opts, words, asked] of [
  ["an upload refusal", { uploadRefused: true }, "duel-pit kept its map: Only a player who owns an arena on a linked zone, or has asked for one, can upload files.", ["upload"]],
  ["a hash mismatch", { otherBytes: true }, "The site kept a different file from the one sent, so the zone was not asked. Try again.", ["upload"]],
  ["a zone refusal", { refuse: true }, "duel-pit kept its map: The zone said: The zone refused the map.", ["upload", "set_arena_map"]],
]) {
  test(`Put on after ${what}: its words, the draft kept, the button back on`, async () => {
    const s = site(opts);
    confirms();
    const ed = await draftOn(s);
    const before = s.calls.length;
    await ed.$("publish").click();
    await ed.settle();
    assert.deepEqual(s.ops().slice(before), asked, "nothing asked after the refusal");
    assert.equal(ed.$("msg").textContent, words);
    assert.equal(ed.$("msg").className, "mapmsg bad");
    assert.equal(ed.$("publish").disabled, false);
    assert.equal(ed.$("publish").textContent, "Put on duel-pit");
    assert.equal(ed.$("drafttag").hidden, false);
    assert.equal(ed.win.fire("beforeunload").defaultPrevented, true, "still unsaved and a draft");
  });
}

test("Put on that works: its words, the draft gone, the button off until the next change", async () => {
  const s = site();
  confirms();
  const ed = await draftOn(s);
  await ed.$("publish").click();
  await ed.settle();
  assert.equal(ed.$("msg").textContent, "duel-pit now uses duel-pit.lvl. A copy is in Your maps.");
  assert.equal(ed.$("msg").className, "mapmsg ok");
  assert.equal(ed.$("publish").disabled, true);
  await drawTile2(ed);
  assert.equal(ed.$("publish").disabled, false, "a change makes a draft again");
});

/** Draws one more tile, somewhere else. */
async function drawTile2(ed) {
  const at = { offsetX: 200, offsetY: 120, clientX: 200, clientY: 120, button: 0, pointerId: 1 };
  await ed.$("view").fire("pointerdown", at); await ed.$("view").fire("pointerup", at);
  await ed.settle(4);
}

test("changing only the Name turns Save to my maps on; saving keeps the map under the new name", async () => {
  const s = site();
  confirms();
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  assert.equal(ed.$("libsave").disabled, true, "saved");
  ed.$("mapname").value = "Twin forts.lvl";
  await ed.$("mapname").fire("input");
  assert.equal(ed.$("libsave").disabled, false, "a new name is something Your maps doesn't hold");
  assert.equal(ed.$("libsave").title, "Keep this map in Your maps under its new name");
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, true, "still a draft for duel-pit");
  await ed.$("libsave").click();
  await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["duel-pit", "Twin forts"]);
  assert.match(ed.$("msg").textContent, /^Saved Twin forts in Your maps\./);
  assert.equal(ed.$("libsave").disabled, true, "Your maps has it under that name");
  // the other rules hold: Download names the file after it and finds it kept; Put on is still on (a draft)
  await ed.$("download").click();
  await ed.settle();
  assert.match(ed.$("msg").textContent, /^Downloaded Twin-forts\.lvl .* It's in Your maps already\.$/);
  assert.equal(s.ops().filter((w) => w === "keep").length, 2, "no third copy");
  assert.equal(ed.$("publish").disabled, false);
  await ed.$("publish").click();
  await ed.settle();
  assert.equal(s.calls.find(([w]) => w === "set_arena_map")[1].file, "twin-forts.lvl");
  assert.match(ed.$("msg").textContent, /It's in Your maps already\.$/);
});

test("a Name change back to the kept name turns Save off again", async () => {
  const s = site();
  confirms();
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  ed.$("mapname").value = "other.lvl"; await ed.$("mapname").fire("input");
  assert.equal(ed.$("libsave").disabled, false);
  ed.$("mapname").value = "duel-pit.lvl"; await ed.$("mapname").fire("input");
  assert.equal(ed.$("libsave").disabled, true);
});

test("Download ignores a second click while the first is working: one file, one kept copy", async () => {
  const s = site({ slowKeep: true });
  confirms();
  const ed = await draftOn(s);
  const files = [];
  const make = ed.doc.createElement;
  ed.doc.createElement = (t) => { const e = make(t); if (t === "a") e.addEventListener("click", () => files.push(e.download)); return e; };
  const first = ed.$("download").click();
  await ed.settle(4);
  const second = ed.$("download").click();
  await ed.settle(4);
  s.releaseKeep();
  await Promise.all([first, second]); await ed.settle();
  assert.deepEqual(files, ["duel-pit.lvl"]);
  assert.equal(s.ops().filter((w) => w === "keep").length, 1);
  assert.match(ed.$("msg").textContent, /A copy is in Your maps\.$/);
  await ed.$("download").click();
  await ed.settle();
  assert.deepEqual(files, ["duel-pit.lvl", "duel-pit.lvl"], "once it's done, Download works again");
  assert.match(ed.$("msg").textContent, /It's in Your maps already\.$/);
});

test("Put on while a Save is still keeping the map waits for it: one copy, and it says so", async () => {
  const s = site({ slowKeep: true });
  confirms();
  const ed = await draftOn(s);
  const saving = ed.$("libsave").click();
  await ed.settle(4);
  const putting = ed.$("publish").click();
  await ed.settle(8);
  s.releaseKeep();
  await Promise.all([saving, putting]); await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 1, "Save's copy only");
  assert.equal(ed.$("msg").textContent, "duel-pit now uses duel-pit.lvl. It's in Your maps already.");
});

test("while the arena's map asks to replace your work, the Draft tag shows", async () => {
  const s = site({ slowMap: true });
  let tagShown = null;
  Dlg.confirm = async () => { tagShown = !ed.$("drafttag").hidden; return true; };
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  s.releaseMap();
  await ed.settle();
  assert.equal(tagShown, true, "your own work is a draft for duel-pit while asked");
  assert.equal(ed.$("drafttag").hidden, true, "replaced: duel-pit's own map");
  assert.equal(ed.$("publish").disabled, true);
});

// ---- keeps in Your maps queue, and each decides against what Your maps has when its turn comes ----

/** Opens "other" from the Your maps list. */
async function openOther(ed) {
  const open = ed.$("libmaps").querySelectorAll("button").find((b) => b.textContent === "Open");
  await open.click();
  await ed.settle();
}
const OTHER = [{ id: "other", kind: "map", name: "other", size: 1, updated_at: 1 }];

test("a Download queued behind a Save, with another map opened meanwhile, removes nothing of it", async () => {
  const s = site({ slowKeep: true, items: OTHER });
  confirms();
  const ed = await draftOn(s);
  const saving = ed.$("libsave").click();
  await ed.settle(4);
  const downloading = ed.$("download").click();
  await ed.settle(4);
  await openOther(ed);
  assert.equal(ed.$("mapname").value, "other.lvl");
  s.releaseKeep();
  await Promise.all([saving, downloading]); await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "remove"), [], "other stays in Your maps");
  assert.equal(ed.$("libsave").disabled, true, "other is open, unchanged");
  assert.equal(s.ops().filter((w) => w === "keep").length, 1, "Save's copy is the version Download made: no second one");
  assert.match(ed.$("msg").textContent, /It's in Your maps already\.$/);
});

test("a Save of a newer version made while Put on sends is what Your maps keeps; Put on says so", async () => {
  const s = site({ slowPut: true });
  confirms();
  const ed = await draftOn(s);
  const putting = ed.$("publish").click();
  await ed.settle(4);
  await drawTile2(ed);
  await ed.$("libsave").click();
  await ed.settle();
  s.releasePut();
  await putting; await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 1, "Save's copy only");
  assert.equal(ed.$("msg").textContent, "duel-pit now uses duel-pit.lvl. Your maps has a newer version already.");
});

test("a saved draft: the arena's own map opens over it without asking", async () => {
  const s = site({ slowMap: true });
  const asked = [];
  Dlg.confirm = async (text) => { asked.push(text); return true; };
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  await ed.$("libsave").click();
  await ed.settle();
  assert.equal(ed.$("drafttag").hidden, false, "saved, but a draft for duel-pit");
  s.releaseMap();
  await ed.settle();
  assert.deepEqual(asked, [], "nothing unsaved: it is in Your maps");
  assert.equal(ed.$("mapname").value, "duel-pit.lvl");
  assert.equal(ed.$("drafttag").hidden, true);
});

// ---- website#396: a queued keep after another map opens; a list rename while a keep waits --------

test("a keep queued for a map no longer open makes a copy if Your maps lacks that version, and only then", async () => {
  const s = site({ slowKeep: true, items: OTHER });
  confirms();
  const ed = await draftOn(s);
  const saving = ed.$("libsave").click();
  await ed.settle(4);
  await drawTile2(ed);
  const downloading = ed.$("download").click(); // a newer version than Save's
  await ed.settle(4);
  await openOther(ed);
  s.releaseKeep();
  await Promise.all([saving, downloading]); await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 2, "the newer version is kept too");
  assert.deepEqual(s.calls.filter(([w]) => w === "remove"), [], "nothing replaced: other is the open map");
  assert.match(ed.$("msg").textContent, /A copy is in Your maps\.$/);
  assert.equal(ed.$("mapname").value, "other.lvl");
});

test("a rename in the list while Put on sends carries over to its copy: the rename stays", async () => {
  const s = site({ slowPut: true });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  await drawTile2(ed);
  const putting = ed.$("publish").click();
  await ed.settle(4);
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.textContent === "Rename");
  await rename.click();
  await ed.settle();
  assert.equal(ed.$("mapname").value, "Twin forts.lvl");
  s.releasePut();
  await putting; await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["duel-pit", "Twin forts"], "the copy has the new name");
  assert.deepEqual(s.calls.filter(([w]) => w === "remove").map(([, id]) => id), ["m1"], "it replaces the renamed item");
  assert.equal(ed.$("mapname").value, "Twin forts.lvl");
  assert.equal(ed.$("libsave").disabled, true, "kept under the name shown");
});

test("a rename in the list carries over to a keep of the same version: it's there already", async () => {
  const s = site({ slowPut: true });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  const putting = ed.$("publish").click();
  await ed.settle(4);
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.textContent === "Rename");
  await rename.click();
  await ed.settle();
  s.releasePut();
  await putting; await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 1, "no copy under the old name");
  assert.match(ed.$("msg").textContent, /It's in Your maps already\.$/);
});

test("a keep of another map in between doesn't hide that Your maps has the first map's version", async () => {
  const s = site({ slowPut: true, items: OTHER });
  confirms();
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  const putting = ed.$("publish").click();
  await ed.settle(4);
  await openOther(ed);
  await drawTile2(ed);
  await ed.$("libsave").click();
  await ed.settle();
  s.releasePut();
  await putting; await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["duel-pit", "other"], "no second duel-pit");
  assert.match(ed.$("msg").textContent, /It's in Your maps already\.$/);
});

test("a copy removed from the list isn't counted as kept: a later keep of that version makes one", async () => {
  const s = site({ slowPut: true, items: OTHER });
  confirms();
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  const putting = ed.$("publish").click();
  await ed.settle(4);
  const remove = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Remove duel-pit from your maps");
  await remove.click();
  await ed.settle();
  await openOther(ed);
  s.releasePut();
  await putting; await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 2, "kept again: the first copy was removed");
  assert.match(ed.$("msg").textContent, /A copy is in Your maps\.$/);
});

test("a rename in the list while a keep uploads: the new copy takes the new name", async () => {
  const s = site({ slowKeep: true, holdFrom: 2 });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  await drawTile2(ed);
  const saving = ed.$("libsave").click();
  await ed.settle(4);
  assert.equal(s.ops().filter((w) => w === "keep").length, 2, "the second keep is uploading");
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.textContent === "Rename");
  await rename.click();
  await ed.settle();
  s.releaseKeep();
  await saving; await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "rename").map(([, id, n]) => [id, n]), [["m1", "Twin forts"], ["m2", "Twin forts"]]);
  assert.match(ed.$("msg").textContent, /^Saved Twin forts in Your maps\./, "named as it is kept");
  assert.equal(ed.$("mapname").value, "Twin forts.lvl");
  assert.equal(ed.$("libsave").disabled, true, "kept under the name shown");
});

test("renaming the copy of a map no longer open carries over to its keeps still queued", async () => {
  const s = site({ slowPut: true, items: OTHER });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click();
  await ed.settle();
  const putting = ed.$("publish").click();
  await ed.settle(4);
  await openOther(ed);
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Rename duel-pit");
  await rename.click();
  await ed.settle();
  s.releasePut();
  await putting; await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 1, "no copy under the dropped name");
  assert.match(ed.$("msg").textContent, /It's in Your maps already\.$/);
  assert.equal(ed.$("mapname").value, "other.lvl", "the open map's Name is untouched");
});

test("a copy replaced by a keep of another map no longer counts as the first map's: its keep makes one", async () => {
  const s = site({ slowPut: true });
  confirms();
  const ed = await draftOn(s);
  await ed.$("libsave").click(); // m1: duel-pit
  await ed.settle();
  const putting = ed.$("publish").click();
  await ed.settle(4);
  const open = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Open duel-pit");
  await open.click(); // m1, opened as a map of its own
  await ed.settle();
  await drawTile2(ed);
  await ed.$("libsave").click(); // replaces m1
  await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "remove").map(([, id]) => id), ["m1"]);
  s.releasePut();
  await putting; await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 3, "the sent version is kept again: its copy was replaced");
  assert.match(ed.$("msg").textContent, /A copy is in Your maps\.$/);
});

// ---- website#389: Play the arena, offering Put on first for a draft --------------------------------

const JOIN = "https://play.example.org/local?arena=duel-pit";
const entry = (arena, join = JOIN, zone = ZONE) => ({ zone: { id: zone, name: "Local Test Zone" }, arena, owner: "Pilot", created_at: 1, changed_at: 1, players: 0, join });

/** Opens duel-pit's map with the directory pages `directory`; `nav` logs where the page went. */
async function playOn(directory, opts = {}) {
  const s = site({ directory, ...opts });
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  const nav = [];
  ed.win.location.assign = (u) => nav.push(["assign", u]);
  ed.win.open = (...a) => { nav.push(["open", ...a]); return null; };
  await ed.settle();
  return { s, ed, nav };
}

/** Records every choice the page asks for, and answers `answer`. */
function choices(answer) {
  const asked = [];
  Dlg.choose = async (text, opts) => { asked.push({ text, title: opts.title, choices: opts.choices.map((c) => c.label) }); return answer; };
  return asked;
}

test("with an arena picked, Play links to its join link from the public directory, asked by exact name", async () => {
  confirms();
  const { s, ed } = await playOn([[entry("duel-pit-2", "https://play.example.org/x"), entry("Duel-Pit")]]);
  const play = ed.$("playarena");
  assert.equal(play.hidden, false);
  assert.equal(play.href, JOIN, "the entry named duel-pit (in any case), not another holding the name");
  assert.equal(play.textContent, "Play duel-pit");
  assert.deepEqual(s.dirCalls, [{ zone: ZONE, name: "duel-pit", limit: "24" }], "one read: that zone's arena of exactly this name");
});

test("website#414: an arena past the fifth page of a busy zone's search still gets its Play link", async () => {
  confirms();
  const busy = Array.from({ length: 6 }, (_, i) => [entry(`duel-pit-${i}`, "https://play.example.org/x")]);
  const { s, ed } = await playOn([...busy, [entry("duel-pit")]]);
  assert.equal(ed.$("playarena").hidden, false);
  assert.equal(ed.$("playarena").href, JOIN);
  assert.equal(s.dirCalls.length, 1);
});

test("a site from before name= (400): Play reads on through the directory's search pages instead", async () => {
  confirms();
  const { s, ed } = await playOn([[entry("duel-pit-old")], [entry("duel-pit")]], { oldSite: true });
  assert.equal(ed.$("playarena").href, JOIN);
  assert.deepEqual(s.dirCalls.map((c) => [c.name, c.q, c.after]), [["duel-pit", undefined, undefined], [undefined, "duel-pit", undefined], [undefined, "duel-pit", "1"]]);
});

for (const [what, directory] of [
  ["not in the public directory", [[]]],
  ["listed with no play address", [[entry("duel-pit", null)]]],
  ["listed with a play address that isn't http or https", [[entry("duel-pit", "javascript:alert(1)")]]],
  ["listed only in another zone", [[entry("duel-pit", JOIN, "zother")]]],
]) {
  test(`an arena ${what} has no Play link`, async () => {
    confirms();
    const { ed } = await playOn(directory);
    assert.equal(ed.$("playarena").hidden, true);
    assert.equal(ed.$("playarena").getAttribute("href"), null);
  });
}

test("a directory that can't be read shows no Play link", async () => {
  confirms();
  const s = site();
  const fetch = async (u, init) => (String(u).startsWith("/api/arenas?") ? new Response("", { status: 503 }) : s.fetch(u, init));
  const ed = await openEditor(fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  assert.equal(ed.$("playarena").hidden, true);
  assert.equal(s.dirCalls.length, 0, "a failed read is not a refusal of name=: no search pages after it");
});

for (const oldSite of [false, true]) {
  test(`picking another arena while ${oldSite ? "the older site's search pages are" : "the name= read is"} still on the way: the late answer doesn't set the link`, async () => {
    confirms();
    const s = site({ oldSite, directory: [[entry("duel-pit"), entry("ctf", "https://play.example.org/local?arena=ctf")]] });
    let release;
    const gate = new Promise((r) => { release = r; });
    const fetch = async (u, init) => {
      const r = s.fetch(u, init);
      // hold duel-pit's reads (the name= one, or the search pages after an older site's 400)
      if (/[?&](name|q)=duel-pit/.test(String(u)) && !(oldSite && /name=/.test(String(u)))) await gate;
      return r;
    };
    const ed = await openEditor(fetch, `?zone=${ZONE}&arena=duel-pit`);
    await ed.settle();
    assert.equal(ed.$("playarena").hidden, true, "duel-pit's read is held");
    ed.$("arenapick")._value = `${ZONE}\nctf`;
    await ed.$("arenapick").fire("change");
    await ed.settle();
    assert.equal(ed.$("playarena").href, "https://play.example.org/local?arena=ctf");
    release();
    await ed.settle();
    assert.equal(ed.$("playarena").hidden, false, "still shown");
    assert.equal(ed.$("playarena").href, "https://play.example.org/local?arena=ctf", "still ctf's");
    assert.equal(ed.$("playarena").textContent, "Play ctf");
  });
}

test("with no arena picked there is no Play link; picking one finds its own", async () => {
  confirms();
  const s = site({ directory: [[entry("ctf", "https://play.example.org/local?arena=ctf")]] });
  const ed = await openEditor(s.fetch);
  await ed.settle();
  assert.equal(ed.$("playarena").hidden, true, "None: just a map");
  ed.$("arenapick")._value = `${ZONE}\nctf`;
  await ed.$("arenapick").fire("change");
  await ed.settle();
  assert.equal(ed.$("playarena").hidden, false);
  assert.equal(ed.$("playarena").href, "https://play.example.org/local?arena=ctf");
  assert.equal(ed.$("playarena").textContent, "Play ctf");
  ed.$("arenapick")._value = `${ZONE}\nduel-pit`;
  await ed.$("arenapick").fire("change");
  await ed.settle();
  assert.equal(ed.$("playarena").hidden, true, "duel-pit isn't in the directory");
  ed.$("arenapick")._value = "";
  await ed.$("arenapick").fire("change");
  await ed.settle();
  assert.equal(ed.$("playarena").hidden, true);
});

test("Play on the arena's own map is a plain link: nothing is asked", async () => {
  confirms();
  const asked = choices("put");
  const { ed, nav } = await playOn([[entry("duel-pit")]]);
  const { event } = ed.$("playarena").fire("click");
  await ed.settle();
  assert.equal(event.defaultPrevented, false, "the browser follows the link");
  assert.deepEqual(asked, []);
  assert.deepEqual(nav, []);
  assert.equal(ed.$("playarena").title, "Join duel-pit in Local Test Zone.");
});

test("Play on a draft asks first; Put on, then play sends the map and then goes in", async () => {
  confirms();
  const asked = choices("put");
  const { s, ed, nav } = await playOn([[entry("duel-pit")]]);
  await drawTile(ed);
  assert.match(ed.$("playarena").title, /still has its old map/);
  const before = s.calls.length;
  const { event } = ed.$("playarena").fire("click");
  await ed.settle();
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(asked, [{ text: "duel-pit still has its old map: this one is a draft. Put it on first?", title: "Play duel-pit", choices: ["Put on, then play", "Play the old map"] }]);
  assert.deepEqual(s.ops().slice(before, before + 2), ["upload", "set_arena_map"]);
  assert.equal(ed.$("drafttag").hidden, true, "no longer a draft");
  assert.deepEqual(nav, [["assign", JOIN]], "into the arena, once it has the map");
  assert.equal(ed.win.fire("beforeunload").defaultPrevented, false, "nothing left to lose on the way");
});

test("Play the old map opens the arena in a new tab and keeps the draft here", async () => {
  confirms();
  choices("old");
  const { s, ed, nav } = await playOn([[entry("duel-pit")]]);
  await drawTile(ed);
  const before = s.calls.length;
  ed.$("playarena").fire("click");
  await ed.settle();
  assert.deepEqual(nav, [["open", JOIN, "_blank", "noopener"]]);
  assert.deepEqual(s.calls.slice(before), [], "nothing sent");
  assert.equal(ed.$("drafttag").hidden, false, "still a draft");
});

test("cancelling Play's question does nothing", async () => {
  confirms();
  choices(null);
  const { s, ed, nav } = await playOn([[entry("duel-pit")]]);
  await drawTile(ed);
  const before = s.calls.length;
  ed.$("playarena").fire("click");
  await ed.settle();
  assert.deepEqual(nav, []);
  assert.deepEqual(s.calls.slice(before), []);
  assert.equal(ed.$("drafttag").hidden, false);
});

test("Put on, then play stays when the zone refuses the map, or keeps it pending", async () => {
  for (const opts of [{ refuse: true }, { pending: true }]) {
    confirms();
    choices("put");
    const { ed, nav } = await playOn([[entry("duel-pit")]], opts);
    await drawTile(ed);
    ed.$("playarena").fire("click");
    await ed.settle();
    assert.deepEqual(nav, [], JSON.stringify(opts));
    assert.match(ed.$("msg").textContent, opts.refuse ? /^duel-pit kept its map/ : /is pending until duel-pit is empty/);
  }
});

test("where the site can't put maps on, Play on a draft offers only the old map", async () => {
  confirms();
  const asked = choices("old");
  const s = site({ directory: [[entry("duel-pit")]] });
  const fetch = async (u, init) => (String(u) === "/api/me/uploads"
    ? new Response(JSON.stringify({ error: { code: "not_found", message: "" } }), { status: 404, headers: { "Content-Type": "application/json" } }) : s.fetch(u, init));
  const ed = await openEditor(fetch, `?zone=${ZONE}&arena=duel-pit`);
  const nav = [];
  ed.win.open = (...a) => { nav.push(a); return null; };
  await ed.settle();
  await drawTile(ed);
  assert.equal(ed.$("publish").disabled, true, "Put on is off");
  ed.$("playarena").fire("click");
  await ed.settle();
  assert.deepEqual(asked[0].choices, ["Play the old map"]);
  assert.match(asked[0].text, /can't put it on yet/);
  assert.deepEqual(nav, [[JOIN, "_blank", "noopener"]]);
});

test("Play while Put on is sending asks nothing", async () => {
  confirms();
  const asked = choices("put");
  const { s, ed, nav } = await playOn([[entry("duel-pit")]], { slowPut: true });
  await drawTile(ed);
  const putting = ed.$("publish").click();
  await ed.settle(4);
  ed.$("playarena").fire("click");
  await ed.settle(4);
  assert.deepEqual(asked, []);
  assert.match(ed.$("msg").textContent, /still being sent to duel-pit/);
  s.releasePut();
  await putting; await ed.settle();
  assert.deepEqual(nav, []);
});

// ---- website#399: renames in a keep's narrow windows ---------------------------------------------

test("a rename made while the first keep checks who is signed in carries over to its copy", async () => {
  const s = site({ items: OTHER });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await openEditor(s.fetch, `?zone=${ZONE}`);
  await ed.settle();
  await openOther(ed);
  await drawTile2(ed);
  s.hold("me");
  const saving = ed.$("libsave").click();
  await ed.settle(4);
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Rename other");
  await rename.click();
  await ed.settle();
  s.letGo("me");
  await saving; await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "rename").map(([, id, n]) => [id, n]), [["other", "Twin forts"], ["m1", "Twin forts"]]);
  assert.deepEqual(s.names(), ["Twin forts"], "the kept copy has the new name");
  assert.equal(ed.$("mapname").value, "Twin forts.lvl");
  assert.equal(ed.$("libsave").disabled, true, "kept under the name shown");
});

/** Saves duel-pit (m1), changes it, and renames m1 to "Twin forts" in the list while a second Save
    replaces it (m2), the rename's reply coming only after that Save is done. */
async function lateRename(s) {
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click(); // m1
  await ed.settle();
  await drawTile2(ed);
  s.hold("rename");
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Rename duel-pit");
  const renaming = rename.click();
  await ed.settle(4);
  await ed.$("libsave").click(); // m2 replaces m1
  await ed.settle();
  s.letGo("rename");
  await renaming; await ed.settle();
  return ed;
}

test("a rename whose reply comes after a keep replaced the item goes to the copy that replaced it", async () => {
  const s = site();
  const ed = await lateRename(s);
  assert.deepEqual(s.calls.filter(([w]) => w === "rename").map(([, id, n]) => [id, n]), [["m1", "Twin forts"], ["m2", "Twin forts"]]);
  assert.deepEqual(s.names(), ["Twin forts"], "the kept copy has the new name");
  assert.equal(ed.$("msg").textContent, "Renamed it Twin forts.");
  assert.equal(ed.$("mapname").value, "Twin forts.lvl");
  assert.equal(ed.$("libsave").disabled, true, "kept under the name shown");
});

test("a late rename the newer copy refuses says the rename didn't take", async () => {
  const s = site({ refuseRename: "m2" });
  const ed = await lateRename(s);
  assert.deepEqual(s.names(), ["duel-pit"]);
  assert.equal(ed.$("msg").textContent, "duel-pit wasn't renamed: a newer copy was kept meanwhile under the old name. Renaming that copy failed: That did not work. Try again in a minute.");
  assert.equal(ed.$("msg").className, "mapmsg bad");
  assert.equal(ed.$("mapname").value, "duel-pit.lvl", "the Name stays the copy's");
});

test("renaming the copy of a map no longer open doesn't rename a newer version's own copy: no two share a name", async () => {
  const s = site({ slowPut: true, items: OTHER });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click(); // m1: this version
  await ed.settle();
  await drawTile2(ed); // a newer version, which Put on sends and keeps
  const putting = ed.$("publish").click();
  await ed.settle(4);
  await openOther(ed);
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Rename duel-pit");
  await rename.click();
  await ed.settle();
  s.releasePut();
  await putting; await ed.settle();
  assert.deepEqual(s.calls.filter(([w]) => w === "keep").map(([, n]) => n), ["duel-pit", "duel-pit"], "the newer copy under the name it was sent with");
  assert.deepEqual(s.names().sort(), ["Twin forts", "duel-pit", "other"]);
  assert.match(ed.$("msg").textContent, /A copy is in Your maps\.$/);
});

test("Save that finds its version kept under a carried-over rename names the new name", async () => {
  const s = site({ slowKeep: true, holdFrom: 2 });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await draftOn(s);
  await ed.$("libsave").click(); // m1
  await ed.settle();
  await drawTile2(ed);
  const downloading = ed.$("download").click(); // keeps this version: m2, held uploading
  await ed.settle(4);
  const saving = ed.$("libsave").click(); // the same version, queued behind it
  await ed.settle(4);
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.textContent === "Rename");
  await rename.click();
  await ed.settle();
  s.releaseKeep();
  await downloading; await saving; await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 2, "Save made no copy of its own");
  assert.equal(ed.$("msg").textContent, "Saved Twin forts in Your maps. duel-pit keeps its map until you Put it on.");
});

// ---- website#420: a kept copy removed elsewhere is forgotten by the next read of Your maps ----------

test("a kept copy removed in another tab is forgotten: Save is on again, and the next keep makes a copy", async () => {
  const s = site({ items: OTHER });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await openEditor(s.fetch, "");
  await ed.settle();
  await drawTile(ed);
  await ed.$("libsave").click(); // m1: this version
  await ed.settle();
  assert.equal(ed.$("libsave").disabled, true, "kept");
  s.drop("m1"); // gone from Your maps as if removed in another tab, with no call logged
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Rename other");
  await rename.click(); // a read of the list, which no longer lists the copy
  await ed.settle();
  assert.equal(ed.$("libsave").disabled, false, "the map isn't kept any more: Save is on again");
  await ed.$("libsave").click(); // a copy of its own, not an update of the gone one
  await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 2, "kept again");
  assert.deepEqual(s.calls.filter(([w]) => w === "remove"), [], "nothing replaced: nothing removed");
  assert.equal(ed.$("msg").textContent, "Saved map in Your maps.");
  assert.equal(ed.$("libsave").disabled, true, "kept under the name shown");
});

test("a stale list read landing after a keep doesn't forget the copy the keep made: the next Save updates it", async () => {
  const s = site({ items: OTHER });
  confirms();
  Dlg.prompt = async () => "Twin forts";
  const ed = await openEditor(s.fetch, "");
  await ed.settle();
  await drawTile(ed);
  await ed.$("libsave").click(); // m1: this version
  await ed.settle();
  assert.equal(ed.$("libsave").disabled, true, "kept");
  await drawTile2(ed); // a newer version: the next keep replaces m1 with m2
  s.hold("list");
  const rename = ed.$("libmaps").querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Rename other");
  await rename.click(); // a read of the list starts: its answer waits, with m1 and no m2 in it
  await ed.$("libsave").click(); // m2 replaces m1 while the read waits
  await ed.settle();
  s.letGo("list"); // the stale answer lands after the keep
  await ed.settle();
  assert.equal(ed.$("libsave").disabled, true, "the copy just kept is still the open map's");
  const view = ed.$("view"), at = { offsetX: 160, offsetY: 90, clientX: 160, clientY: 90, button: 0, pointerId: 1 };
  await view.fire("pointerdown", at); await view.fire("pointerup", at);
  await ed.settle(4);
  await ed.$("libsave").click(); // updates m2, not a new copy beside it
  await ed.settle();
  assert.equal(s.ops().filter((w) => w === "keep").length, 3, "m1, m2 and this one");
  assert.deepEqual(s.calls.filter(([w]) => w === "remove").map(([, id]) => id), ["m1", "m2"], "the last Save replaced the kept copy");
  assert.deepEqual(s.names(), ["Twin forts", "map"], "no second copy of the map left");
  assert.equal(ed.$("msg").textContent, "Saved map in Your maps.");
  assert.equal(ed.$("libsave").disabled, true, "kept under the name shown");
});

test("opened from the wizard (?return=), Back to the wizard goes back to it; without, it isn't shown (#240)", async () => {
  const s = site();
  confirms();
  const back = "/my-arenas/#zone=" + ZONE + "&arena=duel-pit&add=foundation.ctf";
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit&return=${encodeURIComponent(back)}`);
  await ed.settle();
  assert.equal(ed.$("backwizard").hidden, false);
  assert.equal(ed.$("backwizard").href, back);
  const plain = await openEditor(site().fetch, `?zone=${ZONE}&arena=duel-pit`);
  await plain.settle();
  assert.equal(plain.$("backwizard").hidden, true);
  const other = await openEditor(site().fetch, `?zone=${ZONE}&arena=duel-pit&return=${encodeURIComponent("https://evil.example/")}`);
  await other.settle();
  assert.equal(other.$("backwizard").hidden, true, "not to another site");
});

test("Put on an arena that plays the zone's own map asks first; declined, nothing is sent; then it isn't asked again", async () => {
  const s = site({ zoneMap: true });
  const asked = [];
  let answer = false;
  Dlg.confirm = async (text) => { asked.push(text); return answer; };
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  await ed.$("publish").click(); await ed.settle();
  assert.match(asked.at(-1), /duel-pit plays Local Test Zone's own map, which the zone's other arenas share\. Put on gives duel-pit a map of its own/);
  assert.ok(!s.ops().includes("upload") && !s.ops().includes("set_arena_map"), "declined: nothing sent");
  assert.equal(ed.$("publish").disabled, false);
  answer = true;
  await ed.$("publish").click(); await ed.settle();
  assert.ok(s.ops().includes("set_arena_map"));
  const n = asked.length;
  await drawTile2(ed);
  await ed.$("publish").click(); await ed.settle();
  assert.equal(asked.length, n, "a map of its own now: not asked again");
  assert.equal(s.ops().filter((w) => w === "set_arena_map").length, 2);
});

test("Put on an arena with a map of its own asks nothing about sharing", async () => {
  const s = site();
  const asked = confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  await ed.$("publish").click(); await ed.settle();
  assert.ok(!asked.some((t) => /own map/.test(t)));
  assert.ok(s.ops().includes("set_arena_map"));
});

test("Back to the wizard: with the wizard's tab still open (same site) and nothing unsaved, it closes this tab; else it goes there", async () => {
  const back = "/my-arenas/#zone=" + ZONE + "&arena=duel-pit&add=foundation.ctf";
  const ed = await openEditor(site().fetch, `?zone=${ZONE}&arena=duel-pit&return=${encodeURIComponent(back)}`);
  await ed.settle();
  let focused = 0, closed = 0;
  ed.win.close = () => { closed++; };
  ed.win.opener = { closed: false, location: { origin: "https://site.test" }, focus: () => { focused++; } };
  let e = ed.$("backwizard").fire("click").event;
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual([focused, closed], [1, 1]);
  // another site's tab opened this one: the link goes to the wizard
  ed.win.opener = { closed: false, location: { origin: "https://elsewhere.test" }, focus: () => { focused++; } };
  e = ed.$("backwizard").fire("click").event;
  assert.equal(e.defaultPrevented, false);
  // a cross-origin opener throws on location: the link goes
  ed.win.opener = { closed: false, get location() { throw new Error("cross-origin"); }, focus() {} };
  assert.equal(ed.$("backwizard").fire("click").event.defaultPrevented, false);
  // the wizard's tab was closed meanwhile
  ed.win.opener = { closed: true, location: { origin: "https://site.test" }, focus() {} };
  assert.equal(ed.$("backwizard").fire("click").event.defaultPrevented, false);
  // unsaved changes: the link goes, and leaving asks as it always does
  ed.win.opener = { closed: false, location: { origin: "https://site.test" }, focus: () => { focused++; } };
  confirms();
  await drawTile(ed);
  assert.equal(ed.$("backwizard").fire("click").event.defaultPrevented, false);
  assert.deepEqual([focused, closed], [1, 1]);
});

test("Back to the wizard only for the arena the wizard is about", async () => {
  const other = "/my-arenas/#zone=" + ZONE + "&arena=ctf&add=foundation.ctf";
  const ed = await openEditor(site().fetch, `?zone=${ZONE}&arena=duel-pit&return=${encodeURIComponent(other)}`);
  await ed.settle();
  assert.equal(ed.$("backwizard").hidden, true);
});

test("a map waiting for the arena to empty is the arena's own: Put on asks nothing about sharing", async () => {
  const s = site({ zoneMap: true, pendingMap: true });
  const asked = confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  await ed.$("publish").click(); await ed.settle();
  assert.ok(!asked.some((t) => /own map/.test(t)));
  assert.ok(s.ops().includes("set_arena_map"));
});

test("a slow first read of the arena doesn't undo what a Put on learned meanwhile", async () => {
  const s = site({ zoneMap: true, slowContent: true });
  const asked = confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle();
  await drawTile(ed);
  await ed.$("publish").click(); await ed.settle();
  assert.equal(asked.filter((t) => /own map/.test(t)).length, 1);
  assert.ok(s.ops().includes("set_arena_map"));
  s.releaseContent(); await ed.settle(); // the first read answers late: the zone's map, as it was then
  await drawTile2(ed);
  await ed.$("publish").click(); await ed.settle();
  assert.equal(asked.filter((t) => /own map/.test(t)).length, 1, "not asked again");
  assert.equal(s.ops().filter((w) => w === "set_arena_map").length, 2);
});

/* ------------------------------------------------- Game modes on <arena> (website#478) */

/** Duel as the catalogue gives it: two spawns an owner places, read from team spawn labels. */
const DUEL_ENTRY = {
  id: "foundation.duel", version: "0.1.0", name: "Duel", summary: "One against one.",
  settings: [{ key: "SpawnA", type: "region", label: "First spawn" }, { key: "SpawnB", type: "region", label: "Second spawn" }],
  owner: { settings: { SpawnA: {}, SpawnB: {} } }, pack_settings: {}, versions: {},
};
const DUEL_ON = [{ id: "foundation.duel", version: "0.1.0", name: "Duel", settings: {} }];
const lines = (ed) => ed.$("arenamodeslist").all().filter((e) => e.tag === "li").map((li) => li.textContent);

test("opened on an arena, the side column lists its game modes with the builder's checklist", async () => {
  const s = site({ map: arenaMap(true), features: DUEL_ON, catalogue: [DUEL_ENTRY] });
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle(60);
  assert.equal(ed.$("arenamodes").hidden, false);
  assert.equal(ed.$("arenamodestitle").textContent, "Game modes on duel-pit");
  assert.deepEqual(lines(ed), ["✓First spawn: Red spawn, on the map", "●Second spawn: not on the map"]);
  assert.equal(ed.$("arenamodeslist").all().filter((e) => e.tag === "button").length, 0, "nothing to press: spots are placed with Game labels");
});

test("a spawn the map has walled in is flagged in the checklist", async () => {
  // the arena's map with its team 0 spawn label, and rock over every tile of it
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  for (let y = 495; y < 526; y++) for (let x = 495; x < 526; x++) grid[y * Lvl.N + x] = 1;
  const labels = [{ ...Labels.create("spawn", 510, 510, []), team: 0, r: 5 }];
  const map = Lvl.serialize(grid, Labels.prefixWith(null, labels, new Uint8Array(FOUNDRY_BMP)));
  const s = site({ map, features: DUEL_ON, catalogue: [DUEL_ENTRY] });
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle(60);
  const [first] = lines(ed);
  assert.match(first, /^●First spawn: /);
  assert.match(first, /all wall/);
});

test("an arena without game modes, or no arena picked, shows no checklist", async () => {
  const none = await openEditor(site({ map: arenaMap(true), catalogue: [DUEL_ENTRY] }).fetch, `?zone=${ZONE}&arena=duel-pit`);
  await none.settle(60);
  assert.equal(none.$("arenamodes").hidden, true);
  const plain = await openEditor(site({ features: DUEL_ON, catalogue: [DUEL_ENTRY] }).fetch, "");
  await plain.settle(30);
  assert.equal(plain.$("arenamodes").hidden, true);
});

test("editing a label changes the checklist at once, not at the next change", async () => {
  const s = site({ map: arenaMap(true), features: DUEL_ON, catalogue: [DUEL_ENTRY] });
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  await ed.settle(60);
  assert.deepEqual(lines(ed), ["✓First spawn: Red spawn, on the map", "●Second spawn: not on the map"]);
  const item = ed.$("labels").all().find((e) => e.tag === "button" && e.className.startsWith("lbitem"));
  await item.click();
  const team = ed.$("labels").all().find((e) => e.tag === "select" && e.getAttribute("aria-label") === "Team");
  team.value = "1";
  await team.fire("change");
  assert.deepEqual(lines(ed), ["●First spawn: not on the map", "✓Second spawn: Red spawn, on the map"], "the spawn is team 1's now");
});

test("picking None after an arena with game modes takes its checklist away; so does picking another arena", async () => {
  const s = site({ map: arenaMap(true), features: DUEL_ON, catalogue: [DUEL_ENTRY], slowContent: true });
  confirms();
  const ed = await openEditor(s.fetch, `?zone=${ZONE}&arena=duel-pit`);
  s.releaseContent(); await ed.settle(60);
  assert.equal(ed.$("arenamodes").hidden, false);
  const pick = ed.$("arenapick");
  pick.value = pick.options.find((o) => o.textContent.startsWith("ctf")).value;
  await pick.fire("change");
  assert.equal(ed.$("arenamodes").hidden, true, "duel-pit's list goes before ctf's content answers");
  pick.value = pick.options.find((o) => o.textContent.startsWith("duel-pit")).value;
  await pick.fire("change");
  s.releaseContent(); await ed.settle(60);
  assert.equal(ed.$("arenamodes").hidden, false);
  pick.value = "";
  await pick.fire("change");
  await ed.settle(10);
  assert.equal(ed.$("arenamodes").hidden, true, "None: just a map");
  assert.equal(lines(ed).length, 0);
});

test("website#611: the rail's Auto tile tool pieces the walls in the box dragged, as one undo step", async () => {
  const ed = await openEditor(site().fetch);
  await ed.settle(30);
  const view = ed.$("view");
  const at = (x, y) => ({ offsetX: x, offsetY: y, clientX: x, clientY: y, button: 0, pointerId: 1 });
  const drag = async (a, b) => { await view.fire("pointerdown", at(...a)); await view.fire("pointermove", at(...b)); await view.fire("pointerup", at(...b)); await ed.settle(4); };
  /** The tile under a point, as the status line says it. */
  const tileAt = async (x, y) => { await view.fire("pointermove", at(x, y)); return +/tile (\d+)/.exec(ed.$("status").textContent)[1]; };
  assert.equal(ed.$("tTidy").hidden, false, "the default tileset has wall sets, so Auto tile shows");
  // a bar of walls drawn with Auto tile off: every tile is the one picked, not the piece that fits
  const auto = ed.$("dtAuto");
  auto.checked = false;
  await auto.fire("change");
  await drag([100, 100], [140, 100]);
  const raw = await tileAt(100, 100);
  assert.ok(raw > 0, "a wall was drawn");
  assert.deepEqual([await tileAt(120, 100), await tileAt(140, 100)], [raw, raw], "all the same tile");
  await ed.$("tTidy").click();
  // a box over all but the bar's right end: the wall just outside it is re-joined too
  await drag([90, 92], [125, 108]);
  const end = await tileAt(100, 100), mid = await tileAt(120, 100);
  assert.notDeepEqual([end, mid], [raw, raw], "the bar's tiles are pieced");
  assert.notEqual(end, mid, "an end piece and a bar piece");
  assert.notEqual(await tileAt(132, 100), raw, "the wall next to the box is re-joined");
  assert.match(ed.$("msg").textContent, /^Auto tiled \d+ wall pieces\. Undo puts them back\.$/);
  await ed.$("undo").click();
  await ed.settle(4);
  assert.deepEqual([await tileAt(100, 100), await tileAt(120, 100)], [raw, raw], "one Undo puts the drawn tiles back");
});

// (that the Mirror control shows with Auto tile is checked in tests/test_tiles_page.py: this page stand-in
// builds only the elements with an id)
test("website#611: a mirrored Auto tile box auto tiles the far copy too; a box with no walls says so", async () => {
  const ed = await openEditor(site().fetch);
  await ed.settle(30);
  const view = ed.$("view");
  const at = (x, y) => ({ offsetX: x, offsetY: y, clientX: x, clientY: y, button: 0, pointerId: 1 });
  const drag = async (a, b) => { await view.fire("pointerdown", at(...a)); await view.fire("pointermove", at(...b)); await view.fire("pointerup", at(...b)); await ed.settle(4); };
  const status = async (x, y) => { await view.fire("pointermove", at(x, y)); const [, tx, , t] = /x (\d+) · y (\d+) · tile (\d+)/.exec(ed.$("status").textContent); return { x: +tx, t: +t }; };
  await ed.$("tTidy").click();
  await drag([200, 200], [230, 220]);
  assert.equal(ed.$("msg").textContent, "No walls there.");
  // a bar and its ⟷ mirror copy, drawn with Auto tile off
  const mirror = ed.$("dtMirror");
  mirror.value = "h";
  await mirror.fire("change");
  const auto = ed.$("dtAuto");
  auto.checked = false;
  await auto.fire("change");
  ed.$("drawtools").all().find((b) => b.dataset && b.dataset.tool === "pencil").click();
  await drag([100, 100], [140, 100]);
  const near = await status(100, 100), step = (await status(108, 100)).x - near.x;
  // the far copy of the bar's left end: x is mirrored, so it is the far bar's right end
  const farPx = 100 + ((1023 - near.x) - near.x) / step * 8;
  const far = await status(farPx, 100);
  assert.equal(far.x, 1023 - near.x);
  assert.equal(far.t, near.t, "the far copy is drawn raw too");
  await ed.$("tTidy").click();
  await drag([90, 92], [150, 108]);
  assert.notEqual((await status(100, 100)).t, near.t, "the near bar is pieced");
  assert.notEqual((await status(farPx, 100)).t, far.t, "and so is its mirror copy");
});
