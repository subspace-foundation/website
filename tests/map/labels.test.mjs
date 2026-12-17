// Game labels in the map editor (website#117): labels as eLVL regions, spawn settings, classic flag
// tiles, and the regions a mode's `region` setting picks on My zones (map-place.js).
// node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../../static/map/labels.js";
import { Elvl } from "../../static/map/elvl.js";
import { Lvl } from "../../static/map/lvl.js";
import { splitAllowed, sendSpawns, sendWords, myArenas } from "../../static/map/arena-send.js";
import { mapOf, regionAt, clickText } from "../../static/map-place.js";

// a tiny 8-bit BMP (the header is what LvlFile reads), standing in for Continuum's classic tiles.bm2
function bmpStub() {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d;
  new DataView(b.buffer).setUint32(2, b.length, true); new DataView(b.buffer).setUint32(10, 54 + 1024, true);
  return b;
}
const N = 1024;
const someLabels = () => {
  const ls = [];
  const add = (kind, x, y, patch = {}) => { ls.push({ ...L.create(kind, x, y, ls), ...patch }); };
  add("spawn", 100, 200, { r: 5 });
  add("spawn", 900, 200);
  add("flagspawn", 512, 512);
  add("ballspawn", 400, 400);
  add("ballspawn", 600, 400, { r: 4 });
  add("base", 80, 180, { w: 40, h: 30 });
  add("flagspot", 95, 190);
  add("area", 500, 500, { w: 10, h: 10, noAntiwarp: true });
  return ls;
};

test("new labels: names, teams and numbers follow those already there", () => {
  const ls = someLabels();
  assert.deepEqual(ls.map((l) => l.name), ["Red spawn", "Blue spawn", "Flag spawn area", "Ball 1", "Ball 2", "Red base", "Red flag", "Area 1"]);
  assert.deepEqual(ls.filter((l) => l.kind === "spawn").map((l) => l.team), [0, 1]);
  assert.equal(L.create("spawn", 1, 1, [{ kind: "spawn", team: 1 }]).team, 0, "the first free team");
  assert.equal(L.create("area", 1, 1).noWeapons, true, "an area starts as no weapons");
  assert.deepEqual(L.KINDS.map((k) => k.id), ["spawn", "flagspawn", "ballspawn", "base", "flagspot", "area", "route", "stage"]);
});

test("labels round trip through a map's eLVL regions, with an unrelated region kept as it was", () => {
  const foreign = { name: "Center", tiles: Elvl.rect(10, 10, 3, 3), noWeapons: true, base: false, noAntiwarp: false, noFlagDrops: false };
  const start = Elvl.withRegions(null, [foreign], { bmp: bmpStub() });
  const opened = L.fromRegions(Elvl.regions(start));
  assert.deepEqual(opened.map((l) => [l.kind, l.name, l.x, l.y, l.w, l.h, l.noWeapons]), [["foreign", "Center", 10, 10, 3, 3, true]]);
  const all = [...opened, ...someLabels()];
  const saved = L.prefixWith(start, all, null);
  const regs = Elvl.regions(saved);
  assert.equal(regs.length, 9);
  assert.equal(regs[0].raw.length, Elvl.regions(start)[0].raw.length, "the other editor's region is written back unchanged");
  const base = regs.find((r) => r.name === "Red base");
  assert.equal(base.base, true, "a base is an eLVL base region");
  assert.equal(base.tiles.size, 40 * 30);
  const area = regs.find((r) => r.name === "Area 1");
  assert.deepEqual([area.noWeapons, area.noAntiwarp, area.noFlagDrops], [true, true, false]);
  assert.deepEqual(regs.find((r) => r.name === "Red spawn").meta, { v: 1, kind: "spawn", team: 0, x: 100, y: 200, r: 5 });
  // and back: the same labels
  const back = L.fromRegions(regs);
  assert.deepEqual(back.slice(1).map(({ kind, name, x, y, r, w, h, team }) => ({ kind, name, x, y, r, w, h, team })),
    all.slice(1).map(({ kind, name, x, y, r, w, h, team }) => ({ kind, name, x, y, r, w, h, team })));
  // a whole .lvl with the labels opens with them
  const grid = new Uint8Array(N * N); grid[5] = 1;
  const parsed = Lvl.parse(Lvl.serialize(grid, saved));
  assert.equal(L.fromRegions(Elvl.regions(parsed.prefix)).length, 9);
});

