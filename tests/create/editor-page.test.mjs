// The design editor page's own helpers, which need no DOM: the pack-size line and sound lengths.
import { test } from "node:test";
import assert from "node:assert/strict";
import { packSizeNote, sizeRefusal, ifItFits, soundSeconds, effectControl, panelControl, toolbarFor, hasTurnTiming, frameChoices, lookIssuesOf, lookBadge, lookReasons,
  arenaNotice, arenaDismissKey } from "../../static/create/editor-page.js";
import { wavBytes, soundPath, TONES, TONE_RATE } from "../../static/create/sounds.js";
import { fieldByKey, fieldProblem, EFFECTS } from "../../static/create/help.js";
import { ogg } from "./ogg.mjs";
import { page } from "./dom.mjs";
import { readFile } from "node:fs/promises";

/** An effect's control as the inspector draws it, with what it commits and how often it redraws. */
function effect(key, value) {
  const { el } = page([]);
  const f = fieldByKey(key);
  const out = { commits: [], redraws: 0 };
  out.box = effectControl(el, f, value, `e-f-${key}`, (v) => out.commits.push(v), () => { out.redraws++; });
  out.labelled = (label) => out.box.labelled(label);
  out.last = () => out.commits.at(-1);
  return out;
}
const fill = async (input, text) => { input.value = text; await input.fire("input"); };

test("an effect that's off is a switch; switching it on commits its starting table and redraws", async () => {
  for (const key of ["outline", "shadow", "shake"]) {
    const t = effect(key, undefined);
    const sw = t.labelled(`${fieldByKey(key).label} on`);
    assert.equal(sw.checked, false);
    assert.ok(t.box.all().some((x) => x.textContent === "off"));
    assert.equal(t.box.all().filter((x) => x.type === "number").length, 0, "nothing else until it's on");
    sw.checked = true;
    await sw.fire("change");
    assert.deepEqual(t.commits, [EFFECTS[key]]);
    assert.notEqual(t.last(), EFFECTS[key], "a copy, never the shared default");
    assert.equal(fieldProblem(fieldByKey(key), t.last()), null, `${key}'s starting table is valid`);
    assert.equal(t.redraws, 1);
  }
  const on = effect("shake", { amp: 4, rate: 12 });
  const sw = on.labelled("Shake on");
  sw.checked = false;
  await sw.fire("change");
  assert.deepEqual(on.commits, [undefined], "off removes it");
  assert.equal(on.redraws, 1);
});

test("an outline's colour and width: each change commits the whole table", async () => {
  const t = effect("outline", { color: "#11223380", width: 1 });
  assert.equal(t.labelled("Outline: colour, #rrggbb or #rrggbbaa").value, "#11223380");
  assert.equal(t.labelled("Outline: pick a colour").value, "#112233", "the picker shows the colour without opacity");
  await fill(t.labelled("Outline: width"), "3");
  assert.deepEqual(t.last(), { color: "#11223380", width: 3 });
  // The picker has no opacity: a picked colour keeps the opacity the hex had, and the hex shows it.
  await fill(t.labelled("Outline: pick a colour"), "#ff0000");
  assert.deepEqual(t.last(), { color: "#ff000080", width: 3 });
  assert.equal(t.labelled("Outline: colour, #rrggbb or #rrggbbaa").value, "#ff000080");
  await fill(t.labelled("Outline: colour, #rrggbb or #rrggbbaa"), " #000000 ");
  assert.deepEqual(t.last(), { color: "#000000", width: 3 });
  await fill(t.labelled("Outline: pick a colour"), "#00ff00");
  assert.deepEqual(t.last(), { color: "#00ff00", width: 3 }, "no opacity to keep");
  assert.equal(t.redraws, 0, "typing never redraws (it would take the focus)");
  assert.deepEqual([t.labelled("Outline: width").min, t.labelled("Outline: width").max], ["1", "3"]);
});

test("a shadow's offset and a shake's distance and speed", async () => {
  const s = effect("shadow", { color: "#00000099", dx: 2, dy: 2 });
  await fill(s.labelled("Shadow: across"), "-4");
  await fill(s.labelled("Shadow: down"), "6");
  assert.deepEqual(s.last(), { color: "#00000099", dx: -4, dy: 6 });
  await fill(s.labelled("Shadow: down"), "");
  assert.deepEqual(s.last(), { color: "#00000099", dx: -4, dy: undefined }, "an empty box is no value, which the check refuses");
  assert.match(fieldProblem(fieldByKey("shadow"), s.last()), /−16 to 16/);
  assert.deepEqual([s.labelled("Shadow: across").min, s.labelled("Shadow: across").max], ["-16", "16"]);
  const k = effect("shake", { amp: 4, rate: 12 });
  assert.equal(k.labelled("Shake: pick a colour"), null, "a shake has no colour");
  await fill(k.labelled("Shake: by"), "9");
  await fill(k.labelled("Shake: at"), "2.5");
  assert.deepEqual(k.last(), { amp: 9, rate: 2.5 });
  assert.deepEqual([k.labelled("Shake: at").min, k.labelled("Shake: at").max], ["0.5", "20"]);
});

