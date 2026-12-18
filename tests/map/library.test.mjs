// The map editor's Your maps, arena picker and Put on (static/map/library.js, website#324).
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router } from "../zones/dom.mjs";
import {
  mapsOf, itemName, arenaOf, editorHref, returnOf, ownCopyWords, pickValue, pickedOf, editingWords, putOnState, saveState, NO_FILES, arenaPageHref,
  takesFiles, pilotName, saveMap, putOnArena, putWords, renderMaps, fromBase64, sizeWords, savedWords,
} from "../../static/map/library.js";
import { parseArenaRoute, arenaHash, MY_ARENAS_PATH } from "../../static/my-arenas.js";

const ARENAS = [{ zoneId: "zlocal1", zone: "Local Test Zone", arena: "duel-pit" }, { zoneId: "zlocal1", zone: "Local Test Zone", arena: "ctf" }];

test("the address preselects an arena; the arena page links to the editor that way", () => {
  assert.deepEqual(arenaOf("?zone=zlocal1&arena=duel-pit"), { zone: "zlocal1", arena: "duel-pit" });
  assert.equal(arenaOf("?arena=duel-pit"), null, "no zone");
  assert.equal(arenaOf("?zone=no%20spaces&arena=x"), null, "not a zone id");
  assert.equal(arenaOf("?zone=zlocal1&arena=a%0Ab"), null, "control characters");
  assert.equal(arenaOf(""), null);
  assert.equal(editorHref("zlocal1", "duel pit"), "/create/map/?zone=zlocal1&arena=duel+pit");
  assert.deepEqual(arenaOf(new URL(editorHref("zlocal1", "duel pit"), "https://x").search), { zone: "zlocal1", arena: "duel pit" });
  assert.equal(pickedOf(pickValue(ARENAS[1]), ARENAS), ARENAS[1], "a picked value is that arena");
  assert.equal(pickedOf("", ARENAS), null, "None: just a map");
  assert.equal(pickValue(null), "");
});

test("the line under the title and the Put on button follow the picked arena", () => {
  assert.equal(editingWords(null), "");
  assert.equal(editingWords(ARENAS[0]), "Editing the map for duel-pit in Local Test Zone.");
  assert.equal(editingWords(ARENAS[0], "duel-pit.lvl"), "Editing the map for duel-pit in Local Test Zone. Its current map, duel-pit.lvl, is open.");
  assert.deepEqual(putOnState(null, true), { text: "Put on an arena", disabled: true, why: "Pick one of your arenas above to put the map on it." });
  assert.deepEqual(putOnState(ARENAS[0], true), { text: "Put on duel-pit", disabled: false, why: "Sends the map to duel-pit in Local Test Zone." });
  assert.deepEqual(putOnState(ARENAS[0], null), { text: "Put on duel-pit", disabled: false, why: "Sends the map to duel-pit in Local Test Zone." }, "unknown is not off");
  assert.deepEqual(putOnState(ARENAS[0], false), { text: "Put on duel-pit", disabled: true, why: NO_FILES });
});

test("a draft (website#384): Put on is off while the map is the arena's own, as Publish on the zone's editor", () => {
  assert.equal(editingWords(ARENAS[0], "duel-pit.lvl", true), "Editing the map for duel-pit in Local Test Zone. Draft: duel-pit keeps its map until you Put this one on.");
  assert.deepEqual(putOnState(ARENAS[0], true, false), { text: "Put on duel-pit", disabled: true, why: "duel-pit has this map already: change it first." });
  assert.deepEqual(putOnState(ARENAS[0], true, true), putOnState(ARENAS[0], true), "a draft by default");
  assert.deepEqual(putOnState(ARENAS[0], false, false), { text: "Put on duel-pit", disabled: true, why: NO_FILES }, "no files says so first");
  assert.equal(arenaPageHref({ zoneId: "zlocal1", arena: "duel-pit" }), "/my-arenas/#zone=zlocal1&arena=duel-pit&tab=map", "the way back to the arena's Map tab");
  assert.equal(arenaPageHref(ARENAS[0]), MY_ARENAS_PATH + arenaHash({ zone: "zlocal1", arena: "duel-pit", tab: "map" }), "the arena page's own address for it");
  assert.equal(parseArenaRoute(arenaPageHref(ARENAS[0]).split("#")[1]).tab, "map");
});

