import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KINDS, GROUPS, MODES, PALETTES, TYPES, howsOf, howLabel, kindsIn, gridOf, strips, sheetProblem, make, finish, flies, turnsOf, mode,
} from "../../static/create/lab/modes.js";
import { SHEETS } from "../../static/create/lab/graphics.js";
import { FLIES } from "../../static/create/lab/fly.js";

// The ways the maintainer's Dare zone offers each graphic (GameGraphics.cs Slots: SpriteModes and
// BurstModes are recolor, new and prompt; DrawnModes recolor and prompt; RecolorOnly recolor), by group.
const DARE = {
  Weapons: { bullets: "s", bombs: "s", mines: "s", shrapnel: "s", repel: "b", rocket: "b" },
  Items: { prizes: "s", powerb: "s", flag: "s", goal: "d" },
  Effects: { explode0: "b", explode1: "b", explode2: "b", empburst: "b", warp: "b", warppnt: "s", exhaust: "b", shield: "s", super: "s" },
  "Map art": { over1: "d", over2: "d", over3: "d", over4: "d", over5: "d", wall: "d" },
  Screen: { gradient: "r" },
  HUD: { hlthbar: "r", engyfont: "s", icons: "r", icondoor: "r", tallfont: "r", colors: "r" },
};
const DARE_MODES = { s: ["recolor", "new", "prompt"], b: ["recolor", "new", "prompt"], d: ["recolor", "prompt"], r: ["recolor"] };

test("every graphic is in Dare's group, in the picker's order", () => {
  assert.deepEqual(GROUPS, Object.keys(DARE));
  assert.equal(Object.keys(KINDS).length, 32);
  for (const group of GROUPS) assert.deepEqual(kindsIn(group), Object.keys(DARE[group]), group);
});

test("every graphic offers each way Dare offers it, and From a picture where the lab makes one", () => {
  for (const [group, kinds] of Object.entries(DARE))
    for (const [kind, set] of Object.entries(kinds)) {
      const hows = howsOf(kind);
      for (const how of DARE_MODES[set]) assert.ok(hows.includes(how), `${group} ${kind} offers ${how}`);
      // The lab adds From a picture for every sprite, effect and drawn graphic; the HUD tables only recolour.
      const extra = hows.filter((h) => !DARE_MODES[set].includes(h));
      assert.deepEqual(extra, set === "r" || kind === "engyfont" ? [] : ["picture"], `${kind}: ${extra}`);
      for (const how of hows) assert.ok(howLabel(how) && howLabel(how) !== how, how);
    }
  // The exact lists, the page's order.
  assert.deepEqual(howsOf("bombs"), ["new", "recolor", "picture", "prompt"]);
  assert.deepEqual(howsOf("explode1"), ["new", "recolor", "picture", "prompt"]);
  assert.deepEqual(howsOf("over4"), ["recolor", "picture", "prompt"]);
  assert.deepEqual(howsOf("tallfont"), ["recolor"]);
  assert.deepEqual(howsOf("engyfont"), ["new", "recolor", "prompt"]);
  assert.deepEqual(howsOf("ships"), []);
});

test("each graphic's grid fits its sheet, and its strips play inside it", () => {
  for (const kind of Object.keys(KINDS)) {
    const g = gridOf(kind);
    assert.equal(g.cols * g.cellW, g.width, `${kind} columns`);
    assert.equal(g.rows * g.cellH, g.height, `${kind} rows`);
    const list = strips(kind);
    assert.ok(list.length >= 1, kind);
    for (const s of list) {
      assert.ok(s.label, kind);
      assert.ok(s.n >= 1 && s.first >= 0, kind);
      const last = s.first + s.n - 1;
      assert.ok((Math.floor(last / s.cols) + 1) * s.h <= g.height && s.cols * s.w <= g.width, `${kind} ${s.label} stays on the sheet`);
    }
  }
  // A weapon plays each row; an effect every frame; a HUD table shows still and whole.
  assert.equal(strips("bombs").length, SHEETS.bombs.rows.length);
  assert.deepEqual(strips("bombs")[12], { label: "Thor", row: 12, first: 120, n: 10, w: 16, h: 16, cols: 10 });
  assert.deepEqual(strips("explode2"), [{ label: "Every frame", row: null, first: 0, n: 44, w: 80, h: 80, cols: 4 }]);
  assert.deepEqual(strips("wall").map((s) => s.label), ["Theirs", "Yours"]);
  assert.deepEqual(strips("exhaust").map((s) => s.n), [19, 19]);
  assert.deepEqual(strips("icons"), [{ label: "Item icons", row: null, first: 0, n: 1, w: 234, h: 144, cols: 1 }]);
  assert.deepEqual(strips("engyfont")[0].n, 10);
});

