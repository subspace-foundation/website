// The map editor's LVZ layer (website#337): from the zone's map editor (Dare's lvz-layer.js), with the
// arena's files through arena_content, Your LVZ in the Armory, and Put on through add_arena_file.
// node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../../static/map/lvz-layer.js";
import { createHash } from "node:crypto";
const realSha = (b) => createHash("sha256").update(b).digest("hex");

const SHA = (c) => c.repeat(64);
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test("waiting .lvz files are kept per arena, and bad entries are dropped", () => {
  const s = memStore(), a = L.pendingKey({ zoneId: "z1", arena: "duel" }), b = L.pendingKey({ zoneId: "z1", arena: "base" });
  assert.notEqual(a, b);
  L.writePending(s, a, [{ libId: "i1", name: "map-objects.lvz" }]);
  assert.deepEqual(L.readPending(s, a), [{ libId: "i1", name: "map-objects.lvz" }]);
  assert.deepEqual(L.readPending(s, b), []);
  s.setItem(b, JSON.stringify([{ libId: "", name: "x" }, { name: "y" }, null, { libId: "i2", name: "ok.lvz" }]));
  assert.deepEqual(L.readPending(s, b), [{ libId: "i2", name: "ok.lvz" }]);
  s.setItem(b, "not json"); assert.deepEqual(L.readPending(s, b), []);
  L.writePending(s, a, []); assert.equal(s.m.has(a), false, "an empty list is removed");
  const refusing = { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => {} };
  assert.doesNotThrow(() => L.writePending(refusing, a, [{ libId: "i", name: "n" }]));
});

test("saving a file again replaces its waiting entry, by name and by old copy", () => {
  const list = [{ libId: "old", name: "Map-Objects.lvz" }, { libId: "x", name: "other.lvz" }];
  assert.deepEqual(L.withPending(list, "new", "map-objects.lvz"), [{ libId: "x", name: "other.lvz" }, { libId: "new", name: "map-objects.lvz" }]);
});

test("a waiting entry whose copy was removed from Your LVZ is dropped, once Your LVZ is listed", () => {
  const list = [{ libId: "a", name: "one.lvz" }, { libId: "gone", name: "two.lvz" }], items = [{ id: "a", name: "one.lvz" }];
  assert.deepEqual(L.stillKept(list, items, true), [{ libId: "a", name: "one.lvz" }]);
  assert.deepEqual(L.stillKept(list, [], false), list, "a listing that failed drops nothing");
});

function fakeDeps({ refuse = [], bytes = {}, keepDifferent = false } = {}) {
  const calls = [];
  return {
    calls,
    bytesOf: async (id) => bytes[id] ?? null,
    sha256Hex: async (b) => realSha(b),
    // the site answers with the hash of what it kept: the same bytes, or (keepDifferent) other bytes
    upload: async (b) => { calls.push(["upload", b.length]); const kept = keepDifferent ? new Uint8Array([...b, 1]) : b; return { ok: true, data: { url: "https://files.example/u/" + b.length, sha256: realSha(kept), size: kept.length } }; },
    sameUpload: async (data, sha, size) => data.sha256 === sha && data.size === size,
    ops: async (zoneId, op, args) => { calls.push([zoneId, op, args]); return refuse.includes(args.file) ? { ok: false, status: 403, error: { code: "forbidden" } } : { ok: true, data: { ok: {} } }; },
  };
}

test("Put on puts each waiting .lvz on the arena with the hash and size of the bytes sent", async () => {
  const deps = fakeDeps({ bytes: { a: new Uint8Array([1, 2, 3]), b: new Uint8Array([9, 9, 9, 9, 9]) } });
  const place = { zoneId: "z1", arena: "duel" };
  const r = await L.publishPending(deps, place, [{ libId: "a", name: "one.lvz" }, { libId: "b", name: "two.lvz" }]);
  assert.deepEqual(r, { done: ["one.lvz", "two.lvz"], failed: [] });
  assert.deepEqual(deps.calls.filter((c) => c[1] === "add_arena_file").map((c) => c[2]), [
    { name: "duel", file: "one.lvz", url: "https://files.example/u/3", sha256: realSha(new Uint8Array([1, 2, 3])), size: 3 },
    { name: "duel", file: "two.lvz", url: "https://files.example/u/5", sha256: realSha(new Uint8Array([9, 9, 9, 9, 9])), size: 5 }]);
  assert.equal(L.publishWords(place, r), "LVZ on duel: one.lvz, two.lvz; players get it when the arena next restarts.");
});

