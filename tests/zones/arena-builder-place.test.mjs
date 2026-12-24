// Unit tests for the arena builder's Place it (static/arena-builder/place.js, website#476): the tool
// each missing spot needs, where the map zooms to (the generator's spot, or the mirror of its twin),
// the label each placement makes (read back by the real checklist, arena-builder/modes.js), the
// labelled map Put on sends, and the builder's map in the fake DOM. Run:
// node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El } from "./dom.mjs";
import {
  placeTool, modeKinds, toolWords, placeHint, mapBounds, wholeView, zoomTarget, tileInView, placeClick, placeRect,
  sameLabels, mapWithLabels, builderMap, BASE_SIDE, nameSpots, spawnChanges, spawnName,
} from "../../static/arena-builder/place.js";
import { modeChecklist } from "../../static/arena-builder/modes.js";
import { forModes } from "../../static/map/mapgen/for-modes.js";
import { mapOf } from "../../static/map-place.js";
import { ownerFields } from "../../static/zone-owner-features.js";
import { fromRegions } from "../../static/map/labels.js";
import { Elvl } from "../../static/map/elvl.js";
import { Lvl } from "../../static/map/lvl.js";

/* ------------------------------------------------------------ catalogue entries, as the
   Foundation's bundles name their owner settings (the same shapes as arena-builder-modes.test.mjs) */

