// The When tab's wiring on a small DOM stand-in (dom.mjs): the Sound picker's "Add a sound…"
// path and the "in a row" help. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument, tick } from "./dom.mjs";
import { createWhenView } from "../../static/create/when-page.js";
import { Editor } from "../../static/create/editor.js";
import { newRule, newAction, MOMENTS } from "../../static/create/rules.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const IDS = ["editor", "w-list", "w-rule", "w-cat"];
let undo = () => {};
after(() => undo());

/** The When tab on a design with two rules, each with one Sound action playing `sounds/a.wav`. */
function whenTab({ addSounds } = {}) {
  undo();
  const { $, el, body } = page(IDS);
  undo = installDocument(body);
  const e = new Editor(structuredClone({ ...BLANK_DESIGN }));
  for (const n of [0, 1]) {
    e.addRule(newRule("kill.mine", e.design));
    e.addAction(n, newAction("sound", e.design));
    e.setAction(n, 0, "asset", "sounds/a.wav");
  }
  const files = ["sounds/a.wav"];
  const calls = [];
  const view = createWhenView({
    $, el, ed: () => e, sounds: () => files, fire: () => {}, canFire: () => false,
    addSounds: async (list) => { calls.push(list); return addSounds ? addSounds(list, files) : []; },
  });
  e.onChange(() => view.render());
  e.selectRule(0);
  view.render();
  const picker = () => $("w-rule").labelled("Sound");
  const fileInputs = () => body.all().filter((x) => x.tagName === "INPUT" && x.type === "file");
  const assets = () => e.rules.map((r) => r.actions[0].asset);
  return { $, e, view, body, picker, fileInputs, assets, calls };
}

const ADD = "\u0000add";

test("Add a sound… never saves its placeholder, and opens a hidden file input", async () => {
  const t = whenTab();
  const s = t.picker();
  assert.ok(s.all().some((o) => o.value === ADD && o.textContent === "Add a sound…"));
  s.value = ADD;
  await s.fire("change");
  assert.equal(s.value, "sounds/a.wav", "the picker goes back to the action's sound");
  assert.deepEqual(t.assets(), ["sounds/a.wav", "sounds/a.wav"]);
  const [pick] = t.fileInputs();
  assert.ok(pick, "a file input was added");
  assert.equal(pick.hidden, true);
  assert.match(pick.accept, /\.wav/);
});

test("a good file sets the new sound on that action only, and the input goes", async () => {
  const t = whenTab({ addSounds: async (list, files) => { files.push("sounds/boom.wav"); return ["sounds/boom.wav"]; } });
  t.e.selectRule(1);
  t.view.render();
  const s = t.picker();
  s.value = ADD;
  await s.fire("change");
  const [pick] = t.fileInputs();
  pick.files = [{ name: "Boom.wav" }];
  await pick.fire("change");
  await tick();
  assert.deepEqual(t.calls, [[{ name: "Boom.wav" }]]);
  assert.deepEqual(t.assets(), ["sounds/a.wav", "sounds/boom.wav"]);
  assert.equal(t.fileInputs().length, 0);
});

test("a refused file, or none added, leaves the action as it was", async () => {
  const t = whenTab({ addSounds: async () => [] });
  const s = t.picker();
  s.value = ADD;
  await s.fire("change");
  const [pick] = t.fileInputs();
  pick.files = [{ name: "notes.txt" }];
  await pick.fire("change");
  assert.deepEqual(t.assets(), ["sounds/a.wav", "sounds/a.wav"]);
  assert.equal(t.fileInputs().length, 0);
});

test("cancelling leaves no file input behind", async () => {
  const t = whenTab();
  const s = t.picker();
  s.value = ADD;
  await s.fire("change");
  assert.equal(t.fileInputs().length, 1);
  await t.fileInputs()[0].fire("cancel");
  assert.equal(t.fileInputs().length, 0);
  assert.deepEqual(t.calls, []);
  assert.deepEqual(t.assets(), ["sounds/a.wav", "sounds/a.wav"]);
});

test("the in-a-row help shows only once a rule counts in a row", () => {
  const t = whenTab();
  const help = (id) => MOMENTS.find((m) => m.id === id).chainHelp;
  const shows = (text) => t.$("w-rule").all().some((x) => x.textContent === text);
  assert.equal(shows(help("kill.mine")), false);
  t.e.setRule(0, "within", 3);
  assert.equal(shows(help("kill.mine")), true);
  t.e.setMoment(0, "kill", {});
  t.e.setRule(0, "within", 3);
  assert.equal(shows(help("kill")), true);
  assert.equal(shows(help("kill.mine")), false);
  t.e.setRule(0, "within", undefined);
  assert.equal(shows(help("kill")), false);
});

test("Duplicate copies the selected rule below it, stepping numbers unless that's unticked", async () => {
  const t = whenTab();
  t.e.setRule(0, "id", "t2");
  const dup = () => t.$("w-rule").all().find((x) => x.tagName === "BUTTON" && x.textContent === "Duplicate");
  const step = () => t.$("w-rule").all().find((x) => x.type === "checkbox");
  assert.equal(step().checked, true, "step numbers starts on");
  await dup().fire("click");
  assert.deepEqual(t.e.rules.map((r) => r.id), ["t2", "t3", t.e.rules[2].id]);
  assert.equal(t.e.selectedRule, 1);
  step().checked = false;
  await step().fire("change");
  await dup().fire("click");
  assert.equal(t.e.rules.length, 4);
  assert.equal(t.e.selectedRule, 2);
  assert.equal(step().checked, false, "the choice holds across redraws");
});