test("Put on: what can't be read, isn't the file sent, or is refused stays waiting, and the zone isn't asked for it", async () => {
  const place = { zoneId: "z1", arena: "duel" };
  let deps = fakeDeps({ bytes: { a: new Uint8Array(3) }, refuse: ["one.lvz"] });
  let r = await L.publishPending(deps, place, [{ libId: "a", name: "one.lvz" }, { libId: "gone", name: "two.lvz" }]);
  assert.deepEqual(r.done, []);
  assert.deepEqual(r.failed.map((f) => [f.name, f.why]), [["one.lvz", "the zone refused it"], ["two.lvz", "its copy in Your LVZ couldn't be read"]]);
  assert.match(L.publishWords(place, r), /^Not put on: one\.lvz \(the zone refused it\), two\.lvz .* stays saved with the map/);
  deps = fakeDeps({ bytes: { a: new Uint8Array(3) }, keepDifferent: true });
  r = await L.publishPending(deps, place, [{ libId: "a", name: "one.lvz" }]);
  assert.deepEqual(r.failed.map((f) => f.why), ["the site kept a different file"]);
  assert.equal(deps.calls.some((c) => c[1] === "add_arena_file"), false);
  deps = fakeDeps({ bytes: { a: new Uint8Array(5 * 1024 * 1024 + 1) } });
  r = await L.publishPending(deps, place, [{ libId: "a", name: "big.lvz" }]);
  assert.match(r.failed[0].why, /over 5 MB/);
  assert.equal(deps.calls.length, 0, "not even uploaded");
  assert.equal(L.publishWords(place, { done: [], failed: [] }), "");
});

test("images come from the Armory's pictures, and from other .lvz files that have a copy here", () => {
  const all = { ok: true, data: { items: [
    { id: "g1", kind: "graphic", name: "ship.png" }, { id: "b1", kind: "banner", name: "" }, { id: "m1", kind: "map", name: "x.lvl" }, { id: 5, kind: "graphic" }] } };
  const pictures = L.pictureItems(all);
  assert.deepEqual(pictures, [{ id: "g1", name: "ship.png", kind: "graphic" }, { id: "b1", name: "banner", kind: "banner" }]);
  assert.deepEqual(L.pictureItems({ ok: false }), []);
  const items = [{ id: "l1", name: "decor.lvz", size: 10, sha256: SHA("a") }, { id: "l2", name: "map-objects.lvz", size: 10, sha256: SHA("b") }];
  const files = [{ name: "decor.lvz", size: 10, sha256: SHA("a") }, { name: "nokept.lvz", size: 1, sha256: SHA("c") }];
  const g = L.fromGroups({ arena: "duel", files, items, pictures, src: { from: "lib", libId: "l2", name: "map-objects.lvz" } });
  assert.deepEqual(g, [
    ["Your Armory", [["arm:g1", "ship.png (graphic)"], ["arm:b1", "banner (banner)"]]],
    ["Images of another .lvz", [["arena:decor.lvz", "decor.lvz (on duel)"], ["lib:l1", "decor.lvz (Your LVZ)"]]]]);
  assert.deepEqual(L.fromGroups({}), []);
});

test("the files placements can be kept in, and a new file's name", () => {
  const items = [{ id: "l1", name: "decor.lvz", size: 10, sha256: SHA("a") }];
  const files = [{ name: "decor.lvz", size: 10, sha256: SHA("a") }, { name: "nokept.lvz", size: 1, sha256: SHA("c") }];
  assert.deepEqual(L.srcGroups({ arena: "duel", files, items }), [
    ["On duel", [["arena:decor.lvz", "decor.lvz"], ["arena:nokept.lvz", "nokept.lvz (no copy kept here)"]]],
    ["Your LVZ", [["lib:l1", "decor.lvz"]]],
    ["New", [["new:", "a new .lvz file"]]]]);
  assert.equal(L.freeName([]), "map-objects.lvz");
  assert.equal(L.freeName(["Map-Objects.lvz", "map-objects-2.lvz"]), "map-objects-3.lvz");
});