const ESCORT = {
  id: "foundation.escort", version: "0.4.0", name: "Escort",
  settings: [
    { key: "Route", type: "path", label: "Route", min: 2, max: 8 },
    { key: "Checkpoints", type: "stops", label: "Checkpoints", path: "Route", max: 4 },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns" },
    { key: "DefenderSpawns", type: "staged_regions", label: "Defender spawns" },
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
const fieldsOf = (e) => ownerFields(e, e.version).fields;
/** The checklist of mode `e` on `labels`, as the Map and modes part draws it. */
const rows = (e, labels) => modeChecklist(fieldsOf(e), labels, e.id);
const row = (e, key, labels = []) => rows(e, labels).find((r) => r.key === key);

/** A map's tiles (x | y << 12 | t << 24) spanning (x0, y0) to (x1, y1): its four corners. */
const cornerTiles = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => (x | (y << 12) | (1 << 24)) >>> 0);
const BOUNDS = { x0: 100, y0: 200, x1: 499, y1: 399 }; // 400 by 200 tiles

/* ------------------------------------------------------------ the tool */

test("placeTool: each mode's missing spot gets the label tool #472's mapping reads it from", () => {
  assert.deepEqual(placeTool("foundation.duel", row(DUEL, "SpawnB")), { mode: "foundation.duel", key: "SpawnB", what: "Second spawn", kind: "spawn", shape: "point", team: 1 });
  assert.equal(placeTool("foundation.duel", row(DUEL, "SpawnA")).team, 0);
  const b = placeTool("foundation.ctf", row(CTF, "BaseA"));
  assert.deepEqual([b.kind, b.shape, b.team], ["base", "rect", 0]);
  assert.deepEqual([placeTool("foundation.ctf", { key: "FlagB", type: "point", label: "Team B's flag" }).kind, 1], ["flagspot", 1]);
  const h = placeTool("foundation.hold-base", row(HOLD, "Base"));
  assert.deepEqual([h.kind, h.shape, h.team, !!h.many], ["base", "rect", undefined, false]);
  assert.equal(placeTool("foundation.hold-base", { key: "Bases", type: "regions", label: "Bases" }).many, true);
  const r = placeTool("foundation.escort", row(ESCORT, "Route"));
  assert.deepEqual([r.kind, r.shape, r.many], ["route", "path", true]);
  assert.equal(placeTool("foundation.escort", { key: "Checkpoints", type: "stops", label: "Checkpoints" }).shape, "stops");
  assert.deepEqual([placeTool("foundation.escort", row(ESCORT, "AttackerSpawns")).team, placeTool("foundation.escort", row(ESCORT, "DefenderSpawns")).team], [0, 1]);
  assert.equal(placeTool("foundation.base-duel", { key: "BaseA", type: "region" }), null, "a mode whose spots the labels don't hold");
  assert.equal(placeTool("foundation.duel", null), null);
});

test("toolWords, placeHint and modeKinds: the tool named as the map editor names it, and the labels kept bright", () => {
  assert.equal(toolWords(placeTool("foundation.duel", row(DUEL, "SpawnB"))), "Team spawn, Blue");
  assert.equal(toolWords(placeTool("foundation.hold-base", row(HOLD, "Base"))), "Base");
  assert.equal(toolWords(placeTool("foundation.escort", row(ESCORT, "Route"))), "Escort route");
  assert.match(placeHint(placeTool("foundation.escort", row(ESCORT, "Route"))), /in order/);
  assert.match(placeHint(placeTool("foundation.ctf", row(CTF, "BaseA"))), /drag a rectangle/);
  assert.deepEqual([...modeKinds("foundation.ctf")].sort(), ["base", "flagspot"]);
  assert.deepEqual([...modeKinds("foundation.escort")].sort(), ["route", "stage"]);
  assert.equal(modeKinds("example.none").size, 0);
});

/* ------------------------------------------------------------ where it goes */

test("mapBounds: the part of the map with tiles; a map with none is the whole map", () => {
  assert.deepEqual(mapBounds(cornerTiles(100, 200, 499, 399)), BOUNDS);
  assert.deepEqual(mapBounds([]), { x0: 0, y0: 0, x1: 1023, y1: 1023 });
  const v = wholeView(BOUNDS);
  assert.ok(v.x <= 100 && v.y <= 200 && v.x + v.span > 499 && v.y + v.span > 399, "the whole part shown");
});

test("zoomTarget: with no twin, the generator's spot for each kind, team B's the mirror of team A's", () => {
  const at = (e, key, labels = [], extra = null) => zoomTarget(placeTool(e.id, extra || row(e, key, labels)), labels, BOUNDS);
  // Capture the flag: the base 0.18 across, the flag room about 0.067 across, both at mid height
  const a = at(CTF, "BaseA");
  assert.deepEqual([a.x, a.y, a.from], [Math.round(100 + 0.18 * 399), Math.round(200 + 0.5 * 199), "generator"]);
  const b = at(CTF, "BaseB");
  assert.equal(b.x, Math.round(100 + 0.82 * 399), "team B on the other side");
  const f = at(CTF, "", [], { key: "FlagA", type: "point", label: "Team A's flag" });
  assert.equal(f.x, Math.round(100 + 0.067 * 399));
  // Duel: each spawn in its own base's goal room, one each side
  assert.deepEqual([at(DUEL, "SpawnA").x, at(DUEL, "SpawnB").x], [Math.round(100 + 0.2 * 399), Math.round(100 + 0.8 * 399)]);
  // Hold the base: the flag room in the middle at the top
  const h = at(HOLD, "Base");
  assert.deepEqual([h.x, h.y], [Math.round(100 + 0.5 * 399), Math.round(200 + 0.09 * 199)]);
  // Escort: the attackers start where the beacon does; the defenders by the first checkpoint
  assert.equal(at(ESCORT, "AttackerSpawns").x, Math.round(100 + 0.07 * 399));
  assert.equal(at(ESCORT, "DefenderSpawns").x, Math.round(100 + 0.27 * 399));
  // the view is a square round the spot, kept on the map
  assert.ok(a.view.x <= a.x && a.x < a.view.x + a.view.span && a.view.y <= a.y && a.y < a.view.y + a.view.span);
  assert.equal(a.view.span, 96, "a base gets room to drag");
  assert.equal(at(DUEL, "SpawnA").view.span, 64);
});

test("zoomTarget: the mirror of its twin when the map has the other team's spot", () => {
  const red = { kind: "base", team: 0, name: "Red base", x: 150, y: 280, w: 11, h: 9 };
  const t = zoomTarget(placeTool("foundation.ctf", row(CTF, "BaseB", [red])), [red], BOUNDS);
  assert.deepEqual([t.x, t.y, t.from], [100 + 499 - 155, 284, "twin"], "the middle of Red's base, mirrored across the map's middle");
  const big = { ...red, w: 80, h: 60 };
  assert.equal(zoomTarget(placeTool("foundation.ctf", row(CTF, "BaseB", [big])), [big], BOUNDS).view.span, 144, "room round a base the size of its twin");
  const blue = { kind: "spawn", team: 1, name: "Blue spawn", x: 460, y: 330, r: 3 };
  const d = zoomTarget(placeTool("foundation.duel", row(DUEL, "SpawnA", [blue])), [blue], BOUNDS);
  assert.deepEqual([d.x, d.y, d.from], [139, 330, "twin"]);
  // Escort is not mirrored: its spawns keep the generator's place
  const atk = { kind: "stage", team: 0, index: 0, name: "Red stage 0", x: 130, y: 300, r: 3 };
  assert.equal(zoomTarget(placeTool("foundation.escort", row(ESCORT, "DefenderSpawns", [atk])), [atk], BOUNDS).from, "generator");
});

test("zoomTarget: a route and its checkpoints show the whole map; a view near the edge stays on it", () => {
  const r = zoomTarget(placeTool("foundation.escort", row(ESCORT, "Route")), [], BOUNDS);
  assert.deepEqual(r.view, wholeView(BOUNDS));
  const edge = zoomTarget(placeTool("foundation.duel", row(DUEL, "SpawnA")), [], { x0: 0, y0: 0, x1: 40, y1: 1023 });
  assert.ok(edge.view.x >= 0 && edge.view.y >= 0 && edge.view.x + edge.view.span <= 1024 && edge.view.y + edge.view.span <= 1024);
});

test("tileInView: a pointer on the canvas to the tile under it", () => {
  const view = { x: 100, y: 200, span: 64 };
  const rect = { left: 10, top: 20, width: 640, height: 640 };
  assert.deepEqual(tileInView(view, rect, 10, 20), [100, 200]);
  assert.deepEqual(tileInView(view, rect, 10 + 639, 20 + 639), [163, 263]);
  assert.deepEqual(tileInView(view, rect, 10 + 325, 20 + 15), [132, 201]);
  assert.equal(tileInView(view, rect, 5, 30), null, "off the canvas");
  assert.equal(tileInView(view, null, 5, 30), null);
});

/* ------------------------------------------------------------ the label each placement makes */

test("placeClick: a Duel spawn is a team spawn label, read back by the checklist at once", () => {
  const red = { kind: "spawn", team: 0, name: "Red spawn", x: 200, y: 300, r: 3 };
  const res = placeClick(placeTool("foundation.duel", row(DUEL, "SpawnB", [red])), [red], 399, 300);
  assert.equal(res.done, true, "one click places it");
  assert.deepEqual(res.labels[1], { kind: "spawn", team: 1, name: "Blue spawn", x: 399, y: 300, r: 3 });
  assert.match(res.say, /Blue spawn placed at 399, 300/);
  assert.deepEqual(rows(DUEL, res.labels).map((r) => r.ok), [true, true], "the checklist reads the new label");
});

test("placeClick and placeRect: a CTF base is a rectangle, a click's centred on it; a flag spot is the tile", () => {
  const t = placeTool("foundation.ctf", row(CTF, "BaseA"));
  const click = placeClick(t, [], 150, 300);
  const half = Math.floor(BASE_SIDE / 2);
  assert.deepEqual(click.labels[0], { kind: "base", team: 0, name: "Red base", x: 150 - half, y: 300 - half, w: BASE_SIDE, h: BASE_SIDE, noWeapons: false, noAntiwarp: false, noFlagDrops: false });
  assert.equal(click.done, true);
  const drag = placeRect(placeTool("foundation.ctf", row(CTF, "BaseB")), click.labels, [460, 320, 440, 290]);
  assert.deepEqual([drag.labels[1].x, drag.labels[1].y, drag.labels[1].w, drag.labels[1].h, drag.labels[1].team], [440, 290, 21, 31, 1]);
  assert.deepEqual(rows(CTF, drag.labels).map((r) => [r.key, r.ok]), [["BaseA", true], ["BaseB", true]]);
  // with the other team's base on the map, a click makes one the same size, centred on it
  const red = { kind: "base", team: 0, name: "Red base", x: 120, y: 280, w: 30, h: 21, noWeapons: false, noAntiwarp: false, noFlagDrops: false };
  const blue = placeClick(placeTool("foundation.ctf", row(CTF, "BaseB", [red])), [red], 450, 290).labels[1];
  assert.deepEqual([blue.x, blue.y, blue.w, blue.h], [450 - 14, 290 - 10, 30, 21]);
  const flag = placeClick(placeTool("foundation.ctf", { key: "FlagB", type: "point", label: "Team B's flag" }), [], 470, 300);
  assert.deepEqual(flag.labels[0], { kind: "flagspot", team: 1, index: 1, name: "Blue flag", x: 470, y: 300 });
});

test("placeClick: Hold the base's base has no team, and a mode of several bases keeps placing", () => {
  const one = placeClick(placeTool("foundation.hold-base", row(HOLD, "Base")), [], 300, 220);
  assert.deepEqual([one.labels[0].name, "team" in one.labels[0], one.done], ["Base", false, true]);
  assert.equal(rows(HOLD, one.labels)[0].ok, true);
  const many = placeTool("foundation.hold-base", { key: "Bases", type: "regions", label: "Bases" });
  const first = placeClick(many, [], 200, 300);
  const second = placeClick(many, first.labels, 400, 300);
  assert.deepEqual(second.labels.map((l) => l.name), ["Base 1", "Base 2"]);
  assert.equal(second.done, false, "Done stops it");
});

test("placeClick: an Escort route takes its points in order, a repeat of the last is ignored", () => {
  const t = placeTool("foundation.escort", row(ESCORT, "Route"));
  let labels = [];
  for (const [x, y] of [[120, 300], [200, 260], [200, 260], [320, 340], [480, 300]]) labels = placeClick(t, labels, x, y).labels;
  const route = labels.find((l) => l.kind === "route");
  assert.deepEqual(route.points, [[120, 300], [200, 260], [320, 340], [480, 300]]);
  assert.deepEqual([route.x, route.y, route.w, route.h], [120, 260, 361, 81], "the box it spans");
  assert.equal(labels.length, 1, "one label, a path, as the random map writes it");
  assert.match(row(ESCORT, "Route", labels).say, /4 points, on the map/);
  // a route started a point at a time in the map editor carries on from its points
  const singles = [{ kind: "route", index: 2, name: "Route 2", x: 150, y: 300, r: 0 }, { kind: "route", index: 1, name: "Route 1", x: 110, y: 300, r: 0 }];
  const on = placeClick(t, singles, 190, 300).labels;
  assert.deepEqual(on.find((l) => l.kind === "route").points, [[110, 300], [150, 300], [190, 300]]);
});

test("placeClick: checkpoints are the route's points, clicked on and off; Escort spawns go stage by stage", () => {
  const route = { kind: "route", name: "Escort route", points: [[120, 300], [200, 260], [320, 340], [480, 300]], stops: [], x: 120, y: 260, w: 361, h: 81 };
  const t = placeTool("foundation.escort", { key: "Checkpoints", type: "stops", label: "Checkpoints" });
  let r = placeClick(t, [route], 201, 261);
  assert.deepEqual(r.labels[0].stops, [1]);
  r = placeClick(t, r.labels, 479, 300);
  assert.deepEqual(r.labels[0].stops, [1, 3]);
  r = placeClick(t, r.labels, 200, 260);
  assert.deepEqual(r.labels[0].stops, [3], "clicked again: no longer one");
  const miss = placeClick(t, r.labels, 300, 200);
  assert.equal(miss.labels, r.labels, "nowhere near a point: nothing changes");
  assert.match(miss.say, /one of the route's points/);
  assert.match(placeClick(t, [], 1, 1).say, /Place the route first/);
  // Escort spawns
  const atk = placeTool("foundation.escort", row(ESCORT, "AttackerSpawns"));
  const s0 = placeClick(atk, [route], 125, 300);
  const s1 = placeClick(atk, s0.labels, 210, 280);
  assert.deepEqual(s1.labels.filter((l) => l.kind === "stage").map((l) => [l.name, l.team, l.index]), [["Red stage 0", 0, 0], ["Red stage 1", 0, 1]]);
  assert.equal(row(ESCORT, "AttackerSpawns", s1.labels).ok, true);
});

test("sameLabels: the draft against what the arena has", () => {
  const a = [{ kind: "spawn", team: 0, name: "Red spawn", x: 1, y: 2, r: 3 }];
  assert.ok(sameLabels(a, JSON.parse(JSON.stringify(a))));
  assert.ok(!sameLabels(a, []));
});

/* ------------------------------------------------------------ the map Put on sends */

/** A tiny 8-bit BMP standing in for Continuum's classic tiles.bm2 (the header is what LvlFile reads). */
function bmpStub() {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d; new DataView(b.buffer).setUint32(2, b.length, true);
  new DataView(b.buffer).setUint32(10, 54 + 1024, true); return b;
}
/** A classic map: just tiles, no tileset of its own. */
const classicMap = () => { const g = new Uint8Array(1024 * 1024); g[300 * 1024 + 150] = 1; g[300 * 1024 + 450] = 1; return Lvl.serialize(g, null); };

test("mapWithLabels: the tiles kept, the labels as the map's regions; a classic map needs the classic tiles to keep them on", () => {
  const labels = placeClick(placeTool("foundation.duel", row(DUEL, "SpawnA")), [], 160, 300).labels;
  assert.throws(() => mapWithLabels(classicMap(), labels), /no tileset/);
  const out = mapWithLabels(classicMap(), labels, bmpStub());
  const { grid, prefix } = Lvl.parse(out);
  assert.equal(grid[300 * 1024 + 150], 1);
  assert.equal(grid[300 * 1024 + 450], 1);
  assert.deepEqual(fromRegions(Elvl.regions(prefix)), labels, "read back as the same labels");
  // a map with a tileset keeps it, and needs nothing more
  const again = mapWithLabels(out, [...labels, placeClick(placeTool("foundation.duel", row(DUEL, "SpawnB")), labels, 440, 300).labels[1]]);
  assert.equal(fromRegions(Elvl.regions(Lvl.parse(again).prefix)).length, 2);
});

/* ------------------------------------------------------------ the builder's map */

function kit(over = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const host = new El("div", doc);
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (words, cls = "btn") => { const b = el("button", cls, words); b.type = "button"; return b; };
  const status = () => el("p", "formmsg");
  const say = (m, text, kind = "error") => { m.textContent = text; m.dataset.kind = kind; };
  const sent = [];
  const k = {
    doc, el, button, status, say, arena: "duel-pit", mapName: "duel-pit.lvl", bytes: classicMap(),
    map: { tiles: [150 | (300 << 12) | (1 << 24), 450 | (300 << 12) | (1 << 24)], regions: [] },
    labels: [{ kind: "spawn", team: 0, name: "Red spawn", x: 160, y: 300, r: 3 }],
    classicBmp: async () => bmpStub(),
    putOn: async (bytes, labels) => { sent.push({ bytes, labels }); return { ok: true, pending: false, words: "duel-pit now uses duel-pit.lvl." }; },
    ...over,
  };
  const b = builderMap(host, k);
  return { host, b, sent, doc };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("builderMap: Place it zooms in, says to click the map with Done, and a one-click spot stops by itself", async () => {
  const { host, b } = kit();
  const seen = [];
  b.watch((l) => seen.push(l.length));
  const note = host.querySelector(".ab-placing");
  assert.equal(note.hidden, true);
  assert.equal(b.place("foundation.duel", row(DUEL, "SpawnB", b.labels())), true);
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /Placing Second spawn: click the map\. Tool: Team spawn, Blue\./);
  assert.match(note.textContent, /mirror of the other team's/, "Red's spawn is on the map: its mirror");
  assert.equal(host.querySelector(".ab-bmap").dataset.placing, "point", "the map is marked as placing");
  assert.equal(b.placing().team, 1);
  b.tap(440, 300);
  assert.equal(note.hidden, true, "placed: placing stops");
  assert.equal(b.placing(), null);
  assert.deepEqual(b.labels()[1], { kind: "spawn", team: 1, name: "Blue spawn", x: 440, y: 300, r: 3 });
  assert.ok(seen.includes(2), "the checklists heard of it at once");
  assert.ok(b.dirty());
  const draft = host.querySelector(".ab-draft");
  assert.equal(draft.hidden, false);
  assert.match(draft.textContent, /duel-pit keeps its map until you put this one on/);
  assert.ok(draft.button("Put on duel-pit") && draft.button("Discard changes"));
  assert.equal(b.place("foundation.base-duel", { key: "BaseA", type: "region" }), false, "a spot the labels don't hold");
});

test("builderMap: a route goes on point by point; Undo takes the last back, Done stops", async () => {
  const { host, b } = kit({ labels: [] });
  b.place("foundation.escort", row(ESCORT, "Route"));
  const note = host.querySelector(".ab-placing");
  b.tap(120, 300); b.tap(200, 260); b.tap(320, 340);
  assert.deepEqual(b.labels()[0].points, [[120, 300], [200, 260], [320, 340]]);
  assert.match(note.textContent, /Route point 3 at 320, 340/);
  await note.button("Undo").click();
  assert.deepEqual(b.labels()[0].points, [[120, 300], [200, 260]]);
  await note.button("Done").click();
  assert.equal(note.hidden, true);
  assert.match(host.textContent, /Placed\. Put on sends it to duel-pit\./, "said under the map");
});

test("builderMap: a click on the canvas places at the tile under the pointer", async () => {
  const { host, b } = kit();
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  const canvas = host.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 640 });
  const t = zoomTarget(placeTool("foundation.duel", row(DUEL, "SpawnB", b.labels())), b.labels(), mapBounds([150 | (300 << 12), 450 | (300 << 12)]));
  await canvas.fire("click", { clientX: 320, clientY: 320 });
  const placed = b.labels()[1];
  assert.deepEqual([placed.x, placed.y], [t.view.x + t.view.span / 2, t.view.y + t.view.span / 2]);
});

test("builderMap: Discard drops the draft; Put on sends the labelled map and the draft is the arena's", async () => {
  const { host, b, sent } = kit();
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const draft = host.querySelector(".ab-draft");
  await draft.button("Discard changes").click();
  assert.equal(b.labels().length, 1);
  assert.ok(!b.dirty());
  assert.equal(draft.hidden, true);
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  await draft.button("Put on duel-pit").click();
  await settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(fromRegions(Elvl.regions(Lvl.parse(sent[0].bytes).prefix)), b.labels(), "the map with the placed label, on the classic tiles");
  assert.ok(!b.dirty(), "the arena has it now");
  assert.equal(draft.hidden, true);
  assert.match(host.textContent, /duel-pit now uses duel-pit\.lvl\./);
});

test("builderMap: a refused Put on keeps the draft and says why; an arena on the zone's map is asked first", async () => {
  const { host, b, sent } = kit({
    putOn: async () => ({ ok: false, words: "duel-pit kept its map: The zone refused." }),
  });
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const draft = host.querySelector(".ab-draft");
  await draft.button("Put on duel-pit").click();
  await settle();
  assert.ok(b.dirty());
  assert.match(host.textContent, /The zone refused/);
  // the zone's own map: Put on gives the arena a copy of its own, said first
  const two = kit({ putOn: async (bytes) => { sent.push(bytes); return { ok: true, pending: true, words: "duel-pit.lvl is pending until duel-pit is empty, then it goes in." }; } });
  two.b.askOwnCopy("duel-pit plays Test Zone's own map, which the zone's other arenas share.");
  two.b.place("foundation.duel", row(DUEL, "SpawnB", two.b.labels()));
  two.b.tap(440, 300);
  const d2 = two.host.querySelector(".ab-draft");
  await d2.button("Put on duel-pit").click();
  await settle();
  assert.equal(sent.length, 0, "nothing sent yet");
  assert.match(d2.textContent, /plays Test Zone's own map/);
  await d2.querySelector(".ab-confirm").button("Put on duel-pit").click();
  await settle();
  assert.equal(sent.length, 1);
  assert.match(two.host.textContent, /pending until duel-pit is empty/);
});

/* ------------------------------------------------------------ review fixes (website#502) */

test("builderMap: Put on waits until what the arena has is known (ready), so the own-copy question can't be skipped", async () => {
  const { host, b, sent } = kit({ ready: false });
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const put = host.querySelector(".ab-draft").button("Put on duel-pit");
  assert.equal(put.disabled, true, "disabled while arena_content is read");
  await put.click();
  await settle();
  assert.equal(sent.length, 0, "nothing sent before ready");
  b.askOwnCopy("duel-pit plays Test Zone's own map.");
  b.ready();
  assert.equal(put.disabled, false);
  await put.click();
  await settle();
  assert.equal(sent.length, 0, "the own-copy question comes first");
  assert.match(host.textContent, /plays Test Zone's own map/);
});

test("builderMap: a map pending from elsewhere holds Place it and Put on, and lets go", async () => {
  const { host, b, sent } = kit();
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  b.hold("other.lvl is waiting to go on duel-pit once it's empty.");
  const put = host.querySelector(".ab-draft").button("Put on duel-pit");
  assert.equal(put.disabled, true);
  await put.click();
  await settle();
  assert.equal(sent.length, 0, "a Put on would replace the pending map unseen");
  assert.equal(b.place("foundation.duel", row(DUEL, "SpawnA", [])), true, "Place it is handled");
  assert.equal(b.placing(), null, "but nothing is placed");
  assert.equal(host.querySelector(".ab-placing").hidden, true);
  assert.match(host.textContent, /other\.lvl is waiting to go on duel-pit/);
  b.hold("");
  assert.equal(put.disabled, false);
  await put.click();
  await settle();
  assert.equal(sent.length, 1);
});

test("builderMap: Put on checks the arena's map first and sends nothing when it changed elsewhere", async () => {
  let why = "duel-pit's map has changed since this page read it. Load it first: a Put on from here would undo that change.";
  const { host, b, sent } = kit({ check: async () => why });
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const put = host.querySelector(".ab-draft").button("Put on duel-pit");
  await put.click();
  await settle();
  assert.equal(sent.length, 0);
  assert.ok(b.dirty(), "the draft stays");
  assert.match(host.textContent, /would undo that change/);
  why = "";
  await put.click();
  await settle();
  assert.equal(sent.length, 1);
});

test("builderMap: a map changed elsewhere is loaded at once with no draft, and asked first over one", async () => {
  const { host, b } = kit();
  const next = { bytes: classicMap(), map: { tiles: [10 | (10 << 12) | (1 << 24)], regions: [] }, labels: [], name: "new.lvl" };
  b.offerReload(next, "duel-pit's map has changed since this page read it.");
  assert.deepEqual(b.labels(), [], "no draft: the arena's map now");
  assert.equal(b.bytes(), next.bytes);
  assert.match(host.textContent, /new\.lvl · the map with its labels/);
  // over a draft: asked
  b.place("foundation.duel", row(DUEL, "SpawnA", []));
  b.tap(160, 300);
  const again = { ...next, labels: [{ kind: "spawn", team: 1, name: "Blue spawn", x: 440, y: 300, r: 3 }] };
  b.offerReload(again, "duel-pit's map has changed since this page read it.");
  assert.ok(b.dirty(), "the draft stays until the player says");
  const ask = host.querySelector(".ab-reload");
  assert.match(ask.textContent, /The changes on this page aren't on it/);
  await ask.button("Keep my changes for now").click();
  assert.ok(b.dirty());
  // kept over this very map: coming back to the page doesn't ask again; a Put on does (`ask`)
  assert.equal(b.offerReload(again, "duel-pit's map has changed since this page read it."), false);
  assert.equal(host.querySelector(".ab-reload").children.length, 0, "not asked again for the same map");
  b.offerReload(again, "duel-pit's map has changed since this page read it.", true);
  await host.querySelector(".ab-reload").button("Load it").click();
  assert.ok(!b.dirty());
  assert.deepEqual(b.labels(), again.labels);
});

test("builderMap: a map loaded here is told to the page (its name for the next Put on, and Download)", () => {
  const loaded = [];
  const { b } = kit({ onLoad: (n) => loaded.push(n.name) });
  const next = { bytes: classicMap(), map: { tiles: [10 | (10 << 12) | (1 << 24)], regions: [] }, labels: [], name: "new.lvl" };
  assert.equal(b.offerReload(next, "changed."), true);
  assert.deepEqual(loaded, ["new.lvl"]);
});

test("spawnChanges: only the spawns added or moved, named in words; the rest are not touched or reset", () => {
  const red = { kind: "spawn", team: 0, name: "Red spawn", x: 160, y: 300, r: 3 };
  const blue = { kind: "spawn", team: 1, name: "Blue spawn", x: 440, y: 300, r: 3 };
  const base = { kind: "base", team: 0, name: "Red base", x: 100, y: 290, w: 9, h: 9 };
  assert.deepEqual(spawnChanges([red], [red, base]), { settings: {}, names: [] }, "a base Put on touches no spawn");
  assert.deepEqual(spawnChanges([red], [red, blue]), { settings: { "Spawn:Team1-X": "440", "Spawn:Team1-Y": "300", "Spawn:Team1-Radius": "3" }, names: ["Blue spawn"] });
  assert.deepEqual(spawnChanges([red], [{ ...red, x: 170 }]).settings, { "Spawn:Team0-X": "170" }, "moved: just what changed");
  assert.deepEqual(spawnChanges([red, blue], [blue]), { settings: {}, names: [] }, "a spawn taken off is not reset");
  const flag = { kind: "flagspawn", name: "Flags", x: 512, y: 512, r: 40 };
  assert.deepEqual(spawnChanges([], [flag]).names, ["flag spawn area"]);
  assert.equal(spawnName("Soccer:SpawnX1"), "ball 2 spawn");
  assert.equal(spawnName("Spawn:Team2-Radius"), "Green spawn");
});

test("builderMap: a drag the browser cancels, or one left without a click, is never placed by the next tap", async () => {
  const labels = [{ kind: "base", team: 0, name: "Red base", x: 100, y: 290, w: 9, h: 9, noWeapons: false, noAntiwarp: false, noFlagDrops: false }];
  const { host, b } = kit({ labels });
  b.place("foundation.ctf", row(CTF, "BaseB", labels));
  const fig = host.querySelector(".ab-bmap");
  assert.equal(fig.dataset.placing, "rect", "a rect tool: the map takes the finger (touch-action: none)");
  const canvas = host.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 640 });
  await canvas.fire("pointerdown", { clientX: 100, clientY: 100, pointerId: 1 });
  await canvas.fire("pointermove", { clientX: 300, clientY: 300, pointerId: 1 });
  await canvas.fire("pointercancel", { pointerId: 1 });
  await canvas.fire("click", { clientX: 320, clientY: 320 });
  const one = b.labels().find((l) => l.kind === "base" && l.team === 1);
  assert.equal(one.w, 9, "a click's base, the twin's size, not the cancelled rectangle");
  // a drag that got no click: the next pointerdown forgets it
  await host.querySelector(".ab-draft").button("Discard changes").click();
  b.place("foundation.ctf", row(CTF, "BaseB", labels));
  await canvas.fire("pointerdown", { clientX: 100, clientY: 100, pointerId: 2 });
  await canvas.fire("pointermove", { clientX: 300, clientY: 300, pointerId: 2 });
  await canvas.fire("pointerdown", { clientX: 320, clientY: 320, pointerId: 3 });
  await canvas.fire("click", { clientX: 320, clientY: 320 });
  assert.equal(b.labels().find((l) => l.kind === "base" && l.team === 1).w, 9);
});

test("builderMap: the keyboard places too: arrows move the cursor from where the spot belongs, Enter places", async () => {
  const { host, b } = kit();
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  const canvas = host.querySelector(".ab-map");
  assert.equal(canvas.getAttribute("tabindex"), "0", "the map takes focus while placing");
  const t = zoomTarget(placeTool("foundation.duel", row(DUEL, "SpawnB", b.labels())), b.labels(), mapBounds([150 | (300 << 12), 450 | (300 << 12)]));
  await canvas.fire("keydown", { key: "ArrowRight" });
  await canvas.fire("keydown", { key: "ArrowRight", shiftKey: true });
  await canvas.fire("keydown", { key: "ArrowUp" });
  assert.match(canvas.getAttribute("aria-label"), new RegExp(`cursor is at tile ${t.x + 9}, ${t.y - 1}`));
  await canvas.fire("keydown", { key: "Enter" });
  assert.deepEqual([b.labels()[1].x, b.labels()[1].y], [t.x + 9, t.y - 1]);
  assert.equal(b.placing(), null);
  assert.equal(canvas.getAttribute("tabindex"), "-1");
});

test("nameSpots: names near each other don't overlap, and none runs off the canvas", () => {
  const labels = [
    { kind: "base", team: 1, name: "Blue base", x: 950, y: 290, w: 60, h: 20 },
    { kind: "spawn", team: 1, name: "Blue spawn", x: 1000, y: 300, r: 3 },
    { kind: "flagspot", team: 1, name: "Blue flag", x: 990, y: 302 },
  ];
  const W = 768, s = W / 1024;
  const spots = nameSpots(labels, s, 0, 0, W, (t) => t.length * 7, 14);
  assert.equal(spots.length, 3);
  for (const n of spots) assert.ok(n.x >= 2 && n.x + n.w <= W - 2 && n.y >= 2 && n.y + n.h <= W - 2, `${n.label.name} on the canvas`);
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
    const a = spots[i], c = spots[j];
    const apart = a.x + a.w <= c.x || c.x + c.w <= a.x || a.y + a.h <= c.y || c.y + c.h <= a.y;
    assert.ok(apart, `${a.label.name} and ${c.label.name} apart`);
  }
  // on a high-density canvas (768 drawn in 440 CSS px) a name by the edge keeps clear of the frame:
  // its outline and some air, in the canvas's own pixels
  const dpr = 768 / 440;
  const edge = nameSpots([{ kind: "flagspot", team: 1, name: "Blue flag", x: 1022, y: 302 }], s, 0, 0, W, (t) => t.length * 7 * dpr, 14 * dpr, dpr);
  assert.ok(edge[0].x + edge[0].w <= W - 6 * dpr && edge[0].x >= 6 * dpr, "inside the frame with room to spare");
  // zoomed in elsewhere: a label off the canvas gets no name pulled to its edge
  const off = nameSpots([{ kind: "spawn", team: 0, name: "Red spawn", x: 10, y: 10, r: 3 }], 8, -4000, -4000, W, (t) => t.length * 7, 14);
  assert.deepEqual(off, []);
});

/* ------------------------------------------------------------ a whole new map as a draft (website#477) */

/** A random map for CTF and Duel, as My arenas' Random map makes it: { bytes, map, labels, name }. */
function randomDraft(seed = 11) {
  const g = forModes(seed, ["foundation.ctf", "foundation.duel"]);
  const bytes = Lvl.serialize(g.grid, null);
  return { g, next: { bytes, map: mapOf(bytes), labels: g.labels, name: "Random map", words: "A random map for Capture the flag and Duel." } };
}

test("builderMap: a new map is a draft with its labels; Put on sends its tiles with them, and it is the arena's", async () => {
  const { host, b, sent } = kit();
  const arenaBytes = b.bytes();
  const { g, next } = randomDraft();
  b.draftMap(next);
  assert.ok(b.dirty(), "a new map, not on the arena");
  assert.deepEqual(b.labels(), g.labels);
  assert.equal(b.bytes(), arenaBytes, "bytes() stays the arena's map until Put on");
  const draft = host.querySelector(".ab-draft");
  assert.equal(draft.hidden, false);
  assert.match(draft.textContent, /Random map is a new map here, not on duel-pit\. duel-pit keeps its map until you put this one on\./);
  assert.match(host.querySelector("figcaption").textContent, /Random map · a new map, not on duel-pit yet/);
  assert.match(host.textContent, /A random map for Capture the flag and Duel\./);
  await draft.button("Put on duel-pit").click();
  await settle();
  assert.equal(sent.length, 1);
  const { grid, prefix } = Lvl.parse(sent[0].bytes);
  assert.equal(Buffer.compare(Buffer.from(grid), Buffer.from(g.grid)), 0, "the new map's tiles");
  assert.deepEqual(fromRegions(Elvl.regions(prefix)), g.labels, "with its labels");
  assert.ok(!b.dirty(), "the arena has it now");
  assert.equal(b.bytes(), sent[0].bytes);
  assert.equal(host.querySelector("figcaption").textContent, "duel-pit.lvl · the map with its labels", "under the arena's file name");
});

test("builderMap: Discard on a new map goes back to the arena's map and labels", async () => {
  const { host, b, sent } = kit();
  const before = b.labels();
  b.draftMap(randomDraft().next);
  await host.querySelector(".ab-draft").button("Discard changes").click();
  assert.ok(!b.dirty());
  assert.deepEqual(b.labels(), before);
  assert.deepEqual(b.shown().tiles, [150 | (300 << 12) | (1 << 24), 450 | (300 << 12) | (1 << 24)], "the arena's tiles drawn again");
  assert.match(host.querySelector("figcaption").textContent, /duel-pit\.lvl · the map with its labels/);
  assert.equal(sent.length, 0);
});

test("builderMap: a new map over changes here asks first", async () => {
  const { host, b } = kit();
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const mine = b.labels();
  const { g, next } = randomDraft();
  b.draftMap(next);
  const ask = host.querySelector(".ab-reload");
  assert.match(ask.textContent, /A new map here replaces the changes on this page, which aren't on duel-pit\./);
  assert.deepEqual(b.labels(), mine, "nothing replaced yet");
  await ask.button("Keep my changes").click();
  assert.deepEqual(b.labels(), mine);
  b.draftMap(next);
  await host.querySelector(".ab-reload").button("Use the new map").click();
  assert.deepEqual(b.labels(), g.labels);
});

test("builderMap: the arena's map changing elsewhere over a new map asks first, and Load it drops the new map", async () => {
  const { host, b } = kit();
  b.draftMap(randomDraft().next);
  const other = { bytes: classicMap(), map: { tiles: [10 | (10 << 12) | (1 << 24)], regions: [] }, labels: [], name: "other.lvl" };
  assert.equal(b.offerReload(other, "changed."), false, "asked: the new map is a change here");
  await host.querySelector(".ab-reload").button("Load it").click();
  assert.ok(!b.dirty());
  assert.match(host.querySelector("figcaption").textContent, /other\.lvl · the map with its labels/);
  // and Discard after that is the arena's map, not the dropped new one
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  await host.querySelector(".ab-draft").button("Discard changes").click();
  assert.match(host.querySelector("figcaption").textContent, /other\.lvl · the map with its labels/);
  assert.equal(b.shown(), other.map, "the arena's map now, not the dropped new one");
});

test("builderMap: a new map is a change even when its labels are the arena's", () => {
  const { host, b } = kit();
  const { next } = randomDraft();
  b.draftMap({ ...next, labels: b.labels() });
  assert.ok(b.dirty(), "new tiles, the same labels: still not on the arena");
  assert.equal(host.querySelector(".ab-draft").hidden, false);
});

test("builderMap: Discard on a new map after the arena's map changed goes back to the arena's new map", async () => {
  const { host, b } = kit();
  const other = { bytes: classicMap(), map: { tiles: [10 | (10 << 12) | (1 << 24)], regions: [] }, labels: [], name: "other.lvl" };
  assert.equal(b.offerReload(other, "changed."), true, "no draft: loaded at once");
  b.draftMap(randomDraft().next);
  await host.querySelector(".ab-draft").button("Discard changes").click();
  assert.equal(b.shown(), other.map);
  assert.match(host.querySelector("figcaption").textContent, /other\.lvl · the map with its labels/);
});

/* ------------------------------------------- a Put on under way keeps its draft (website#503 review) */

/** A builder whose putOn (or check) waits on a gate the test opens. */
function heldKit(which = "putOn") {
  const gate = {};
  const sent = [];
  const over = which === "putOn"
    ? { putOn: async (bytes, labels, before, how) => { sent.push({ bytes, labels, how }); await new Promise((r) => { gate.open = r; }); return { ok: true, pending: false, words: "duel-pit now uses duel-pit.lvl." }; } }
    : { check: async () => { await new Promise((r) => { gate.open = r; }); return ""; },
        putOn: async (bytes, labels, before, how) => { sent.push({ bytes, labels, how }); return { ok: true, pending: false, words: "duel-pit now uses duel-pit.lvl." }; } };
  return { ...kit(over), gate, sentHeld: sent };
}

test("builderMap: a new map made while a Put on is sending is refused, and the Put on settles only what it sent", async () => {
  const { host, b, gate, sentHeld } = heldKit("putOn");
  const first = randomDraft(11), second = randomDraft(29);
  b.draftMap(first.next);
  const going = host.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 20 && !gate.open; i++) await settle();
  assert.ok(gate.open, "the Put on is sending");
  assert.equal(sentHeld[0].how.whole, true, "a whole new map, said to putOn");
  assert.equal(b.draftMap(second.next), null, "refused while sending");
  assert.match(host.textContent, /A Put on to duel-pit is under way: make a new map once it's done\./);
  assert.deepEqual(b.labels(), first.g.labels, "the draft on show is still the one being sent");
  gate.open();
  await going; await settle();
  assert.ok(!b.dirty(), "what was sent is the arena's");
  const { grid } = Lvl.parse(b.bytes());
  assert.equal(Buffer.compare(Buffer.from(grid), Buffer.from(first.g.grid)), 0, "the arena's bytes are the sent map's tiles");
  assert.equal(b.shown(), first.next.map, "and the map drawn is that one");
  assert.equal(host.querySelector("figcaption").textContent, "duel-pit.lvl · the map with its labels");
});

test("builderMap: while Put on waits on its check, a new map is refused too, and nothing else is sent", async () => {
  const { host, b, gate, sentHeld } = heldKit("check");
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const mine = b.labels();
  const going = host.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 20 && !gate.open; i++) await settle();
  assert.equal(b.draftMap(randomDraft().next), null);
  gate.open();
  await going; await settle();
  assert.equal(sentHeld.length, 1);
  assert.deepEqual(sentHeld[0].labels, mine, "the labels Put on was pressed for");
  assert.equal(sentHeld[0].how.whole, false, "not a new map");
  assert.deepEqual(fromRegions(Elvl.regions(Lvl.parse(sentHeld[0].bytes).prefix)), mine);
});

test("builderMap: Use the new map, asked before a Put on began, waits for it", async () => {
  const { host, b, gate } = heldKit("putOn");
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  b.draftMap(randomDraft().next); // asks first: changes here
  const use = host.querySelector(".ab-reload").button("Use the new map");
  const going = host.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 20 && !gate.open; i++) await settle();
  const mine = b.labels();
  await use.click();
  assert.deepEqual(b.labels(), mine, "not swapped mid-send");
  gate.open();
  await going; await settle();
  assert.ok(!b.dirty());
});

