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
