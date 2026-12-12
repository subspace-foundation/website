import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { SLOTS, find, slotsFor, fits, cleanPick, normalise, url, describe, applyPlan, picksToKeep, pickLines } from "../../static/gamemode-graphics.js";
import { ITEMS } from "../../static/gamemode-art/index.js";
import { createRequire } from "node:module";
// The Armory's kinds: the ported Dare zone Armory's table (website#333).
const KINDS = Object.fromEntries(createRequire(import.meta.url)("../../static/armory/api.js").KINDS.map((k) => [k.name, k]));

const FEATURES = new Set(readdirSync("features", { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => { try { return [readFileSync(`features/${d.name}/feature.toml`, "utf8").match(/^id = "([^"]+)"/m)[1]]; } catch { return []; } }));

test("each game mode bundle lists the graphics it uses", () => {
  const ids = (f) => slotsFor(f).map((s) => s.id);
  assert.deepEqual(ids("foundation.ctf"), ["flag"]);
  assert.deepEqual(ids("foundation.escort"), ["beacon"]);
  for (const f of ["foundation.duel", "foundation.hold-base", "foundation.base-duel", "nope", undefined]) assert.deepEqual(ids(f), [], f);
});

test("every slot's bundle is one the site carries, and every sheet one the Armory wears", () => {
  for (const s of SLOTS) {
    for (const f of s.features) assert.ok(FEATURES.has(f), `${s.id}: ${f}`);
    if (s.type === "graphic") assert.ok(KINDS[s.sheet], `${s.id}: ${s.sheet}`);
    if (s.stock) assert.ok(ITEMS.some((i) => i.file === s.stock && (s.type === "object") === (i.kind === "object")), `${s.id}: ${s.stock}`);
    if (s.type === "object") assert.ok(s.stock, `${s.id}: every map object slot has a stock picture`);
  }
});

test("a slot takes a graphic made for its sheet, or a map object", () => {
  const flag = find("flag"), beacon = find("beacon");
  assert.equal(fits(flag, { kind: "graphic", sheet: "flag" }), true);
  assert.equal(fits(flag, { kind: "graphic", sheet: "powerb" }), false);
  assert.equal(fits(flag, { kind: "mapobject" }), false);
  assert.equal(fits(beacon, { kind: "mapobject" }), true);
  assert.equal(fits(beacon, { kind: "graphic", sheet: "flag" }), false);
  assert.equal(fits(null, { kind: "mapobject" }), false);
  assert.equal(find("nope"), null);
});

test("picks are cleaned, filled in with stock, and dropped for slots the bundle doesn't use", () => {
  assert.deepEqual(normalise({ flag: { from: "foundry", id: "F12", name: "Gold flag" }, beacon: { from: "mine", id: "a3" } }, "foundation.ctf"),
    { flag: { from: "foundry", id: "F12", name: "Gold flag" } });
  assert.deepEqual(normalise(undefined, "foundation.escort"), { beacon: { from: "stock" } });
  assert.deepEqual(normalise({ flag: { from: "mine", id: "x" } }, "foundation.duel"), {});
  for (const bad of [{ from: "mine" }, { from: "mine", id: "" }, { from: "foundry", id: 12 }, { from: "mine", id: "../x" }, { from: "web", id: "a" }, "flag", null, { from: "mine", id: "a".repeat(65) }]) {
    assert.deepEqual(cleanPick(bad), { from: "stock" }, JSON.stringify(bad));
  }
  assert.equal([...cleanPick({ from: "mine", id: "a4", name: "é".repeat(60) }).name].length, 48);
  assert.equal(cleanPick({ from: "mine", id: "a4" }).name, "");
});

test("where a pick's picture is", () => {
  const flag = find("flag"), beacon = find("beacon");
  assert.equal(url(flag, { from: "mine", id: "Abc_12" }), "/api/me/armory/Abc_12/file");
  assert.equal(url(flag, { from: "foundry", id: "f-9" }), "/api/foundry/f-9/file");
  assert.equal(url(flag, { from: "stock" }), null, "the game's own");
  assert.equal(url(beacon, undefined), "/static/gamemode-art/escort-beacon.bmp", "the stock beacon");
});

test("Apply wears each picked game graphic in the arena; stock and map objects are left alone", () => {
  assert.deepEqual(applyPlan({ flag: { from: "mine", id: "a7", name: "Plasma" } }, "foundation.ctf"),
    [{ slot: "flag", sheet: "flag", url: "/api/me/armory/a7/file", from: "mine" }]);
  assert.deepEqual(applyPlan({ flag: { from: "stock" } }, "foundation.ctf"), []);
  assert.deepEqual(applyPlan({ beacon: { from: "foundry", id: "f5" } }, "foundation.escort"), []);
  assert.deepEqual(applyPlan({ flag: { from: "foundry", id: "f9" } }, "foundation.duel"), []);
});

test("a pick says where it came from", () => {
  const flag = find("flag");
  assert.equal(describe(flag, { from: "stock" }), "The game's own");
  assert.equal(describe(flag, undefined), "The game's own");
  assert.equal(describe(flag, { from: "mine", id: "a2", name: "Gold" }), "Gold, from your Armory");
  assert.equal(describe(flag, { from: "foundry", id: "a2" }), "Flag, from the Foundry");
  assert.equal(describe(find("beacon"), undefined), "The stock one");
});

test("what a saved mode keeps: every slot when one isn't stock, else nothing; and the Review's lines", () => {
  assert.equal(picksToKeep({}, "foundation.ctf"), null);
  assert.equal(picksToKeep({ flag: { from: "stock" } }, "foundation.ctf"), null);
  assert.equal(picksToKeep({ flag: { from: "mine", id: "a1" } }, "foundation.duel"), null, "no slots");
  assert.deepEqual(picksToKeep({ flag: { from: "mine", id: "a1", name: "Gold" }, beacon: { from: "mine", id: "b" } }, "foundation.ctf"),
    { flag: { from: "mine", id: "a1", name: "Gold" } });
  assert.deepEqual(pickLines({ flag: { from: "foundry", id: "f1", name: "Pirate" } }, "foundation.ctf"), ["Flag: Pirate, from the Foundry"]);
  assert.deepEqual(pickLines(undefined, "foundation.escort"), ["Beacon: The stock one"]);
  assert.deepEqual(pickLines({}, "foundation.duel"), []);
});