test("names stay apart for the zone, which keys regions without regard to case", () => {
  const ls = [L.create("area", 1, 1), { ...L.create("area", 5, 5), name: "AREA 1" }];
  assert.deepEqual(L.toRegions(ls).map((r) => r.name), ["Area 1", "AREA 1 2"]);
});

test("a classic map (no tileset) takes the classic tiles to keep its labels on; with none to add it stays as it was", () => {
  const labels = [L.create("base", 10, 10)];
  assert.throws(() => L.prefixWith(null, labels, null), /no tileset/);
  const p = L.prefixWith(null, labels, bmpStub());
  assert.ok(p && p.length > 0);
  assert.equal(L.prefixWith(null, [], null), null, "no labels and no regions: nothing added");
});

test("a labelled base is a region a mode's `region` setting can pick on My zones", () => {
  const grid = new Uint8Array(N * N); grid[0] = 1;
  const labels = [{ ...L.create("base", 80, 180), w: 20, h: 10 }, { ...L.create("base", 900, 180, [{ kind: "base" }]), w: 20, h: 10 }];
  const bytes = Lvl.serialize(grid, L.prefixWith(null, labels, bmpStub()));
  const m = mapOf(bytes);
  assert.ok(m, "map-place reads the map");
  assert.equal(regionAt(m, 85, 185), "Red base");
  assert.equal(regionAt(m, 905, 185), "Blue base");
  assert.equal(regionAt(m, 500, 500), "");
  assert.equal(clickText({ type: "region" }, "", 85, 185, { regionAt: (x, y) => regionAt(m, x, y) }), "Red base");
});

test("spawn labels as arena settings: teams, the flag spawn, balls numbered in order", () => {
  const s = L.spawnSettings(someLabels());
  assert.deepEqual(s, {
    "Spawn:Team0-X": "100", "Spawn:Team0-Y": "200", "Spawn:Team0-Radius": "5",
    "Spawn:Team1-X": "900", "Spawn:Team1-Y": "200", "Spawn:Team1-Radius": "3",
    "Flag:SpawnX": "512", "Flag:SpawnY": "512", "Flag:SpawnRadius": "10",
    "Soccer:SpawnX": "400", "Soccer:SpawnY": "400", "Soccer:SpawnRadius": "2",
    "Soccer:SpawnX1": "600", "Soccer:SpawnY1": "400", "Soccer:SpawnRadius1": "4",
  });
  assert.deepEqual(L.spawnSettings([L.create("base", 1, 1)]), {}, "bases are regions, not settings");
});

test("classic flag tiles: counted, and made into flag spots once", () => {
  const grid = new Uint8Array(N * N);
  grid[300 * N + 100] = L.FLAG_TILE; grid[300 * N + 900] = L.FLAG_TILE; grid[5] = L.GOAL_TILE;
  assert.deepEqual(L.flagTiles(grid), [[100, 300], [900, 300]]);
  const first = L.flagSpotsFromTiles([], grid);
  assert.deepEqual(first.map((l) => [l.kind, l.name, l.x, l.y]), [["flagspot", "Flag 1", 100, 300], ["flagspot", "Flag 2", 900, 300]]);
  assert.ok(first.every((l) => l.team === undefined), "a map's flag tiles are anyone's: no team");
  assert.deepEqual(L.flagSpotsFromTiles(first, grid), [], "a flag tile with a spot on it is not marked again");
  assert.deepEqual(L.flagSpotsFromTiles([first[0]], grid).map((l) => [l.name, l.x]), [["Flag 2", 900]]);
});

