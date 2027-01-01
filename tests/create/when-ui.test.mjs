// The When tab's wiring on a small DOM stand-in (dom.mjs): the Sound and Music rows, the picker's
// "Add a sound…" path, the Sound section's meters and script list, and the "in a row" help.
// Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument, tick } from "./dom.mjs";
import { createWhenView } from "../../static/create/when-page.js";
import { Editor } from "../../static/create/editor.js";
import { newRule, newAction, MOMENTS, soundKey, ruleProblems } from "../../static/create/rules.js";
import { BLANK_DESIGN } from "../../static/create/open.js";
import { loadLook } from "../../static/create/look.js";
import { RUNTIME_VERSION } from "../../static/create/design.js";

const IDS = ["editor", "w-list", "w-rule", "w-cat"];
let undo = () => {};
after(() => undo());

/**
 * The When tab on the design `build` leaves the editor with. `files` is the pack's sound paths and
 * `luaSounds` what the pack's own Lua plays; a test may push onto the returned `files` and re-render
 * to change what the pack holds.
 */
function tab(build = () => {}, { addSounds, files = ["sounds/a.wav"], luaSounds = () => [], soundSeconds,
  fire = () => {}, canFire = () => false, timed, look, paths } = {}) {
  undo();
  const { $, el, body } = page(IDS);
  undo = installDocument(body);
  const e = new Editor(structuredClone({ ...BLANK_DESIGN }));
  build(e);
  const calls = [];
  const view = createWhenView({
    $, el, ed: () => e, sounds: () => files, soundSeconds, luaSounds, fire, canFire, timed,
    ...(look ? { look: () => look.value } : {}), ...(paths ? { paths: () => paths } : {}),
    addSounds: async (list) => { calls.push(list); return addSounds ? addSounds(list, files) : []; },
  });
  e.onChange(() => view.render());
  e.selectRule(0);
  view.render();
  const fileInputs = () => body.all().filter((x) => x.tagName === "INPUT" && x.type === "file");
  return {
    $, e, view, body, files, calls, fileInputs,
    picker: () => $("w-rule").labelled("Sound"),
    assets: () => e.rules.map((r) => r.actions[0].asset),
    /** A control of the selected rule, re-found each time: a change redraws the row. */
    labelled: (label) => $("w-rule").labelled(label),
    /** Everything in the left column with this class. */
    inList: (cls) => $("w-list").all().filter((x) => x.className === cls),
  };
}

/** The When tab on a design with two rules, each with one Sound action playing `sounds/a.wav`. */
function whenTab(opts = {}) {
  return tab((e) => {
    for (const n of [0, 1]) {
      e.addRule(newRule("kill.mine", e.design));
      e.addAction(n, newAction("sound", e.design));
      e.setAction(n, 0, "asset", "sounds/a.wav");
    }
  }, opts);
}

/** The When tab on one rule with one fresh action of each kind in `kinds`, in order. */
function kindsTab(kinds, opts = {}) {
  return tab((e) => {
    e.addRule(newRule("load", e.design));
    for (const k of kinds) e.addAction(0, newAction(k, e.design));
  }, opts);
}

/**
 * The music picker's "stop the music" option's value, read off the row rather than written here: it
 * stands in for no track, as ADD stands in for no file, and no pack path can be either.
 */
const stopValue = (t) => t.labelled("Music track").all()
  .find((o) => o.tagName === "OPTION" && o.textContent === "stop the music").value;

/** The music row's loop box, found by the label that wraps it (it has no aria-label of its own). */
const loopBox = (t) => t.$("w-rule").all()
  .find((x) => x.tagName === "LABEL" && x.textContent.trim() === "loop").all().find((x) => x.type === "checkbox");

/**
 * Types `text` into a field. Not dom.mjs's `type`, which an input that has a type of its own (a
 * number, a checkbox) shadows with that type.
 */