test("the file opened first: a link's, the last waiting, the arena's first kept one, else a new one", () => {
  const items = [{ id: "l1", name: "decor.lvz", size: 10, sha256: SHA("a") }, { id: "l9", name: "gm", size: 1, sha256: SHA("d") }];
  const files = [{ name: "gamemode.lvz", size: 1, sha256: SHA("d") }, { name: "nokept.lvz", size: 1, sha256: SHA("c") }, { name: "decor.lvz", size: 10, sha256: SHA("a") }];
  assert.equal(L.firstOpen({ search: "?lvzlib=l1&lvz=decor.lvz" }), "lib:l1");
  assert.equal(L.firstOpen({ search: "?lvz=decor.lvz" }), "arena:decor.lvz");
  assert.equal(L.firstOpen({ pending: [{ libId: "p1", name: "a" }, { libId: "p2", name: "b" }], files, items }), "lib:p2");
  assert.equal(L.firstOpen({ files, items }), "arena:decor.lvz", "not the game mode's own, nor one with no copy here");
  assert.equal(L.firstOpen({ files: files.slice(0, 2), items }), "new:");
});

test("a stock countdown shows once: its time covers every frame", () => {
  const stock = [{ kind: "countdown", file: "count-5.bmp", frames: 50, frameMs: 100 }, { kind: "banner", file: "go.bmp" }];
  assert.equal(L.showTimeOf("COUNT-5.bmp", stock), 50);
  assert.equal(L.showTimeOf("go.bmp", stock), 0);
  assert.equal(L.showTimeOf(undefined, stock), 0);
  assert.ok(L.showTimeOf(undefined) === 0);
});

// ---- what Save removes, what Put on leaves waiting, and a file saved before an arena was picked (review of website#337)

test("Save removes the copy before only when it is a draft waiting here, never the copy of an arena's own file", () => {
  const items = [{ id: "arenaCopy", name: "x.lvz", sha256: SHA("a") }, { id: "draft", name: "x.lvz", sha256: SHA("b") }, { id: "studio", name: "y.lvz", sha256: SHA("c") }];
  const files = [{ name: "x.lvz", size: 1, sha256: SHA("a") }];
  const waiting = [{ libId: "draft", name: "x.lvz" }, { libId: "arenaCopy", name: "z.lvz" }];
  assert.equal(L.removableCopy("draft", waiting, files, items), true);
  assert.equal(L.removableCopy("arenaCopy", waiting, files, items), false, "after Put on, the draft is the arena's file: the only way back to it");
  assert.equal(L.removableCopy("studio", waiting, files, items), false, "opened from Your LVZ, not a draft here: the pilot's own");
  assert.equal(L.removableCopy(null, waiting, files, items), false);
});

test("after Put on, only what was sent and went on stops waiting; a save made meanwhile stays", () => {
  const sent = [{ libId: "1", name: "x.lvz" }, { libId: "2", name: "y.lvz" }];
  // while it ran, x.lvz was saved again (a new copy, 3) and the old entry replaced
  const now = [{ libId: "2", name: "y.lvz" }, { libId: "3", name: "x.lvz" }];
  assert.deepEqual(L.afterPublish(now, sent, ["x.lvz"]), now, "x.lvz's new copy (3) still waits; y.lvz failed and waits");
  assert.deepEqual(L.afterPublish(now, sent, ["x.lvz", "y.lvz"]), [{ libId: "3", name: "x.lvz" }]);
  assert.deepEqual(L.afterPublish(sent, sent, []), sent);
});

test("a draft this page saved with no arena picked is removed when saved again; nothing else of Your LVZ is", () => {
  const items = [{ id: "arenaCopy", name: "x.lvz", sha256: SHA("a") }];
  const files = [{ name: "x.lvz", size: 1, sha256: SHA("a") }];
  assert.equal(L.removableCopy("n1", [], files, items, ["n1"]), true);
  assert.equal(L.removableCopy("n2", [], files, items, ["n1"]), false);
  assert.equal(L.removableCopy("arenaCopy", [], files, items, ["arenaCopy"]), false, "never an arena's own file's copy");
  assert.equal(L.pendingKey(null), "lvzPending:");
});

// ---- the keeper: Save, Put on and listings, without the page (review of website#459) -----------------

