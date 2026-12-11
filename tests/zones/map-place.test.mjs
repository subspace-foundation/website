// Unit tests for placing map-bound settings on an arena's map (static/map-place.js), shared by the
// zone-wide Features form and an arena owner's feature form: rectangles as zone-link's "Owner
// feature settings" writes them, paths (length, walls under them), regions, reading a map, and
// telling a click from a drag. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El } from "./dom.mjs";
import { Elvl } from "../../static/map/elvl.js";
import {
  MAP_BOUND, mapHint, clickText, isRectText, parseRect, rectText, rectWords, tileOf, pathLength, lineTiles,
  wallSet, pathWalls, pathWords, regionAt, fromB64, mapOf, readMap, listenForPlacing,
  stagedNames, stagedText, stagedAddRect, stagedNextStage, parseStaged, stagedWords,
  stopsShown, stopsStored, stopsProblem, stopsWords, endsAtLastPoint, lastPointOf,
} from "../../static/map-place.js";
import * as features from "../../static/zone-features.js";

test("the zone-wide form uses these same helpers", () => {
  assert.equal(features.MAP_BOUND, MAP_BOUND);
  assert.equal(features.mapHint, mapHint);
  assert.equal(features.clickText, clickText);
});

test("a rectangle is read only as the spec writes it, and written top left first", () => {
  assert.deepEqual(parseRect("rect:0,0,1023,1023"), [0, 0, 1023, 1023]);
  assert.deepEqual(parseRect("rect:5,6,5,6"), [5, 6, 5, 6], "one tile");
  for (const bad of ["rect:6,0,5,0", "rect:0,6,0,5", "rect:1,2,3", "rect:1,2,3,4,5", "rect: 1,2,3,4", "rect:01,2,3,4",
    "rect:1,2,3,1024", "RECT:1,2,3,4", "rect:-1,2,3,4", "rect:1.5,2,3,4", "North Base", ""]) {
    assert.equal(parseRect(bad), null, bad);
  }
  assert.equal(isRectText(" rect:1"), true);
  assert.equal(isRectText("North Base"), false);
  assert.equal(rectText(30, 40, 10, 20), "rect:10,20,30,40");
  assert.equal(rectText(-5, 2000, 3, 3), "rect:0,3,3,1023", "clamped to the map");
  assert.equal(rectWords([10, 20, 30, 40]), "tiles 10, 20 to 30, 40 (21 × 21)");
  assert.match(mapHint({ type: "region" }, { rect: true }), /drag a rectangle/);
  assert.doesNotMatch(mapHint({ type: "region" }), /rectangle/, "the zone-wide form's regions are the map's own");
  for (const t of MAP_BOUND) assert.ok(mapHint({ type: t }), t);
});

