// The design editor's model, help, assets and layout (no DOM).
import { test } from "node:test";
import assert from "node:assert/strict";

import { Editor, GROUPS, groupOf, runtimeNeeded } from "../../static/create/editor.js";
import { FIELDS, fieldsFor, fieldByKey, helpFor, fieldProblem, luaValue, EFFECTS } from "../../static/create/help.js";
import { imageSize, assetPath, imageProblem, gridFont, sliceGrid, imagesIn, usesOf } from "../../static/create/assets.js";
import { layoutBoxes, offScreen, offScreenAnywhere } from "../../static/create/layout.js";
import { writeDesign, readDesign, RUNTIME_VERSION } from "../../static/create/design.js";
import { loadLook } from "../../static/create/look.js";
import { withLookDefaults } from "../../static/create/bind.js";
import { newRule, ruleProblems } from "../../static/create/rules.js";
import { png } from "./png.mjs";

const blank = () => ({ format: 1, runtime: "1.1.0", elements: [], counters: [], rules: [] });

// ---- the model ----------------------------------------------------------------------------

test("one at a time is opt-in and survives a design round trip", () => {
  const ed = new Editor(blank());
  const group = ed.group(ed.add("text"));
  assert.equal(ed.get(group, "one_at_a_time"), undefined);
  assert.equal(ed.design.runtime, "1.1.0");
  ed.set(group, "one_at_a_time", true);
  const second = ed.add("text", "hud", group);
  const saved = new Editor(readDesign(writeDesign(ed.design)).design);
  assert.equal(saved.design.runtime, RUNTIME_VERSION);
  assert.equal(saved.get(group, "one_at_a_time"), true);
  assert.equal(saved.get(second, "parent"), group);
  saved.set(group, "one_at_a_time", undefined);
  assert.equal(saved.get(group, "one_at_a_time"), undefined);
});

test("a group the player moves, put in a group, hands its panel to the new group", () => {
  const ed = new Editor(blank());
  const inner = ed.group(ed.add("text"));
  ed.set(inner, "panel", { w: 80, h: 24, frame: "box" });
  const outer = ed.group(inner);
  assert.deepEqual(ed.element(outer).panel, { w: 80, h: 24, frame: "box", name: inner.replace(/-/g, "_") }, "with the name it had");
  assert.equal(ed.element(inner).panel, undefined);
  // A group already inside a group isn't the top: a panel it has (written by hand) stays where it is.
  ed.set(inner, "panel", { w: 40, h: 10 });
  const again = ed.group(inner);
  assert.equal(ed.element(again).panel, undefined);
  assert.deepEqual(ed.element(inner).panel, { w: 40, h: 10 });
});

test("counting my kills in a row needs 1.11.1, which ends the count on entering an arena; other chains don't", () => {
  const rules = (...rs) => ({ ...blank(), rules: rs.map((r, i) => ({ id: `r${i}`, actions: [], ...r })) });
  assert.equal(runtimeNeeded(rules({ when: "kill.mine", within: 3, cond: { chain_is: 2 } })), "1.11.1");
  assert.equal(runtimeNeeded(rules({ when: "streak" }, { when: "kill.mine", within: 0.5 })), "1.11.1");
  assert.equal(runtimeNeeded(rules({ when: "kill.mine" })), null, "my kills, not in a row");
  assert.equal(runtimeNeeded(rules({ when: "kill", within: 3 })), null, "every pilot's kills in a row go on across arenas");
  assert.equal(runtimeNeeded(rules({ when: "death", within: 3 })), null, "so do my deaths in a row");
  assert.equal(runtimeNeeded(rules({ when: "kill.mine", within: 0 })), null, "no gap: not in a row");
  const ed = new Editor({ ...blank(), runtime: "1.9.0" });
  ed.addRule({ id: "r", when: "kill.mine", within: 2, actions: [] });
  ed.addAction(0, { act: "sound", asset: "sounds/a.wav" });
  assert.equal(ed.design.runtime, RUNTIME_VERSION, "a design that starts counting my kills in a row moves to it");
});

test("the pack's own Lua asking for my kills in a row needs 1.11.1 too", () => {
  const main = (line) => ({ "scripts/main.lua": `local design = require('designer.runtime').load() -- designer\n${line}\n` });
  assert.equal(runtimeNeeded(blank(), main("local n = design.chain('kill.mine', 3)")), "1.11.1");
  assert.equal(runtimeNeeded(blank(), main('if design.chain ( "kill.mine", 2 ) >= 2 then end')), "1.11.1");
  assert.equal(runtimeNeeded(blank(), main("local n = design.chain('kill', 3)")), null, "every pilot's kills go on across arenas");
  assert.equal(runtimeNeeded(blank(), main("local n = design.chain('death', 3)")), null);
  assert.equal(runtimeNeeded(blank(), main("-- mydesign.chain('kill.mine', 3) is another object's")), null);
  assert.equal(runtimeNeeded(blank()), null, "no scripts");
  const ed = new Editor({ ...blank(), runtime: "1.9.0" }, { scripts: main("local n = design.chain('kill.mine', 3)") });
  ed.addRule({ id: "r", when: "load", actions: [] });
  assert.equal(ed.design.runtime, RUNTIME_VERSION, "an edit moves it, as for any newer need");
});