test("the Name field: map.lvl by default, a file or Armory name sets it, odd text is cleaned", () => {
  assert.equal(itemName(""), "map");
  assert.equal(itemName("map.lvl"), "map");
  assert.equal(itemName("C:\\maps\\Twin forts.LVL"), "Twin forts", "a picked file's name");
  assert.equal(itemName("  Duel pit v2  "), "Duel pit v2", "an Armory name, kept as typed");
  assert.equal(itemName("a\u0000b\nc"), "abc");
  assert.equal(itemName("x".repeat(60)).length, 48);
});

test("Save to my maps is on only with changes Your maps doesn't hold, and off where the site takes no files", () => {
  assert.deepEqual(saveState(0, -1, true), { disabled: false, lit: true, title: "Keep this map in Your maps" }, "a new map is not in Your maps");
  assert.deepEqual(saveState(3, 3, true), { disabled: true, lit: false, title: "No unsaved changes" }, "just saved or opened");
  assert.equal(saveState(4, 3, null).disabled, false, "a change after saving");
  assert.deepEqual(saveState(4, 3, false), { disabled: true, lit: false, title: NO_FILES });
  assert.deepEqual(saveState(3, 3, true, true), { disabled: false, lit: true, title: "Keep this map in Your maps under its new name" }, "only the Name changed");
  assert.deepEqual(saveState(3, 3, false, true), { disabled: true, lit: false, title: NO_FILES }, "a new name where the site takes no files");
});

