// Node tests for a random map made for the arena's game modes (static/map/mapgen/for-modes.js,
// website#477): each mode's checklist (arena-builder/modes.js, #475) is all ✓ on the map, alone and
// in the pairs an arena can hold, and a mode no map kind serves is said, not dropped.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { forModes, kindFor, cannotWords, editorPick, nextKind, randomWords, SERVES, KNOWN } from "../../static/map/mapgen/for-modes.js";
import { Mapgen, ROUTE_MAX, routeLabel, routeCheck } from "../../static/map/mapgen/index.js";
import { modeChecklist } from "../../static/arena-builder/modes.js";
import { ownerFields } from "../../static/zone-owner-features.js";

// the four modes' map-bound settings, as their modules declare them (oss-server examples/lua)
const ESCORT = {
  id: "foundation.escort", version: "0.4.0", name: "Escort",
  settings: [
    { key: "Route", type: "path", label: "Route", min: 2, max: 64 },
    { key: "Checkpoints", type: "stops", label: "Checkpoints", path: "Route", min: 1, max: 15 },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns", max: 8 },
    { key: "DefenderSpawns", type: "staged_regions", label: "Defender spawns", max: 16 },
  ],
  owner: { settings: { Route: {}, Checkpoints: {}, AttackerSpawns: {}, DefenderSpawns: {} } }, pack_settings: {}, versions: {},
};
const CTF = {
  id: "foundation.ctf", version: "0.2.2", name: "Capture the flag",
  settings: [{ key: "BaseA", type: "region", label: "Team A's base" }, { key: "BaseB", type: "region", label: "Team B's base" }],
  owner: { settings: { BaseA: {}, BaseB: {} } }, pack_settings: {}, versions: {},
};
const DUEL = {
  id: "foundation.duel", version: "0.1.0", name: "Duel",
  settings: [{ key: "SpawnA", type: "region", label: "First spawn" }, { key: "SpawnB", type: "region", label: "Second spawn" }],
  owner: { settings: { SpawnA: {}, SpawnB: {} } }, pack_settings: {}, versions: {},
};
const HOLD = {
  id: "foundation.hold-base", version: "0.2.1", name: "Hold the base",
  settings: [{ key: "Base", type: "region", label: "Base" }],
  owner: { settings: { Base: {} } }, pack_settings: {}, versions: {},
};
const BY_ID = Object.fromEntries([ESCORT, CTF, DUEL, HOLD].map((e) => [e.id, e]));
const rows = (id, labels) => modeChecklist(ownerFields(BY_ID[id], BY_ID[id].version).fields, labels, id);
const SEEDS = [3, 58, 2024];

const SIZES = ["small", "medium", "large"];

// one mode alone, and the pairs and the three an arena can hold that one map kind serves
const SETS = [
  ["foundation.escort"], ["foundation.ctf"], ["foundation.hold-base"], ["foundation.duel"],
  ["foundation.escort", "foundation.duel"],
  ["foundation.ctf", "foundation.duel"], ["foundation.ctf", "foundation.hold-base"], ["foundation.hold-base", "foundation.duel"],
  ["foundation.ctf", "foundation.hold-base", "foundation.duel"],
];

for (const ids of SETS) {
  test(`forModes ${ids.join(" + ")}: every mode's checklist is all ✓ on the map`, () => {
    for (const seed of SEEDS) for (const size of SIZES) {
      const g = forModes(seed, ids, { size });
      assert.deepEqual(g.serves.slice().sort(), ids.slice().sort(), `every mode served (${g.kind})`);
      assert.deepEqual(g.cannot, []);
      assert.ok(g.ok, `the map's own checks pass (seed ${seed})`);
      for (const id of ids) {
        const r = rows(id, g.labels);
        assert.ok(r.length > 0, `${id} has spots to check`);
        assert.deepEqual(r.filter((x) => !x.ok).map((x) => x.say), [], `${id} on seed ${seed} ${size}: ${r.map((x) => x.say).join("; ")}`);
      }
    }
  });
}

test("forModes: Escort with Capture the flag or Hold the base can't share one map, and says so", () => {
  const g = forModes(9, ["foundation.escort", "foundation.ctf", "foundation.hold-base"]);
  assert.equal(g.kind, "ctf", "the map kind that serves the most of them");
  assert.deepEqual(g.serves.sort(), ["foundation.ctf", "foundation.hold-base"]);
  assert.deepEqual(g.cannot, ["foundation.escort"], "not dropped unseen");
  for (const id of g.serves) assert.ok(rows(id, g.labels).every((r) => r.ok));
  assert.ok(rows("foundation.escort", g.labels).some((r) => !r.ok && r.place), "Escort's spots are left to Place it");
  const names = { "foundation.escort": "Escort" };
  assert.equal(cannotWords(g.kind, g.cannot, (id) => names[id]),
    "No random map has spots for every mode here: this is a capture-the-flag map. Escort needs an escort route with its stages: place that with Place it.");
  // on a tie, the order says: Escort with CTF alone is a CTF map, said the same way
  assert.deepEqual(kindFor(["foundation.escort", "foundation.ctf"]), { kind: "ctf", serves: ["foundation.ctf"], cannot: ["foundation.escort"] });
});

