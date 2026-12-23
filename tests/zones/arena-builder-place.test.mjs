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
  sameLabels, mapWithLabels, builderMap, BASE_SIDE,
} from "../../static/arena-builder/place.js";
import { modeChecklist } from "../../static/arena-builder/modes.js";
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
  assert.equal(host.querySelector(".ab-bmap").dataset.placing, "", "the map is marked as placing");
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
  const offer = { shown: 0, box: new El("div", { createElement: () => null }), show() { this.shown++; } };
  const { host, b, sent } = kit({
    putOn: async () => ({ ok: false, words: "duel-pit kept its map: The zone refused." }),
    restartOffer: offer,
  });
  b.place("foundation.duel", row(DUEL, "SpawnB", b.labels()));
  b.tap(440, 300);
  const draft = host.querySelector(".ab-draft");
  await draft.button("Put on duel-pit").click();
  await settle();
  assert.ok(b.dirty());
  assert.match(host.textContent, /The zone refused/);
  assert.equal(offer.shown, 0);
  // the zone's own map: Put on gives the arena a copy of its own, said first
  const two = kit({ restartOffer: offer, putOn: async (bytes) => { sent.push(bytes); return { ok: true, pending: true, words: "duel-pit.lvl is pending until duel-pit is empty, then it goes in." }; } });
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
  assert.equal(offer.shown, 1, "pending: the restart offer");
  assert.match(two.host.textContent, /pending until duel-pit is empty/);
});
