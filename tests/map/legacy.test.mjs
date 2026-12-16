// Maps saved with an old four-set sheet (website#359): known by their art, moved to the three-set sheets
// that replaced them. The old sheets are in tests/tiles/legacy (CC0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as T from "../../static/tiles/tilegen.js";
import * as L from "../../static/tiles/legacy.js";
import { artHash, findLegacy, legacyPlan, legacyRetile, wallSets, sameArt, choiceFor } from "../../static/map/tilesets.js";
import { Autotile } from "../../static/map/autotile.js";
import { Bmp } from "../../static/map/tiles.js";
import { readLegacy, CLASSIC } from "../../static/tiles/classic.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const N = 1024;
const old = (id) => new Uint8Array(readFileSync(join(ROOT, "tests/tiles/legacy", `${id}-four-sets.bmp`)));
const table = JSON.parse(readFileSync(join(ROOT, "static/tiles/themes/legacy.json"), "utf8")).sheets;
const sheetAt = (addr) => {
  const base = join(ROOT, addr.replace(/^\//, ""));
  return { bmp: new Uint8Array(readFileSync(`${base}.bmp`)), sets: wallSets(readFileSync(`${base}.json`, "utf8")).sets };
};
const targetsOf = (e) => Object.fromEntries([...new Set(e.sets.map((x) => x.sheet))].map((a) => [a, sheetAt(a)]));

// walls in three blocks and a thin bar, each drawn in one old set; tiled as the old sheet drew them
function oldMap(setsFor) {
  const wall = new Int8Array(N * N).fill(-1);
  const rect = (x0, y0, w, h, s, hollow = false) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (!hollow || y === y0 || x === x0 || y === y0 + h - 1 || x === x0 + w - 1) wall[y * N + x] = s; };
  const [a, b, c, d] = setsFor;
  rect(100, 100, 12, 9, a); rect(103, 103, 2, 2, -1); // a block with a hole: inside corners
  rect(130, 100, 10, 10, b, true); rect(130, 104, 10, 1, b); rect(134, 100, 1, 10, b); // rooms: tees and a cross
  rect(160, 100, 7, 7, c); rect(166, 106, 6, 1, c); // a block with a bar off its corner
  rect(190, 100, 5, 5, d); rect(194, 104, 3, 3, d); // two blocks meeting at a corner
  const g = new Uint8Array(N * N), olds = L.oldLayouts();
  for (let y = 90; y < 120; y++) for (let x = 90; x < 210; x++) {
    const s = wall[y * N + x];
    if (s < 0) continue;
    const m = T.maskAt((xx, yy) => wall[yy * N + xx] === s, x, y), v = olds[s].pieces[String(m)];
    g[y * N + x] = [].concat(v)[0];
  }
  return { g, wall };
}
test("the old layout is the one the old sheets' layout files list, tile for tile", () => {
  const j = JSON.parse(readFileSync(join(ROOT, "tests/tiles/legacy/foundry-four-sets.json"), "utf8")), olds = L.oldLayouts();
  assert.equal(j.sets.length, 4);
  j.sets.forEach((s, i) => {
    for (const [m, v] of Object.entries(s.pieces)) assert.deepEqual([...new Set([].concat(v))].sort(), [...new Set([].concat(olds[i].pieces[m]))].sort(), `set ${i + 1} mask ${m}`);
  });
});

test("each old theme sheet is known by its art, however its BMP is written; the new sheets aren't", () => {
  for (const [id, name] of [["foundry", "Foundry"], ["station", "Station"], ["ruins", "Ruins"], ["crimson-works", "Crimson works"]]) {
    const e = findLegacy(old(id), table);
    assert.ok(e, id); assert.equal(e.name, `${name} (four sets)`);
    assert.equal(e.hash, artHash(old(id)));
    // the same picture with its palette in another order: the same fingerprint
    const img = Bmp.read(old(id)), order = Array.from({ length: 256 }, (_, k) => 255 - k), back = new Uint8Array(256);
    order.forEach((k, j) => (back[k] = j));
    const pal = new Uint8Array(768); for (let k = 0; k < 256; k++) pal.set(img.palette.subarray(order[k] * 3, order[k] * 3 + 3), k * 3);
    const moved = Bmp.write({ ...img, palette: pal, pixels: img.pixels.map((p) => back[p]) });
    assert.notDeepEqual(moved, old(id)); assert.equal(artHash(moved), e.hash);
    assert.equal(findLegacy(new Uint8Array(readFileSync(join(ROOT, `static/tiles/themes/${id}.bmp`))), table), null, `${id}: the new sheet is no old one`);
  }
  // every set of every entry names a sheet that exists and a set it has
  for (const e of table) for (const x of e.sets) { const t = sheetAt(x.sheet); assert.ok(t.sets[x.set], `${e.name}: ${x.sheet} set ${x.set}`); assert.ok(t.sets[x.set].name.endsWith(x.name)); }
});

/** Retiles a map built in old sets with the plan, and checks every wall became the new piece for its walls. */
function moved(id, setsFor) {
  const e = findLegacy(old(id), table), { g, wall } = oldMap(setsFor), targets = targetsOf(e);
  const plan = legacyPlan(g, e, old(id), targets), t = targets[plan.sheet];
  const changes = legacyRetile(g, plan, t.sets);
  assert.ok(changes.length > 0);
  for (let y = 90; y < 120; y++) for (let x = 90; x < 210; x++) {
    const s = wall[y * N + x];
    if (s < 0) { assert.equal(g[y * N + x], 0); continue; }
    const l = t.sets[plan.map[s]], m = T.canon(T.maskAt((xx, yy) => wall[yy * N + xx] === s, x, y));
    assert.ok([].concat(l.pieces[String(m)]).includes(g[y * N + x]), `${id}: ${x},${y} (old set ${s + 1}, mask ${m}) is ${l.name}'s piece`);
  }
  return { plan, e, t };
}

test("a map in old sets 1-3 stays on its sheet, each set its own, every wall its exact piece", () => {
  const { plan } = moved("foundry", [0, 1, 2, 0]);
  assert.equal(plan.sheet, "/static/tiles/themes/foundry");
  assert.deepEqual(plan.map, [0, 1, 2, null]); assert.equal(plan.byColour, false);
  assert.deepEqual(plan.used, [0, 1, 2]);
});

test("a map in old set 4 only moves to set 4's new home: Foundry's Concrete to the Annex", () => {
  const { plan, t } = moved("foundry", [3, 3, 3, 3]);
  assert.equal(plan.sheet, "/static/tiles/themes/annex");
  assert.deepEqual(plan.map, [null, null, null, 0]); assert.equal(plan.byColour, false);
  assert.equal(t.sets[0].name, "Annex: Concrete");
});

test("a map mixing old set 4 with sets 1-3 stays on its sheet; set 4's walls take the closest set by colour", () => {
  const { plan, e, t } = moved("foundry", [0, 3, 2, 3]);
  assert.equal(plan.sheet, "/static/tiles/themes/foundry");
  assert.equal(plan.byColour, true);
  assert.equal(plan.map[0], 0); assert.equal(plan.map[2], 2);
  // Concrete (grey) is closest to Steel plate, not Green lit or Hazard
  assert.equal(t.sets[plan.map[3]].name, "Foundry: Steel plate");
  assert.equal(e.sets[3].name, "Concrete");
});

test("Crimson works: its Red lit (set 3) went to Ruins; with sets beside it, it takes the closest Crimson set", () => {
  const only = moved("crimson-works", [2, 2, 2, 2]).plan;
  assert.equal(only.sheet, "/static/tiles/themes/ruins"); assert.deepEqual(only.map, [null, null, 2, null]);
  const mixed = moved("crimson-works", [0, 1, 2, 3]);
  assert.equal(mixed.plan.sheet, "/static/tiles/themes/crimson-works");
  assert.deepEqual([mixed.plan.map[0], mixed.plan.map[1], mixed.plan.map[3]], [0, 1, 2], "iron inlay, dark plate, red hazard in their new places");
  assert.equal(mixed.plan.byColour, true);
});

test("a map with no walls in any old set moves with no tile changed", () => {
  const e = findLegacy(old("ruins"), table), g = new Uint8Array(N * N), plan = legacyPlan(g, e, old("ruins"), targetsOf(e));
  assert.equal(plan.sheet, "/static/tiles/themes/ruins");
  assert.deepEqual(legacyRetile(g, plan, sheetAt(plan.sheet).sets), []);
});

test("the Classic community collection's legacy table is read and checked", () => {
  const good = { hash: "0123456789abcdef", name: "Sheet 1 (four sets)", sets: [0, 1, 2, 0].map((set, k) => ({ sheet: k < 3 ? "c1" : "c9", set, name: `S${k}` })) };
  assert.deepEqual(readLegacy({ legacy: [good] }), [{ hash: good.hash, name: good.name, sets: good.sets.map((x) => ({ ...x, sheet: `${CLASSIC.dir}${x.sheet}` })) }]);
  for (const bad of [{ ...good, hash: "xyz" }, { ...good, sets: good.sets.slice(1) }, { ...good, sets: [...good.sets.slice(1), { sheet: "../x", set: 0 }] }, { ...good, sets: [...good.sets.slice(1), { sheet: "c2", set: 3 }] }])
    assert.deepEqual(readLegacy({ legacy: [bad] }), []);
  assert.deepEqual(readLegacy({}), []);
});

test("the map editor moves a map saved with an old sheet when it opens it, as one undo step with the tileset", () => {
  const page = readFileSync(join(ROOT, "static/map/page.js"), "utf8");
  assert.match(page, /if \(nextPrefix !== undefined && choice === "own"\) await moveLegacy\(note\);/);
  assert.match(page, /const plan = legacyPlan\(grid, e, old, targets\), t = targets\[plan\.sheet\];/);
  // a map with an old sheet but no wall in an old set: no move, no undo step, no change (website#366)
  assert.match(page, /const plan = legacyPlan\(grid, e, old, targets\), t = targets\[plan\.sheet\];\n  \/\/ [^\n]*\n  if \(!plan\.used\.length\) return;\n  const before = /);
  assert.match(page, /step\.art = \[before, \{ prefix, mapTileset, choice, ownSets \}\];/);
  assert.match(page, /if \(s\.art\) \{ \(\{ prefix, mapTileset, choice, ownSets \} = s\.art\[dir === "undo" \? 0 : 1\]\); applyChoice\(\); noteBlankSlots\(\); \}/);
  assert.match(page, /Undo puts the old tiles and tileset back\./);
  assert.match(page, /legacy\.push\(\.\.\.collection\.legacy\);/);
  // after the move a Foundry map shows the Foundry tiles: the new sheet's art is the Foundry's
  const f = sheetAt("/static/tiles/themes/foundry");
  assert.equal(choiceFor(f.bmp, { foundry: { bmp: f.bmp } }), "foundry");
  assert.ok(!sameArt(old("foundry"), f.bmp));
});