test("hit: the topmost label under a tile", () => {
  const ls = someLabels();
  assert.equal(ls[L.hit(ls, 95, 190)].name, "Red flag", "the flag spot sits on top of the base");
  assert.equal(ls[L.hit(ls, 115, 205)].name, "Red base");
  assert.equal(ls[L.hit(ls, 102, 203)].name, "Red base", "drawn after the spawn, so on top of it");
  assert.equal(L.hit(ls, 0, 0), -1);
});

/* ------------------------------------------------------------ spawns to an arena */

const ALLOWED = [{ section: "Spawn", key: "Team0-X" }, { section: "Spawn", key: "Team0-Y" }, { section: "spawn", key: "team0-radius" }];

test("only the settings the arena lets its owner set are sent; the rest are skipped", () => {
  const { changes, skipped } = splitAllowed({ "Spawn:Team0-X": "1", "Spawn:Team0-Y": "2", "Spawn:Team0-Radius": "3", "Flag:SpawnX": "4" }, ALLOWED);
  assert.deepEqual(changes, [{ section: "Spawn", key: "Team0-X", value: "1" }, { section: "Spawn", key: "Team0-Y", value: "2" },
    { section: "spawn", key: "team0-radius", value: "3" }], "as the zone spells them");
  assert.deepEqual(skipped, ["Flag:SpawnX"]);
  assert.deepEqual(splitAllowed({ "Flag:SpawnX": "4" }, null), { changes: [], skipped: ["Flag:SpawnX"] });
});

function zoneFetch(answers) {
  const calls = [];
  const f = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, body });
    const [status, data] = answers(path, body) || [404, { error: { code: "not_found", message: "" } }];
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  f.calls = calls;
  return f;
}

test("removed balls inherit the first labelled ball where the arena has values", async () => {
  const settings = ["SpawnX", "SpawnX1", "SpawnY1", "SpawnRadius7"].map((key) => ({ section: "Soccer", key, value: "9" }));
  const f = zoneFetch((path, b) => [200, { ok: b.op === "arena_content" ? { settings } : {} }]);
  await sendSpawns(f, "z1", "duel", L.spawnSettings([{ kind: "ballspawn", x: 0, y: 300, r: 4 }]));
  assert.deepEqual(f.calls[1].body.args.changes.map((c) => `${c.key}=${c.value}`).sort(),
    ["SpawnRadius7=4", "SpawnX1=0", "SpawnX=0", "SpawnY1=300"]);
});

test("sendSpawns: reads what the arena allows, then sets those in one change", async () => {
  const f = zoneFetch((path, b) => (path === "/api/me/zones/z1/ops" ? ({
    arena_content: [200, { ok: { arena: "duel", settings: ALLOWED } }],
    set_arena_settings: [200, { ok: {} }],
  })[b.op] : null));
  const r = await sendSpawns(f, "z1", "duel", { "Spawn:Team0-X": "1", "Flag:SpawnX": "4" });
  assert.deepEqual([r.set, r.skipped, r.error], [1, ["Flag:SpawnX"], null]);
  assert.deepEqual(f.calls.map((c) => c.body.op), ["arena_content", "set_arena_settings"]);
  assert.deepEqual(f.calls[1].body.args, { name: "duel", changes: [{ section: "Spawn", key: "Team0-X", value: "1" }] });
  assert.equal(sendWords("duel", r), "Set 1 spawn setting in duel. Skipped, as the zone doesn't let owners set them: Flag:SpawnX.");
  const none = await sendSpawns(f, "z1", "duel", { "Flag:SpawnX": "4" });
  assert.equal(none.set, 0);
  assert.equal(f.calls.filter((c) => c.body.op === "set_arena_settings").length, 1, "nothing allowed: nothing sent");
  const refused = zoneFetch(() => [409, { error: { code: "zone_error", message: "" } }]);
  const bad = await sendSpawns(refused, "z1", "duel", { "Spawn:Team0-X": "1" });
  assert.ok(bad.error);
  assert.match(sendWords("duel", bad, () => "No."), /^Spawn settings not set in duel: No\.$/);
});

