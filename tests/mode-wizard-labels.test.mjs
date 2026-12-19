import { test } from "node:test";
import assert from "node:assert/strict";
import { El } from "./zones/dom.mjs";
import { labelTexts, showModeWizard } from "../static/mode-wizard.js";
import { fromRegions, toRegions, editRoutePoint } from "../static/map/labels.js";

const fields = (keys) => Object.entries(keys).map(([key, type]) => ({ key, type, map: true, path: "Route" }));
const read = (mode, keys, labels) => labelTexts("foundation." + mode, fields(keys), fromRegions(toRegions(labels)));
const escort = { Route: "path", Checkpoints: "stops", AttackerSpawns: "staged_regions", DefenderSpawns: "staged_regions" };
const route = { kind: "route", name: "Escort route", points: [[10, 20], [20, 30]], stops: [1] };

test("Escort uses the path, stored stop indices and stages grouped by team and stage", () => {
  const stage = (team, index, name) => ({ kind: "stage", team, index, name, x: 10, y: 20, r: 3 });
  const labels = [route, stage(0, 1, "East"), stage(1, 0, "North"), stage(0, 0, "West"), stage(0, 0, "South")];
  assert.deepEqual(read("escort", escort, labels), {
    Route: "10, 20; 20, 30", Checkpoints: "1", AttackerSpawns: "West, South; East", DefenderSpawns: "North",
  });
});

test("Escort orders individual points and leaves absent placements alone", () => {
  const point = (index) => ({ kind: "route", name: "Point " + index, index, x: index, y: 5, r: 0 });
  assert.deepEqual(read("escort", escort, [point(2), point(1)]), { Route: "1, 5; 2, 5" });
  assert.deepEqual(read("escort", escort, [point(1)]), {});
});

const spawn = { kind: "spawn", name: "Start", team: 0, x: 3, y: 5, r: 3 };
const base = { kind: "base", name: "Fort", team: 0, x: 2, y: 4, w: 5, h: 6 };

test("Escort reads the random generator's defender rooms in numeric order", () => {
  const area = (i) => ({ ...base, kind: "area", name: "Defenders stage " + i });
  const result = read("escort", escort, [route, spawn, area(10), area(2)]);
  assert.equal(result.AttackerSpawns, "Start");
  assert.equal(result.DefenderSpawns, "Defenders stage 2; Defenders stage 10");
});

test("Escort stages with an index gap: the gap keeps the last stage's spawns; stages not starting at 0 are left to the owner", () => {
  const stage = (team, index, name) => ({ kind: "stage", team, index, name, x: 10, y: 20, r: 3 });
  const labels = [route, stage(0, 0, "Gate"), stage(0, 1, "East"), stage(0, 3, "Keep")];
  assert.equal(read("escort", escort, labels).AttackerSpawns, "Gate; East; East; Keep");
  // no stage 0: the wizard doesn't guess what comes first, and asks for the stages instead
  assert.deepEqual(read("escort", escort, [route, stage(0, 1, "East"), stage(0, 3, "West")]),
    { Route: "10, 20; 20, 30", Checkpoints: "1" });
});

test("CTF takes team flags and base regions, including indexed flags from random maps", () => {
  const flag = { kind: "flagspot", index: 1, name: "Blue flag", x: 5, y: 9 };
  assert.deepEqual(read("ctf", { FlagA: "point", FlagB: "point", BaseA: "region", BaseB: "region" },
    [flag, base, { ...flag, name: "Red flag", team: 0, x: 7 }]),
  { FlagA: "7, 9", FlagB: "5, 9", BaseA: "Fort", BaseB: "Blue flag" });
});

test("Hold references the base by name", () => {
  assert.deepEqual(read("hold-base", { Base: "region" }, [spawn, base]), { Base: "Fort" });
});

test("Hold takes the map's base labels as its regions", () => {
  const holds = [base, { ...base, name: "Keep", team: 1, x: 30, y: 40 }];
  assert.deepEqual(read("hold-base", { Bases: "regions" }, holds), { Bases: "Fort, Keep" });
});

test("Duel only fills the matching team and follows label edits", () => {
  const keys = { SpawnA: "region", SpawnB: "region" };
  assert.deepEqual(read("duel", keys, [spawn]), { SpawnA: "Start" });
  const surrounding = { name: "Room", tiles: new Set([5 * 1024 + 3, 5 * 1024 + 4]) };
  assert.deepEqual(labelTexts("foundation.duel", fields(keys), fromRegions([surrounding, ...toRegions([spawn])])), {});
  assert.deepEqual(read("duel", keys, [{ ...spawn, team: 1, name: "East" }]), { SpawnB: "East" });
});

