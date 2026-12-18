// The LVZ studio's page-free parts (static/lvz/studio-data.js): Your LVZ from the Armory, an arena's
// files from arena_content, which arena file has a copy kept here, the Open menu, and names.
import test from "node:test";
import assert from "node:assert/strict";
import { LVZ_MAX, PICK_MAX, PICK_TOTAL_MAX, tooBig, kb, arenaSafe, lvzItems, arenaFiles, keptCopy, openGroups, arenaChoices, fixedArena } from "../../static/lvz/studio-data.js";

const H = (c) => c.repeat(64);

test("names: the arena's own rule for an .lvz name (Dare's ArenaSafe)", () => {
  assert.equal(arenaSafe("decor"), "decor.lvz");
  assert.equal(arenaSafe("C:\\x\\My Banner!.LVZ"), "My_Banner.lvz"); // a trailing _ is trimmed, as Dare's server did
  assert.equal(arenaSafe("x_.lvz"), "x.lvz");
  assert.equal(arenaSafe("../.hidden.lvz"), "hidden.lvz");
  assert.equal(arenaSafe("..."), "graphics.lvz");
  assert.equal(arenaSafe("a".repeat(40)), "a".repeat(28) + ".lvz");
  assert.match(arenaSafe("x y z"), /^[A-Za-z0-9._-]+\.lvz$/);
});

test("sizes read as Dare's did, and the limit is the arena's 5 MB", () => {
  assert.equal(LVZ_MAX, 5 * 1024 * 1024);
  assert.equal(kb(10), "1 KB");
  assert.equal(kb(20480), "20 KB");
  assert.equal(kb(3 * 1048576 + 524288), "3.5 MB");
});

test("Your LVZ: only the listing's lvz items, with their hashes", () => {
  const r = { ok: true, data: { items: [
    { id: "a1", kind: "lvz", name: "decor.lvz", size: 2048, sha256: H("A") },
    { id: "m1", kind: "map", name: "base.lvl", size: 9, sha256: H("b") },
    { id: "a2", kind: "lvz", name: "hud.lvz" },
    { id: 7, kind: "lvz", name: "bad id" },
    null,
  ] } };
  assert.deepEqual(lvzItems(r), [
    { id: "a1", name: "decor.lvz", size: 2048, sha256: H("a") },
    { id: "a2", name: "hud.lvz", size: 0, sha256: "" },
  ]);
  assert.deepEqual(lvzItems({ ok: false, status: 401, data: null }), []);
  assert.deepEqual(lvzItems({ ok: true, data: {} }), []);
});

test("an arena's files: its .lvz files and its map, from arena_content", () => {
  const a = arenaFiles({ arena: "duel", map: { name: "duel.lvl", size: 100, sha256: H("C") },
    files: [{ name: "decor.lvz", size: 5, sha256: H("d") }, { name: "notes.txt", size: 1, sha256: H("e") }, { size: 3 }] });
  assert.deepEqual(a.files, [{ name: "decor.lvz", size: 5, sha256: H("d") }]);
  assert.deepEqual(a.map, { name: "duel.lvl", size: 100, sha256: H("c") });
  assert.deepEqual(arenaFiles({ map: null }), { files: [], map: null });
  assert.deepEqual(arenaFiles(undefined), { files: [], map: null });
});

test("an arena file opens only from a copy kept with the same bytes", () => {
  const items = [{ id: "a1", sha256: H("d") }, { id: "a2", sha256: "" }];
  assert.equal(keptCopy({ name: "decor.lvz", sha256: H("D") }, items).id, "a1");
  assert.equal(keptCopy({ name: "other.lvz", sha256: H("f") }, items), null);
  // no hash, or not one: never matches the item without one
  assert.equal(keptCopy({ name: "x.lvz", sha256: "" }, items), null);
  assert.equal(keptCopy({ name: "x.lvz", sha256: "zz" }, items), null);
  assert.equal(keptCopy(undefined, items), null);
});

test("the Open menu: the arena's files (saying which can't open), then Your LVZ", () => {
  const items = [{ id: "a1", name: "decor.lvz", size: 2048, sha256: H("d") }];
  const files = [{ name: "decor.lvz", size: 5, sha256: H("d") }, { name: "hud.lvz", size: 5, sha256: H("e") }];
  assert.deepEqual(openGroups({ arena: "duel", files, items }), [
    ["On duel", [["arena:decor.lvz", "decor.lvz"], ["arena:hud.lvz", "hud.lvz (no copy kept here)"]]],
    ["Your LVZ", [["lib:a1", "decor.lvz · 2 KB"]]],
  ]);
  assert.deepEqual(openGroups({ arena: "", files, items }), [["Your LVZ", [["lib:a1", "decor.lvz · 2 KB"]]]]);
  assert.deepEqual(openGroups({}), []);
});

test("the arena picker names each arena with its zone", () => {
  assert.deepEqual(arenaChoices([{ zoneId: "z1", zone: "Alpha", arena: "duel" }, { zoneId: "z2", zone: "Beta", arena: "base" }]),
    [["0", "duel · Alpha"], ["1", "base · Beta"]]);
  assert.deepEqual(arenaChoices(undefined), []);
});

test("files chosen from disk are refused by size before they are read", () => {
  const MB = 1024 * 1024;
  assert.equal(PICK_MAX, 16 * MB);
  assert.equal(PICK_TOTAL_MAX, 64 * MB);
  assert.equal(tooBig([{ name: "a.lvz", size: 16 * MB }]), "");
  assert.match(tooBig([{ name: "a.lvz", size: 16 * MB + 1 }]), /^a\.lvz is 16\.0 MB; a file chosen here must be 16 MB or smaller\.$/);
  assert.equal(tooBig(Array.from({ length: 4 }, (_, i) => ({ name: `${i}.bmp`, size: 16 * MB }))), "");
  assert.match(tooBig(Array.from({ length: 5 }, (_, i) => ({ name: `${i}.bmp`, size: 16 * MB }))), /choose 64 MB or less at once/);
  assert.equal(tooBig([]), "");
  assert.equal(tooBig(undefined), "");
});

test("an arena picked up front (the arena page's Look tab) is the picker's one choice", () => {
  assert.deepEqual(fixedArena({ zoneId: "z1", zone: "Alpha", arena: "duel" }), ["here", "duel · Alpha"]);
  assert.deepEqual(fixedArena({ zoneId: "z1", arena: "duel" }), ["here", "duel · z1"], "a zone with no name shows its id");
});
