// Node tests for random maps by game mode (static/map/mapgen/): the checks pass, a seed always
// gives the same map, and the labels come out as the modes promise.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Mapgen, DOOR_TILE } from "../../static/map/mapgen/index.js";
import { Grid } from "../../static/map/mapgen/grid.js";
import { newMap } from "../../static/map/mapgen/modes.js";
import { analyse } from "../../static/map/mapgen/check.js";
import * as Labels from "../../static/map/labels.js";

const N = 1024;
const SEEDS = [5, 77, 901, 4242];
const tiles = (grid, t) => { let n = 0; for (const v of grid) if (v === t) n++; return n; };

for (const mode of Object.keys(Mapgen.MODES)) {
  test(`${mode}: every check passes at every size`, () => {
    for (const size of ["small", "medium", "large"]) for (const seed of SEEDS) {
      const g = Mapgen.generate(seed, { mode, size });
      const failed = g.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.value}`);
      assert.deepEqual(failed, [], `${mode} ${size} seed ${seed}`);
      assert.ok(g.size[0] <= N && g.size[1] <= N);
      // a base mode (Base duel) is corridors by design: its walls are checked in place of accidental chokes
      for (const id of ["connected", "width", Mapgen.BASE_MODES[mode] ? "walls" : "chokes", "journey"]) assert.ok(g.checks.some((c) => c.id === id), `${mode} checks ${id}`);
    }
  });

  test(`${mode}: a seed always gives the same map and labels`, () => {
    const a = Mapgen.generate(31337, { mode }), b = Mapgen.generate(31337, { mode });
    assert.equal(Buffer.compare(Buffer.from(a.grid), Buffer.from(b.grid)), 0);
    assert.deepEqual(a.labels, b.labels);
    const c = Mapgen.generate(31338, { mode });
    assert.notEqual(Buffer.compare(Buffer.from(a.grid), Buffer.from(c.grid)), 0, "another seed, another map");
  });

  test(`${mode}: the labels survive being saved in the map`, () => {
    const { labels } = Mapgen.generate(12, { mode });
    const back = Labels.fromRegions(Labels.toRegions(labels));
    assert.deepEqual(back.map((l) => [l.kind, l.name, l.team]), labels.map((l) => [l.kind, l.name, l.team]));
    for (const [l, k] of labels.map((l, i) => [l, back[i]])) {
      if (l.kind === "spawn") assert.deepEqual([k.x, k.y, k.r], [l.x, l.y, l.r]);
      if (l.kind === "route") assert.deepEqual([k.points, k.stops], [l.points, l.stops]);
      if (l.kind === "base" || l.kind === "area") assert.deepEqual([k.x, k.y, k.w, k.h], [l.x, l.y, l.w, l.h]);
    }
  });
}

test("two-flag CTF: a spawn, base and flag for each team, on open space, mirrored", () => {
  const g = Mapgen.generate(8, { mode: "ctf" });
  const of = (kind) => g.labels.filter((l) => l.kind === kind);
  assert.deepEqual(of("spawn").map((l) => l.team).sort(), [0, 1]);
  assert.deepEqual(of("base").map((l) => l.team).sort(), [0, 1]);
  assert.equal(of("flagspot").length, 2);
  for (const f of of("flagspot")) assert.equal(g.grid[f.y * N + f.x], Labels.FLAG_TILE, "a flag tile under each flag spot");
  for (const s of of("spawn")) assert.equal(g.grid[s.y * N + s.x], 0, "spawn on open space");
  const [red, blue] = [0, 1].map((t) => of("spawn").find((l) => l.team === t));
  assert.ok(red.x < N / 2 && blue.x > N / 2, "red on the left, blue on the right");
  assert.equal(red.y, blue.y);
  const ox = Math.floor(N / 2 - g.size[0] / 2);
  assert.ok(Math.abs((red.x - ox) + (blue.x - ox) - (g.size[0] - 1)) <= 1, "mirror images");
  // the spawn settings Publish sends come straight from these labels
  const set = Labels.spawnSettings(g.labels);
  assert.equal(set["Spawn:Team0-X"], String(red.x));
  assert.equal(set["Spawn:Team1-Radius"], String(blue.r));
});

test("base: one flag room at the top, both spawns far below; real doors only when asked", () => {
  const plain = Mapgen.generate(9, { mode: "base" }), doors = Mapgen.generate(9, { mode: "base", doors: true });
  const room = plain.labels.find((l) => l.kind === "base");
  assert.equal(room.name, "Flag room");
  assert.equal(room.team, undefined);
  const flag = plain.labels.find((l) => l.kind === "flagspot"), spawns = plain.labels.filter((l) => l.kind === "spawn");
  assert.equal(spawns.length, 2);
  for (const s of spawns) assert.ok(s.y - flag.y > plain.size[1] * 0.6, "spawns far below the flag");
  assert.equal(tiles(plain.grid, DOOR_TILE), 0);
  const n = tiles(doors.grid, DOOR_TILE), want = plain.checks.find((c) => c.id === "doors").value;
  assert.ok(n >= 2 * 4, `door tiles across each choke (${n})`);
  assert.ok(Number.parseInt(want) >= 2);
  // a door goes across a passage, never into rock: every door tile replaced an open one
  for (let i = 0; i < N * N; i++) if (doors.grid[i] === DOOR_TILE) assert.equal(plain.grid[i], 0);
});

test("asteroid field: real asteroids (216, 217, 218), none inside a spawn ring", () => {
  const g = Mapgen.generate(4, { mode: "asteroids" });
  const n = [216, 217, 218].map((t) => tiles(g.grid, t));
  assert.ok(n[0] + n[1] + n[2] > 500, `plenty of asteroids (${n})`);
  assert.ok(n[1] > 0 && n[1] < (n[0] + n[2]), "some large ones, mostly small");
  for (const s of g.labels.filter((l) => l.kind === "spawn"))
    for (let y = s.y - s.r; y <= s.y + s.r; y++) for (let x = s.x - s.r; x <= s.x + s.r; x++)
      if (Math.hypot(x - s.x, y - s.y) <= s.r) assert.ok(g.grid[y * N + x] < 216 || g.grid[y * N + x] > 218, "no asteroid in a spawn ring");
});

test("escort: a route with its stops, defenders' stages and the goal", () => {
  const g = Mapgen.generate(6, { mode: "escort" });
  const route = g.labels.find((l) => l.kind === "route");
  assert.ok(route.points.length > 10);
  assert.equal(route.stops.length, 4, "three checkpoints and the end");
  assert.equal(route.stops.at(-1), route.points.length - 1);
  for (const [x, y] of route.points) assert.ok(g.grid[y * N + x] === 0 || g.grid[y * N + x] >= 162, "the route runs through open space");
  assert.deepEqual(g.labels.filter((l) => l.kind === "area").map((l) => l.name), ["Defenders stage 1", "Defenders stage 2", "Defenders stage 3", "Escort goal"]);
});

// a hand-made map: two rooms joined by a corridor `w` cells across, with a planned choke there or not
function twoRooms(w, planned) {
  const m = newMap(60, 30), { g } = m;
  g.ellipse(12, 15, 8, 8); g.ellipse(47, 15, 8, 8);
  for (let x = 18; x <= 41; x++) for (let k = 0; k < w; k++) g.open(x, 14 + k);
  m.spawns.push({ team: 0, x: 12, y: 15, r: 3 });
  m.flags.push({ x: 47, y: 15, team: 1 });
  if (planned) m.chokes.push({ x: 30, y: 15, r: 14 });
  m.checks = { routes: null, journey: [0, 9] };
  return m;
}
const check = (m, id) => analyse(m).checks.find((c) => c.id === id);

test("checks: a one-cell gap is too narrow to fly, planned or not", () => {
  assert.equal(check(twoRooms(1, false), "width").ok, false);
  assert.equal(check(twoRooms(1, true), "width").ok, false);
  assert.equal(check(twoRooms(3, false), "width").ok, true);
});

test("checks: a narrow passage is fine where planned, and fails where it isn't", () => {
  assert.equal(check(twoRooms(2, true), "chokes").ok, true);
  assert.equal(check(twoRooms(2, true), "planned").ok, true);
  assert.equal(check(twoRooms(2, false), "chokes").ok, false, "an accidental choke");
  assert.equal(check(twoRooms(3, true), "planned").ok, false, "a planned choke that isn't narrow");
});

test("checks: a dead-end nub is not a choke, and every room must be reachable", () => {
  const m = twoRooms(3, false);
  for (let y = 4; y <= 7; y++) m.g.open(12, y); // a one-cell spur out of the left room
  assert.equal(check(m, "chokes").ok, true);
  const shut = twoRooms(3, false);
  shut.g.ellipse(30, 25, 2, 1.5); // a pocket nothing reaches
  assert.equal(check(shut, "connected").ok, false);
  assert.ok(Grid(4, 4).a.every((v) => v === 1), "a new grid is all rock");
});