test("builderMap: a new map's draft says Put on moves the game modes' spots to it", () => {
  const { host, b } = kit();
  b.draftMap(randomDraft().next);
  assert.match(host.querySelector(".ab-draft").textContent, /Put on also moves the game modes' spots to this map's\./);
});

test("builderMap: Load it while a Put on is sending waits, so what is drawn stays what was sent", async () => {
  const { host, b, gate, sentHeld } = heldKit("check");
  const first = randomDraft(11);
  b.draftMap(first.next);
  const going = host.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 20 && !gate.open; i++) await settle();
  const other = { bytes: classicMap(), map: { tiles: [10 | (10 << 12) | (1 << 24)], regions: [] }, labels: [], name: "other.lvl" };
  b.offerReload(other, "changed.");
  await host.querySelector(".ab-reload").button("Load it").click();
  assert.match(host.textContent, /A Put on to duel-pit is under way: load the arena's map once it's done\./);
  assert.equal(b.shown(), first.next.map, "not loaded over the send");
  gate.open();
  await going; await settle();
  const { grid } = Lvl.parse(sentHeld[0].bytes);
  assert.equal(Buffer.compare(Buffer.from(grid), Buffer.from(first.g.grid)), 0, "the random map was sent");
  assert.equal(b.shown(), first.next.map);
  assert.ok(!b.dirty());
});

