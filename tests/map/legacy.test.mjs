// Maps saved with an old four-set sheet (website#359): known by their art, moved to the three-set sheets
// that replaced them. The old sheets are in tests/tiles/legacy (CC0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as T from "../../static/tiles/tilegen.js";
import * as L from "../../static/tiles/legacy.js";
import { artHash, findLegacy, legacyPlan, legacyRetile, wallSets, sameArt, tilesetBmp } from "../../static/map/tilesets.js";
import { history, applyTiles } from "../../static/map/history.js";
import { moveLegacyMap } from "../../static/map/legacy-move.js";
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

// The move on opening a map, driven without the page: legacy-move.js moveLegacyMap, wired as page.js's
// moveLegacy wires it (replaceMap awaits it when the opened map shows its own tileset). The page takes
// the step for its undo stack — one step with step.art — and the redraw, which is where it marks the
// map changed; the tests stand in for those with a recording history and counters.
const decode = (bmp) => ({ bmp }); // the page's Lvl.decodeBmp needs a canvas; the step only carries it
const loadSheet = async (addr) => sheetAt(addr); // the page's loader fetches; the tests read the repo

/** Opens a map saved with an old sheet: its move through the editor's wiring. { step, state, steps, said, redrew, hist }. */
async function openOld(oldBmp, grid, { arts = {} } = {}) {
  const state = { prefix: oldBmp, mapTileset: decode(oldBmp), choice: "own", ownSets: null };
  const steps = [], said = [];
  let redrew = 0;
  const hist = history({
    apply(s, dir) {
      applyTiles(grid, s, dir);
      if (s.art) Object.assign(state, s.art[dir === "undo" ? 0 : 1]);
    },
  });
  const step = await moveLegacyMap({
    grid, ...state, arts, legacy: table, loadSheet, decodeBmp: decode,
    say: (text, ok) => said.push([text, ok]), opened: "map.lvl",
    setArt: (next) => Object.assign(state, next),
    push: (s) => { steps.push(s); hist.push(s); },
    redraw: () => { redrew++; },
  });
  return { step, state, steps, said, redrew, hist };
}

test("the map editor moves a map saved with an old sheet when it opens it: one undo step with the tileset, undo puts the old tiles and tileset back, redo the move", async () => {
  const oldBmp = old("foundry"), map = oldMap([0, 1, 2, 0]), before = map.g.slice();
  const e = findLegacy(oldBmp, table), targets = targetsOf(e), t = targets["/static/tiles/themes/foundry"];
  const plan = legacyPlan(before, e, oldBmp, targets);
  const { step, state, steps, said, redrew, hist } = await openOld(oldBmp, map.g, { arts: { foundry: t } });
  const grid = map.g;
  assert.ok(step, "the map moved");
  // the walls are retiled: every one a piece of the new sheet's set for where it stands, and none else
  assert.ok(step.length > 0);
  for (let y = 90; y < 120; y++) for (let x = 90; x < 210; x++) {
    const s = map.wall[y * N + x];
    if (s < 0) { assert.equal(grid[y * N + x], 0); continue; }
    const l = t.sets[plan.map[s]], m = T.canon(T.maskAt((xx, yy) => map.wall[yy * N + xx] === s, x, y));
    assert.ok([].concat(l.pieces[String(m)]).includes(grid[y * N + x]), `${x},${y} (old set ${s + 1}, mask ${m}) is ${l.name}'s piece`);
  }
  // the tileset is swapped: the map's prefix carries the new sheet's art, not the old one's, and the
  // page shows it as the Foundry's — the new sheet's art is the Foundry's
  assert.ok(sameArt(tilesetBmp(state.prefix), t.bmp));
  assert.ok(!sameArt(oldBmp, tilesetBmp(state.prefix)));
  assert.equal(state.choice, "foundry");
  assert.equal(state.ownSets, null);
  // exactly one undo step: the tiles, and the tileset before and after (step.art)
  assert.equal(steps.length, 1);
  assert.equal(hist.undoStack.length, 1);
  assert.equal(hist.redoStack.length, 0);
  const [artBefore, artAfter] = step.art;
  assert.equal(artBefore.prefix, oldBmp);
  assert.equal(artBefore.choice, "own");
  assert.equal(artBefore.ownSets, null);
  assert.equal(artBefore.mapTileset.bmp, oldBmp, "the map's own tileset, as opened");
  assert.equal(artAfter.prefix, state.prefix);
  assert.ok(sameArt(artAfter.mapTileset.bmp, t.bmp), "the tileset the move left is the new sheet's art");
  assert.equal(artAfter.choice, "foundry");
  assert.ok(step.undone, "the step says what undoing it does");
  assert.match(step.redone, /Undo puts the old tiles and tileset back\./);
  assert.equal(redrew, 1);
  assert.deepEqual(said, [[step.redone, true]]);
  const movedGrid = grid.slice();
  // undo: every old tile back, and the map's own tileset (art and prefix)
  hist.undo();
  assert.deepEqual(grid, before);
  assert.equal(state.prefix, oldBmp);
  assert.equal(state.mapTileset, artBefore.mapTileset);
  assert.equal(state.choice, "own");
  assert.equal(state.ownSets, null);
  assert.equal(hist.undoStack.length, 0);
  assert.equal(hist.redoStack.length, 1);
  // redo: the move back
  hist.redo();
  assert.deepEqual(grid, movedGrid);
  assert.equal(state.prefix, artAfter.prefix);
  assert.equal(state.mapTileset, artAfter.mapTileset);
  assert.equal(state.choice, "foundry");
  assert.equal(hist.undoStack.length, 1);
  assert.equal(hist.redoStack.length, 0);
});

test("the map editor leaves an old-sheet map with no wall in an old set as it is: no move, no undo step, not marked changed (website#366)", async () => {
  const oldBmp = old("station"), grid = new Uint8Array(N * N);
  grid[5 * N + 7] = 170; grid[6 * N + 7] = 171; // a flag and a safe zone: tiles of no old set
  const before = grid.slice();
  const { step, state, steps, said, redrew } = await openOld(oldBmp, grid);
  assert.equal(step, null);
  assert.deepEqual(steps, []);
  assert.equal(redrew, 0, "the page's redraw is where the map is marked changed: it never ran");
  assert.deepEqual(said, []);
  assert.deepEqual(grid, before);
  assert.equal(state.prefix, oldBmp);
  assert.equal(state.mapTileset.bmp, oldBmp);
  assert.equal(state.choice, "own");
  assert.equal(state.ownSets, null);
});