test("Put on goes on with the next file when one throws: the ones before it stop waiting", async () => {
  const deps = fakeDeps({ bytes: { a: new Uint8Array([1]), b: new Uint8Array([2]), c: new Uint8Array([3]) } });
  const upload = deps.upload;
  deps.upload = async (b) => { if (b[0] === 2) throw new Error("network down"); return upload(b); };
  const r = await L.publishPending(deps, { zoneId: "z1", arena: "duel" }, [{ libId: "a", name: "one.lvz" }, { libId: "b", name: "two.lvz" }, { libId: "c", name: "three.lvz" }]);
  assert.deepEqual(r.done, ["one.lvz", "three.lvz"]);
  assert.deepEqual(r.failed.map((f) => [f.name, f.why]), [["two.lvz", "it couldn't be sent (network down)"]]);
  assert.deepEqual(L.afterPublish([{ libId: "a", name: "one.lvz" }, { libId: "b", name: "two.lvz" }, { libId: "c", name: "three.lvz" }],
    [{ libId: "a", name: "one.lvz" }, { libId: "b", name: "two.lvz" }, { libId: "c", name: "three.lvz" }], r.done), [{ libId: "b", name: "two.lvz" }]);
});

/** A keeper over a fake Your LVZ whose uploads wait until let go (`hold`), and a fake zone. */
function fakeKeeper({ store = memStore(), hold = false } = {}) {
  const lib = new Map(), log = [], waiting = [];
  let n = 0;
  const deps = fakeDeps();
  const k = L.keeper({
    store,
    lib: {
      uploadFile: async (kind, bytes, { name }) => {
        const id = "c" + ++n; log.push(["upload", name, id]);
        if (hold) await new Promise((r) => waiting.push(r));
        lib.set(id, { name, bytes }); return { ok: true, data: { id } };
      },
      remove: async (id) => { log.push(["remove", id]); lib.delete(id); return { ok: true }; },
      fileBytes: async (id) => (lib.has(id) ? { ok: true, bytes: lib.get(id).bytes } : { ok: false }),
    },
    pilotName: async () => "pilot", armoryMessage: () => "refused",
    upload: deps.upload, sha256Hex: deps.sha256Hex, sameUpload: deps.sameUpload,
    ops: async (z, op, args) => { log.push([op, args.name, args.file]); return { ok: true, data: { ok: {} } }; },
  });
  const items = () => [...lib].map(([id, x]) => ({ id, name: x.name }));
  const letGo = () => { while (waiting.length) waiting.shift()(); };
  return { k, lib, log, items, letGo, store };
}
const DUEL = { zoneId: "z1", arena: "duel" }, BASE = { zoneId: "z1", arena: "base" };
const tick = () => new Promise((r) => setImmediate(r));
const art = (name, from = "new", libId) => ({ name, from, ...(libId ? { libId } : {}) });

test("a second Save of the same arena while one runs joins it: one copy, nothing orphaned", async () => {
  const f = fakeKeeper({ hold: true });
  const args = { place: DUEL, src: art("x.lvz"), files: [], items: [], bytes: async () => new Uint8Array([1]) };
  const one = f.k.save(args), two = f.k.save(args);
  assert.equal(f.k.saving(), true);
  await tick(); f.letGo();
  const [a, b] = await Promise.all([one, two]);
  assert.deepEqual(a, b);
  assert.equal(f.log.filter((x) => x[0] === "upload").length, 1);
  assert.deepEqual(f.k.listFor(L.pendingKey(DUEL)), [{ libId: a.src.libId, name: "x.lvz" }]);
  assert.equal(f.k.saving(), false);
});

test("a Save for another arena waits for the one running, and each lands in its own arena's list", async () => {
  const f = fakeKeeper({ hold: true });
  const one = f.k.save({ place: DUEL, src: art("x.lvz"), files: [], items: [], bytes: async () => new Uint8Array([1]) });
  const two = f.k.save({ place: BASE, src: art("y.lvz"), files: [], items: [], bytes: async () => new Uint8Array([2]) });
  await tick();
  assert.deepEqual(f.log.map((x) => x[1]), ["x.lvz"], "the second waits");
  f.letGo(); await one; await tick(); f.letGo(); await two;
  assert.deepEqual(f.k.listFor(L.pendingKey(DUEL)).map((p) => p.name), ["x.lvz"]);
  assert.deepEqual(f.k.listFor(L.pendingKey(BASE)).map((p) => p.name), ["y.lvz"]);
});

