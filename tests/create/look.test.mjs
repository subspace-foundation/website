import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLook, lookScalar, lookRoom, LOOK_ROOM } from "../../static/create/look.js";
import { readToml, TomlFloat } from "../../static/create/toml.js";

// The spec's vectors, a float (2.0) kept a float as Python's json keeps it.
const floats = (key, v, ctx) => (typeof v === "number" && ctx && /[.eE]/.test(ctx.source) ? new TomlFloat(v) : v);
const vectors = JSON.parse(readFileSync(new URL("../vectors/look/look.json", import.meta.url), "utf8"), floats);

test("the spec's look vectors: each table's first problem, or what the pack offers", () => {
  assert.equal(vectors.spec_version, "0.5.0");
  assert.equal(vectors.cases.length, 88);
  for (const c of vectors.cases) {
    const { setting, variant, files } = c.input;
    assert.deepEqual(loadLook(setting, variant, files), c.expect.ok, c.id);
  }
});

test("TOML floats stay floats when asked, so an int setting refuses a min of 1.0", () => {
  const read = (text) => readToml(text, { floats: true }).value;
  assert.ok(read("a = 1.0").a instanceof TomlFloat);
  assert.equal(read("a = 1").a, 1);
  assert.equal(readToml("a = 1.0").value.a, 1, "plain numbers otherwise");
  assert.equal(read("a = 2.5").a + 1, 3.5, "it is a number");
  const look = (min) => loadLook(read(`[[setting]]\nkey = "n"\ntype = "int"\nname = "N"\ndefault = 1\nmin = ${min}`).setting, null, []);
  assert.deepEqual(look("1").problems, []);
  assert.deepEqual(look("1.0").problems.map((p) => p.code), ["setting_range"]);
  const scale = loadLook(read('[[setting]]\nkey = "s"\ntype = "scale"\nname = "S"\nmax = 2').setting, null, []);
  assert.deepEqual(scale.problems, [], "a scale's range may be a whole number");
  const step = loadLook(read('[[setting]]\nkey = "n"\ntype = "int"\nname = "N"\ndefault = 0\nstep = 2.0').setting, null, []);
  assert.deepEqual(step.problems.map((p) => p.where), ["setting.1.step"], "an int's step is whole");
});

test("the room a look takes in the settings store, at worst", () => {
  const read = (text) => loadLook(readToml(text, { floats: true }).value.setting, null, []).settings;
  const room = (text) => lookRoom(read(text));
  assert.deepEqual(room('[[setting]]\nkey = "on"\ntype = "bool"\nname = "On"'), { keys: 1, bytes: 7 + 1 });
  assert.deepEqual(room('[[setting]]\nkey = "c"\ntype = "color"\nname = "C"\ndefault = "#ffffff"\nper_team = 8'), { keys: 1, bytes: 6 + 8 * 9 + 7 });
  assert.deepEqual(room('[[setting]]\nkey = "t"\ntype = "text"\nname = "T"\ndefault = ""\nmax = 64'), { keys: 1, bytes: 6 + 64 });
  // The spec's worst: a per_team number of 8 teams, 135 bytes, with a key of 24.
  const worst = room(`[[setting]]\nkey = "${"k".repeat(24)}"\ntype = "number"\nname = "N"\ndefault = 0\nper_team = 8`);
  assert.deepEqual(worst, { keys: 1, bytes: 29 + 135 });
  assert.equal(LOOK_ROOM.bytes, 32 * (29 + 135));
});

test("a value checked against its setting", () => {
  const s = { type: "text", max: 8, tokens: ["team"] };
  assert.equal(lookScalar(s, [], "{team} 1"), "{team} 1");
  assert.equal(lookScalar(s, [], "{player}"), null, "a token it doesn't take");
  assert.equal(lookScalar(s, [], "ééééé"), null, "8 bytes at most, not characters");
  assert.equal(lookScalar({ type: "color", palette: null }, [], "#aabbcc"), "#AABBCC");
  assert.deepEqual(lookScalar({ type: "anchor" }, [], { anchor: "tl" }), { anchor: "tl", dx: 0, dy: 0 });
});