test("builderMap: a new map that can't go on as it is (a route over Escort's limit) holds Put on, in words (website#503)", async () => {
  const { host, b, sent } = kit();
  const { next } = randomDraft(11);
  b.draftMap({ ...next, blocked: "Its escort route has 70 points: the zone would refuse it. Make another map before Put on." });
  const put = host.querySelector(".ab-draft").button("Put on duel-pit");
  assert.equal(put.disabled, true);
  assert.equal(host.querySelector(".ab-wait").textContent, "Its escort route has 70 points: the zone would refuse it. Make another map before Put on.");
  assert.equal(host.querySelector(".ab-wait").hidden, false);
  await put.click();
  await settle();
  assert.equal(sent.length, 0);
  // Discarded, then another map, one that can: Put on is free
  await host.querySelector(".ab-draft").button("Discard changes").click();
  await settle();
  assert.equal(b.draftMap(randomDraft(29).next), true);
  assert.equal(host.querySelector(".ab-draft").button("Put on duel-pit").disabled, false);
  assert.equal(host.querySelector(".ab-wait").hidden, true);
});

test("builderMap: Put on waits while a settings write runs, and while this page's own map is pending (website#503)", async () => {
  const { host, b, sent } = kit();
  b.draftMap(randomDraft(11).next);
  const put = () => host.querySelector(".ab-draft").button("Put on duel-pit");
  const done = b.writing(), done2 = b.writing();
  assert.equal(put().disabled, true);
  assert.match(host.querySelector(".ab-wait").textContent, /Saving the game modes' spots on duel-pit… Put on waits for it\./);
  await put().click();
  await settle();
  assert.equal(sent.length, 0);
  done(); done();
  assert.equal(put().disabled, true, "until every write is done");
  done2();
  assert.equal(put().disabled, false);
  b.wait("new.lvl is waiting to go on duel-pit once it's empty.");
  assert.equal(put().disabled, true);
  assert.equal(host.querySelector(".ab-wait").textContent, "new.lvl is waiting to go on duel-pit once it's empty.");
  b.wait("");
  assert.equal(put().disabled, false);
});

test("builderMap: offer shows one action; its words replace it once done (website#503)", async () => {
  const { host, b } = kit();
  let runs = 0;
  b.offer("Spots may be the old map's.", "Move the modes' spots to the new map", async () => { runs++; return "Moved."; });
  const box = host.querySelector(".ab-offer");
  assert.match(box.textContent, /Spots may be the old map's\./);
  await box.button("Move the modes' spots to the new map").click();
  await settle();
  assert.equal(runs, 1);
  assert.equal(box.children.length, 0);
  assert.match(host.textContent, /Moved\./);
  b.offer("Again.", "Go", async () => { throw new Error("the zone didn't answer"); });
  await box.button("Go").click();
  await settle();
  assert.match(host.textContent, /Nothing was moved: the zone didn't answer\./);
  b.offer("Once more.", "Go", async () => "");
  b.offer("");
  assert.equal(box.children.length, 0, "offer(\"\") takes it away");
});

test("builderMap: a Put on that waits asks nothing first, not even about the arena's own copy (website#503)", async () => {
  const { host, b, sent } = kit();
  b.askOwnCopy("duel-pit plays the zone's map: Put on gives it a copy of its own.");
  b.draftMap({ ...randomDraft(11).next, blocked: "Its escort route has 70 points: the zone would refuse it. Make another map before Put on." });
  await host.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle();
  assert.equal(host.querySelector(".ab-confirm").children.length, 0, "no question over a Put on that can't go");
  assert.equal(sent.length, 0);
});