test("Player moves it: each size and the box commit the whole table as typed, and the notes follow", async () => {
  const { el } = page([]);
  const f = { key: "panel", label: "Player moves it" };
  const commits = [];
  let redraws = 0;
  let notes = [];
  // Off: switching it on commits the starting table and redraws.
  const off = panelControl(el, f, undefined, "e-f-panel", (v) => commits.push(v), () => { redraws++; },
    { start: () => ({ w: 96, h: 24 }), notes: () => notes });
  off.labelled("The player can move it").checked = true;
  await off.labelled("The player can move it").fire("change");
  assert.deepEqual(commits.at(-1), { w: 96, h: 24 });
  assert.equal(redraws, 1);
  // On: the inspector isn't redrawn while you type, so each change builds on the last.
  const on = panelControl(el, f, { w: 96, h: 24 }, "e-f-panel", (v) => commits.push(v), () => { redraws++; },
    { start: () => ({ w: 1, h: 1 }), notes: () => notes });
  await fill(on.labelled("Panel width"), "200");
  notes = ["Past the panel's edge: t."];
  await fill(on.labelled("Panel height"), "40");
  assert.deepEqual(commits.at(-1), { w: 200, h: 40 }, "the width typed first is kept");
  assert.equal(on.all().find((x) => x.role === "status").textContent, "Past the panel's edge: t.");
  on.labelled("The client's box behind it").checked = true;
  await on.labelled("The client's box behind it").fire("change");
  assert.deepEqual(commits.at(-1), { w: 200, h: 40, frame: "box" }, "and both sizes with the box");
  notes = [];
  on.labelled("The client's box behind it").checked = false;
  await on.labelled("The client's box behind it").fire("change");
  assert.deepEqual(commits.at(-1), { w: 200, h: 40 });
  assert.equal(on.all().find((x) => x.role === "status").hidden, true, "no notes: hidden");
  assert.equal(redraws, 1, "typing and the box don't redraw");
  // A size the field refuses is committed, so its message shows, but the box then saves the last good one.
  await fill(on.labelled("Panel width"), "5");
  assert.deepEqual(commits.at(-1), { w: 5, h: 40 });
  on.labelled("The client's box behind it").checked = true;
  await on.labelled("The client's box behind it").fire("change");
  assert.deepEqual(commits.at(-1), { w: 200, h: 40, frame: "box" });
  // Off again: commits nothing and redraws.
  on.labelled("The player can move it").checked = false;
  await on.labelled("The player can move it").fire("change");
  assert.equal(commits.at(-1), undefined);
});

test("the pack-size line gives the 2.5 MiB advice as a SHOULD, and warns only past it", () => {
  const small = packSizeNote(1500);
  assert.match(small.text, /^The pack is 1 KiB of 4 MiB\. A pack an arena requires should be at most 2\.5 MiB, so it downloads in a few seconds\./);
  assert.match(small.text, /Sounds are WAV, WA2 or Ogg Vorbis\.$/);
  assert.doesNotMatch(small.text, /is at most 2\.5 MiB/);
  assert.equal(small.warn, false);
  assert.equal(packSizeNote(2621440).warn, false, "2.5 MiB exactly is within the advice");
  assert.equal(packSizeNote(2621441).warn, true);
  assert.match(packSizeNote(3 * 1048576).text, /^The pack is 3\.00 MiB of 4 MiB\./);
  assert.equal(packSizeNote(4194304).over, false, "4 MiB exactly may be saved");
  const over = packSizeNote(4194305);
  assert.equal(over.over, true);
  assert.match(over.text, /^Too big to save: The pack is 4\.00 MiB of 4 MiB\./);
});