test("myArenas: open arenas in zones that can answer, named by the zone", async () => {
  const f = zoneFetch((path, b) => {
    if (path === "/api/me/zones") return [200, { zones: [
      { zone_id: "z1", online: true, bindings: [{ name: "Nova" }] },
      { zone_id: "z2", online: false, bindings: [{ name: "Nova" }] },
      { zone_id: "z3", online: true, bindings: [] },
    ] }];
    if (path === "/api/me/zones/z1/ops") return ({
      zone_info: [200, { ok: { name: "Wormhole" } }],
      list_my_arenas: [200, { ok: { arenas: [{ name: "duel", state: "active" }, { name: "wait", state: "requested" }] } }],
    })[b.op];
    return null;
  });
  assert.deepEqual(await myArenas(f), { arenas: [{ zoneId: "z1", zone: "Wormhole", arena: "duel" }] });
  assert.ok(!f.calls.some((c) => c.path.includes("/z2/") || c.path.includes("/z3/")), "offline or unbound zones are not asked");
  const out = await myArenas(zoneFetch(() => [401, { error: { code: "not_signed_in", message: "" } }]));
  assert.equal(out.error.code, "not_signed_in");
});

test("routes with points: points and stops round-trip; the region is the line through them; a path, not a point", () => {
  const route = { kind: "route", name: "Escort route", points: [[100, 100], [110, 104], [130, 104]], stops: [1, 2] };
  const [reg] = L.toRegions([route]);
  assert.deepEqual(reg.meta, { v: 1, kind: "route", points: route.points, stops: route.stops });
  assert.ok(reg.tiles.has(100 * 1024 + 100) && reg.tiles.has(104 * 1024 + 130) && reg.tiles.has(104 * 1024 + 120), "the line between the points");
  const [back] = L.fromRegions([reg]);
  assert.deepEqual([back.kind, back.points, back.stops], ["route", route.points, route.stops]);
  assert.deepEqual([back.x, back.y, back.w, back.h], [100, 100, 31, 5]);
  assert.equal(L.hit([route], 120, 105), 0);
  assert.equal(L.hit([route], 120, 110), -1);
  assert.equal(L.shapeOf(back), "path"); // the hand-placed route point is the kind's own shape
  assert.equal(L.kindOf("route").shape, "point");
  // a bad stop (past the last point) is dropped when read back
  const [odd] = L.fromRegions([{ ...reg, meta: { ...reg.meta, stops: [1, 9] } }]);
  assert.deepEqual(odd.stops, [1]);
});

// ---- ported from the zone's map editor (tests/js/labels.test.js), with its Escort kinds (website#337) ----

const dareAll = [
  { kind: "spawn", name: "Red spawn", team: 0, x: 100, y: 500, r: 6 },
  { kind: "spawn", name: "Blue spawn", team: 1, x: 900, y: 500, r: 6 },
  { kind: "flagspawn", name: "Flag spawn area", x: 512, y: 400, r: 20 },
  { kind: "ballspawn", name: "Ball 1", index: 0, x: 512, y: 512, r: 3 },
  { kind: "ballspawn", name: "Ball 2", index: 1, x: 520, y: 512, r: 0 },
  { kind: "base", name: "Red base", team: 0, x: 80, y: 450, w: 40, h: 60, noFlagDrops: true },
  { kind: "flagspot", name: "Flag 1", index: 0, x: 95, y: 480 },
  { kind: "area", name: "Lobby", x: 480, y: 100, w: 64, h: 20, noWeapons: true, noAntiwarp: true },
  { kind: "route", name: "Route 1", index: 1, x: 300, y: 300, r: 0 },
  { kind: "stage", name: "Blue stage 1", team: 1, index: 1, x: 320, y: 340, r: 3 },
];
const dareBmp = () => {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d; new DataView(b.buffer).setUint32(2, b.length, true);
  new DataView(b.buffer).setUint32(10, 54 + 1024, true); return b;
};