test("a path's length, the tiles of its legs, and the walls under it", () => {
  assert.equal(pathLength([[0, 0], [3, 4], [3, 10]]), 11);
  assert.equal(pathLength([[1, 1]]), 0);
  assert.deepEqual(lineTiles([0, 0], [3, 0]), [[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.deepEqual(lineTiles([2, 2], [0, 0]), [[2, 2], [1, 1], [0, 0]]);
  assert.equal(lineTiles([0, 0], [5, 3]).length, 6, "one tile a step along the longer side");
  const walls = new Set([0 * 1024 + 2, 5 * 1024 + 9]);
  assert.deepEqual(pathWalls([[0, 0], [4, 0], [4, 5], [9, 5]], walls), [[2, 0], [9, 5]]);
  assert.deepEqual(pathWalls([[0, 0], [2, 0], [0, 0]], walls), [[2, 0]], "each wall tile once");
  assert.deepEqual(pathWalls([[0, 0], [4, 0]], null), []);
  assert.equal(pathWords([[0, 0], [4, 0]], walls), "2 points, 4 tiles long. It crosses 1 wall tile, first at 2, 0: ships can't fly through.");
  assert.equal(pathWords([[0, 1], [4, 1]], walls), "2 points, 4 tiles long.");
  assert.equal(pathWords([[0, 1]]), "1 point, 0 tiles long.");
  assert.equal(pathWords([]), "");
});

test("a map's walls and regions are read from its .lvl, base64 as get_map sends it", async () => {
  const bmp = new Uint8Array(54 + 1024 + 4); bmp[0] = 0x42; bmp[1] = 0x4d;
  new DataView(bmp.buffer).setUint32(2, bmp.length, true);
  new DataView(bmp.buffer).setUint32(10, 54 + 1024, true);
  const prefix = Elvl.withRegions(null, [{ name: "Gate", tiles: Elvl.rect(10, 20, 2, 2) }], { bmp });
  const tile = (x, y, t) => { const v = (x | (y << 12) | (t << 24)) >>> 0; return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]; };
  const raw = new Uint8Array([...prefix, ...tile(7, 8, 1), ...tile(9, 9, 170)]);
  const m = mapOf(raw);
  assert.deepEqual([...m.walls], [8 * 1024 + 7], "a wall; a flag is not one");
  assert.equal(regionAt(m, 11, 21), "Gate");
  assert.equal(regionAt(m, 12, 21), "");
  assert.equal(mapOf(new Uint8Array([1, 2, 3])), null);
  const b64 = Buffer.from(raw).toString("base64");
  assert.deepEqual(fromB64(b64), raw);
  assert.equal(fromB64("%%%"), null);
  assert.equal(fromB64(7), null);
  const asked = [];
  const ask = async (op, args) => { asked.push([op, args]); return { ok: true, data: { ok: { map: { data: b64 } } } }; };
  const { map } = await readMap(ask, "duel");
  assert.deepEqual(asked, [["get_map", { arena: "duel" }]]);
  assert.equal(regionAt(map, 10, 20), "Gate");
  const refused = await readMap(async () => ({ ok: false, error: { code: "zone_error" } }), "duel");
  assert.equal(refused.map, null);
  assert.equal(refused.r.ok, false);
});

test("a click picks a tile; a drag across tiles draws a rectangle only where the field takes one", async () => {
  const canvas = new El("canvas", {});
  canvas.getBoundingClientRect = () => ({ left: 100, top: 50, width: 512, height: 512 });
  assert.deepEqual(tileOf(canvas, { clientX: 100, clientY: 50 }), [0, 0]);
  assert.deepEqual(tileOf(canvas, { clientX: 356, clientY: 306 }), [512, 512], "half size: two tiles a pixel");
  assert.deepEqual(tileOf(canvas, { clientX: 9999, clientY: -9 }), [1023, 0], "clamped");
  assert.equal(tileOf(new El("canvas", {}), { clientX: 1, clientY: 1 }), null, "nothing to measure");
  const got = [];
  let rect = true;
  listenForPlacing(canvas, {
    canDrag: () => rect,
    onTile: (x, y) => got.push(["tile", x, y]),
    onRect: (t) => got.push(["rect", t]),
    onDrag: (r) => got.push(["drag", r]),
  });
  const at = (x, y) => ({ clientX: 100 + x / 2, clientY: 50 + y / 2 });
  await canvas.fire("pointerdown", at(10, 10));
  await canvas.fire("click", at(10, 10));
  await canvas.fire("pointerdown", at(40, 60));
  await canvas.fire("pointermove", at(20, 30));
  await canvas.fire("click", at(20, 30));
  rect = false;
  await canvas.fire("pointerdown", at(40, 60));
  await canvas.fire("click", at(20, 30));
  assert.deepEqual(got, [
    ["drag", null], ["tile", 10, 10],
    ["drag", [20, 30, 40, 60]], ["drag", null], ["rect", "rect:20,30,40,60"],
    ["drag", null], ["tile", 20, 30],
  ]);
});

test("a click is a click though its pointerdown and click land on different tiles", async () => {
  // At two tiles a pixel, a pointerdown at a fractional pixel and the click at the whole pixel are
  // tiles apart; only a press that moves 3 pixels or more is a drag.
  const canvas = new El("canvas", {});
  canvas.getBoundingClientRect = () => ({ left: 100, top: 50, width: 512, height: 512 });
  const got = [];
  listenForPlacing(canvas, {
    canDrag: () => true,
    onTile: (x, y) => got.push(["tile", x, y]),
    onRect: (t) => got.push(["rect", t]),
    onDrag: (r) => got.push(["drag", r]),
  });
  await canvas.fire("pointerdown", { clientX: 260.6, clientY: 300.7 });
  await canvas.fire("click", { clientX: 261, clientY: 301 });
  await canvas.fire("pointerdown", { clientX: 260, clientY: 300 });
  await canvas.fire("pointermove", { clientX: 261.5, clientY: 301 });
  await canvas.fire("click", { clientX: 262, clientY: 301 });
  await canvas.fire("pointerdown", { clientX: 260, clientY: 300 });
  await canvas.fire("pointermove", { clientX: 265, clientY: 300 });
  await canvas.fire("click", { clientX: 270, clientY: 310 });
  assert.deepEqual(got, [
    ["drag", null], ["tile", 322, 502],
    ["drag", null], ["tile", 324, 502],
    ["drag", [320, 500, 330, 500]], ["drag", null], ["rect", "rect:320,500,340,520"],
  ]);
});

test("staged regions: a rectangle is one name in a stage, split as the zone splits it", () => {
  assert.deepEqual(stagedNames(" rect:0,0,9,9 , gate; rect:40,40,49,49"), [["rect:0,0,9,9", "gate"], ["rect:40,40,49,49"]]);
  assert.deepEqual(stagedNames("a, b, rect:1,1,1,1"), [["a", "b", "rect:1,1,1,1"]]);
  assert.deepEqual(stagedNames("rect:1,2,3"), [["rect:1", "2", "3"]], "three numbers: not a rectangle");
  assert.deepEqual(stagedNames(""), []);
  assert.equal(stagedText([["rect:0,0,9,9", "gate"], ["x"]]), "rect:0,0,9,9, gate; x");
  // Clicks and drags go into the last stage; Next stage opens another.
  const s = { type: "staged_regions" };
  assert.equal(clickText(s, "rect:1,1,2,2", 5, 5, { regionAt: () => "gate" }), "rect:1,1,2,2, gate", "a rectangle is kept whole");
  assert.equal(clickText(s, "rect:1,1,2,2, gate", 5, 5, { regionAt: () => "gate" }), "rect:1,1,2,2", "a second click takes it off");
  assert.equal(stagedAddRect("", "rect:1,1,2,2"), "rect:1,1,2,2");
  assert.equal(stagedAddRect("gate", "rect:1,1,2,2"), "gate, rect:1,1,2,2");
  assert.equal(stagedAddRect("gate, rect:1,1,2,2", "rect:1,1,2,2"), "gate, rect:1,1,2,2", "not twice");
  assert.equal(stagedNextStage("gate"), "gate;");
  assert.equal(stagedNextStage("gate;"), "gate;", "the last stage is empty already");
  assert.equal(stagedNextStage(""), "");
  assert.equal(stagedAddRect(stagedNextStage("gate"), "rect:1,1,2,2"), "gate; rect:1,1,2,2");
  assert.equal(clickText(s, "gate;", 5, 5, { regionAt: () => "hall" }), "gate; hall");
  assert.match(mapHint(s, { rect: true }), /drag rectangles/);
});

test("staged regions read: stage counts, names per stage, rectangles, regions of the map", () => {
  const s = { type: "staged_regions", min: 1, max: 2 };
  const regions = new Set(["gate", "hall"]);
  assert.deepEqual(parseStaged(s, "rect:0,0,9,9, gate; hall", { regions }).value, [[[0, 0, 9, 9], "gate"], ["hall"]]);
  assert.match(parseStaged(s, "").error, /At least one stage/);
  assert.match(parseStaged(s, "gate; hall; gate").error, /At most 2 stages/);
  assert.match(parseStaged(s, "gate, moon", { regions }).error, /Stage 1: the map has no region “moon”/);
  assert.equal(parseStaged(s, "gate, moon").error, undefined, "no map: names are not checked");
  assert.match(parseStaged(s, "rect:9,9,0,0").error, /Stage 1: a rectangle is rect:/);
  assert.match(parseStaged(s, "rect:1, 2,3,4").error, /Stage 1: a rectangle is rect:/, "no spaces inside");
  assert.match(parseStaged(s, "a, b, c, d, e, f, g, h, i").error, /Stage 1: at most 8 names/);
  assert.match(parseStaged(s, "gate, gate").error, /Stage 1: a name is there twice/);
  assert.equal(stagedWords([[[0, 0, 9, 9], "gate"], ["hall"]]), "stage 1: a rectangle, tiles 0, 0 to 9, 9 (10 × 10) and the region gate; stage 2: the region hall");
});

test("stops are shown and typed numbered from 1, and stored from 0", () => {
  assert.equal(stopsShown("0, 3"), "1, 4");
  assert.equal(stopsStored("1, 4"), "0, 3");
  assert.equal(stopsStored(stopsShown("0,2,5")), "0, 2, 5");
  assert.equal(stopsShown(""), "");
  for (const bad of ["0, 2", "a, 1", "1;2", "-1"]) assert.equal(stopsStored(bad), bad.trim(), `left for the check: ${bad}`);
  const path = [[1, 1], [2, 2], [3, 3]];
  const s = { type: "stops", path: "Route", max: 2 };
  assert.equal(stopsProblem(s, "1, 3", path), "");
  assert.equal(stopsProblem(s, "", path), "");
  assert.equal(stopsProblem(s, "4", path), "The path has points 1 to 3.");
  assert.equal(stopsProblem(s, "0", path), "Point numbers from 1, separated by commas, like 1, 4.");
  assert.equal(stopsProblem(s, "2, 1", path), "In increasing order, each once.");
  assert.equal(stopsProblem(s, "1, 2, 3", path), "At most 2 stops.");
  assert.equal(stopsProblem(s, "1", undefined), "Set its path first.");
  assert.equal(stopsWords([1, 2]), "points 2, 3 of the path");
  assert.equal(stopsWords([0]), "point 1 of the path");
  assert.equal(stopsWords([]), "none");
});

test("the last route point as where the round ends: only where the mode's help says so", () => {
  const stops = (help) => ({ type: "stops", path: "Route", ...(help === undefined ? {} : { help }) });
  for (const h of ["The last route point is always one: it ends the round, listed or not.",
    "The last point always ends the round.", "The round ends at the last path point, which always counts."]) {
    assert.equal(endsAtLastPoint(stops(h)), true, h);
  }
  for (const h of [undefined, "", "Checkpoints along the route.", "The last stage of spawns is used to the end.", "At the last checkpoint the defenders win."]) {
    assert.equal(endsAtLastPoint(stops(h)), false, String(h));
  }
  assert.equal(endsAtLastPoint({ type: "path", help: "The last point always ends the round." }), false, "stops only");
  const s = stops("The last route point is always one: it ends the round.");
  const values = { Route: [[1, 1], [2, 2], [3, 3], [4, 4]] };
  assert.equal(lastPointOf(s, values), 4);
  assert.equal(lastPointOf(s, {}), 0, "no path read");
  assert.equal(lastPointOf(stops("Checkpoints."), values), 0, "the mode doesn't say so");
  assert.equal(stopsWords([1, 2], { last: 4 }), "points 2, 3 of the path, and point 4, where the round ends");
  assert.equal(stopsWords([1, 3], { last: 4 }), "points 2, 4 of the path", "listed: not named twice");
  assert.equal(stopsWords([], { last: 4 }), "only point 4, where the round ends");
  assert.equal(stopsWords([1, 2]), "points 2, 3 of the path");
});
