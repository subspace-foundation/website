// Unit tests for the map editor's "Game modes on <arena>" checklist (static/map/arena-modes.js,
// website#478): the arena builder's checklist (arena-builder/modes.js), read from the labels being
// edited and checked against the tiles being drawn, so a tile edit that breaks a mode is flagged.
// Run: node --test 'tests/map/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { editorChecklist, editorMap, modeLines } from "../../static/map/arena-modes.js";
import { ownerFields } from "../../static/zone-owner-features.js";

const N = 1024;

/** Catalogue entries shaped like the Foundation's (see tests/zones/arena-builder-modes.test.mjs). */
const ESCORT = {
  id: "foundation.escort", version: "0.4.0", name: "Escort", summary: "Escort a beacon along a route.",
  settings: [
    { key: "Route", type: "path", label: "Route", min: 2, max: 8 },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns" },
    { key: "DefenderSpawns", type: "staged_regions", label: "Defender spawns" },
    { key: "RoundSecs", type: "int", label: "Round length", min: 60, max: 1800, default: 600 },
  ],
  owner: { settings: { Route: {}, AttackerSpawns: {}, DefenderSpawns: {}, RoundSecs: { max: 1800 } } },
  pack_settings: {}, versions: {},
};
const DUEL = {
  id: "foundation.duel", version: "0.1.0", name: "Duel", summary: "One against one.",
  settings: [{ key: "SpawnA", type: "region", label: "First spawn" }, { key: "SpawnB", type: "region", label: "Second spawn" }],
  owner: { settings: { SpawnA: {}, SpawnB: {} } }, pack_settings: {}, versions: {},
};
const BASE_DUEL = {
  id: "foundation.base-duel", version: "0.1.0", name: "Base duel", summary: "Break into the other base.",
  settings: [{ key: "BaseA", type: "region", label: "First base" }], owner: { settings: { BaseA: {} } }, pack_settings: {}, versions: {},
};
const mapFields = (entry) => ownerFields(entry, entry.version).fields.filter((f) => f.map);

/** An empty map, and one with a wall tile (tile 1) at each [x, y] of `at`. */
function grid(at = []) {
  const g = new Uint8Array(N * N);
  for (const [x, y] of at) g[y * N + x] = 1;
  return g;
}

const ESCORT_LABELS = [
  { kind: "route", points: [[10, 10], [30, 10], [30, 40]] },
  { kind: "stage", team: 0, index: 0, name: "Attacker start" },
  { kind: "stage", team: 1, index: 0, name: "Defender hold" },
];

test("the editor's map: wall tiles from the grid, regions from the labels", () => {
  const m = editorMap(grid([[5, 7], [6, 7]]), [{ kind: "spawn", team: 0, x: 3, y: 4, name: "North" }]);
  assert.equal(m.walls.has(7 * 1024 + 5), true);
  assert.equal(m.walls.has(7 * 1024 + 6), true);
  assert.equal(m.walls.has(7 * 1024 + 4), false);
  assert.equal(m.walls.has(4 * 1024 + 3), false);
  assert.ok(m.regions.some((r) => r.name === "North"), "a label is a region by its name, as Put on writes it");
  // a door, a flag or a safe tile is no wall
  const g = grid();
  g[0] = 162; g[1] = 170; g[2] = 171;
  const open = editorMap(g, []).walls;
  assert.deepEqual([0, 1, 2].map((t) => open.has(t)), [false, false, false]);
  // a smaller editor grid: index y·n + x there, y·1024 + x in the map; past its edge is open
  const small = new Uint8Array(4 * 4);
  small[2 * 4 + 1] = 1;
  const sm = editorMap(small, [], 4).walls;
  assert.equal(sm.has(2 * 1024 + 1), true);
  assert.equal(sm.has(2 * 4 + 1), false);
  assert.equal(sm.has(1 * 1024 + 5), false);
  assert.equal(editorMap(null, []).walls.size, 0, "no grid: no walls to check");
});

test("a wall drawn across Escort's route flags the route, in the wizard's words", () => {
  const fields = mapFields(ESCORT);
  const open = editorChecklist(fields, ESCORT_LABELS, "foundation.escort", {}, editorMap(grid(), ESCORT_LABELS));
  assert.deepEqual(open.map((r) => [r.key, r.ok]), [["Route", true], ["AttackerSpawns", true], ["DefenderSpawns", true]]);
  assert.equal(open[0].say, "Route: 3 points, on the map");

  // a wall painted on the route's first leg, at 20, 10
  const walled = editorChecklist(fields, ESCORT_LABELS, "foundation.escort", {}, editorMap(grid([[20, 10]]), ESCORT_LABELS));
  assert.equal(walled[0].ok, false);
  assert.equal(walled[0].flag, "walls");
  assert.equal(walled[0].say, "Route crosses 1 wall tile, first at 20, 10: ships can't fly through. Move a point so each leg goes round the walls.");
  assert.equal(walled[0].place, false, "it is moved on the map, not placed again");
  assert.deepEqual(walled.slice(1).map((r) => r.ok), [true, true], "the stages are untouched");

  // a wall off the route changes nothing
  const beside = editorChecklist(fields, ESCORT_LABELS, "foundation.escort", {}, editorMap(grid([[200, 200]]), ESCORT_LABELS));
  assert.equal(beside[0].ok, true);
});

test("without a map to check, the lines are the builder's", () => {
  const rows = editorChecklist(mapFields(ESCORT), ESCORT_LABELS, "foundation.escort", {}, null);
  assert.ok(rows.every((r) => r.ok && !r.flag));
});

test("a spawn label painted over with rock is flagged; a spot the arena's settings hold is judged as the builder judges it", () => {
  const labels = [{ kind: "spawn", team: 0, x: 4, y: 5, name: "North" }, { kind: "spawn", team: 1, x: 40, y: 50, name: "South" }];
  const rock = editorChecklist(mapFields(DUEL), labels, "foundation.duel", {}, editorMap(grid([[4, 5]]), labels));
  assert.deepEqual(rock.map((r) => [r.key, r.ok, r.flag]), [["SpawnA", false, "no_open"], ["SpawnB", true, undefined]]);
  // held in the settings: modeChecklist's own judgement, not the label's
  const held = editorChecklist(mapFields(DUEL), labels, "foundation.duel", { SpawnA: "North" }, editorMap(grid([[4, 5]]), labels));
  assert.equal(held[0].flag, undefined);
});

test("the arena's game modes: each with its lines, a mode the site can't read yet with a note, other bundles left out", () => {
  const features = [
    { id: "foundation.escort", version: "0.4.0", name: "Escort", settings: {} },
    { id: "example.flag-run", version: "1.0.0", name: "Flag run", settings: {} },
    { id: "foundation.base-duel", version: "0.1.0", name: "Base duel", settings: {} },
    { id: "foundation.duel", version: "9.9.9", name: "Duel", settings: {} },
  ];
  const lines = modeLines(features, [ESCORT, DUEL, BASE_DUEL], ESCORT_LABELS, editorMap(grid([[20, 10]]), ESCORT_LABELS));
  assert.deepEqual(lines.map((l) => l.id), ["foundation.escort", "foundation.base-duel", "foundation.duel"]);
  assert.equal(lines[0].rows[0].flag, "walls");
  assert.equal(lines[1].note, "The site doesn't read this mode's spots from the map's labels yet.");
  assert.equal(lines[2].note, "The catalogue doesn't say which of its spots are on the map.", "a version the catalogue lacks");
});
