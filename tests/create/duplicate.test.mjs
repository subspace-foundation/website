// Duplicating an element or a rule in the designer (website#348): ids stepped, one undo step.
// Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { Editor, copyId, stepNumber, ID } from "../../static/create/editor.js";
import { writeDesign, readDesign } from "../../static/create/design.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone({ ...BLANK_DESIGN });

test("copyId steps a trailing number, or adds -2", () => {
  assert.equal(stepNumber("x3"), "x4");
  assert.equal(stepNumber("tier09"), "tier10");
  assert.equal(stepNumber("text"), null);
  assert.equal(stepNumber("x01"), "x02", "zero padding is kept");
  assert.equal(copyId("tier01", new Set(["tier01", "tier02"])), "tier03");
  assert.equal(copyId("x3", new Set(["x3"])), "x4");
  assert.equal(copyId("x3", new Set(["x3", "x4", "x5"])), "x6");
  assert.equal(copyId("banner", new Set(["banner"])), "banner-2");
  assert.equal(copyId("banner", new Set(["banner", "banner-2"])), "banner-3");
  assert.equal(copyId("banner-2", new Set(["banner-2"])), "banner-3");
  const long = "a".repeat(32);
  assert.equal(copyId(long, new Set([long])), "a".repeat(30) + "-2");
  assert.equal(copyId("a".repeat(31) + "9", new Set()).length, 32);
});

test("duplicating an element copies every field, just above it, as one undo step", () => {
  const ed = new Editor(blank());
  const a = ed.add("text", "hud");
  ed.set(a, "text", "x{chain}");
  ed.set(a, "y", 160);
  ed.set(a, "visible", "shown");
  ed.set(a, "life", 2);
  const b = ed.add("rect", "hud");
  const before = ed.past.length;
  const c = ed.duplicate(a);
  assert.equal(c, "text-2");
  assert.equal(ed.selected, c);
  assert.equal(ed.past.length, before + 1);
  const ids = ed.design.elements.map((e) => e.id);
  assert.deepEqual(ids, [a, c, b], "drawn just above the original");
  const { id: _a, ...orig } = ed.element(a);
  const { id: _c, ...copy } = ed.element(c);
  assert.deepEqual(copy, orig);
  assert.equal(ed.duplicate(c), "text-3");
  ed.undo();
  ed.undo();
  assert.deepEqual(ed.design.elements.map((e) => e.id), [a, b]);
  assert.equal(ed.duplicate("nope"), null);
});

test("a numbered element's copy steps its number", () => {
  const ed = new Editor(blank());
  const a = ed.add("text", "hud");
  ed.rename(a, "x3");
  ed.add("text", "hud"); // "text"
  ed.rename("text", "x4");
  assert.equal(ed.duplicate("x3"), "x5");
});

test("duplicating a group copies its children under the new group", () => {
  const ed = new Editor(blank());
  const a = ed.add("text", "hud");
  ed.group(a);
  const gid = ed.element(a).parent;
  assert.ok(gid, "the text is in a group");
  const copy = ed.duplicate(gid);
  const kids = ed.design.elements.filter((e) => e.parent === copy);
  assert.equal(kids.length, 1);
  assert.notEqual(kids[0].id, a);
  assert.equal(kids[0].text, ed.element(a).text);
  assert.equal(ed.design.elements.filter((e) => e.parent === gid).length, 1, "the original keeps its child");
});

/** Multi Kill's shape: banner x<n> per tier, rule t<n> shows x<n> and hides x<n-1>. */
function tiers() {
  const ed = new Editor(blank());
  for (const n of [2, 3, 4, 5]) { const id = ed.add("text", "hud"); ed.rename(id, `x${n}`); }
  ed.addCounter("round2");
  ed.addCounter("round3");
  ed.addRule({ id: "t3", when: "kill.mine", within: 3, cond: { chain_is: 3 }, actions: [
    { act: "show", target: "x3" },
    { act: "hide", target: "x2" },
    { act: "sound", asset: "sounds/triple.wav", place: "element:x3" },
    { act: "burst", spec: { count: 8, at: "element:x3" } },
    { act: "add", counter: "round2", value: 1 },
  ] });
  return ed;
}