test("the route point editor moves a point and its checkpoint, leaving the label alone", () => {
  const route = { kind: "route", name: "Escort route", points: [[10, 20], [20, 30], [30, 10]], stops: [1] };
  const moved = editRoutePoint(route, 1, 50, 60, false);
  assert.deepEqual(moved.points, [[10, 20], [50, 60], [30, 10]]);
  assert.deepEqual(moved.stops, [], "the checkpoint on the moved point is cleared");
  assert.deepEqual([moved.x, moved.y, moved.w, moved.h], [10, 10, 41, 51], "the label's box follows the point");
  const stopped = editRoutePoint(route, 0, 10, 20, true);
  assert.deepEqual(stopped.stops, [0, 1], "stops stay in order");
  assert.deepEqual(route.points, [[10, 20], [20, 30], [30, 10]], "the label itself is not changed");
});

test("Change edits the map source and returning updates only bound fields", async () => {
  const el = (tag, className = "", text = "") => Object.assign(new El(tag, {}), { className, textContent: text });
  const root = el("div"), form = el("form");
  const entry = { id: "foundation.duel" };
  const inputs = { SpawnA: el("input"), SpawnB: el("input") };
  for (const input of Object.values(inputs)) {
    const wrap = el("div", "field");
    wrap.append(input);
    form.append(wrap);
  }
  let labels = [spawn];
  const wizard = showModeWizard(root, {
    el, button: (text, cls) => el("button", cls, text), say() {}, entries: [entry],
    fieldsOf: () => ({ fields: fields({ SpawnA: "region", SpawnB: "region" }) }),
    fieldsForm: () => ({ form, inputOf: (key) => inputs[key],
      read: () => ({ typed: { SpawnA: inputs.SpawnA.value, SpawnB: inputs.SpawnB.value } }) }),
    mapEditor: () => "/create/map/",
    arenaMap: async () => ({ map: { regions: toRegions(labels), walls: new Set() } }),
  });
  wizard.pick(entry.id);
  await root.querySelectorAll(".mw-how-btn")[1].click();
  assert.equal(inputs.SpawnA.value, "Start");
  assert.equal(inputs.SpawnA.parent.hidden, true);
  assert.equal(inputs.SpawnB.parent.hidden, false);
  const change = root.querySelector(".mw-placed").querySelector("a");
  assert.equal(change.textContent, "Change");
  assert.equal(change.href, "/create/map/");
  await change.click();
  inputs.SpawnB.value = "rect:1,1,2,2";
  labels = [{ ...spawn, name: "West" }];
  await wizard.backFromEditor();
  assert.equal(inputs.SpawnA.value, "West");
  assert.equal(inputs.SpawnB.value, "rect:1,1,2,2");
  labels = [];
  await wizard.backFromEditor();
  assert.equal(inputs.SpawnA.value, "");
  assert.equal(inputs.SpawnA.parent.hidden, false);
});

test("Back and forward keeps a map-filled field map-filled", async () => {
  const el = (tag, className = "", text = "") => Object.assign(new El(tag, {}), { className, textContent: text });
  const root = el("div");
  const entry = { id: "foundation.duel" };
  const keys = { SpawnA: "region", SpawnB: "region" };
  // A host that rebuilds a step's form keeps what was in its boxes but not a stamp on them: the
  // stamp has to live with the wizard, or the map stops being the source of truth for its values.
  let built = null;
  const fieldsForm = () => {
    const form = el("form");
    const inputs = {};
    for (const key of Object.keys(keys)) {
      const wrap = el("div", "field");
      const input = el("input");
      if (built) input.value = built.inputs[key].value;
      wrap.append(input);
      form.append(wrap);
      inputs[key] = input;
    }
    built = { inputs };
    return { form, inputOf: (key) => inputs[key], read: () => ({ typed: {} }) };
  };
  const wizard = showModeWizard(root, {
    el, button: (text, cls) => el("button", cls, text), say() {}, entries: [entry],
    fieldsOf: () => ({ fields: fields(keys) }),
    fieldsForm,
    mapEditor: () => "/create/map/",
    arenaMap: async () => ({ map: { regions: toRegions([spawn]), walls: new Set() } }),
  });
  wizard.pick(entry.id);
  await root.querySelectorAll(".mw-how-btn")[1].click();
  assert.equal(built.inputs.SpawnA.value, "Start");
  assert.equal(built.inputs.SpawnA.parent.hidden, true);
  // The switcher rebuilds the steps' forms: the value stays in the boxes, the stamp has to stay too.
  await root.querySelector(".mw-switch-btn").click();
  assert.equal(built.inputs.SpawnA.value, "Start");
  assert.equal(built.inputs.SpawnA.parent.hidden, true, "still the map's, not read as a manual placement");
  assert.equal(root.querySelector(".mw-placed").querySelector("a").textContent, "Change");
});
