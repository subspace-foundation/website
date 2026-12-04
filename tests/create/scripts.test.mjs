import { test } from "node:test";
import assert from "node:assert/strict";
import { scriptWarnings, stripComments, closest } from "../../static/create/scripts.js";

const API = [
  { group: "Hooks", name: "on_load" }, { group: "Hooks", name: "on_kill" }, { group: "Hooks", name: "on_tick" },
  { group: "oss", name: "oss.send" }, { group: "oss", name: "oss.bind_key" }, { group: "timer", name: "timer.after" },
  { group: "Drawing", name: "ui.text" },
];

test("a clean script has no warnings", () => {
  const lua = "function on_load()\n  oss.bind_key('F8')\n  timer.after(100, function() oss.send('x') end)\nend\n";
  assert.deepEqual(scriptWarnings(lua, API), []);
});

test("misspelled hooks and functions are caught with a suggestion", () => {
  const w = scriptWarnings("function on_kil(ev)\nend\nfunction on_load()\n  oss.sned('x')\n  oss.frobnicate()\nend\n", API);
  assert.deepEqual(w, [
    "Line 1: on_kil is not a hook the client calls; did you mean on_kill?",
    "Line 4: oss.sned is not in the API; did you mean oss.send?",
    "Line 5: oss.frobnicate is not in the API.",
  ]);
});

test("each unknown name is reported once", () => {
  assert.equal(scriptWarnings("oss.nope()\noss.nope()\n", API).length, 1);
});

test("local functions and other tables are left alone", () => {
  assert.deepEqual(scriptWarnings("local function on_mine() end\nfunction M.on_x() end\nstring.format('%d', 1)\n", API), []);
});

test("comments and strings are not checked", () => {
  const lua = "-- function on_typo()\n--[[ oss.bogus() ]]\nlocal s = 'oss.fake()'\nlocal t = [[\nfunction on_nope()\n]]\nprint(\"oss.x()\")\n";
  assert.deepEqual(scriptWarnings(lua, API), []);
});

test("stripping keeps line numbers", () => {
  const lua = "a --[==[ x\ny ]==] b\n'c\\'d' e";
  const s = stripComments(lua);
  assert.equal(s.split("\n").length, lua.split("\n").length);
  assert.ok(s.startsWith("a "));
  assert.ok(s.includes(" b"));
  assert.ok(s.endsWith(" e"));
  assert.ok(!s.includes("x") && !s.includes("d"));
  const later = scriptWarnings("-- note\n--[[\n\n]]\noss.nope()\n", API);
  assert.match(later[0], /^Line 5:/);
});

test("the size limit", () => {
  assert.match(scriptWarnings("", API, 262145)[0], /at most 256 KiB/);
  assert.deepEqual(scriptWarnings("", API, 262144), []);
});

test("closest needs a near match", () => {
  assert.equal(closest("on_tik", new Set(["on_tick", "on_kill"])), "on_tick");
  assert.equal(closest("on_whatever", new Set(["on_tick"])), null);
});

test("without the API list only the size is checked", () => {
  assert.deepEqual(scriptWarnings("function on_tik() end\noss.sned('x')\n", []), []);
  assert.equal(scriptWarnings("x", [], 300000).length, 1);
});