test("a save or a download past the 4 MiB limit is refused, and the last save kept", async () => {
  assert.equal(sizeRefusal(4194304), null);
  assert.equal(sizeRefusal(5 * 1048576), "the pack would be 5.00 MiB, past the 4 MiB (4194304 bytes) a pack may be, so the game would refuse it. Remove or shrink an image or a sound; the last save is kept.");
  // The gate: past the limit, the reason and nothing else; within it, the bytes go out.
  const used = [], refusals = [];
  const use = async (b) => { await Promise.resolve(); used.push(b.length); };
  assert.equal(await ifItFits(new Uint8Array(5 * 1048576), use, (why) => refusals.push(why)), false);
  assert.deepEqual(used, [], "nothing kept, run or downloaded");
  assert.match(refusals[0], /^the pack would be 5\.00 MiB/);
  assert.equal(await ifItFits(new Uint8Array(4194304), use, (why) => refusals.push(why)), true);
  assert.deepEqual(used, [4194304], "used, and awaited");
  assert.equal(refusals.length, 1);
  // The save and the download put everything that sends the pack out behind it.
  const src = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  const fn = (name) => src.slice(src.indexOf(`async function ${name}() {`), src.indexOf("\n  }\n", src.indexOf(`async function ${name}() {`)));
  for (const [name, out] of [["save", ["live.run(bytes)", "keepDesign(store"]], ["download", ["createObjectURL"]]]) {
    const body = fn(name), gate = body.indexOf("await ifItFits(bytes, ");
    assert.ok(gate > 0, name);
    for (const o of out) assert.ok(body.indexOf(o) > gate, `${name}: ${o} inside the gate`);
    assert.doesNotMatch(body, /sizeRefusal/, `${name}: no second check beside it`);
  }
  assert.ok(fn("download").includes("throw new Error(refused)"), "a refused download throws its reason");
  assert.ok(src.includes('download().catch((e) => { $("e-saved").textContent = `Not downloaded: ${e.message}`; })'), "which the button shows in the status");
});

test("soundSeconds: a pack sound's length for the When tab's meters", () => {
  const chime = { path: soundPath("chime"), data: wavBytes(TONES.chime.make()) };
  const theme = { path: "sounds/theme.ogg", data: ogg({ samples: 44100 * 30 }) };
  const first = { path: "sounds/first.ogg", data: ogg().subarray(0, 58) };
  const files = [chime, theme, first, { path: "assets/a.png", data: new Uint8Array(8) }];
  const tone = TONES.chime.make();
  assert.equal(soundSeconds(files, chime.path), tone.length / TONE_RATE);
  assert.equal(soundSeconds(files, theme.path), 30);
  assert.equal(soundSeconds(files, first.path), null, "an .ogg that doesn't say how long");
  assert.equal(soundSeconds(files, "sounds/gone.wav"), null, "a file the pack hasn't got");
  assert.equal(soundSeconds(files, "assets/a.png"), null, "not a sound");
  assert.equal(soundSeconds([{ path: "sounds/bad.wav", data: new Uint8Array(4) }], "sounds/bad.wav"), null, "one the page can't read");
});