test("duplicating a rule copies it just below, as one undo step, with a fresh id", () => {
  const ed = tiers();
  ed.addRule({ id: "other", when: "load", actions: [] });
  const before = ed.past.length;
  const at = ed.duplicateRule(0);
  assert.equal(at, 1);
  assert.equal(ed.selectedRule, 1);
  assert.equal(ed.past.length, before + 1);
  const [orig, copy, other] = ed.rules;
  assert.equal(other.id, "other");
  assert.equal(copy.id, "t4");
  const { id: _o, ...o } = orig;
  const { id: _c, ...c } = copy;
  assert.deepEqual(c, o, "without step numbers, everything else is the same");
  ed.undo();
  assert.deepEqual(ed.rules.map((r) => r.id), ["t3", "other"]);
});

test("with step numbers, the names it uses step together when the stepped ones exist", () => {
  const ed = tiers();
  ed.duplicateRule(0, { step: true });
  const copy = ed.rules[1];
  assert.equal(copy.id, "t4");
  assert.deepEqual(copy.actions.map((a) => a.target ?? a.counter ?? a.place ?? a.spec?.at),
    ["x4", "x3", "element:x4", "element:x4", "round3"]);
  assert.equal(copy.actions[2].asset, "sounds/triple.wav", "a sound's name isn't an id");
  assert.deepEqual(copy.cond, { chain_is: 3 }, "conditions' numbers stay as they were");
  assert.equal(copy.when, "kill.mine");
  // From the top tier, x6 doesn't exist: that target stays rather than pointing at nothing.
  ed.duplicateRule(1, { step: true });
  assert.deepEqual(ed.rules[2].actions.slice(0, 2).map((a) => a.target), ["x5", "x4"]);
  ed.duplicateRule(2, { step: true });
  assert.equal(ed.rules[3].actions[0].target, "x5");
});

test("with step numbers, a moment's number steps too", () => {
  const ed = new Editor(blank());
  ed.addCounter("round2");
  ed.addCounter("round3");
  const when = (w) => { ed.addRule({ id: "r", when: w, actions: [] }); const at = ed.duplicateRule(ed.rules.length - 1, { step: true }); return ed.rules[at].when; };
  assert.equal(when("key.F2"), "key.F3");
  assert.equal(when("key.F12"), "key.F12");
  assert.equal(when("every.5"), "every.6");
  assert.equal(when("counter.round2.end"), "counter.round3.end");
  assert.equal(when("counter.round3.end"), "counter.round3.end", "round4 doesn't exist");
  assert.equal(when("wave1"), "wave2");
  assert.equal(when("kill.mine"), "kill.mine");
});

test("a design with duplicates still writes and reads back", () => {
  const ed = tiers();
  ed.duplicate("x3");
  ed.duplicateRule(0, { step: true });
  const back = readDesign(writeDesign(ed.design));
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.design.rules.map((r) => r.id), ["t3", "t4"]);
});

test("a long run of digits steps exactly, stays a valid id, and never hangs", { timeout: 5000 }, () => {
  const ed = new Editor(blank());
  const a = ed.add("text", "hud");
  const long = "x" + "9".repeat(20);
  assert.equal(ed.rename(a, long), null);
  const first = ed.duplicate(long);
  const second = ed.duplicate(long);
  assert.equal(first, "x100000000000000000000");
  assert.equal(second, "x100000000000000000001");
  assert.equal(stepNumber("x" + "9".repeat(25)), "x1" + "0".repeat(25), "no 1e+25");
  // At the 32-character limit the stem gives way; a tail of 31 nines can't step and gets -2.
  const ids = [];
  const taken = new Set();
  for (const id of ["x" + "9".repeat(30), "ab" + "9".repeat(30), "x" + "9".repeat(31), "x" + "1".repeat(31)]) {
    taken.add(id);
    for (let n = 0; n < 2; n++) { const c = copyId(id, taken); taken.add(c); ids.push(c); }
  }
  for (const c of ids) assert.match(c, ID, c);
  assert.equal(new Set(ids).size, ids.length, "every copy is new");
  assert.equal(ids[0], "x1" + "0".repeat(30));
  assert.equal(ids[4], "x" + "9".repeat(29) + "-2");
  assert.equal(ids[6], "x" + "1".repeat(30) + "2");
  assert.equal(ed.duplicateRule(0), null, "no rule there: nothing to copy");
});