test("a text showing the game mode's clock needs 1.12.0, wherever the runtime fills it; other texts don't", () => {
  const el = (e) => ({ ...blank(), elements: [{ id: "t", kind: "text", anchor: "top-left", x: 0, y: 0, opts: {}, ...e }] });
  const act = (a) => ({ ...blank(), rules: [{ id: "r", when: "load", actions: [a] }] });
  assert.equal(runtimeNeeded(el({ text: "{game.clock:clock}" })), "1.12.0", "m:ss");
  assert.equal(runtimeNeeded(el({ text: "left: {game.clock}" })), "1.12.0", "whole seconds");
  assert.equal(runtimeNeeded(el({ text: "{game.clock:int}" })), "1.12.0");
  assert.equal(runtimeNeeded(el({ text: { look: "t", default: "{game.clock:clock}" } })), "1.12.0", "a look-bound text's default");
  assert.equal(runtimeNeeded(el({ kind: "group", title: "{game.clock:clock}" })), null, "a panel's title fills only the look's tokens");
  assert.equal(runtimeNeeded(el({ kind: "feed", feed: { line: [{ text: "at {game.clock:clock}" }] } })), "1.12.0", "a feed line's part");
  assert.equal(runtimeNeeded(act({ act: "set", target: "t", field: "text", value: "{game.clock:clock}" })), "1.12.0", "a Set's new text");
  assert.equal(runtimeNeeded(act({ act: "set", target: "t", field: "opts.color", value: "{game.clock:clock}" })), null, "a Set of another field draws no text");
  assert.equal(runtimeNeeded(act({ act: "set", counter: "c", field: "text", value: "{game.clock:clock}" })), null, "a counter's Set draws no text");
  assert.equal(runtimeNeeded(act({ act: "show", target: "t", vars: { at: "{game.clock:clock}" } })), "1.12.0", "a show's vars");
  // Not the clock: another token, a misspelt one, or the words without braces.
  assert.equal(runtimeNeeded(el({ text: "{scores.timer:clock}" })), null);
  assert.equal(runtimeNeeded(el({ text: "{game.clocks}" })), null);
  assert.equal(runtimeNeeded(el({ text: "game.clock" })), null);
  assert.equal(runtimeNeeded(act({ act: "hide", target: "t", vars: { at: "{game.clock}" } })), null, "only a show fills vars");
  assert.equal(runtimeNeeded(el({ text: { look: "t", default: "{scores.timer:clock}" } })), "1.7.0", "a bound text (1.7.0) whose default isn't the clock");
  // It outranks every older need.
  assert.equal(runtimeNeeded({ ...el({ text: "{game.clock:clock}" }), rules: [{ id: "r", when: "kill.mine", within: 3, actions: [] }] }), "1.12.0");
  // In the pack's own Lua, as a layer turned into Lua fills it.
  const main = (line) => ({ "scripts/main.lua": `local design = require('designer.runtime').load() -- designer\n${line}\n` });
  assert.equal(runtimeNeeded(blank(), main("local str = design.fill('{game.clock:clock}', vars)")), "1.12.0");
  assert.equal(runtimeNeeded(blank(), main("local str = design.fill('{scores.timer:clock}', vars)")), null);
  const ed = new Editor({ ...blank(), runtime: "1.11.1" });
  const t = ed.add("text");
  ed.set(t, "text", "{game.clock:clock}");
  assert.equal(ed.design.runtime, "1.12.0", "a design that starts showing it moves to it");
});

test("a design moves to this runtime when it starts using what its own can't draw", () => {
  assert.equal(RUNTIME_VERSION, "1.12.0");
  const ed = new Editor(blank());
  const t = ed.add("text");
  ed.addRule({ id: "r", when: "kill.mine", actions: [] });
  ed.addAction(0, { act: "sound", asset: "sounds/a.wav" });
  assert.equal(ed.design.runtime, "1.1.0", "an ordinary sound needs nothing newer");
  ed.setAction(0, 0, "place", "me");
  assert.equal(ed.design.runtime, "1.1.0");
  ed.setAction(0, 0, "place", "flag");
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
  ed.undo();
  assert.equal(ed.design.runtime, "1.1.0", "undo takes the runtime back with the place");
  ed.addAction(0, { act: "burst", spec: { count: 4 } });
  ed.setAction(0, 1, "spec.at", "flag");
  assert.equal(ed.design.runtime, RUNTIME_VERSION, "a burst at the flag too");
  // A value from the pack's look needs 1.7.0, whatever else the design has: it moves to this page's.
  const bound = new Editor(blank());
  bound.set(bound.add("text"), "opts.color", { look: "team_colors", default: "#FF0000" });
  assert.equal(runtimeNeeded(bound.design), "1.7.0");
  assert.equal(bound.design.runtime, RUNTIME_VERSION);
  bound.undo();
  assert.equal(bound.design.runtime, "1.1.0");
  bound.addRule({ id: "r", when: "kill.mine", actions: [] });
  bound.addAction(0, { act: "sound", asset: { set: "hits", file: "hit.wav", default: "sounds/hits/default/hit.wav" } });
  assert.equal(runtimeNeeded(bound.design), "1.7.0", "a sound from a variant set too");
  assert.equal(bound.design.runtime, RUNTIME_VERSION);
  // A group the player can move needs 1.8.0; one inside another group isn't a panel.
  const moved = new Editor({ ...blank(), runtime: "1.7.0" });
  const top = moved.group(moved.add("text"));
  moved.set(top, "panel", { w: 80, h: 24 });
  assert.equal(runtimeNeeded(moved.design), "1.8.0");
  assert.equal(moved.design.runtime, RUNTIME_VERSION, "it moves to this page's runtime");
  moved.undo();
  assert.equal(moved.design.runtime, "1.7.0", "undo takes it back");
  const inner = moved.group(moved.add("text"));
  moved.change((d) => { d.elements.find((e) => e.id === inner).parent = top; d.elements.find((e) => e.id === inner).panel = { w: 80, h: 24 }; });
  assert.equal(runtimeNeeded(moved.design), null, "a group inside a group is drawn with it");
  // A design already on a newer runtime is never moved back.
  const newer = new Editor({ ...blank(), runtime: "9.0.0" });
  newer.set(newer.group(newer.add("text")), "one_at_a_time", true);
  assert.equal(newer.design.runtime, "9.0.0");
  assert.ok(t);
});

test("runtimeNeeded: the oldest runtime that draws a design", () => {
  const d = (parts) => ({ ...blank(), ...parts });
  assert.equal(runtimeNeeded(d({})), null);
  assert.equal(runtimeNeeded(d({ elements: [{ id: "g", kind: "group", one_at_a_time: true }] })), "1.3.0");
  assert.equal(runtimeNeeded(d({ rules: [{ when: "load", actions: [{ act: "sound", place: "flag" }] }] })), "1.4.0");
  assert.equal(runtimeNeeded(d({ rules: [{ when: "load", actions: [{ act: "burst", spec: { at: "flag" } }] }] })), "1.4.0");
  assert.equal(runtimeNeeded(d({ rules: [{ when: "load", actions: [{ act: "sound", place: "me" }] }] })), null);
  for (const k of ["outline", "shadow", "shake"]) {
    assert.equal(runtimeNeeded(d({ elements: [{ id: "t", kind: "text", [k]: EFFECTS[k] }] })), "1.5.1", k);
  }
});