test("Put on waits for a running Save, and sends what it saved", async () => {
  const f = fakeKeeper({ hold: true });
  const saving = f.k.save({ place: DUEL, src: art("x.lvz"), files: [], items: [], bytes: async () => new Uint8Array([7]) });
  const putting = f.k.publish(DUEL);
  await tick(); f.letGo();
  await saving;
  const r = await putting;
  assert.deepEqual(r.done, ["x.lvz"]);
  assert.deepEqual(f.log.map((x) => x[0]), ["upload", "add_arena_file"], "saved, then put on");
  assert.deepEqual(f.k.listFor(L.pendingKey(DUEL)), [], "what went on stops waiting");
});

test("Save replaces its earlier draft once the arena is listed, but not while a Put on sends from it", async () => {
  const f = fakeKeeper();
  const bytes = async () => new Uint8Array([1]);
  const first = await f.k.save({ place: DUEL, src: art("x.lvz"), files: [], items: [], bytes });
  // not listed for duel yet: the draft stays
  const second = await f.k.save({ place: DUEL, src: first.src, files: [], items: f.items(), bytes });
  assert.ok(f.lib.has(first.src.libId));
  assert.equal(f.k.finishListing(f.k.beginListing(), DUEL, f.items(), true), true);
  await f.k.save({ place: DUEL, src: second.src, files: [], items: f.items(), bytes });
  assert.deepEqual(f.log.filter((x) => x[0] === "remove"), [["remove", second.src.libId]]);
});

test("a listing answered after a later one began is dropped; the latest prunes entries gone from Your LVZ", () => {
  const f = fakeKeeper();
  f.k.setListFor(L.pendingKey(DUEL), [{ libId: "kept", name: "a.lvz" }, { libId: "gone", name: "b.lvz" }]);
  const early = f.k.beginListing(), late = f.k.beginListing();
  assert.equal(f.k.finishListing(early, DUEL, [], true), false, "stale: changes nothing");
  assert.equal(f.k.listFor(L.pendingKey(DUEL)).length, 2);
  assert.equal(f.k.finishListing(late, DUEL, [{ id: "kept", name: "a.lvz" }], true), true);
  assert.deepEqual(f.k.listFor(L.pendingKey(DUEL)), [{ libId: "kept", name: "a.lvz" }]);
});

test("a waiting list storage refuses stays with the keeper; one storage holds is read from storage", () => {
  const full = { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => {} };
  const f = fakeKeeper({ store: full });
  f.k.setListFor(L.pendingKey(DUEL), [{ libId: "i", name: "x.lvz" }]);
  assert.deepEqual(f.k.listFor(L.pendingKey(DUEL)), [{ libId: "i", name: "x.lvz" }]);
  const g = fakeKeeper();
  g.k.setListFor(L.pendingKey(DUEL), [{ libId: "i", name: "x.lvz" }]);
  L.writePending(g.store, L.pendingKey(DUEL), [{ libId: "j", name: "y.lvz" }]); // another tab
  assert.deepEqual(g.k.listFor(L.pendingKey(DUEL)), [{ libId: "j", name: "y.lvz" }]);
});

test("with no arena picked, Save only keeps the file; saving it again replaces that draft", async () => {
  const f = fakeKeeper();
  const bytes = async () => new Uint8Array([1]);
  const a = await f.k.save({ place: null, src: art("x.lvz"), files: [], items: [], bytes });
  assert.deepEqual(f.k.listFor(L.pendingKey(null)), []);
  await f.k.save({ place: null, src: a.src, files: [], items: f.items(), bytes });
  assert.deepEqual(f.log.filter((x) => x[0] === "remove"), [["remove", a.src.libId]]);
});

// ---- Follow-up to #337: a save that joins a running one, and a listing that throws after a save --------