// The page itself needs most of the creator to build, so this checks its source: each of the stage
// events (stage.js createStageEvents, tested in stage.test.mjs) is called where the page does that
// thing. A guard against a call being dropped, not a test of the behaviour.
test("the page tells the stage when a pack opens, Back is pressed, the mode changes and an edit reloads, and tries the look", async () => {
  const src = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  /** The body of the page's function `head` (two-space indented, up to its closing brace). */
  const body = (head) => {
    const at = src.indexOf(`\n  ${head}`);
    assert.ok(at >= 0, `the page has ${head}`);
    return src.slice(at, src.indexOf("\n  }\n", at));
  };
  assert.match(body("async function open("), /\n    stageEvents\.opened\(\);/, "opening a pack");
  assert.match(body("async function save("), /live\.run\(bytes\)\.then\(\(how\) => \{\n\s*stageEvents\.reloaded\(how\);\n(?:\s*\/\/.*\n)*\s*tryLook\.apply\(\);/,
    "a reload after an edit, then the tried look again if the look changed what it sends");
  assert.match(body("async function startLive("), /await live\.run\([^\n]*\);\n(?:\s*\/\/.*\n)*\s*tryLook\.restarted\(\);/, "a started client gets the tried look");
  assert.match(body("function setMode("), /\$\("e-try"\)\.hidden = m !== "live";/, "the strip shows with the live stage only");
  assert.match(body("function setMode("), /\n    stageEvents\.mode\(m\);/, "a mode change");
  const back = src.split("\n").find((l) => l.includes('$("e-back").addEventListener("click"'));
  assert.ok(back, "the page wires Back");
  assert.match(back, /stageEvents\.back\(\);.*onBack\(\);/, "Back, before leaving");
});

test("the toolbar: a one-at-a-time group takes new elements, and a feed goes beside it", () => {
  assert.deepEqual(toolbarFor("hud", null), { label: "HUD", parent: null, add: ["text", "image", "rect", "line", "panel", "feed"], beside: [] });
  assert.deepEqual(toolbarFor("world", null), { label: "World", parent: null, add: ["text", "image", "rect", "line"], beside: [] }, "panels and feeds are HUD only");
  const turns = { id: "timer", kind: "group", one_at_a_time: true };
  assert.deepEqual(toolbarFor("hud", turns), { label: "timer", parent: "timer", add: ["text", "image", "rect", "line", "panel"], beside: ["feed"] });
  assert.deepEqual(toolbarFor("world", turns).beside, [], "no feed on the map, so none beside");
  assert.equal(toolbarFor("hud", { id: "g", kind: "group" }).parent, null, "a plain group isn't a parent here");
});

test("a one-at-a-time group's child has a turn's Life and Fade, except a feed", () => {
  const turns = { id: "timer", kind: "group", one_at_a_time: true };
  assert.equal(hasTurnTiming({ kind: "text" }, turns), true);
  assert.equal(hasTurnTiming({ kind: "feed" }, turns), false, "its lines have feed.life and feed.fade");
  assert.equal(hasTurnTiming({ kind: "text" }, { id: "g", kind: "group" }), false);
  assert.equal(hasTurnTiming({ kind: "text" }, undefined), false);
});

test("the Layers list's look badge keeps every problem of an element, and says what they are", () => {
  const field = { id: "a", key: "opts.color", message: "The look has no setting x now, so this draws its default." };
  const state = { id: "a", key: "states", state: 0, message: "Pick a look setting and the value it must have." };
  const onField = `Colour: ${field.message}`, onState = `State 1: ${state.message}`;
  assert.deepEqual([...lookIssuesOf([field])], [["a", { text: "Can't take its look value: draws the default", messages: [onField], title: onField }]]);
  assert.deepEqual([...lookIssuesOf([{ ...state, id: "b" }])], [["b", { text: "A state's look test won't test what it says", messages: [onState], title: onState }]]);
  assert.deepEqual(lookIssuesOf([field, state]).get("a"), { text: "Its look values and a state's look test have problems",
    messages: [onField, onState], title: `${onField}\n${onState}` }, "each after where it is, so it's found");
  assert.deepEqual(lookIssuesOf([{ ...state, state: 2 }, { ...field, key: "nope" }]).get("a").messages, [`State 3: ${state.message}`, field.message],
    "a key the inspector has no field for keeps its message alone");
  assert.equal(lookIssuesOf([{ rule: 0, action: 0, key: "asset", message: "m" }]).size, 0, "a rule's sound isn't an element's");
});

// #604: the reasons are text in the page, not only a mouse's tooltip.
test("a Layers row's look reasons are in the page for a screen reader, and the inspector lists them", () => {
  const { el } = page([]);
  const field = { id: "hp", key: "opts.color", message: "The look has no setting x now, so this draws its default." };
  const state = { id: "hp", key: "states", state: 0, message: "Pick a look setting and the value it must have." };
  const issue = lookIssuesOf([field, state]).get("hp");
  const look = lookBadge(el, "hp", issue);
  assert.equal(look.id, "e-lreasons-hp");
  assert.equal(look.badge.className, "c2-lwarn");
  assert.equal(look.badge.textContent, issue.text, "the short badge is still shown");
  assert.equal(look.badge.title, issue.title, "and a mouse still gets every reason");
  assert.equal(look.badge.getAttribute("aria-hidden"), "true", "read once, from the reasons, not twice");
  assert.equal(look.reasons.id, look.id, "the select button's aria-describedby points here");
  assert.equal(look.reasons.hidden, true, "hidden, so a screen reader reads it once, as the button's description");
  assert.equal(look.reasons.textContent, `${issue.text}. Colour: ${field.message} State 1: ${state.message}`, "every reason, with what to fix");

  const odd = lookBadge(el, "two words", issue);
  assert.equal(odd.id, null, "an id that can't be one in the page describes nothing");
  assert.equal(odd.reasons, null);
  assert.equal(odd.badge.textContent, issue.text, "but the badge still shows");

  assert.equal(lookReasons(el, undefined), null, "nothing for an element without look problems");
  const box = lookReasons(el, issue);
  assert.equal(box.id, "e-look-reasons");
  assert.equal(box.getAttribute("aria-labelledby"), "e-look-reasons-h");
  const [head, list] = box.kids ?? box.children;
  assert.equal(head.textContent, issue.text);
  assert.equal(head.id, "e-look-reasons-h");
  assert.deepEqual((list.kids ?? list.children).map((li) => li.textContent), [`Colour: ${field.message}`, `State 1: ${state.message}`], "each reason its own line, visible");
});

test("the page wires the look reasons: the row's select button is described by them, and the inspector shows them", async () => {
  const src = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  const row = src.slice(src.indexOf("\n  function layerRow("), src.indexOf("\n  function targetGroup("));
  assert.match(row, /const look = lookIssues\.has\(e\.id\) \? lookBadge\(el, e\.id, lookIssues\.get\(e\.id\)\) : null;/);
  assert.match(row, /\.\.\.\(look\?\.id \? \{ "aria-describedby": look\.id \} : \{\}\), onclick: \(\) => ed\.select\(e\.id\)/, "on the select button");
  assert.match(row, /\.\.\.\(look \? \[look\.badge, look\.reasons\]\.filter\(Boolean\) : \[\]\),\n\s*el\("span", \{ class: "c2-lacts" \}/, "beside it in the row, not inside its name");
  assert.doesNotMatch(row, /class: "c2-lwarn"/, "the row builds no badge of its own");
  // Where the inspector's list goes; editor-look.test.mjs checks it's drawn, and kept in step.
  const insp = src.slice(src.indexOf("\n  function renderInspector("));
  assert.match(insp, /const lookSlot = el\("div", \{ id: "e-look-slot" \}\);/);
  assert.match(insp, /\.\.\.notes, lookSlot, \.\.\.sections/, "under the element's other problems");
});

test("the arena update's line says what's behind and what Update changes, with Update and Not now", async () => {
  const { el } = page([]);
  const calls = [];
  const on = { onUpdate: () => calls.push("update"), onDismiss: () => calls.push("dismiss") };
  assert.equal(arenaNotice(el, null, on), null, "nothing to update: no line");
  const runtime = arenaNotice(el, { runtime: true, turned: 0, from: "1.11.0" }, on);
  assert.equal(runtime.role, "status");
  assert.equal(runtime.all()[1].textContent, "Since runtime 1.11.1, entering another arena ends a kill count, as the help says. This design doesn't yet: it runs on runtime 1.11.0, on which a kill count goes on across arenas. Update moves the design to this runtime: one undo step, and Files & Lua shows the change.");
  const turned = arenaNotice(el, { runtime: false, turned: 1, from: "1.11.1" }, on);
  assert.match(turned.textContent, /This design doesn't yet: a layer you turned into Lua counts kills in a row the same way\. Update adds the arena's end to that layer's Lua in main\.lua:/);
  const both = arenaNotice(el, { runtime: true, turned: 2, from: "1.9.0" }, on);
  assert.match(both.textContent, /it runs on runtime 1\.9\.0, on which a kill count goes on across arenas, and 2 layers you turned into Lua count kills in a row the same way\. Update moves the design to this runtime and adds the arena's end to those layers' Lua in main\.lua:/);
  const buttons = both.all().filter((x) => x.tagName === "BUTTON");
  assert.deepEqual(buttons.map((b) => b.textContent), ["Update", "Not now"]);
  await buttons[0].fire("click");
  await buttons[1].fire("click");
  assert.deepEqual(calls, ["update", "dismiss"]);
  assert.notEqual(arenaDismissKey("a.pack"), arenaDismissKey("b.pack"), "one dismissal for each pack");
});

test("the frame picker: the whole image, each frame, a frame of its own as Custom, and a hand-written frame that isn't a list as written", () => {
  const frames = [[0, 0, 16, 16], [16, 0, 16, 16]];
  const base = [["", "The whole image"], ["0", "Frame 1: 0, 0, 16, 16"], ["1", "Frame 2: 16, 0, 16, 16"]];
  assert.deepEqual(frameChoices(frames, undefined), { choices: base, picked: "" });
  assert.deepEqual(frameChoices(frames, [16, 0, 16, 16]), { choices: base, picked: "1" });
  assert.deepEqual(frameChoices(frames, [4, 4, 8, 8]), { choices: [...base, ["custom", "Custom: 4, 4, 8, 8", true]], picked: "custom" });
  for (const [v, shown] of [["a", '"a"'], [5, "5"], [{ x: 0 }, '{"x":0}']]) {
    assert.deepEqual(frameChoices(frames, v), { choices: [...base, ["custom", `Custom: ${shown}`, true]], picked: "custom" }, shown);
  }
});