test("kindFor: modes that read no spots from a map, and the same mode twice, change nothing", () => {
  assert.deepEqual(kindFor(["example.flag-run", "foundation.escort", "foundation.escort"]), { kind: "escort", serves: ["foundation.escort"], cannot: [] });
  assert.deepEqual(kindFor([]), { kind: "ctf", serves: [], cannot: [] }, "no modes: a CTF map, as the map editor's default");
  assert.deepEqual(kindFor(null), { kind: "ctf", serves: [], cannot: [] });
  assert.equal(cannotWords("ctf", []), "");
});

test("forModes: a seed always gives the same map for the same modes", () => {
  const a = forModes(4242, ["foundation.escort", "foundation.duel"]), b = forModes(4242, ["foundation.duel", "foundation.escort"]);
  assert.equal(Buffer.compare(Buffer.from(a.grid), Buffer.from(b.grid)), 0);
  assert.deepEqual(a.labels, b.labels);
});

test("SERVES and KNOWN: every map kind listed is one the generator has, and every mode it serves is known", () => {
  for (const [kind, ids] of Object.entries(SERVES)) {
    assert.ok(forModes(1, ids).kind === kind || ids.every((id) => kindFor(ids).serves.includes(id)), kind);
    for (const id of ids) assert.ok(KNOWN.has(id), id);
  }
});

test("an escort route has at most the 64 points Escort takes, at every size, and no leg crosses a wall", () => {
  assert.equal(ROUTE_MAX, 64);
  for (const size of [...SIZES, "huge"]) for (let seed = 1; seed <= 25; seed++) {
    const g = Mapgen.generate(seed, { mode: "escort", size });
    const r = g.labels.find((l) => l.kind === "route" && Array.isArray(l.points));
    assert.ok(r.points.length >= 2 && r.points.length <= ROUTE_MAX, `${size} seed ${seed}: ${r.points.length} points`);
    assert.equal(r.stops.at(-1), r.points.length - 1, "the end is a stop");
    // the route keeps to its corridors' turns with points close together, not a few long legs
    const longest = Math.max(...r.points.slice(1).map(([x, y], k) => Math.hypot(x - r.points[k][0], y - r.points[k][1])));
    assert.ok(longest <= 40, `${size} seed ${seed}: a leg of ${longest.toFixed(0)} tiles`);
    assert.ok(r.stops.length <= 15, "at most the 15 checkpoints Escort takes");
    for (let k = 0; k + 1 < r.points.length; k++) {
      const [ax, ay] = r.points[k], [bx, by] = r.points[k + 1];
      const L = Math.hypot(bx - ax, by - ay);
      for (let t = 0; t <= L; t += 0.25) {
        const x = Math.round(ax + ((bx - ax) * t) / L), y = Math.round(ay + ((by - ay) * t) / L);
        assert.equal(g.grid[y * 1024 + x], 0, `${size} seed ${seed}: leg ${k} crosses a wall at ${x}, ${y}`);
      }
    }
  }
});

test("a checklist says a route over the mode's limit isn't usable, and offers to place it again", () => {
  const pts = Array.from({ length: 70 }, (_, i) => [100 + i, 200]);
  const labels = [{ kind: "route", name: "Escort route", points: pts, stops: [69] }];
  const r = rows("foundation.escort", labels).find((x) => x.key === "Route");
  assert.equal(r.ok, false);
  assert.equal(r.place, true);
  assert.equal(r.say, "Route: 70 points on the map, more than the 64 it takes");
  const ok = rows("foundation.escort", [{ ...labels[0], points: pts.slice(0, 64), stops: [63] }]).find((x) => x.key === "Route");
  assert.equal(ok.ok, true, "64 is fine");
});

test("editorPick: the map editor's random map starts at the kind for the arena's modes, and says so", () => {
  const f = (id, name) => ({ id, name, version: "1", state: "running" });
  assert.deepEqual(editorPick([f("foundation.escort", "Escort"), f("foundation.duel", "Duel")], "duel-pit"),
    { value: "mode:escort", kind: "escort", words: "A game-mode map with the spots for duel-pit's Escort and Duel.",
      other: "For the spots duel-pit's Escort and Duel need, choose Escort run." });
  assert.deepEqual(editorPick([f("foundation.ctf", "Capture the flag"), f("foundation.escort", "Escort")], "duel-pit"), {
    value: "mode:ctf", kind: "ctf",
    words: "A game-mode map with the spots for duel-pit's Capture the flag. No random map has spots for every mode here: this is a capture-the-flag map. Escort needs an escort route with its stages: place that with the labels.",
    other: "For the spots duel-pit's Capture the flag needs, choose Two-flag CTF.",
  });
  assert.equal(editorPick([f("example.flag-run", "Flag run")], "duel-pit"), null, "no mode that reads spots from a map: the editor's own choice");
  assert.equal(editorPick(undefined, "duel-pit"), null);
  // the value is one of the editor's kinds of random map
  assert.ok(Object.keys(Mapgen.MODES).includes(editorPick([f("foundation.hold-base", "Hold")], "a").kind));
});