test("outline, shadow and shake: text only, checked, written to design.lua, and they move the runtime", () => {
  const ed = new Editor(blank());
  const t = ed.add("text");
  const img = ed.add("image", "hud");
  const keys = (id) => fieldsFor(ed.element(id), "hud").map((f) => f.key);
  for (const k of ["outline", "shadow", "shake"]) {
    assert.ok(keys(t).includes(k), `text has ${k}`);
    assert.ok(!keys(img).includes(k), `image has no ${k}`);
  }
  // In the inspector's order: outline and shadow under Content after Blend, shake under Motion after Spin.
  const all = FIELDS.map((f) => f.key);
  assert.deepEqual(all.slice(all.indexOf("opts.blend") + 1, all.indexOf("opts.blend") + 3), ["outline", "shadow"]);
  assert.equal(all[all.indexOf("opts.spin") + 1], "shake");
  assert.equal(fieldByKey("shake").section, "Motion");

  const f = (k) => fieldByKey(k);
  for (const k of ["outline", "shadow", "shake"]) assert.equal(fieldProblem(f(k), EFFECTS[k]), null, `${k} default is fine`);
  assert.match(fieldProblem(f("outline"), { color: "black", width: 1 }), /hex colour/);
  assert.match(fieldProblem(f("outline"), { color: "#000", width: 1 }), /hex colour/);
  assert.equal(fieldProblem(f("outline"), { color: "#00000080", width: 3 }), null);
  assert.match(fieldProblem(f("outline"), { color: "#000000", width: 4 }), /1, 2 or 3/);
  assert.match(fieldProblem(f("outline"), { color: "#000000", width: 0 }), /1, 2 or 3/);
  assert.match(fieldProblem(f("outline"), { color: "#000000", width: 1.5 }), /1, 2 or 3/);
  assert.match(fieldProblem(f("outline"), "thick"), /a colour and a width/);
  assert.equal(fieldProblem(f("shadow"), { color: "#000000", dx: -16, dy: 16 }), null);
  assert.match(fieldProblem(f("shadow"), { color: "#000000", dx: 17, dy: 0 }), /−16 to 16/);
  assert.match(fieldProblem(f("shadow"), { color: "#000000", dx: 0, dy: -17 }), /−16 to 16/);
  assert.match(fieldProblem(f("shadow"), { color: "#000000", dx: 0 }), /−16 to 16/);
  assert.match(fieldProblem(f("shadow"), { color: "#000000", dx: 0, dy: 0 }), /can't be seen/);
  assert.match(fieldProblem(f("shadow"), { color: "#zzzzzz", dx: 1, dy: 1 }), /Shadow colour/);
  assert.equal(fieldProblem(f("shake"), { amp: 1, rate: 0.5 }), null);
  assert.equal(fieldProblem(f("shake"), { amp: 20, rate: 20 }), null);
  assert.match(fieldProblem(f("shake"), { amp: 0.5, rate: 12 }), /1 to 20 units/);
  assert.match(fieldProblem(f("shake"), { amp: 21, rate: 12 }), /1 to 20 units/);
  assert.match(fieldProblem(f("shake"), { amp: 4, rate: 0.4 }), /0.5 to 20 jolts/);
  assert.match(fieldProblem(f("shake"), { amp: 4, rate: 21 }), /0.5 to 20 jolts/);
  assert.match(fieldProblem(f("shake"), { amp: 4 }), /0.5 to 20 jolts/);
  // The help shows the table as design.lua holds it, at the element's top level (not in opts).
  assert.equal(helpFor(f("outline")).lua, "outline = { color = '#000000', width = 1 }");
  assert.equal(helpFor(f("shake"), { value: { amp: 6, rate: 8 } }).lua, "shake = { amp = 6, rate = 8 }");
  // A grid font's colours are multiplied, so the help says copies of a coloured font aren't solid.
  for (const k of ["outline", "shadow"]) assert.match(f(k).does, /grid font.*coloured one mixes with it/);
  for (const k of ["outline", "shadow"]) assert.match(f(k).range, /more than about 250 elements/);

  assert.equal(ed.design.runtime, "1.1.0");
  ed.set(t, "shadow", { color: "#00000099", dx: 2, dy: 3 });
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
  ed.undo();
  assert.equal(ed.design.runtime, "1.1.0", "undo takes the runtime back with the shadow");
  ed.set(t, "outline", { color: "#102030", width: 2 });
  ed.set(t, "shake", { amp: 5, rate: 10 });
  const text = writeDesign(ed.design);
  assert.match(text, /outline = \{ color = '#102030', width = 2 \}/);
  assert.ok(text.indexOf("outline = ") < text.indexOf("shake = "), "outline, shadow, shake in a fixed order");
  const back = new Editor(readDesign(text).design);
  assert.deepEqual(back.get(t, "outline"), { color: "#102030", width: 2 });
  assert.deepEqual(back.get(t, "shake"), { amp: 5, rate: 10 });
  assert.equal(back.design.runtime, RUNTIME_VERSION);
  back.set(t, "outline", undefined);
  assert.equal(back.get(t, "outline"), undefined);
});

test("adding elements: fresh ids, the group's layer, HUD anchored, map ones on my ship", () => {
  const ed = new Editor(blank());
  const a = ed.add("text", "hud");
  const b = ed.add("text", "hud");
  const p = ed.add("text", "panels"); // the Panels group only holds panels
  const w = ed.add("image", "world");
  assert.deepEqual([a, b, p, w], ["text", "text2", "panel", "image"]);
  assert.equal(ed.element(a).anchor, "center");
  assert.equal(ed.element(p).kind, "panel");
  assert.equal(groupOf(ed.design, ed.element(p)), "panels");
  assert.deepEqual([ed.element(w).layer, ed.element(w).follow], ["world", "me"]);
  assert.equal(ed.selected, w);
  assert.throws(() => ed.add("text", "ships"), /Ships/);
  assert.throws(() => ed.add("panel", "world"), /HUD only/);
  // What it writes reads back the same.
  const back = readDesign(writeDesign(ed.design));
  assert.equal(back.ok, true);
  assert.deepEqual(back.design.elements, ed.design.elements);
});

test("undo and redo step through changes; typing in one field is one step", () => {
  const ed = new Editor(blank());
  const id = ed.add("text", "hud");
  ed.set(id, "text", "S");
  ed.set(id, "text", "Sc");
  ed.set(id, "text", "Score");
  ed.set(id, "opts.alpha", 0.5);
  assert.equal(ed.past.length, 3); // add, the text, the alpha
  ed.undo();
  assert.equal(ed.get(id, "opts.alpha"), undefined);
  assert.equal(ed.get(id, "text"), "Score");
  ed.undo();
  assert.equal(ed.get(id, "text"), "Text");
  ed.redo(); ed.redo();
  assert.equal(ed.get(id, "opts.alpha"), 0.5);
  assert.equal(ed.canRedo, false);
  ed.undo(); ed.undo(); ed.undo();
  assert.equal(ed.design.elements.length, 0);
  assert.equal(ed.selected, null); // the selection went with its element
  ed.redo();
  ed.set(id, "x", 4); // a new change drops what could be redone
  assert.equal(ed.canRedo, false);
});

test("clearing a field removes it, and an emptied opts goes too", () => {
  const ed = new Editor(blank());
  const id = ed.add("image", "hud");
  ed.set(id, "opts.pulse.rate", 2);
  ed.set(id, "opts.pulse.rate", "");
  assert.equal(ed.element(id).opts, undefined);
  ed.set(id, "opts.alpha", 0.3);
  ed.set(id, "opts.alpha", null);
  assert.equal("opts" in ed.element(id), false);
  ed.set(id, "w", 0);
  assert.equal(ed.element(id).w, 0); // 0 is a value, not a removal
});

test("rename follows every reference; a bad or taken id is refused", () => {
  const d = blank();
  d.elements = [{ id: "box", kind: "group" }, { id: "t", kind: "text", parent: "box", text: "x" }];
  d.rules = [{ when: "kill.mine", actions: [{ act: "show", target: "box" },
    { act: "burst", spec: { at: "element:box", count: 8 } }, { act: "sound", asset: "sounds/a.wav", place: "element:box" }] }];
  const ed = new Editor(d);
  ed.select("box");
  assert.match(ed.rename("box", "Banner"), /lower-case/);
  assert.match(ed.rename("box", "t"), /already/);
  assert.equal(ed.rename("box", "banner"), null);
  assert.equal(ed.element("t").parent, "banner");
  assert.deepEqual(ed.design.rules[0].actions.map((a) => a.target || a.spec?.at || a.place),
    ["banner", "element:banner", "element:banner"]);
  assert.equal(ed.selected, "banner");
});

test("removing a group takes its children and the actions that point at them", () => {
  const d = blank();
  d.elements = [{ id: "g", kind: "group" }, { id: "a", kind: "text", parent: "g" }, { id: "b", kind: "rect" }];
  d.rules = [{ when: "death", actions: [{ act: "show", target: "a" }, { act: "show", target: "b" }] }];
  const ed = new Editor(d);
  ed.hidden.add("a");
  assert.equal(ed.remove("g"), 1);
  assert.deepEqual(ed.design.elements.map((e) => e.id), ["b"]);
  assert.deepEqual(ed.design.rules[0].actions, [{ act: "show", target: "b" }]);
  assert.equal(ed.hidden.size, 0);
  ed.undo();
  assert.equal(ed.design.elements.length, 3);
});

test("moving changes the drawing order among siblings of the same group only", () => {
  const d = blank();
  d.elements = [
    { id: "a", kind: "text" }, { id: "w", kind: "rect", layer: "world" }, { id: "b", kind: "text" },
    { id: "p", kind: "panel" }, { id: "c", kind: "text" },
  ];
  const ed = new Editor(d);
  assert.deepEqual(ed.rows("hud").map((r) => r.element.id), ["c", "b", "a"]); // the top of the order first
  assert.equal(ed.move("a", "up"), true); // past the world element, over b
  assert.deepEqual(ed.design.elements.map((e) => e.id), ["w", "b", "a", "p", "c"]);
  assert.equal(ed.move("c", "up"), false); // already on top of the HUD
  assert.equal(ed.move("p", "down"), false); // the only panel
  assert.deepEqual(ed.rows("panels").map((r) => r.element.id), ["p"]);
});

test("group and ungroup keep where things are", () => {
  const d = blank();
  d.elements = [{ id: "t", kind: "text", anchor: "top", x: 10, y: 120, visible: "shown", text: "hi" },
    { id: "l", kind: "line", layer: "world", follow: "me", x: 5, y: 5, x2: 25, y2: 5 }];
  const ed = new Editor(d);
  const g = ed.group("t");
  assert.deepEqual(ed.element(g), { id: g, kind: "group", anchor: "top", x: 10, y: 120, visible: "shown" });
  assert.deepEqual(ed.element("t"), { id: "t", kind: "text", parent: g, text: "hi" });
  assert.deepEqual(ed.rows("hud").map((r) => [r.element.id, r.depth]), [[g, 0], ["t", 1]]);
  const before = layoutBoxes(d, { width: 1280, height: 720 }).find((b) => b.id === "t");
  const during = layoutBoxes(ed.design, { width: 1280, height: 720 }).find((b) => b.id === "t");
  assert.deepEqual(during, before);
  assert.equal(ed.ungroup(g), null);
  assert.deepEqual(ed.element("t"), { id: "t", kind: "text", text: "hi", anchor: "top", x: 10, y: 120, visible: "shown" });
  const lg = ed.group("l");
  assert.equal(ed.element("l").follow, "me"); // the runtime reads follow on each shape
  assert.deepEqual([ed.element("l").x2, ed.element("l").y2], [20, 0]);
  assert.equal(ed.ungroup(lg), null);
  // A group shown by a rule, around a child shown by its own: ungrouping would lose one.
  const both = new Editor({ ...blank(), elements: [{ id: "g", kind: "group", visible: "shown" },
    { id: "c", kind: "text", parent: "g", visible: "shown" }] });
  assert.match(both.ungroup("g"), /each shown by a rule/);
  assert.equal(both.element("g").kind, "group");
  // A group shown while a look setting has a value: its children take that, each their own copy.
  const when = { look: "banners", equals: true, default: true };
  const looked = new Editor({ ...blank(), elements: [{ id: "g", kind: "group", shown_if: when },
    { id: "a", kind: "text", parent: "g" }, { id: "b", kind: "text", parent: "g" }] });
  assert.equal(looked.ungroup("g"), null);
  assert.deepEqual([looked.element("a").shown_if, looked.element("b").shown_if], [when, when]);
  assert.notEqual(looked.element("a").shown_if, looked.element("b").shown_if, "a copy each");
  assert.equal(looked.element("g"), null);
  // A child with its own "Shown while": ungrouping would lose one, so it's refused.
  const own = new Editor({ ...blank(), elements: [{ id: "g", kind: "group", shown_if: when },
    { id: "a", kind: "text", parent: "g", shown_if: { look: "mode", equals: "big", default: "big" } }] });
  assert.match(own.ungroup("g"), /each have their own "Shown while"/);
  // Inside another group: the children move up a level and still take it; one undo puts it back.
  const nested = new Editor({ ...blank(), elements: [{ id: "outer", kind: "group" },
    { id: "g", kind: "group", parent: "outer", shown_if: when }, { id: "a", kind: "text", parent: "g" }] });
  assert.equal(nested.ungroup("g"), null);
  assert.deepEqual([nested.element("a").parent, nested.element("a").shown_if], ["outer", when]);
  nested.undo();
  assert.deepEqual([nested.element("g").shown_if, nested.element("a").shown_if], [when, undefined]);
  nested.redo();
  assert.deepEqual([nested.element("g"), nested.element("a").parent, nested.element("a").shown_if], [null, "outer", when], "redo ungroups again");
  assert.equal(own.element("g").kind, "group");
  assert.equal(own.element("a").shown_if.look, "mode");
  assert.deepEqual([ed.element("l").x, ed.element("l").x2, ed.element("l").layer], [5, 25, "world"]);
});

test("hiding in the editor doesn't change the design", () => {
  const ed = new Editor(blank());
  const id = ed.add("rect", "hud");
  const text = writeDesign(ed.design);
  ed.toggleHidden(id);
  assert.equal(ed.rows("hud")[0].hidden, true);
  assert.equal(writeDesign(ed.design), text);
  assert.equal(ed.canRedo, false);
});

// ---- help ---------------------------------------------------------------------------------

const OPTIONS = [
  { name: "pulse", on: "all", values: "`{rate = r, alpha = a, scale = s}`. `rate` is 0.05 to 20 cycles a second." },
  { name: "alpha", on: "all", values: "0 to 1, default 1: multiplied into the shape's opacity." },
];

test("help takes its range from the spec's options, and says how others see it", () => {
  const h = helpFor(fieldByKey("opts.pulse"), { options: OPTIONS, layer: "hud", value: { rate: 1.5, scale: 1.08 } });
  assert.equal(h.range, "{rate = r, alpha = a, scale = s}. rate is 0.05 to 20 cycles a second.");
  assert.equal(h.lua, "opts = { pulse = { rate = 1.5, scale = 1.08 } }");
  assert.match(h.others, /own screen/);
  assert.match(h.others, /classic clients/);
  assert.ok(h.links.some((l) => l.href.endsWith("#motion")));
  const w = helpFor(fieldByKey("opts.alpha"), { options: [], layer: "world" });
  assert.equal(w.range, ""); // api.json didn't load: no range rather than a made-up one
  assert.match(w.others, /on the map/);
  assert.equal(helpFor(fieldByKey("anchor"), {}).lua, "anchor = 'top'");
});

test("every field has what it does; every spec option it names is a real one", () => {
  const specNames = ["color", "alpha", "blend", "rotate", "scale", "pivot", "tint", "src", "font", "font_advance",
    "width", "key", "ease", "from", "spin", "follow", "pulse"];
  for (const f of FIELDS) {
    assert.ok(f.does, f.key);
    if (f.spec) assert.ok(specNames.includes(f.spec), f.key);
    else assert.ok(f.range, `${f.key} needs its own range`);
  }
});

test("fields by kind, layer and grouping", () => {
  const keys = (e, l) => fieldsFor(e, l).map((f) => f.key);
  assert.ok(keys({ kind: "text" }, "hud").includes("opts.font"));
  assert.ok(!keys({ kind: "image" }, "hud").includes("opts.font"));
  assert.ok(keys({ kind: "image" }, "world").includes("follow"));
  assert.ok(!keys({ kind: "image" }, "world").includes("anchor"));
  assert.ok(!keys({ kind: "text", parent: "g" }, "hud").includes("anchor"));
  assert.deepEqual(keys({ kind: "group" }, "hud"), ["anchor", "x", "y", "visible", "shown_if", "life", "fade"]);
});

test("field values are checked against their ranges", () => {
  assert.equal(fieldProblem(fieldByKey("opts.alpha"), 0.4), null);
  assert.match(fieldProblem(fieldByKey("opts.alpha"), 1.5), /At most 1/);
  assert.match(fieldProblem(fieldByKey("opts.ease"), Number.NaN), /isn't a number/);
  assert.equal(fieldProblem(fieldByKey("opts.color"), "yellow"), null);
  assert.equal(fieldProblem(fieldByKey("opts.color"), "#ffc94d80"), null);
  assert.match(fieldProblem(fieldByKey("opts.color"), "orange"), /hex colour/);
  assert.match(fieldProblem(fieldByKey("opts.tint"), "white"), /hex colour/);
  assert.match(fieldProblem(fieldByKey("opts.pulse"), { rate: 0 }), /rate/);
  assert.match(fieldProblem(fieldByKey("opts.pulse"), { rate: 1 }), /opacity, size or both/);
  const spin = fieldByKey("opts.spin");
  assert.equal(fieldProblem(spin, spin.fromUi(7.9)), null);
  assert.match(fieldProblem(spin, 60), /At most/); // 60 radians a second is past 50
  assert.equal(fieldByKey("opts.rotate").toUi(Math.PI / 2), 90);
  assert.equal(luaValue([0, 0, 32, 32]), "{ 0, 0, 32, 32 }");
  assert.equal(luaValue("it's"), "'it\\'s'");
});

// ---- assets -------------------------------------------------------------------------------

function bmp(width, height) {
  const out = new Uint8Array(54);
  const v = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  v.setUint32(14, 40, true);
  v.setInt32(18, width, true);
  v.setInt32(22, -height, true); // top-down
  return out;
}

test("images: size from the header, checks, paths and uses", () => {
  const p = png(32, 12, () => [255, 255, 255, 255]);
  assert.deepEqual(imageSize(p), { type: "png", width: 32, height: 12 });
  assert.deepEqual(imageSize(bmp(16, 6)), { type: "bmp", width: 16, height: 6 });
  assert.equal(imageSize(new TextEncoder().encode("GIF89a.................")), null);
  assert.equal(assetPath("My Glow.PNG", ["assets/my-glow.png"]), "assets/my-glow-2.png");
  assert.equal(imageProblem("assets/a.png", p), null);
  assert.match(imageProblem("assets/a.bmp", p), /isn't a PNG or BMP/);
  assert.match(imageProblem("assets/a.png", bmp(5000, 2)), /BMP|4096/);
  assert.match(imageProblem("assets/big.bmp", bmp(5000, 2)), /at most 4096/);
  const files = [{ path: "assets/b.png", data: p }, { path: "assets/a.bmp", data: bmp(16, 6) }, { path: "sounds/x.wav", data: p }];
  assert.deepEqual(imagesIn(files).map((i) => i.path), ["assets/a.bmp", "assets/b.png"]);
  const d = { elements: [{ id: "i", kind: "image", asset: "assets/b.png" }, { id: "t", kind: "text", opts: { font: "assets/b.png" } }] };
  assert.deepEqual(usesOf(d, "assets/b.png"), ["i", "t"]);
  // Name effects that draw an image use it too, so it isn't removed from under them.
  d.name_effects = [null, { id: 1, name: "Sparks", emitters: [{ image: "assets/b.png" }] }, { id: 2, name: "Halo", glow: { image: "assets/b.png" } },
    { id: 3, name: "Other", glow: { image: "assets/c.png" }, emitters: [{}] }];
  assert.deepEqual(usesOf(d, "assets/b.png"), ["i", "t", "name effect Sparks", "name effect Halo"]);
  assert.deepEqual(usesOf({ name_effects: [{ id: 4, emitters: [{ image: "assets/c.png" }] }] }, "assets/c.png"), ["name effect 4"]);
  assert.deepEqual(usesOf({ name_effects: { 1: {} } }, "assets/c.png"), [], "a keyed table is no list");
});

test("grid fonts are 16 × 6 cells, rounded down; the slicer cuts a sheet into frames", () => {
  assert.deepEqual(gridFont(128, 96), { ok: true, cell: [8, 16], note: "Cells are 8 × 16: characters 32 to 127, 16 to a row." });
  const odd = gridFont(130, 96);
  assert.equal(odd.ok, true);
  assert.match(odd.note, /last 2 pixels across/);
  assert.equal(gridFont(15, 96).ok, false);
  assert.deepEqual(sliceGrid(64, 32, 2, 1), [[0, 0, 32, 32], [32, 0, 32, 32]]);
  assert.equal(sliceGrid(64, 32, 4, 2).length, 8);
  assert.deepEqual(sliceGrid(64, 32, 0, 1), []);
  assert.deepEqual(sliceGrid(3, 3, 4, 1), []);
});

// ---- layout -------------------------------------------------------------------------------

test("boxes follow the runtime's anchors, alignment, fonts and groups", () => {
  const d = { elements: [
    { id: "c", kind: "text", anchor: "top", y: 20, text: "abcd" },
    { id: "f", kind: "text", anchor: "bottom-right", x: -10, y: -10, text: "{me.kills}", opts: { font: "assets/f.png", scale: 2 } },
    { id: "r", kind: "rect", anchor: "center", w: 100, h: 50 },
    { id: "i", kind: "image", anchor: "top-left", asset: "assets/g.png", opts: { src: [0, 0, 24, 24] } },
    { id: "w", kind: "rect", layer: "world", follow: "me", x: -8, y: -8, w: 16, h: 16 },
  ] };
  const images = { "assets/f.png": { width: 128, height: 96 } };
  const b = Object.fromEntries(layoutBoxes(d, { width: 1280, height: 720, images }).map((x) => [x.id, x]));
  assert.deepEqual([b.c.x, b.c.y, b.c.w, b.c.h, b.c.rough], [640 - 16, 20, 32, 16, true]);
  // "{me.kills}" is measured as two characters; 8-wide cells at scale 2, right-aligned to x.
  assert.deepEqual([b.f.x, b.f.y, b.f.w, b.f.h, b.f.rough], [1270 - 32, 710 - 32, 32, 32, false]);
  assert.deepEqual([b.r.x, b.r.y], [590, 335]);
  assert.deepEqual([b.i.w, b.i.h], [24, 24]);
  assert.deepEqual([b.w.layer, b.w.x, b.w.y], ["world", 632, 352]);
});

test("an element past the edge at some screen size is found", () => {
  const d = { elements: [
    { id: "ok", kind: "rect", anchor: "bottom-right", x: -10, y: -10, w: 100, h: 30 },
    { id: "far", kind: "rect", anchor: "top-left", x: 700, y: 10, w: 100, h: 30 },
  ] };
  assert.deepEqual(offScreen(layoutBoxes(d, { width: 1280, height: 720 }), 1280, 720), []);
  const any = offScreenAnywhere(d);
  assert.deepEqual(Object.keys(any), ["far"]);
  assert.deepEqual(any.far, ["1280 × 720 · scale 2"]); // a HUD 640 units wide
});

test("every group the issue names is in Layers", () => {
  assert.deepEqual(GROUPS.map((g) => g.label), ["HUD", "Panels", "World", "Under ships and names", "Ships", "Names"]);
});

// Rules and counters (the When tab) -------------------------------------------------------

const whenDesign = () => ({
  elements: [{ id: "banner", kind: "text", text: "{counter.round:clock} left", visible: "shown" }],
  counters: [{ id: "round", from: 120, step: -1, every: 1, stop_at: 0 }],
});

test("rules: add, select, move, remove, with undo", () => {
  const ed = new Editor(whenDesign());
  assert.equal(ed.addRule({ id: "r1", when: "load", actions: [] }), 0);
  assert.equal(ed.addRule({ id: "r2", when: "kill.mine", actions: [] }), 1);
  assert.equal(ed.selectedRule, 1);
  assert.ok(ed.moveRule(1, "up"));
  assert.deepEqual(ed.rules.map((r) => r.id), ["r2", "r1"]);
  assert.equal(ed.selectedRule, 0);
  assert.equal(ed.moveRule(0, "up"), false);
  ed.removeRule(0);
  assert.deepEqual(ed.rules.map((r) => r.id), ["r1"]);
  assert.equal(ed.selectedRule, 0);
  ed.removeRule(0);
  assert.equal(ed.design.rules, undefined, "no empty rules table is kept");
  assert.equal(ed.selectedRule, null);
  ed.undo();
  assert.deepEqual(ed.rules.map((r) => r.id), ["r1"]);
});

test("a custom moment cleared stays the rule's moment, as '': the design reads back, and the rule names the problem", () => {
  const ed = new Editor(blank());
  const i = ed.addRule(newRule("custom", ed.design));
  assert.equal(typeof ed.design.rules[i].when, "string");
  ed.setRule(i, "when", "");
  assert.equal(ed.design.rules[i].when, "");
  const back = readDesign(writeDesign(ed.design));
  assert.equal(back.ok, true, back.message);
  assert.equal(back.design.rules[i].when, "");
  assert.ok(ruleProblems(ed.design).some((p) => p.field === "when" && /^Name the moment/.test(p.message)));
  ed.setRule(i, "title", "x");
  ed.setRule(i, "title", "");
  assert.equal("title" in ed.design.rules[i], false, "any other field cleared goes");
});

test("duplicate with step: a hand-written moment that isn't text is copied as it is", () => {
  for (const when of [5, false]) {
    const ed = new Editor({ ...blank(), rules: [{ id: "r", when, actions: [] }] });
    ed.duplicateRule(0, { step: true });
    assert.equal(ed.design.rules[1].when, when, String(when));
  }
});

test("rules: typing in a field is one undo step; conditions clear to nothing", () => {
  const ed = new Editor(whenDesign());
  ed.addRule({ id: "r1", when: "chat.arena", cond: { contains: "" }, actions: [] });
  for (const t of ["r", "ro", "round over"]) ed.setRule(0, "cond.contains", t);
  assert.equal(ed.rules[0].cond.contains, "round over");
  ed.undo();
  assert.equal(ed.rules[0].cond.contains, "");
  ed.setCond(0, { streak_at_least: undefined, counter: "" });
  assert.equal(ed.rules[0].cond, undefined);
  ed.setCond(0, { counter: "round", below: 10 });
  assert.deepEqual(ed.rules[0].cond, { counter: "round", below: 10 });
});

test("actions: add, set, move, replace, remove", () => {
  const ed = new Editor(whenDesign());
  ed.addRule({ id: "r1", when: "load", actions: [] });
  ed.addAction(0, { act: "show", target: "banner" });
  ed.addAction(0, { act: "burst", spec: { count: 10, at: "me" } });
  ed.setAction(0, 1, "spec.count", 20);
  ed.setAction(0, 1, "spec.at", "element:banner");
  assert.deepEqual(ed.rules[0].actions[1], { act: "burst", spec: { count: 20, at: "element:banner" } });
  assert.ok(ed.moveAction(0, 1, "up"));
  assert.equal(ed.rules[0].actions[0].act, "burst");
  assert.equal(ed.moveAction(0, 0, "up"), false);
  ed.replaceAction(0, 0, { act: "start", counter: "round" });
  assert.deepEqual(ed.rules[0].actions[0], { act: "start", counter: "round" });
  ed.removeAction(0, 0);
  assert.deepEqual(ed.rules[0].actions, [{ act: "show", target: "banner" }]);
});

test("renaming an element follows into burst places", () => {
  const ed = new Editor(whenDesign());
  ed.addRule({ id: "r1", when: "load", actions: [{ act: "show", target: "banner" }, { act: "burst", spec: { at: "element:banner" } }] });
  assert.equal(ed.rename("banner", "title"), null);
  assert.deepEqual(ed.rules[0].actions, [{ act: "show", target: "title" }, { act: "burst", spec: { at: "element:title" } }]);
});

test("counters: add, set, rename everywhere, and removal refuses while used", () => {
  const ed = new Editor(whenDesign());
  assert.equal(ed.addCounter("round"), "round2");
  ed.setCounter("round2", "from", 30);
  assert.equal(ed.counter("round2").from, 30);
  ed.addRule({ id: "r1", when: "counter.round.end", actions: [{ act: "reset", counter: "round" }, { act: "set", target: "banner", field: "text", value: "{counter.round}!" }] });
  ed.addRule({ id: "r2", when: "every.1", cond: { counter: "round", below: 10 }, actions: [] });
  assert.deepEqual(ed.counterUses("round"), { rules: [1, 2], elements: [] });
  assert.equal(ed.removeCounter("round"), "round is used by rules 1, 2: change them first.");
  assert.equal(ed.renameCounter("round", "Bad"), "A counter's name is a lower-case letter, then up to 31 letters, digits, - or _.");
  assert.match(ed.renameCounter("round", "round2"), /already/);
  assert.equal(ed.renameCounter("round", "clock"), null);
  assert.equal(ed.rules[0].when, "counter.clock.end");
  assert.equal(ed.rules[0].actions[0].counter, "clock");
  assert.equal(ed.rules[0].actions[1].value, "{counter.clock}!");
  assert.equal(ed.rules[1].cond.counter, "clock");
  assert.equal(ed.element("banner").text, "{counter.clock:clock} left");
  assert.equal(ed.removeCounter("round2"), null);
  assert.deepEqual(ed.counters.map((c) => c.id), ["clock"]);
});

test("counters: a rename reaches element states and show values; a state keeps it from removal", () => {
  const d = whenDesign();
  d.elements[0].states = [{ test: { counter: "round", below: 10 }, opts: { color: "#ff0000" } }];
  const ed = new Editor(d);
  ed.addRule({ id: "r1", when: "load", actions: [{ act: "show", target: "banner", vars: { left: "{counter.round:clock}" } }] });
  assert.equal(ed.renameCounter("round", "clock"), null);
  assert.equal(ed.element("banner").states[0].test.counter, "clock");
  assert.equal(ed.rules[0].actions[0].vars.left, "{counter.clock:clock}");
  ed.removeRule(0);
  assert.deepEqual(ed.counterUses("clock"), { rules: [], elements: ["banner"] });
  assert.equal(ed.removeCounter("clock"), "clock is used by the look of banner: change it first.");
});

test("sounds: a track a Music action plays is in use, as one a Sound action plays", () => {
  const ed = new Editor(whenDesign());
  ed.addRule({ id: "r1", when: "load", actions: [{ act: "music", asset: "sounds/theme.ogg", loop: true }] });
  ed.addRule({ id: "r2", when: "death", actions: [{ act: "music", fade: 2 }] }); // stops the music
  assert.deepEqual(ed.soundUses("sounds/theme.ogg"), [1]);
  assert.equal(ed.soundRemoveProblem("sounds/theme.ogg"), "theme.ogg is played by rule 1: change it first.");
  ed.setAction(0, 0, "asset", undefined);
  assert.deepEqual(ed.soundUses("sounds/theme.ogg"), []);
});

test("rules: changing the moment is one undo step", () => {
  const ed = new Editor(whenDesign());
  ed.addRule({ id: "r1", when: "streak", cond: { streak_at_least: 2 }, actions: [] });
  ed.setMoment(0, "chat.arena", { contains: "" });
  assert.deepEqual(ed.rules[0], { id: "r1", when: "chat.arena", cond: { contains: "" }, actions: [] });
  ed.undo();
  assert.deepEqual(ed.rules[0], { id: "r1", when: "streak", cond: { streak_at_least: 2 }, actions: [] });
});

test("sounds: rules that play one are named, and its removal is refused while they do", () => {
  const ed = new Editor(whenDesign());
  ed.addRule({ id: "r1", when: "kill.mine", actions: [{ act: "sound", asset: "sounds/double.wav" }] });
  ed.addRule({ id: "r2", when: "death", actions: [{ act: "show", target: "banner" }] });
  ed.addRule({ id: "r3", when: "goal", actions: [{ act: "sound", asset: "sounds/double.wav" }, { act: "sound", asset: "sounds/goal.wav" }] });
  assert.deepEqual(ed.soundUses("sounds/double.wav"), [1, 3]);
  assert.deepEqual(ed.soundUses("sounds/goal.wav"), [3]);
  assert.deepEqual(ed.soundUses("sounds/none.wav"), []);
  assert.equal(ed.soundRemoveProblem("sounds/double.wav"), "double.wav is played by rules 1, 3: change them first.");
  assert.equal(ed.soundRemoveProblem("sounds/goal.wav"), "goal.wav is played by rule 3: change it first.");
  assert.equal(ed.soundRemoveProblem("sounds/none.wav"), null);
  // Using one in a rule (as "Add a sound…" picks it) makes it in use; changing the rule frees it.
  ed.setAction(1, 0, "asset", undefined);
  ed.addAction(1, { act: "sound", asset: "sounds/none.wav" });
  assert.deepEqual(ed.soundUses("sounds/none.wav"), [2]);
  ed.removeRule(0);
  assert.equal(ed.soundRemoveProblem("sounds/double.wav"), "double.wav is played by rule 2: change it first.");
});

test("the history keeps the pack's own scripts with the design: typing is one step, a change to both is one", () => {
  const e = new Editor(blank(), { scripts: { "scripts/main.lua": "-- mine\n" } });
  e.setScript("scripts/main.lua", "-- mine\nprint(1)\n");
  e.setScript("scripts/main.lua", "-- mine\nprint(12)\n");
  assert.equal(e.past.length, 1, "typing in one script is one undo step");
  e.add("text");
  e.change((d, s) => { d.elements = []; s["scripts/main.lua"] += "-- turned\n"; });
  assert.equal(e.past.length, 3);
  e.undo();
  assert.equal(e.design.elements.length, 1, "undo puts the design back");
  assert.equal(e.scripts["scripts/main.lua"], "-- mine\nprint(12)\n", "and the script, in the same step");
  e.redo();
  assert.deepEqual([e.design.elements, e.scripts["scripts/main.lua"]], [[], "-- mine\nprint(12)\n-- turned\n"]);
  e.undo(); e.undo(); e.undo();
  assert.deepEqual(e.scripts, { "scripts/main.lua": "-- mine\n" });
  assert.equal(e.canUndo, false);
  const before = e.past.length;
  e.setScript("scripts/main.lua", "-- mine\n");
  assert.equal(e.past.length, before, "setting a script to what it holds is no step");
  const outside = { "scripts/main.lua": "x" };
  const f = new Editor(blank(), { scripts: outside });
  f.setScript("scripts/main.lua", "y");
  assert.equal(outside["scripts/main.lua"], "x", "the editor keeps its own copy");
});

test("the look's settings can't bring a newer runtime's token: a look text holds no braces but its own", () => {
  // runtimeNeeded reads no look settings. A text setting whose default holds the game clock or a
  // kill's tokens is refused, so the look has no settings and each binding keeps its own default.
  const bound = { ...blank(), runtime: "1.7.0", elements: [{ id: "t", kind: "text", anchor: "top-left", x: 0, y: 0, opts: {}, text: { look: "title", default: "Go" } }] };
  for (const d of ["{game.clock:clock}", "{game.clock}", "{event.killer.name}", "{event.bounty:int}"]) {
    const look = loadLook([{ key: "title", type: "text", name: "Title", default: d, tokens: ["team", "player", "score"] }], undefined, []);
    assert.deepEqual(look.settings, [], d);
    assert.ok(look.problems.length, d);
    const saved = withLookDefaults(bound, look);
    assert.equal(saved.elements[0].text.default, "Go", `${d}: the binding keeps its own default`);
    assert.equal(runtimeNeeded(saved), "1.7.0", d);
  }
  // A default with the look's own tokens is kept and written into the binding, and needs only the look's runtime.
  const look = loadLook([{ key: "title", type: "text", name: "Title", default: "{team} leads by {score}", tokens: ["team", "score"] }], undefined, []);
  assert.equal(look.settings.length, 1);
  const saved = withLookDefaults(bound, look);
  assert.equal(saved.elements[0].text.default, "{team} leads by {score}");
  assert.equal(runtimeNeeded(saved), "1.7.0");
});

test("a hand-written pivot or frame that isn't a list lays out as the runtime draws it", () => {
  const screen = { width: 1280, height: 720 };
  const box = (opts, kind = "rect") => layoutBoxes({ ...blank(), elements: [{ id: "b", kind, anchor: "top-left", x: 100, y: 100, w: 40, h: 20, opts }] }, screen)[0];
  const mid = box({ scale: 2 });
  assert.deepEqual([mid.x, mid.y, mid.w, mid.h], [80, 90, 80, 40], "scaled about the middle");
  assert.deepEqual([box({ scale: 2, pivot: [0, 0] }).x, box({ scale: 2, pivot: [0, 0] }).y], [100, 100], "a pivot of its own");
  for (const pivot of [5, "a", "00", { x: 0 }, [], ["a", "b"], ["", " "]]) {
    const b = box({ scale: 2, pivot });
    assert.deepEqual([b.x, b.y, b.w, b.h], [mid.x, mid.y, mid.w, mid.h], JSON.stringify(pivot));
  }
  // Each number on its own, as the runtime's tonumber: text that is a number counts.
  for (const [pivot, at] of [[[0], [100, 90]], [[0, "x"], [100, 90]], [["0", "0"], [100, 100]], [["x", 1], [80, 80]]]) {
    const b = box({ scale: 2, pivot });
    assert.deepEqual([b.x, b.y], at, JSON.stringify(pivot));
  }
  // An image's frame: a list gives its size; anything else is the whole image.
  const images = { "i.png": { width: 64, height: 48 } };
  const img = (src) => layoutBoxes({ ...blank(), elements: [{ id: "i", kind: "image", asset: "i.png", anchor: "top-left", x: 0, y: 0, opts: src === undefined ? {} : { src } }] }, { ...screen, images })[0];
  assert.deepEqual([img([0, 0, 16, 8]).w, img([0, 0, 16, 8]).h], [16, 8]);
  assert.deepEqual([img([0, 0, "16", "8"]).w, img([0, 0, "16", "8"]).h], [16, 8], "text that is a number");
  assert.deepEqual([img([0, 0, "a", null]).w, img([0, 0, "a", null]).h], [32, 32], "as the runtime: no size of its own");
  // The box is a guess (rough) where its size is: no image, or a frame without its numbers.
  assert.equal(img(undefined).rough, false);
  assert.equal(img([0, 0, 16, 8]).rough, false);
  assert.equal(img([0, 0, "a", null]).rough, true);
  assert.equal(img([0, 0, 16, "b"]).rough, true);
  const unknown = layoutBoxes({ ...blank(), elements: [{ id: "i", kind: "image", asset: "x.png", anchor: "top-left", x: 0, y: 0, opts: {} }] }, { ...screen, images })[0];
  assert.equal(unknown.rough, true, "an image not in the pack");
  const framed = layoutBoxes({ ...blank(), elements: [{ id: "i", kind: "image", asset: "x.png", anchor: "top-left", x: 0, y: 0, opts: { src: [0, 0, 16, 8] } }] }, { ...screen, images })[0];
  assert.equal(framed.rough, false, "a frame gives the size without the image");
  // Each side on its own: a side set on the element is no guess; a frame's 0 is none.
  const sized = (w, src) => layoutBoxes({ ...blank(), elements: [{ id: "i", kind: "image", asset: "x.png", anchor: "top-left", x: 0, y: 0, w, opts: { src } }] }, { ...screen, images })[0];
  assert.deepEqual([sized(10, [0, 0, "x", 20]).w, sized(10, [0, 0, "x", 20]).h, sized(10, [0, 0, "x", 20]).rough], [10, 20, false]);
  assert.equal(sized(10, [0, 0, 16, "x"]).rough, true);
  assert.deepEqual([img([0, 0, 0, 0]).w, img([0, 0, 0, 0]).rough], [32, true], "a frame of no size");
  const tall = layoutBoxes({ ...blank(), elements: [{ id: "i", kind: "image", asset: "x.png", anchor: "top-left", x: 0, y: 0, h: 10, opts: { src: [0, 0, 20, "x"] } }] }, { ...screen, images })[0];
  assert.deepEqual([tall.w, tall.h, tall.rough], [20, 10, false], "a side set on the element, the other from the frame");
  const flat = layoutBoxes({ ...blank(), elements: [{ id: "i", kind: "image", asset: "z.png", anchor: "top-left", x: 0, y: 0, opts: {} }] }, { ...screen, images: { "z.png": { width: 0, height: 8 } } })[0];
  assert.deepEqual([flat.w, flat.h, flat.rough], [32, 8, true], "an image of no width");
  for (const src of [undefined, "abcd", 5, { x: 0 }]) assert.deepEqual([img(src).w, img(src).h], [64, 48], String(JSON.stringify(src)));
});