test("the type grids name rows the sheet has", () => {
  for (const [kind, t] of Object.entries(TYPES)) {
    const rows = new Set(strips(kind).map((s) => s.row));
    for (const [, sheetRows] of t.rows) {
      assert.ok(sheetRows.length <= t.cols.length, kind);
      for (const r of sheetRows) assert.ok(rows.has(r), `${kind} row ${r}`);
    }
  }
  assert.deepEqual(TYPES.bombs.rows.map(([n]) => n), ["Regular", "EMP", "Bouncing", "Thor"]);
});

test("a loaded sheet must be its graphic's stock size", () => {
  assert.equal(sheetProblem("colors", { width: 128, height: 40, data: new Uint8ClampedArray(128 * 40 * 4) }), null);
  assert.equal(sheetProblem("colors", { width: 12, height: 40, data: new Uint8ClampedArray(12 * 40 * 4) }), "UI colours is 128×40 pixels; this picture is 12×40.");
  assert.equal(sheetProblem("nope", null), "There is no graphic called nope.");
  assert.equal(make("colors", "recolor", { seed: 1 }).problem, "Load your UI colours sheet to recolour it.");
  assert.match(make("explode0", "recolor", { seed: 1, template: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }).problem, /Bullet hit is 112×16/);
});

test("finish turns a sheet and keeps it to a palette", () => {
  const made = make("prizes", "new", { seed: 7 }).picture;
  assert.deepEqual(finish("prizes", made), { picture: made });
  for (const turn of turnsOf("prizes")) {
    const r = finish("prizes", made, { turn });
    assert.ok(r.picture, `${turn}: ${r.problem}`);
    assert.deepEqual([r.picture.width, r.picture.height], [160, 16]);
  }
  const ice = finish("prizes", made, { palette: "ice" }).picture, seen = new Set();
  for (let i = 0; i < ice.data.length; i += 4) if (ice.data[i + 3]) seen.add(ice.data.slice(i, i + 3).join());
  assert.ok(seen.size > 1 && seen.size <= 6 * 4, "a named palette keeps to its colours");
  assert.match(finish("bombs", make("bombs", "new", { seed: 1 }).picture, { turn: "toward" }).problem, /can't turn that way/);
  assert.match(finish("bombs", made, { palette: "plaid" }).problem, /Unknown palette/);
  assert.deepEqual(turnsOf("bombs"), []);
  assert.ok(turnsOf("over2").includes("toward"));
  assert.deepEqual(PALETTES.slice(0, 2), ["none", "default"]);
  assert.ok(!PALETTES.includes("reference"));
});

test("Watch it fly shows what fly.js flies", () => {
  for (const kind of Object.keys(KINDS)) assert.equal(flies(kind), FLIES.includes(kind), kind);
});

test("the modes: the free ones the page has, the coming ones inert, each id once", () => {
  assert.deepEqual(MODES.map((m) => m.id), ["ship", "set", "graphics", "picture", "model", "prompt"]);
  assert.equal(new Set(MODES.map((m) => m.id)).size, MODES.length);
  for (const m of MODES) assert.ok(["Free", "Coming"].includes(m.tag), m.id);
  assert.equal(mode("picture").href, "/create/#ships");
  assert.equal(mode("nope"), null);
  const html = readFileSync(new URL("../../templates/lab.html", import.meta.url), "utf8");
  for (const m of MODES.filter((x) => x.tag === "Free" && !x.href)) assert.match(html, new RegExp(`id="${m.id === "graphics" ? "gfx" : m.id}-tools"`), m.id);
});