test("whether the site takes files: a 404 not_found from uploads says no", async () => {
  assert.equal(await takesFiles(router({ "GET /api/me/uploads": [404, { error: { code: "not_found", message: "This site does not take uploads." } }] })), false);
  assert.equal(await takesFiles(router({ "GET /api/me/uploads": [200, { uploads: [], limits: {} }] })), true);
  assert.equal(await takesFiles(router({ "GET /api/me/uploads": [401, { error: { code: "not_signed_in", message: "" } }] })), null, "signed out: can't tell");
  assert.match(NO_FILES, /isn't taking files yet/);
  assert.match(NO_FILES, /Download still works/);
});

test("a map is credited to the account's first pilot name", async () => {
  assert.equal(await pilotName(router({ "GET /api/me": [200, { names: [{ name: "Nova" }, { name: "Vega" }] }] })), "Nova");
  assert.equal(await pilotName(router({ "GET /api/me": [401, { error: { code: "not_signed_in" } }] })), "");
});

test("Your maps lists the Armory's maps, newest first", () => {
  const r = { ok: true, data: { items: [
    { id: "m1", kind: "map", name: "Twin forts", size: 21000, updated_at: 10 },
    { id: "x1", kind: "mode", name: "Quick CTF", updated_at: 99 },
    { id: "m2", kind: "map", name: "Duel pit v2", size: 10000, updated_at: 20 },
    { id: 7, kind: "map", name: "bad" },
  ] } };
  assert.deepEqual(mapsOf(r).map((m) => m.id), ["m2", "m1"]);
  assert.deepEqual(mapsOf({ ok: false }), []);
});

/** An Armory client that records what it was asked. */
function fakeArmory({ upload = { ok: true, data: { id: "new1", name: "Twin forts" } }, remove = { ok: true } } = {}) {
  const calls = [];
  return {
    calls,
    uploadFile: async (kind, bytes, opts) => { calls.push(["upload", kind, bytes.length, opts]); return upload; },
    remove: async (id) => { calls.push(["remove", id]); return remove; },
  };
}

test("Save keeps a new copy, then removes the one it replaces", async () => {
  const c = fakeArmory();
  const res = await saveMap(c, new Uint8Array(5), "Twin forts", "Nova", "old1");
  assert.deepEqual(c.calls, [["upload", "map", 5, { name: "Twin forts", madeBy: "Nova" }], ["remove", "old1"]]);
  assert.deepEqual([res.ok, res.item.id, res.removed], [true, "new1", true]);

  const first = fakeArmory();
  await saveMap(first, new Uint8Array(5), "Twin forts", "Nova");
  assert.deepEqual(first.calls.map((x) => x[0]), ["upload"], "a map not from Your maps is only added");

  const kept = fakeArmory({ remove: { ok: false, error: { code: "network" } } });
  assert.equal((await saveMap(kept, new Uint8Array(5), "Twin forts", "Nova", "old1")).removed, false, "the old copy staying is said");

  const off = fakeArmory({ upload: { ok: false, status: 404, error: { code: "not_found", message: "" } } });
  const failed = await saveMap(off, new Uint8Array(5), "Twin forts", "Nova", "old1");
  assert.equal(failed.ok, false);
  assert.deepEqual(off.calls.map((x) => x[0]), ["upload"], "nothing is removed when the new copy wasn't kept");
});

test("Put on uploads, checks the site kept the same bytes, then asks the zone", async () => {
  const asked = [];
  const deps = (up, zone, same = true) => ({
    upload: async () => up,
    sha256Hex: async () => "ab".repeat(32),
    sameUpload: () => same,
    ops: async (zoneId, op, args) => { asked.push([zoneId, op, args]); return zone; },
  });
  const up = { ok: true, data: { url: "https://files.example/u1", sha256: "ab".repeat(32), size: 3 } };
  const ok = await putOnArena(deps(up, { ok: true, data: { ok: { map: { name: "duel-pit.lvl" }, pending: false } } }), ARENAS[0], "duel-pit.lvl", new Uint8Array(3));
  assert.deepEqual(asked, [["zlocal1", "set_arena_map", { name: "duel-pit", file: "duel-pit.lvl", url: "https://files.example/u1", sha256: "ab".repeat(32), size: 3 }]]);
  assert.equal(putWords(ARENAS[0], ok, () => ""), "duel-pit now uses duel-pit.lvl.");
  const pending = await putOnArena(deps(up, { ok: true, data: { ok: { map: { name: "duel-pit.lvl" }, pending: true } } }), ARENAS[0], "duel-pit.lvl", new Uint8Array(3));
  assert.equal(putWords(ARENAS[0], pending, () => ""), "duel-pit.lvl is pending until duel-pit is empty, then it goes in.");

  asked.length = 0;
  const off = await putOnArena(deps({ ok: false, status: 404, error: { code: "not_found" } }, null), ARENAS[0], "x.lvl", new Uint8Array(3));
  assert.deepEqual([off.ok, off.stage, asked.length], [false, "upload", 0], "the zone isn't asked when the upload failed");
  assert.equal(putWords(ARENAS[0], off, (x) => `said ${x.stage}`), "duel-pit kept its map: said upload");
  const other = await putOnArena(deps(up, null, false), ARENAS[0], "x.lvl", new Uint8Array(3));
  assert.equal(asked.length, 0, "nor when the site kept other bytes");
  assert.match(putWords(ARENAS[0], other, () => ""), /kept a different file/);
  const refused = await putOnArena(deps(up, { ok: false, error: { code: "zone_error" } }), ARENAS[0], "x.lvl", new Uint8Array(3));
  assert.deepEqual([refused.ok, refused.stage], [false, "zone"]);
});

test("the Your maps panel: each map with Open, Rename and Remove; the open one marked", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const list = new El("ul", doc);
  const did = [];
  const on = { open: (m) => did.push(["open", m.id]), rename: (m) => did.push(["rename", m.id]), remove: (m) => did.push(["remove", m.id]) };
  const now = new Date(2026, 11, 15, 12, 0);
  const at = (h, m, d = 15) => new Date(2026, 11, d, h, m).getTime() / 1000;
  renderMaps(doc, list, [
    { id: "m2", name: "duel-pit", size: 10240, updated_at: at(11, 52) },
    { id: "m1", name: "Twin forts", size: 21504, updated_at: at(9, 0, 3) },
  ], { current: "m2", on, now });
  assert.equal(list.children.length, 2);
  const [first, second] = list.children;
  assert.equal(first.className, "libmap on");
  assert.equal(first.children[1].textContent, "10 KB · saved 11:52 · open now");
  assert.equal(second.children[1].textContent, "21 KB · saved 3 Dec");
  const buttons = second.children[2].children;
  assert.deepEqual(buttons.map((b) => [b._text, b.getAttribute("aria-label")]),
    [["Open", "Open Twin forts"], ["Rename", "Rename Twin forts"], ["Remove", "Remove Twin forts from your maps"]]);
  for (const b of buttons) await b.click();
  assert.deepEqual(did, [["open", "m1"], ["rename", "m1"], ["remove", "m1"]]);
  assert.equal(first.children[2].children[0].getAttribute("aria-current"), "true");

  for (const [state, words] of [["ok", /None yet\. Add a \.lvl, or Save to my maps\./], ["off", /isn't taking files yet/], ["out", /Sign in/], ["error", /couldn't be read/]]) {
    renderMaps(doc, list, [], { on, state });
    assert.match(list.textContent, words, state);
  }
  renderMaps(doc, list, [{ id: "m1", name: "x", size: 1, updated_at: 1 }], { on, state: "off" });
  assert.match(list.textContent, /isn't taking files yet/, "no list where the site takes no files");
});

test("small words and get_map's data", () => {
  assert.equal(sizeWords(512), "512 bytes");
  assert.equal(sizeWords(1), "1 byte");
  assert.equal(sizeWords(21504), "21 KB");
  assert.equal(savedWords(undefined), "");
  assert.deepEqual(Array.from(fromBase64("AQID")), [1, 2, 3]);
  assert.equal(fromBase64("!!"), null);
  assert.equal(fromBase64(3), null);
});

test("the way back to the wizard: only a My arenas page, and only through editorHref's own form (#240)", () => {
  const back = "/my-arenas/#zone=zlocal1&arena=duel-pit&add=foundation.ctf";
  const href = editorHref("zlocal1", "duel-pit", back);
  const q = new URL(href, "https://x").search;
  assert.equal(returnOf(q), back);
  assert.deepEqual(arenaOf(q), { zone: "zlocal1", arena: "duel-pit" });
  assert.equal(editorHref("zlocal1", "duel-pit", "https://evil.example/"), "/create/map/?zone=zlocal1&arena=duel-pit", "no way back to another site");
  for (const bad of ["https://evil.example/my-arenas/", "//evil.example/my-arenas/", "javascript:alert(1)", "/account/", "/my-arenas", "/my-arenas/x", "/my-arenas/#a b", "/my-arenas/#\\x"]) {
    assert.equal(returnOf(`?return=${encodeURIComponent(bad)}`), "", bad);
  }
  assert.equal(returnOf(`?return=${encodeURIComponent("/my-arenas/#" + "a".repeat(600))}`), "", "too long");
  assert.equal(returnOf(""), "");
});

test("Put on for an arena on the zone's own map says it gets a map of its own", () => {
  assert.equal(ownCopyWords({ arena: "duel-pit", zone: "Local Test Zone" }),
    "duel-pit plays Local Test Zone's own map, which the zone's other arenas share. Put on gives duel-pit a map of its own, this one; the other arenas keep theirs.");
});

test("the way back may be 512 characters long, no more", () => {
  const at = (n) => "/my-arenas/#" + "a".repeat(n - "/my-arenas/#".length);
  assert.equal(returnOf(`?return=${encodeURIComponent(at(512))}`), at(512));
  assert.equal(returnOf(`?return=${encodeURIComponent(at(513))}`), "");
});