test("an edit made while a save runs isn't marked saved: the save runs again until it has the latest edits", async () => {
  const f = fakeKeeper({ hold: true });
  let edits = 1, src = art("x.lvz");
  const args = { place: DUEL, state: () => ({ src, files: [], items: f.items() }), bytes: async () => new Uint8Array([edits]),
    rev: () => edits, saved: (r) => { src = r.src; } };
  const click = f.k.saveLatest(args);
  await tick();
  edits = 2; // an edit while the first save's upload runs
  const putOn = f.k.saveLatest(args); // Put on's save joins the one running
  f.letGo(); await tick(); await tick(); f.letGo();
  const [a, b] = await Promise.all([click, putOn]);
  assert.equal(a.rev, 2, "the click's save ends with the latest edits");
  assert.equal(b.rev, 2, "so does the joined one");
  const ups = f.log.filter((x) => x[0] === "upload");
  assert.equal(ups.length, 2, "saved again for the edit made meanwhile");
  assert.deepEqual(f.k.listFor(L.pendingKey(DUEL)).map((p) => p.libId), [ups[1][2]], "the latest copy waits");
});

test("a listing that throws after a save doesn't turn a kept file into a failed save", async () => {
  const f = fakeKeeper();
  let src = art("x.lvz");
  const r = await f.k.saveLatest({ place: DUEL, state: () => ({ src, files: [], items: [] }), bytes: async () => new Uint8Array([1]),
    rev: () => 0, saved: (x) => { src = x.src; }, refresh: async () => { throw new Error("listing failed"); } });
  assert.equal(r.ok, true);
  assert.equal(r.refreshFailed, "listing failed");
  assert.equal(f.k.listFor(L.pendingKey(DUEL)).length, 1);
});

test("a save doesn't go on into another file opened while it ran: it stops, and the new file is left as it is", async () => {
  const f = fakeKeeper({ hold: true });
  let edits = 1, file = 1, src = art("a.lvz");
  const savedCalls = [];
  const p = f.k.saveLatest({ place: DUEL, state: () => ({ src, files: [], items: f.items() }), bytes: async () => new Uint8Array([edits]),
    rev: () => edits, file: () => file, saved: (r) => { savedCalls.push(r.src.name); src = r.src; } });
  await tick();
  file = 2; src = art("b.lvz"); edits = 2; // "Kept in" switched to b.lvz, and an image placed in it
  f.letGo();
  const r = await p;
  assert.equal(r.moved, true, "the open file changed");
  assert.deepEqual(savedCalls, [], "b.lvz's src isn't overwritten with a.lvz's copy");
  assert.equal(src.name, "b.lvz");
  assert.equal(f.log.filter((x) => x[0] === "upload").length, 1, "b.lvz's placements weren't saved as a.lvz");
  assert.equal(f.log.filter((x) => x[0] === "remove").length, 0, "a.lvz's copy stays");
});

test("a save that joins one made for the file open before stops too: the new file isn't saved under the old name", async () => {
  const f = fakeKeeper({ hold: true });
  let edits = 1, file = 1, src = art("a.lvz");
  const savedCalls = [];
  const args = { place: DUEL, state: () => ({ src, files: [], items: f.items() }), bytes: async () => new Uint8Array([edits]),
    rev: () => edits, file: () => file, saved: (r) => { savedCalls.push(r.src.name); src = r.src; } };
  const click = f.k.saveLatest(args); // a.lvz's save
  await tick();
  file = 2; src = art("b.lvz"); edits = 2; // "Kept in" switched to b.lvz, an image placed
  const putOn = f.k.saveLatest(args); // Put on's save, for b.lvz, joins a.lvz's
  f.letGo();
  const [a, b] = await Promise.all([click, putOn]);
  assert.equal(a.moved, true);
  assert.equal(b.moved, true, "the joined save was a.lvz's, not b.lvz's");
  assert.deepEqual(savedCalls, []);
  assert.equal(src.name, "b.lvz");
  assert.equal(f.log.filter((x) => x[0] === "upload").length, 1);
  assert.equal(f.log.filter((x) => x[0] === "remove").length, 0);
});

test("edits that keep coming in during every save stop the saves at the cap: kept, but not fully saved", async () => {
  const f = fakeKeeper();
  let edits = 0, src = art("x.lvz");
  const r = await f.k.saveLatest({ place: DUEL, state: () => ({ src, files: [], items: f.items() }),
    bytes: async () => { const b = new Uint8Array([edits]); edits++; return b; }, // an edit lands during every save
    rev: () => edits, saved: (x) => { src = x.src; } });
  assert.equal(r.ok, true, "each copy was kept");
  assert.equal(r.behind, true, "but the latest edits aren't in it: the panel stays dirty");
  assert.notEqual(r.rev, edits);
  assert.equal(f.log.filter((x) => x[0] === "upload").length, 5, "five tries, then it stops");
});