test("labels_regions_round_trip (as the zone's editor), Escort route points and spawns included", () => {
  const back = L.fromRegions(Elvl.regions(Elvl.withRegions(null, L.toRegions(dareAll), { bmp: dareBmp() })));
  assert.equal(back.length, dareAll.length);
  for (const [i, want] of dareAll.entries()) for (const [k, v] of Object.entries(want)) assert.deepEqual(back[i][k], v, `${want.name}.${k}`);
  // a route point is a point; the random map's route (with points) stays a path beside it
  const path = { kind: "route", name: "Escort route", points: [[1, 1], [5, 1]], stops: [1] };
  const both = L.fromRegions(Elvl.regions(Elvl.withRegions(null, L.toRegions([dareAll[8], path]), { bmp: dareBmp() })));
  assert.deepEqual(both.map(L.shapeOf), ["point", "path"]);
  assert.deepEqual([both[1].points, both[1].stops], [path.points, path.stops]);
});

test("base and area regions carry the server's properties (as the zone's editor)", () => {
  const regs = Elvl.regions(Elvl.withRegions(null, L.toRegions(dareAll), { bmp: dareBmp() }));
  const base = regs.find((r) => r.name === "Red base"), lobby = regs.find((r) => r.name === "Lobby");
  assert.ok(base.base && base.noFlagDrops && !base.noWeapons);
  assert.equal(base.tiles.size, 40 * 60);
  assert.ok(lobby.noWeapons && lobby.noAntiwarp && !lobby.base);
});

test("spawn_settings_keys (as the zone's editor): Escort labels set no settings", () => {
  const s = L.spawnSettings([...dareAll, { kind: "spawn", name: "S", team: 2, x: 1, y: 2, r: 3 }]);
  assert.equal(s["Spawn:Team0-X"], "100"); assert.equal(s["Spawn:Team0-Y"], "500"); assert.equal(s["Spawn:Team0-Radius"], "6");
  assert.equal(s["Spawn:Team2-X"], "1");
  assert.equal(s["Flag:SpawnX"], "512"); assert.equal(s["Flag:SpawnRadius"], "20");
  assert.equal(s["Soccer:SpawnX"], "512"); assert.equal(s["Soccer:SpawnRadius"], "3");
  assert.equal(s["Soccer:SpawnX1"], "520"); assert.equal(s["Soccer:SpawnRadius1"], "0");
  assert.ok(!("Soccer:SpawnX2" in s));
  assert.equal(Object.keys(s).length, 18); // three teams, the flag and two balls, three each: nothing from Escort
});

test("new labels as the zone's editor makes them: route points in order, Escort spawns by team, flag spots by team", () => {
  let ls = [];
  const add = (k, x, y) => { ls = [...ls, L.create(k, x, y, ls)]; return ls.at(-1); };
  assert.deepEqual(add("route", 10, 10), { kind: "route", index: 1, name: "Route 1", x: 10, y: 10, r: 0 });
  assert.equal(add("route", 20, 10).index, 2);
  assert.deepEqual(add("stage", 5, 5), { kind: "stage", team: 0, index: 0, name: "Red stage 0", x: 5, y: 5, r: 3 });
  assert.equal(add("stage", 9, 5).team, 1);
  assert.deepEqual(add("flagspot", 3, 3), { kind: "flagspot", team: 0, index: 0, name: "Red flag", x: 3, y: 3 });
  assert.equal(add("flagspot", 4, 3).name, "Blue flag");
  // a random map's route beside them doesn't count as a point
  ls = [{ kind: "route", name: "Escort route", points: [[0, 0], [1, 0]], stops: [1] }];
  assert.equal(L.create("route", 1, 1, ls).index, 1);
  // every kind can be added by hand, the Escort ones last
  assert.deepEqual(L.KINDS.map((k) => k.id), ["spawn", "flagspawn", "ballspawn", "base", "flagspot", "area", "route", "stage"]);
});