test("nextKind: an arena's pick shows its kind, an arena with none puts back the start, and the player's choice stays", () => {
  const pick = { value: "mode:escort" };
  assert.deepEqual(nextKind({ start: "mode:ctf", auto: false, chosen: false }, pick), { value: "mode:escort", auto: true });
  assert.deepEqual(nextKind({ start: "mode:ctf", auto: true, chosen: false }, null), { value: "mode:ctf", auto: false }, "switched to an arena with no pick");
  assert.deepEqual(nextKind({ start: "mode:ctf", auto: false, chosen: false }, null), { value: null, auto: false }, "nothing to put back");
  assert.deepEqual(nextKind({ start: "mode:ctf", auto: true, chosen: true }, pick), { value: null, auto: false }, "the player's own kind");
});

test("randomWords: a map that failed its checks isn't offered as spots placed, and says which", () => {
  const g = forModes(5, ["foundation.ctf", "foundation.duel"]);
  assert.equal(randomWords(g, "duel-pit", (id) => ({ "foundation.ctf": "Capture the flag", "foundation.duel": "Duel" })[id]),
    "A random map for Capture the flag and Duel, with their spots placed. Put it on duel-pit, make another, or Discard it.");
  const bad = { ...g, ok: false, checks: [{ name: "Connected", ok: true }, { name: "Escort route", ok: false, value: "70 points, more than the 64 Escort takes" }] };
  assert.equal(randomWords(bad, "duel-pit"), "This random map failed its checks: Escort route (70 points, more than the 64 Escort takes). Make another, or Discard it.");
  assert.doesNotMatch(randomWords(bad, "duel-pit"), /spots placed/);
});

test("an escort map's own checks include its route, and fail one over Escort's 64 points", () => {
  const g = Mapgen.generate(3, { mode: "escort", size: "huge" });
  const c = g.checks.find((x) => x.id === "route");
  assert.ok(c && c.ok, c && c.value);
  assert.match(c.value, /^\d+ points$/);
});

// routeLabel on paths made for the case: real maps rarely need the repair or the fallback
const one = (x, y) => [x, y];
const legsClear = (pts, clear) => pts.slice(1).every((p, k) => clear(pts[k], p));

test("routeLabel: a leg through rock gets the path's points between its ends until none is", () => {
  // an L-shaped corridor; the rock is the inside corner, so a leg cutting it is refused
  const path = [];
  for (let x = 0; x <= 40; x++) path.push([x, 0]);
  for (let y = 1; y <= 40; y++) path.push([40, y]);
  const clear = ([ax, ay], [bx, by]) => ax === bx || ay === by;
  const r = routeLabel({ path, battle: [] }, one, clear);
  assert.ok(legsClear(r.points, clear), JSON.stringify(r.points));
  assert.equal(r.over, false);
  assert.deepEqual(r.points[0], [0, 0]);
  assert.deepEqual(r.points.at(-1), [40, 40]);
});

test("routeLabel: a staircase corridor whose straight legs would cut its steps is walked step by step", () => {
  // a 40-cell staircase: its corners within a cell of the diagonal, so the first route cuts every step
  const path = Array.from({ length: 40 }, (_, i) => [(i + 1) >> 1, i >> 1]);
  const clear = ([ax, ay], [bx, by]) => ax === bx || ay === by; // only along the steps
  const r = routeLabel({ path, battle: [] }, one, clear);
  assert.ok(legsClear(r.points, clear), JSON.stringify(r.points));
  assert.ok(r.points.length <= ROUTE_MAX);
  assert.deepEqual(r.points.at(-1), path.at(-1));
});

test("routeLabel: a winding route over 64 points takes the fewest clear legs; when even those are too many, it says so", () => {
  // a zigzag of 3000 cells, 3 cells high: every cell a corner, so the corners alone are thousands
  const path = Array.from({ length: 3000 }, (_, i) => [i, (i % 2) * 3]);
  const near = (n) => ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay) <= n;
  const fits = routeLabel({ path, battle: [] }, one, near(100));
  assert.ok(fits.points.length <= ROUTE_MAX, `${fits.points.length} points`);
  assert.ok(legsClear(fits.points, near(100)));
  assert.equal(fits.over, false);
  assert.deepEqual(routeCheck(fits), { id: "route", name: "Escort route", ok: true, value: `${fits.points.length} points` });
  const long = routeLabel({ path, battle: [] }, one, near(20));
  assert.equal(long.over, true, "more than 64 even at their fewest");
  assert.ok(legsClear(long.points, near(20)), "still never through rock");
  assert.deepEqual(routeCheck(long), { id: "route", name: "Escort route", ok: false, value: `${long.points.length} points, more than the 64 Escort takes` });
});