const fill = async (input, text) => { input.value = text; await input.fire("input"); };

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

test("a sound added from the row while it replaces its own voice is named after the new file", async () => {
  const t = whenTab({ addSounds: async (list, files) => { files.push("sounds/boom.wav"); return ["sounds/boom.wav"]; } });
  t.e.setAction(0, 0, "key", soundKey("sounds/a.wav"));
  // Set while the file picker is open: the new file keeps it.
  const s = t.picker();
  s.value = ADD;
  await s.fire("change");
  t.e.setAction(0, 0, "volume", 0.5);
  const [pick] = t.fileInputs();
  pick.files = [{ name: "Boom.wav" }];
  await pick.fire("change");
  await tick();
  const a = t.e.rules[0].actions[0];
  assert.deepEqual([a.asset, a.key, a.volume], ["sounds/boom.wav", soundKey("sounds/boom.wav"), 0.5]);
  assert.equal(t.e.rules[1].actions[0].key, undefined, "the other rule's sound is untouched");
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

// ---- the Music row --------------------------------------------------------------------------------

test("a Music action offers the pack's tracks, and stopping the music", async () => {
  const t = kindsTab(["music"], { files: ["sounds/theme.ogg"] });
  const pick = () => t.labelled("Music track");
  const stop = stopValue(t);
  const act = () => t.e.rules[0].actions[0];
  const options = () => pick().all().filter((x) => x.tagName === "OPTION");
  // An option's value is the pack path; its label is the file's name without the folder. A new
  // Music action has no track yet: it shows "pick a track", which isn't stopping the music.
  assert.equal(act().asset, "");
  assert.deepEqual(options().map((o) => o.value), ["", stop, "sounds/theme.ogg", ADD]);
  assert.deepEqual(options().map((o) => o.textContent), ["pick a track", "stop the music", "theme.ogg", "Add a sound…"]);
  assert.equal(pick().value, "", "a new Music action asks for a track");
  assert.deepEqual(options().map((o) => o.disabled), [true, false, false, false], "and that can't be chosen back");
  assert.notEqual(stop, "", "stop is its own choice");
  // Music is one track: no place, no pitch, and no voice to replace.
  for (const label of ["Where it plays", "Pitch", "If it's still playing"]) assert.equal(t.labelled(label), null, label);
  pick().value = "sounds/theme.ogg";
  await pick().fire("change");
  assert.equal(act().asset, "sounds/theme.ogg");
  assert.deepEqual(options().map((o) => o.textContent), ["stop the music", "theme.ogg", "Add a sound…"],
    "once there's a track, there's no going back to none picked");
  pick().value = stop;
  await pick().fire("change");
  assert.equal("asset" in act(), false, "stopping the music leaves no track");
  assert.equal(act().loop, true, "and leaves the rest of the action alone");
  assert.equal(pick().value, stop, "and the row shows it stops the music");
});

test("a new Music action's empty track is a problem until a track or stop is chosen", async () => {
  const t = kindsTab(["music"], { files: ["sounds/theme.ogg"] });
  const pick = () => t.labelled("Music track");
  pick().value = "";
  await pick().fire("change");
  assert.equal(t.e.rules[0].actions[0].asset, "", "choosing the placeholder changes nothing");
  pick().value = stopValue(t);
  await pick().fire("change");
  assert.equal("asset" in t.e.rules[0].actions[0], false);
});

test("the music row's loop box is on unless the track is set to play once", async () => {
  const t = kindsTab(["music"], { files: ["sounds/theme.ogg"] });
  const act = () => t.e.rules[0].actions[0];
  assert.equal(loopBox(t).checked, true);
  loopBox(t).checked = false;
  await loopBox(t).fire("change");
  assert.equal(act().loop, false, "off is written as false, so the track plays once");
  assert.equal(loopBox(t).checked, false, "and the box stays off");
  loopBox(t).checked = true;
  await loopBox(t).fire("change");
  assert.equal(act().loop, true);
});

test("the music row's volume and fades", async () => {
  const t = kindsTab(["music"], { files: ["sounds/theme.ogg"] });
  await fill(t.labelled("Volume"), "0.5");
  await fill(t.labelled("Fade in"), "2");
  await fill(t.labelled("Crossfade"), "3");
  assert.deepEqual(t.e.rules[0].actions[0], { act: "music", asset: "", volume: 0.5, loop: true, fade: 2, crossfade: 3 });
});

test("stopping the music offers only its fade out", async () => {
  const t = kindsTab(["music"], { files: ["sounds/theme.ogg"] });
  const pick = () => t.labelled("Music track");
  const act = () => t.e.rules[0].actions[0];
  pick().value = "sounds/theme.ogg";
  await pick().fire("change");
  await fill(t.labelled("Fade in"), "2");
  pick().value = stopValue(t);
  await pick().fire("change");
  // Volume, loop and crossfade do nothing to a track that stops, so they go; the fade is a fade out.
  for (const label of ["Volume", "Crossfade", "Fade in"]) assert.equal(t.labelled(label), null, label);
  assert.equal(t.$("w-rule").all().some((x) => x.tagName === "LABEL" && x.textContent.trim() === "loop"), false, "no loop box");
  const out = t.labelled("Fade out");
  assert.ok(out, "a fade out");
  assert.equal(String(out.value), "2", "showing the fade the action has");
  assert.match(out.title, /Fade out over 0 to 10 seconds/);
  assert.ok(t.$("w-rule").all().some((x) => x.textContent === "fading out over"));
  await fill(out, "4");
  assert.equal(act().fade, 4);
  // Back to a track: everything a starting track takes is offered again.
  pick().value = "sounds/theme.ogg";
  await pick().fire("change");
  for (const label of ["Volume", "Crossfade", "Fade in"]) assert.ok(t.labelled(label), label);
  assert.equal(t.labelled("Fade out"), null);
});

// ---- the Sound row ---------------------------------------------------------------------------------

test("a Sound action's pitch is 0.5 to 2, and the row says so", async () => {
  const t = kindsTab(["sound"]);
  t.e.setAction(0, 0, "asset", "sounds/a.wav");
  const pitch = () => t.labelled("Pitch");
  assert.equal(pitch().value, "", "no pitch until the author sets one");
  assert.deepEqual([pitch().min, pitch().max], ["0.5", "2"]);
  assert.match(pitch().title, /0\.5 to 2: 1 is the sound's own rate/);
  await fill(pitch(), "1.5");
  assert.equal(t.e.rules[0].actions[0].pitch, 1.5);
  t.view.render();
  // The stand-in keeps a number as the number it was given; a browser's input shows it as "1.5".
  assert.equal(String(pitch().value), "1.5");
  assert.deepEqual(t.$("w-rule").all().filter((x) => x.className === "c2-msg err").map((x) => x.textContent), []);
});

test("a sound that replaces one still playing is named by the file it plays", async () => {
  const t = kindsTab(["sound"], { files: ["sounds/ding.wav", "sounds/dong.wav"] });
  const act = () => t.e.rules[0].actions[0];
  const over = () => t.labelled("If it's still playing");
  assert.deepEqual(over().all().filter((x) => x.tagName === "OPTION").map((o) => o.value), ["", "replace"]);
  t.e.setAction(0, 0, "asset", "sounds/ding.wav");
  assert.equal(over().value, "");
  over().value = "replace";
  await over().fire("change");
  assert.equal(act().key, soundKey("sounds/ding.wav"), "the voice is named after the file");
  assert.match(act().key, /^sound:[0-9a-f]{8}$/);
  assert.equal(over().value, "replace");
  // A new file picked in the row is named after itself, in the same undo step.
  t.picker().value = "sounds/dong.wav";
  await t.picker().fire("change");
  assert.deepEqual([act().asset, act().key], ["sounds/dong.wav", soundKey("sounds/dong.wav")]);
  assert.equal(over().value, "replace");
  t.e.undo();
  assert.deepEqual([act().asset, act().key], ["sounds/ding.wav", soundKey("sounds/ding.wav")], "one undo puts both back");
  // A key written by hand, shared so several sounds cut each other off, is the author's: it stays.
  t.e.setAction(0, 0, "key", "voice");
  t.picker().value = "sounds/dong.wav";
  await t.picker().fire("change");
  assert.deepEqual([act().asset, act().key], ["sounds/dong.wav", "voice"]);
  // Emptied, then a file picked: a key the row made follows the new file; a hand-written one stays.
  t.e.setAction(0, 0, "asset", undefined);
  t.picker().value = "sounds/ding.wav";
  await t.picker().fire("change");
  assert.deepEqual([act().asset, act().key], ["sounds/ding.wav", "voice"]);
  t.e.setAction(0, 0, "key", soundKey("sounds/dong.wav"));
  t.e.setAction(0, 0, "asset", undefined);
  t.picker().value = "sounds/ding.wav";
  await t.picker().fire("change");
  assert.deepEqual([act().asset, act().key], ["sounds/ding.wav", soundKey("sounds/ding.wav")]);
  // However long the file's path, the name is within the client's 64 bytes.
  const longPath = `sounds/${"é".repeat(80)}.wav`;
  t.files.push(longPath);
  t.e.setAction(0, 0, "key", undefined);
  t.e.setAction(0, 0, "asset", longPath);
  over().value = "replace";
  await over().fire("change");
  assert.equal(act().key, soundKey(longPath));
  assert.ok(new TextEncoder().encode(act().key).length <= 64);
  assert.deepEqual(ruleProblems(t.e.design, { sounds: t.files }), []);
  // Unticked, each start holds a voice of its own.
  over().value = "";
  await over().fire("change");
  assert.equal("key" in act(), false);
  assert.equal(over().value, "");
});

// ---- the Sound section ------------------------------------------------------------------------------

test("the Sound section meters what the rules could start and hold, and colours it", () => {
  const at = (n) => {
    const t = kindsTab(Array.from({ length: n }, () => "sound"), { files: ["sounds/a.wav"] });
    for (let j = 0; j < n; j++) t.e.setAction(0, j, "asset", "sounds/a.wav"); // a sound with no file starts nothing
    const m = t.inList("c2-meters")[0];
    return { text: m.textContent, levels: m.all().filter((x) => x.tagName === "SPAN").map((x) => x.className) };
  };
  assert.equal(at(1).text, "Sound starts 1 / 8 a second · Sounds held 1 / 16");
  assert.deepEqual(at(1).levels, ["", ""]);
  assert.deepEqual(at(6).levels, ["c2-warn", ""], "six of eight starts is near the line");
  assert.deepEqual(at(8).levels, ["c2-over", ""], "eight is the most the client lets start in a second");
  assert.deepEqual(at(15).levels, ["c2-over", "c2-over"]);
  assert.equal(at(15).text, "Sound starts 15 / 8 a second · Sounds held 15 / 16");
  const note = kindsTab(["sound"], { files: ["sounds/a.wav"] }).inList("c2-note").map((x) => x.textContent);
  assert.ok(note.some((x) => /start 8 sounds a second and hold 16 at once/.test(x)));
  assert.ok(note.some((x) => /Music is one track, with no such limit/.test(x)));
});

test("the Sound section's meters count repeats in a second and hold a voice as long as the sound plays", () => {
  const meters = (soundSeconds) => {
    const t = tab((e) => {
      e.addRule(newRule("every.0.5", e.design));
      e.addAction(0, newAction("sound", e.design));
      e.setAction(0, 0, "asset", "sounds/a.wav");
    }, { soundSeconds });
    return t.inList("c2-meters")[0].textContent;
  };
  assert.equal(meters((p) => (p === "sounds/a.wav" ? 3 : null)), "Sound starts 2 / 8 a second · Sounds held 6 / 16");
  assert.equal(meters(() => 0.4), "Sound starts 2 / 8 a second · Sounds held 1 / 16");
  assert.equal(meters(undefined), "Sound starts 2 / 8 a second · Sounds held 20 / 16", "a length not known is 10 s");
  const note = tab().inList("c2-note").map((x) => x.textContent);
  assert.ok(note.some((x) => /a kill or a key once a second/.test(x) && /10 s if the page can't tell/.test(x)));
});

test("the Sound section lists what the pack's own Lua plays, and what the pack hasn't got", () => {
  const calls = [
    { path: "scripts/main.lua", line: 3, fn: "music", asset: "sounds/theme.ogg", arg: "'sounds/theme.ogg'" },
    { path: "scripts/main.lua", line: 9, fn: "sound", asset: "sounds/gone.wav", arg: "'sounds/gone.wav'" },
    { path: "scripts/other.lua", line: 1, fn: "sound", asset: null, arg: "what" },
  ];
  const t = kindsTab([], { files: ["sounds/theme.ogg"], luaSounds: () => calls });
  assert.ok(t.inList("c2-cath").some((x) => x.textContent === "Sound in your scripts"));
  const list = t.$("w-list").labelled("Sound in your scripts");
  assert.equal(list.tagName, "UL");
  assert.deepEqual(list.children.map((x) => x.textContent), [
    "scripts/main.lua:3 oss.music('sounds/theme.ogg')",
    "scripts/main.lua:9 oss.sound('sounds/gone.wav') The pack has no sounds/gone.wav.",
    "scripts/other.lua:1 oss.sound(what)",
  ]);
  assert.deepEqual(t.inList("c2-warn").map((x) => x.textContent), [" The pack has no sounds/gone.wav."]);
  assert.ok(t.inList("c2-note").some((x) => /The designer never changes these/.test(x.textContent)), "it's the author's to change");
});

test("the Sound section says so when no script of yours plays a sound", () => {
  const t = kindsTab([], { files: ["sounds/a.wav"] });
  assert.ok(t.inList("c2-cath").some((x) => x.textContent === "Sound in your scripts"));
  assert.ok(t.inList("c2-note").some((x) => x.textContent === "No script of yours plays a sound or music."));
  assert.deepEqual(t.inList("c2-warn"), []);
});

test("Try it on the stage: a counter rule fires its moment as the stage's timed kills say, read at the click", async () => {
  const plans = [];
  let timed = { n: 3, every: 1 };
  const t = tab((e) => {
    e.addCounter("kills");
    e.addRule(newRule("kill.mine", e.design));
    e.setCond(0, { counter: e.counters[0].id, above: 2 });
    e.addRule(newRule("death", e.design));
  }, { fire: (p) => plans.push(p), canFire: () => true, timed: () => timed });
  const tryIt = () => t.$("w-rule").all().find((x) => x.tagName === "BUTTON" && x.textContent === "Try it on the stage");
  assert.match(tryIt().title, /I kill ×N, every T s/);
  timed = { n: 5, every: 0.5 }; // changed on the stage after the rule was drawn
  await tryIt().fire("click");
  assert.deepEqual(plans.at(-1), { steps: Array(5).fill(["kill.mine", ""]), every: 0.5, timed: true });
  // A rule without a counter test: one try, a quarter second a step, as before.
  t.e.selectRule(1);
  t.view.render();
  assert.match(tryIt().title, /I die starts it again/);
  await tryIt().fire("click");
  assert.deepEqual(plans.at(-1), { steps: [["death", ""]], every: 0.25, timed: false });
});

test("a sound can be a file of a variant set: the look picks the variant, and a set gone is a problem", async () => {
  const paths = ["sounds/a.wav", "sounds/hits/loud/hit.wav", "sounds/hits/soft/hit.wav", "sounds/hits/loud/x.png"];
  const variants = [{ set: "hits", id: "loud", name: "Loud", dir: "sounds/hits/loud" }, { set: "hits", id: "soft", name: "Soft", dir: "sounds/hits/soft" }];
  const look = { value: loadLook([], variants, paths) };
  const t = kindsTab(["sound", "music"], { files: paths.filter((p) => p.endsWith(".wav")), look, paths });
  const act = () => t.e.rules[0].actions[0];
  const options = (sel) => sel.all().filter((x) => x.tagName === "OPTION");
  const fromSet = options(t.picker()).filter((o) => o.textContent.includes("variants"));
  assert.deepEqual(fromSet.map((o) => o.textContent), ["hit.wav from the hits variants (the look picks)"]);
  assert.ok(!options(t.labelled("Music track")).some((o) => o.textContent.includes("variants")), "music plays a file of its own");
  t.picker().value = fromSet[0].value;
  await t.picker().fire("change");
  assert.deepEqual(act().asset, { set: "hits", file: "hit.wav", default: "sounds/hits/loud/hit.wav" });
  assert.equal(t.e.design.runtime, RUNTIME_VERSION, "moved to the page's runtime, which reads the look");
  assert.equal(t.picker().value, fromSet[0].value, "the picker shows it picked");
  // Replacing its own voice: named after the set and file, whichever variant plays.
  t.labelled("If it's still playing").value = "replace";
  await t.labelled("If it's still playing").fire("change");
  assert.equal(act().key, soundKey(act().asset));
  // The set leaves the look: the rule says so, and the picker still shows what it plays.
  look.value = loadLook(null, null, paths);
  t.view.render();
  assert.ok(options(t.picker()).some((o) => o.textContent === "hit.wav from the hits variants (not in the look now)"));
  assert.ok($text(t).includes("The look has no variant set hits now, so this draws sounds/hits/loud/hit.wav."), $text(t));
  // Back to a plain file.
  t.picker().value = "sounds/a.wav";
  await t.picker().fire("change");
  assert.equal(act().asset, "sounds/a.wav");
});
const $text = (t) => t.$("w-rule").textContent + t.$("w-list").textContent;

test("another moment keeps a rule's look test, and drops the tests that belong to the moment", async () => {
  const t = kindsTab(["sound"]);
  const look = { look: "sounds", equals: "tones", default: "voice" };
  t.e.setMoment(0, "streak", { streak_at_least: 3, look });
  assert.deepEqual(t.e.rules[0].cond, { streak_at_least: 3, look });
  t.labelled("Moment").value = "chat";
  await t.labelled("Moment").fire("change");
  assert.equal(t.e.rules[0].when, "chat");
  assert.deepEqual(t.e.rules[0].cond, { look }, "the streak test went with its moment; the look test stayed");
  // One step to undo, as before.
  t.e.undo();
  assert.deepEqual(t.e.rules[0].cond, { streak_at_least: 3, look });
  // With no look test, the new moment's own conditions, as before.
  t.e.setMoment(0, "streak", { streak_at_least: 3 });
  t.labelled("Moment").value = "kill.mine";
  await t.labelled("Moment").fire("change");
  assert.equal(t.e.rules[0].cond?.look, undefined);
});

test("Only: a rule can test a look setting's value (runtime 1.10.0), and a setting gone is a problem", async () => {
  const settings = [
    { key: "sounds", type: "choice", name: "Sounds", default: "voice",
      choices: [{ id: "voice", name: "Voice" }, { id: "tones", name: "Tones" }, { id: "off", name: "Off" }] },
    { key: "accent", type: "color", name: "Accent", default: "#FF0000" },
    { key: "flags", type: "bool", name: "Flags", per_team: 2, default: [true, false] },
  ];
  const options = (sel) => sel.all().filter((x) => x.tagName === "OPTION").map((o) => o.textContent);
  // No setting a rule can test: no look control at all.
  assert.equal(kindsTab(["sound"], { look: { value: loadLook(settings.slice(1), undefined, []) } }).labelled("Look condition"), null);
  const look = { value: loadLook(settings, undefined, []) };
  const t = kindsTab(["sound"], { look });
  const rule = () => t.e.rules[0];
  // On/off, choice and variant settings with one value for every team: not a colour, nor per team.
  assert.deepEqual(options(t.labelled("Look condition")), ["no look test", "while Sounds"]);
  assert.equal(t.labelled("Value of sounds"), null, "no value until a setting is picked");
  t.labelled("Look condition").value = "sounds";
  await t.labelled("Look condition").fire("change");
  assert.deepEqual(rule().cond, { look: { look: "sounds", equals: "voice", default: "voice" } }, "its first value to start");
  assert.equal(t.e.design.runtime, RUNTIME_VERSION);
  assert.deepEqual(options(t.labelled("Value of sounds")), ["Voice", "Tones", "Off"]);
  t.labelled("Value of sounds").value = "1";
  await t.labelled("Value of sounds").fire("change");
  assert.deepEqual(rule().cond.look, { look: "sounds", equals: "tones", default: "voice" });
  assert.equal(t.labelled("Value of sounds").value, "1");
  assert.ok($text(t).includes("while sounds is tones"), "the rule's name says so");
  // The setting leaves the look: the test stays, shown by its key, and the rule says what it tests.
  look.value = loadLook(settings.slice(1), undefined, []);
  t.view.render();
  assert.deepEqual(options(t.labelled("Look condition")), ["no look test", "while sounds"]);
  assert.ok($text(t).includes("The look has no setting sounds now, so this tests the default written with it."), $text(t));
  t.labelled("Look condition").value = "";
  await t.labelled("Look condition").fire("change");
  assert.equal(rule().cond, undefined, "no look test removes it");
  // Beside a counter test, joined by "and"; a value no longer the setting's is shown as it is.
  look.value = loadLook(settings, undefined, []);
  t.e.addCounter();
  const ctr = t.e.counters[0].id;
  t.e.setCond(0, { counter: ctr, below: 3, look: { look: "sounds", equals: "loud", default: "voice" } });
  const only = t.labelled("Look condition").parent;
  assert.deepEqual(only.children.filter((x) => x.tagName === "SPAN").map((x) => x.textContent), ["and", "is"]);
  assert.deepEqual(options(t.labelled("Value of sounds")), ["loud", "Voice", "Tones", "Off"]);
  assert.equal(t.labelled("Value of sounds").value, "");
  assert.ok($text(t).includes('sounds can\'t be "loud" now: pick the value again.'), $text(t));
  // A test with no value (written by hand): "pick a value", never "undefined".
  t.e.setCond(0, { look: { look: "sounds", default: "voice" } });
  assert.deepEqual(options(t.labelled("Value of sounds")), ["pick a value", "Voice", "Tones", "Off"]);
  assert.ok($text(t).includes("Pick a look setting and the value it must have."));
  // An empty key is no setting.
  t.e.setCond(0, { look: { look: "", equals: "voice" } });
  assert.equal(t.labelled("Look condition").value, "\u0000broken");
  // A test naming no setting (written by hand) shows, so it can be cleared.
  t.e.setCond(0, { look: "sounds" });
  assert.equal(options(t.labelled("Look condition")).at(-1), "a test to fix");
  assert.equal(t.labelled("Look condition").value, "\u0000broken");
  assert.ok($text(t).includes("Pick a look setting and the value it must have."));
  t.labelled("Look condition").value = "";
  await t.labelled("Look condition").fire("change");
  assert.equal(rule().cond, undefined);
});
