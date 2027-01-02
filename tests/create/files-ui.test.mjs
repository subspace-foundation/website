// Files & Lua (files-page.js) on the DOM stand-in (dom.mjs), with packs opened through the page's own
// open path: openPack reads the zip, openDesign gives the editor its design and scripts, and the view
// draws the file tree, design.lua line by line, the script editor and Turn into Lua.
// Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { page, installDocument, tick, El } from "./dom.mjs";
import { keepEndings, splitLines, mainEnding } from "../../static/create/scripts.js";
import { openPack, ON_TOP_LINES } from "../../static/create/open.js";
import { buildPack } from "../../static/create/core.js";
import { Editor } from "../../static/create/editor.js";
import { designerFiles, writeDesign, readDesign, DESIGN_FORMAT, RUNTIME_VERSION, DESIGN_PATH, MAIN_PATH, MAIN_LUA_STUB } from "../../static/create/design.js";
import { createFilesView, openDesign, withScripts, turnLayer, turnIntoLua, lineNotes, fitKey, ownerOf, insertAfterLoad, brokenBytes,
  arenaUpdate, addArenaEnds, applyArenaUpdate } from "../../static/create/files-page.js";

const enc = new TextEncoder(), dec = new TextDecoder();
const RUNTIME = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");
const IDS = ["f-tree", "f-turn", "f-msg", "f-head", "f-show", "f-script", "script-file", "script-name", "script-new",
  "script-size", "script-empty", "script-lines", "script-text", "script-warnings", "api-version", "api-filter", "api-list"];

let undo = () => {};
after(() => undo());

/** A design-made pack's zip, with `edit(text)` applied to its design.lua as a hand edit would. */
async function designZip(design, edit = (t) => t, main = null) {
  const files = designerFiles(design, RUNTIME, main);
  if (main !== null) files.push({ path: MAIN_PATH, data: typeof main === "string" ? enc.encode(main) : main });
  const f = files.find((x) => x.path === DESIGN_PATH);
  const text = edit(writeDesign(design));
  f.data = typeof text === "string" ? enc.encode(text) : text;
  const r = await buildPack({ meta: { pack_id: "test.files", version: "1.0.0", name: "Files", api_version: 2,
    description: "Opened in Files & Lua.", authors: ["Open SubSpace contributors"], license: "MIT", homepage: "" }, files });
  assert.ok(r.ok, JSON.stringify(r.problems));
  return r.zip;
}

const design = (elements) => ({ format: DESIGN_FORMAT, runtime: RUNTIME_VERSION, elements, counters: [], rules: [] });
const TITLE = { id: "title", kind: "text", anchor: "top", y: 40, text: "Hello", opts: { color: "#ffffff" }, outline: { color: "#000000", width: 1 } };
const BOX = { id: "box", kind: "rect", anchor: "center", w: 160, h: 40, opts: { color: "#ffffff", alpha: 0.5, fill: true } };

/**
 * Opens `zip` as the design editor does (openPack, then openDesign) and draws Files & Lua for it.
 * Returns the view, the editor, the page and what onFixed was told.
 */
async function openFiles(zip) {
  undo();
  const report = await openPack(zip);
  const { $, el, body } = page(IDS, { "script-text": "textarea", "script-file": "select", "script-name": "input" });
  const restore = installDocument(body);
  // initScripts looks elements up and makes <option>s through `document`.
  Object.assign(globalThis.document, { getElementById: $, createElement: (tag) => el(tag) });
  El.prototype.setSelectionRange ??= function () {};
  undo = restore;
  const opened = openDesign(report.files, report.kind === "design" ? report.design : null);
  const session = { broken: opened.broken };
  const fixed = [];
  let ed = new Editor(opened.design, { scripts: opened.scripts });
  const files = () => withScripts(report.files.filter((f) => f.path !== DESIGN_PATH), ed.scripts)
    .concat([{ path: DESIGN_PATH, data: session.broken ? brokenBytes(session.broken) : enc.encode(writeDesign(ed.design)) }]);
  const view = createFilesView({
    $, el, ed: () => ed, session: () => session, files: async () => files(),
    onFixed: (d) => { fixed.push(d); session.broken = null; ed = new Editor(d, { scripts: ed.scripts }); hook(); },
    onBrokenText: () => {},
  });
  const hook = () => ed.onChange(() => { view.changed(); view.render(); });
  hook();
  await view.render();
  await tick();
  const rows = () => $("f-tree").all().filter((x) => x.tagName === "BUTTON" && x.className.startsWith("c2-frow"));
  return {
    report, view, $, body, session, fixed, get ed() { return ed; }, rows, files,
    row: (label) => rows().find((x) => x.getAttribute("aria-label") === label) ?? null,
    lines: () => $("f-show").all().filter((x) => x.className === "c2-dline"),
    turn: (label) => $("f-turn").labelled(`Turn the ${label} layer into Lua`),
  };
}

test("a hand-written design of named fields opens as it came: the editor gets a blank design, and design.lua's bytes are kept", () => {
  const text = "return {\n  format = 1,\n  rules = {\n    { id = 'r', when = 'load', actions = { hide = { target = 'a' } } },\n  },\n}\n";
  const bytes = enc.encode(text);
  const opened = openDesign([{ path: DESIGN_PATH, data: bytes }, { path: MAIN_PATH, data: enc.encode(MAIN_LUA_STUB) }]);
  assert.deepEqual(opened.design.elements, []);
  assert.deepEqual(opened.design.rules, []);
  assert.equal(opened.broken.line, 4);
  assert.match(opened.broken.message, /^rules\[1\]\.actions should be a list of tables, .*not a table of named fields\.$/);
  assert.equal(opened.broken.text, text);
  assert.equal(brokenBytes(opened.broken), bytes, "saved as it came until it's edited");
});

test("the file tree: each file in its folder with its owner tag, main.lua open in the script editor", async () => {
  const t = await openFiles(await designZip(design([TITLE, BOX])));
  assert.equal(t.report.kind, "design");
  const folders = t.$("f-tree").all().filter((x) => x.tagName === "H3").map((x) => x.textContent);
  assert.deepEqual(folders.filter((f) => f.startsWith("scripts")), ["scripts/designer/", "scripts/"]);
  assert.deepEqual(t.rows().map((x) => x.getAttribute("aria-label")).filter((l) => l.startsWith("scripts/")), [
    "scripts/designer/design.lua, made by the designer",
    `scripts/designer/runtime.lua, runtime ${RUNTIME_VERSION}`,
    "scripts/main.lua, yours",
  ]);
  assert.equal(t.view.selected, MAIN_PATH, "your own script opens first");
  assert.equal(t.$("f-script").hidden, false);
  assert.equal(t.$("script-text").value, t.ed.scripts[MAIN_PATH]);
  assert.match(t.$("f-head").textContent, /scripts\/main\.lua.*yours.*never rewrites it/s);
  await t.row(`scripts/designer/runtime.lua, runtime ${RUNTIME_VERSION}`).fire("click");
  assert.equal(t.$("f-script").hidden, true);
  assert.match(t.$("f-head").textContent, new RegExp(`runtime ${RUNTIME_VERSION.replaceAll(".", "\\.")}`));
  assert.equal(t.$("f-show").labelled("scripts/designer/runtime.lua, read only").textContent, RUNTIME);
});

test("design.lua line by line: every line as the next save writes it, each with a plain note", async () => {
  const t = await openFiles(await designZip(design([TITLE, BOX])));
  await t.row("scripts/designer/design.lua, made by the designer").fire("click");
  const lines = t.lines();
  const text = writeDesign(t.ed.design).replace(/\n$/, "").split("\n");
  assert.equal(lines.length, text.length);
  lines.forEach((li, i) => {
    const [n, code, note] = li.children;
    assert.equal(n.textContent, String(i + 1));
    assert.equal(code.textContent, text[i]);
    assert.ok(note.textContent.length > 8, `line ${i + 1} (${text[i]}) has a note`);
  });
  const noteOf = (re) => lines.find((li) => re.test(li.children[1].textContent)).children[2].textContent;
  assert.equal(noteOf(/id = 'title'/), "Its id: rules and your Lua name it by this.");
  assert.match(noteOf(/^\s+\{$/), /The text “title” in HUD/);
  assert.match(noteOf(/outline = /), /^Outline: A border round each letter/);
  assert.match(noteOf(/w = 160/), /^Width/);
  assert.match(noteOf(/^return \{/), /plain values/);
  assert.equal(noteOf(/^\}$/), "End of the design.");
  assert.match(t.$("f-head").textContent, /made by the designer.*change the design, not the file/s);
});

test("Turn into Lua: the layer goes into main.lua after the line that loads the design and leaves the design; undo and redo, both at once", async () => {
  const t = await openFiles(await designZip(design([TITLE, BOX])));
  const before = { design: structuredClone(t.ed.design), main: t.ed.scripts[MAIN_PATH] };
  const want = turnLayer(t.ed.design, "hud");
  assert.ok(want.ok);
  assert.equal(t.turn("World"), null, "an empty layer has nothing to turn");
  assert.match(t.$("f-turn").textContent, /World.*Nothing in it\./s);
  await t.turn("HUD").fire("click");
  await tick();
  assert.deepEqual(t.ed.design.elements, []);
  assert.equal(t.ed.scripts[MAIN_PATH], insertAfterLoad(before.main, want.lua));
  assert.match(t.$("f-msg").textContent, /The HUD layer is Lua now, in scripts\/main\.lua after the line that loads the design \(2 elements\)\. Undo puts it back\./);
  assert.equal(t.view.selected, MAIN_PATH);
  assert.equal(t.$("script-text").value, t.ed.scripts[MAIN_PATH], "the script editor shows the new Lua");
  assert.match(t.$("script-text").value, /-- HUD layer, turned into Lua by the pack creator \(2 elements: title, box\)\./);
  // Between the line that loads the design and design.install, so install's hooks draw it.
  const lines = t.ed.scripts[MAIN_PATH].split("\n");
  const load = lines.findIndex((l) => l.startsWith("local design = require("));
  assert.equal(lines[load + 2], "-- HUD layer, turned into Lua by the pack creator (2 elements: title, box).");
  assert.ok(lines.findIndex((l) => l.startsWith("design.install(")) > lines.indexOf("-- (end of the HUD layer)"));
  assert.match(t.ed.scripts[MAIN_PATH], /function design\.on_draw_hud\(ui\)\n {4}local W, H = ui\.width, ui\.height\n {4}ui\.text\(/,
    "drawn before the rest of the design's HUD, as the layer was");
  assert.match(t.$("f-turn").textContent, /HUD.*Nothing in it\./s);
  t.ed.undo();
  await tick();
  assert.deepEqual(t.ed.design, before.design, "undo puts the layer back in the design");
  assert.equal(t.ed.scripts[MAIN_PATH], before.main, "and takes the Lua out, in the same step");
  assert.equal(t.$("script-text").value, before.main);
  assert.ok(t.turn("HUD"));
  t.ed.redo();
  await tick();
  assert.deepEqual(t.ed.design.elements, []);
  assert.equal(t.ed.scripts[MAIN_PATH], insertAfterLoad(before.main, want.lua));
});

test("a script typed in the editor is one undo step with the design's, and an undo shows in the editor", async () => {
  const t = await openFiles(await designZip(design([TITLE])));
  const main = t.ed.scripts[MAIN_PATH];
  await t.$("script-text").type(main + "print('mine')\n");
  await t.$("script-text").fire("blur");
  assert.equal(t.ed.scripts[MAIN_PATH], main + "print('mine')\n");
  assert.ok(t.ed.canUndo);
  t.ed.undo();
  await tick();
  assert.equal(t.ed.scripts[MAIN_PATH], main);
  assert.equal(t.$("script-text").value, main, "the editor shows the script as undo left it");
});

test("a layer plain Lua can't draw the same stays, and says which element and which rule", async () => {
  const d = design([TITLE, BOX]);
  d.rules = [{ id: "pop", when: "kill.mine", actions: [{ act: "burst", spec: { at: "element:title" } }] }];
  const t = await openFiles(await designZip(d));
  const b = t.turn("HUD");
  assert.equal(b.disabled, true);
  assert.match(t.$("f-turn").textContent, /One element can't be drawn the same by plain Lua beside the design\./);
  assert.deepEqual(t.$("f-turn").all().filter((x) => x.tagName === "LI").map((x) => x.textContent),
    ["“title”: Rule “pop” bursts where it's drawn, and only the design knows where that is."]);
  const elements = structuredClone(t.ed.design.elements);
  await b.fire("click");
  assert.deepEqual(t.ed.design.elements, elements, "nothing changes");
  assert.match(t.$("f-msg").textContent, /can't be drawn the same/);
});

test("a hand-edited design.lua that still reads opens as a design", async () => {
  const zip = await designZip(design([TITLE]), (s) => s.replace("y = 40,", "y   =   48 ,  -- moved by hand"));
  const t = await openFiles(zip);
  assert.equal(t.report.kind, "design");
  assert.equal(t.session.broken, null);
  assert.equal(t.ed.design.elements[0].y, 48);
});

test("a hand-edited design.lua with one line it can't read: the line is named, the rest opens as files, fixing it opens the design", async () => {
  const zip = await designZip(design([TITLE, BOX]), (s) => s.replace("y = 40,", "y = 40 + 2,"), "-- mine\nprint('kept')\n");
  const t = await openFiles(zip);
  const bad = writeDesign(design([TITLE, BOX])).split("\n").findIndex((l) => l.includes("y = 40,")) + 1;
  assert.equal(t.report.designProblem, `${DESIGN_PATH} line ${bad}: "+" can't appear in a design: it holds only plain values.`);
  assert.deepEqual([t.session.broken.line, t.ed.design.elements], [bad, []]);
  assert.equal(t.view.selected, DESIGN_PATH, "design.lua opens first");
  assert.match(t.$("f-show").textContent, new RegExp(`design\\.lua line ${bad} can't be read: "\\+" can't appear`));
  assert.equal(t.$("f-show").labelled("The line it can't read").textContent, `${bad} |       y = 40 + 2,`);
  assert.match(t.$("f-turn").textContent, /Open the design first\./);
  // The rest of the pack is there as files: the runtime, and your own script as you wrote it.
  assert.ok(t.row(`scripts/designer/runtime.lua, runtime ${RUNTIME_VERSION}`));
  assert.ok(t.row("scripts/main.lua, yours"));
  assert.match(t.ed.scripts[MAIN_PATH], /print\('kept'\)/);
  // Still wrong: the new line is named, and the design stays shut.
  const area = t.$("f-show").labelled("design.lua text");
  const open = () => t.$("f-show").all().find((x) => x.textContent === "Open the design" && x.tagName === "BUTTON");
  await area.type(area.value.replace("y = 40 + 2,", "y = 42,").replace("w = 160,", "w = math.huge,"));
  await open().fire("click");
  assert.deepEqual(t.fixed, []);
  const wide = t.session.broken.line;
  assert.match(t.$("f-show").textContent, new RegExp(`line ${wide} can't be read`));
  assert.match(t.$("f-show").labelled("The line it can't read").textContent, /w = math\.huge/);
  // Put right: the design opens.
  await area.type(area.value.replace("w = math.huge,", "w = 160,"));
  await open().fire("click");
  assert.equal(t.fixed.length, 1);
  assert.equal(t.fixed[0].elements[0].y, 42);
  assert.deepEqual(t.fixed[0], readDesign(area.value).design);
  assert.equal(t.session.broken, null);
  await t.view.render();
  assert.match(t.$("f-msg").textContent, /The design reads again/);
  assert.ok(t.turn("HUD"));
});

test("a hand-edited design.lua whose keys are named fields: the line is named, and putting it right opens the design", async () => {
  const d = design([TITLE, BOX]);
  d.keys = ["F1"];
  const zip = await designZip(d, (s) => s.replace("keys = { 'F1' },", "keys = { F1 = true },"), "-- mine\n");
  const t = await openFiles(zip);
  const bad = writeDesign(d).split("\n").findIndex((l) => l.includes("keys = { 'F1' },")) + 1;
  assert.ok(bad > 0);
  assert.equal(t.report.designProblem, `${DESIGN_PATH} line ${bad}: keys should be a list of key names, { 'F1', 'F2' }, not a table of named fields.`);
  assert.deepEqual([t.session.broken.line, t.ed.design.elements], [bad, []]);
  assert.match(t.$("f-show").textContent, new RegExp(`design\\.lua line ${bad} can't be read: keys should be a list of key names`));
  assert.equal(t.$("f-show").labelled("The line it can't read").textContent, `${bad} |   keys = { F1 = true },`);
  assert.match(t.$("f-turn").textContent, /Open the design first\./);
  // Put right: the design opens, with its keys.
  const area = t.$("f-show").labelled("design.lua text");
  await area.type(area.value.replace("keys = { F1 = true },", "keys = { 'F1' },"));
  await t.$("f-show").all().find((x) => x.textContent === "Open the design" && x.tagName === "BUTTON").fire("click");
  assert.equal(t.fixed.length, 1);
  assert.deepEqual(t.fixed[0].keys, ["F1"]);
  assert.equal(t.session.broken, null);
  await t.view.render();
  assert.ok(t.turn("HUD"));
});

test("lineNotes covers rules and counters too", () => {
  const d = design([TITLE]);
  d.counters = [{ id: "timer", start: 60, step: -1, every: 1 }];
  d.rules = [{ id: "r1", on: "kill.mine", actions: [{ kind: "show", target: "title" }] }];
  const notes = lineNotes(d);
  assert.equal(notes.length, writeDesign(d).replace(/\n$/, "").split("\n").length);
  assert.ok(notes.every((l) => l.note), notes.filter((l) => !l.note).map((l) => l.text).join("|"));
  assert.ok(notes.some((l) => /counter/i.test(l.note)));
  assert.ok(notes.some((l) => /rule/i.test(l.note)));
});

test("what rules drive turns too: shown by a rule or one at a time, tokens, states, a shake, following my ship", () => {
  const T = (more) => ({ ...TITLE, outline: undefined, ...more });
  // With a rule that shows each element waiting to be shown.
  const turns = (els, layer = "hud") => turnLayer({ ...design(els), rules: [{ id: "on", when: "goal",
    actions: els.filter((e) => e.visible === "shown" || e.parent === "g").map((e) => ({ act: "show", target: e.id })) }] }, layer);
  for (const els of [
    [T({ visible: "shown", life: 2, fade: 0.5 })],
    [{ id: "g", kind: "group", anchor: "top", one_at_a_time: true }, T({ parent: "g" })],
    [T({ states: [{ test: { counter: "c", above: 1 }, opts: { color: "#ff0000" } }] })],
    [T({ text: "Kills {me.kills}" })],
    [T({ shake: { amp: 4, rate: 12 } })],
  ]) {
    const t = turns(els);
    assert.equal(t.ok, true, JSON.stringify(els));
    assert.equal(t.runtime, "1.6.0", "the Lua asks the runtime for its clock, tokens and tests");
  }
  const map = turns([{ ...T({ layer: "world", follow: "me" }), anchor: undefined }], "world");
  assert.match(map.lua, /me = me or oss\.me\(\)\n\s+if me then\n\s+o\.follow = me\.pid/);
  assert.match(turns([T({ text: "Kills {me.kills}" })]).lua, /local str = design\.fill\('Kills \{me\.kills\}'\)/);
  assert.match(turns([T({ states: [{ test: { counter: "c", above: 1 }, opts: { color: "#ff0000" } }] })]).lua,
    /if design\.test\(\{ counter = 'c', above = 1 \}\) then o\.color = '#ff0000' end/);
  const shown = turns([T({ visible: "shown", life: 2, fade: 0.5 })]).lua;
  assert.match(shown, /local LIFE = \{ title = \{ life = 2, fade = 0\.5 \} \}/);
  assert.match(shown, /local s1 = shown\['title'\]\n\s+if s1 then/);
  assert.match(shown, /o\.key = 'title#' \.\. s1\.gen/);
  assert.match(shown, /if h1 then o\.alpha = 0; o\.ease = 0\.5; o\.from = nil end/);
  assert.equal(turns([T({}), BOX]).runtime, null, "a layer nothing drives needs no newer runtime");
  assert.doesNotMatch(turns([T({}), BOX]).lua, /design\.(now|fill|test|streak)|shown/, "and is written as before");
  const g = { id: "g", kind: "group", anchor: "bottom_left", x: 10, y: -10 };
  assert.deepEqual(turnLayer(design([g, { ...BOX, parent: "g" }]), "hud").ids, ["g", "box"], "a group goes with its children");
});

test("the rules that act on a turned layer become handlers in its Lua, and leave the design", () => {
  const d = design([{ ...TITLE, visible: "shown" }, BOX, { id: "other", kind: "text", layer: "world", text: "x" }]);
  d.keys = ["F1"];
  d.rules = [
    { id: "both", when: "kill.mine", within: 2, cond: { chain_at_least: 2 },
      actions: [{ act: "show", target: "title", vars: { n: "{chain}" } }, { act: "sound", asset: "sounds/a.wav" }] },
    { id: "key", when: "key.F5", actions: [{ act: "hide", target: "title" }, { act: "set", target: "box", field: "opts.color", value: "#ff0000" }] },
    { id: "clock", when: "every.2", actions: [{ act: "show", target: "title", mode: "keep" }] },
    { id: "stays", when: "key.F6", actions: [{ act: "show", target: "other" }] },
  ];
  const t = turnLayer(d, "hud");
  assert.equal(t.ok, true, t.why);
  assert.deepEqual(t.rules, [
    { id: "both", when: "kill.mine", within: 2, cond: { chain_at_least: 2 }, actions: [{ act: "sound", asset: "sounds/a.wav" }] },
    d.rules[3],
  ], "a rule keeps its other actions; one left with none goes");
  assert.deepEqual(t.keys, ["F1", "F5"], "a key only a turned rule listened for stays bound");
  assert.match(t.lua, /design\.on\('kill\.mine', function\(ev\)\n\s+count\('kill\.mine', 2\)\n\s+-- rule “both” \(its other actions stay in the designer\)\n\s+ev\.chain = chains\['kill\.mine' \.\. '\|' \.\. 2\]\.n\n\s+if design\.test\(\{ chain_at_least = 2 \}, ev\) then\n\s+show\('title', \{ n = '\{chain\}' \}, nil, ev\.chain\)\n\s+end\n\s+ev\.chain = nil/);
  assert.match(t.lua, /design\.on\('key\.F5', function\(ev\)\n\s+-- rule “key”\n\s+hide\('title'\)\n\s+set\('box', 'opts\.color', '#ff0000'\)/);
  assert.match(t.lua, /local every = \{ 0 \} -- seconds since each every-N rule last ran/);
  assert.match(t.lua, /every\[1\] = every\[1\] \+ dt\n\s+if every\[1\] >= 2 then\n\s+every\[1\] = every\[1\] - 2\n\s+-- rule “clock”\n\s+show\('title', nil, 'keep'\)/);
  assert.doesNotMatch(t.lua, /design\.on\('every\.2'/, "the clock runs it, as the runtime does");
  assert.match(t.lua, /design\.on\('death', function\(ev\)\n\s+-- My death ends my kill chains/, "a death ends the Lua's kill chains too");
  assert.match(t.lua, /design\.on\('arena_enter', function\(ev\)\n\s+-- Entering an arena ends my kill chains, as in the runtime \(1\.11\.1\)\.\n\s+for k in pairs\(chains\) do if string\.sub\(k, 1, 10\) == 'kill\.mine\|' then chains\[k\] = nil end end\n\s+end\)/,
    "entering an arena ends them too");
  assert.doesNotMatch(t.lua, /'other'/, "rules on elements that stay are the design's");
});

// A layer turned into Lua as the creator turns it now, and as it did before runtime 1.11.1 (the
// same, without the arena handler that ends its kill chains).
const ARENA_LINES = /\n {2}design\.on\('arena_enter', function\(ev\)\n {4}-- Entering an arena ends my kill chains, as in the runtime \(1\.11\.1\)\.\n[^\n]*\n {2}end\)/;
function turnedChain(runtime = RUNTIME_VERSION, label = "title") {
  const d = design([{ ...TITLE, id: label, visible: "shown" }]);
  d.runtime = runtime;
  d.rules = [{ id: "combo", when: "kill.mine", within: 2, cond: { chain_at_least: 2 }, actions: [{ act: "show", target: label }] }];
  const ed = new Editor(d, { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
  const t = turnIntoLua(ed, "hud");
  assert.equal(t.ok, true, t.why);
  const now = ed.scripts[MAIN_PATH];
  assert.match(now, ARENA_LINES, "a turn writes the arena handler now");
  return { ed, now, before: now.replace(ARENA_LINES, "") };
}

test("a layer turned into Lua before 1.11.1 gets the arena's end back exactly as a turn writes it now", () => {
  const { ed, now, before } = turnedChain();
  assert.notEqual(before, now);
  assert.deepEqual(arenaUpdate(ed.design, { [MAIN_PATH]: before }), { runtime: false, turned: 1, from: RUNTIME_VERSION });
  assert.equal(addArenaEnds(before), now, "the handler goes right after the death handler, as turnLayer puts it");
  assert.equal(arenaUpdate(ed.design, { [MAIN_PATH]: now }), null, "one turned now needs nothing");
  assert.equal(addArenaEnds(now), now);
  // Each line keeps its own ending; the new ones take the file's.
  const crlf = before.replace(/\n/g, "\r\n");
  assert.equal(addArenaEnds(crlf), now.replace(/\n/g, "\r\n"));
  // Two turned layers: each gets its own, inside its own block (its own chains).
  const second = turnedChain(RUNTIME_VERSION, "other");
  const both = insertAfterLoad(before, second.before.split("\n").filter((l, i, all) => {
    const from = all.findIndex((x) => / layer, turned into Lua by the pack creator \(/.test(x));
    const to = all.findIndex((x) => /^-- \(end of the .* layer\)$/.test(x));
    return i >= from && i <= to;
  }).join("\n"));
  assert.equal(arenaUpdate(ed.design, { [MAIN_PATH]: both }).turned, 2);
  const fixed = addArenaEnds(both);
  assert.equal((fixed.match(/Entering an arena ends my kill chains/g) || []).length, 2);
  assert.equal(arenaUpdate(ed.design, { [MAIN_PATH]: fixed }), null);
});

test("the arena's end goes after the death handler's own end, not a callback's inside it", () => {
  const { before } = turnedChain();
  const death = before.split("\n").findIndex((l) => l.includes("-- My death ends my kill chains"));
  const lines = before.split("\n");
  lines.splice(death + 2, 0, "    design.after(1, function()", "      print('later')", "    end)");
  const nested = lines.join("\n");
  const fixed = addArenaEnds(nested).split("\n");
  const at = fixed.findIndex((l) => l.includes("design.on('arena_enter'"));
  assert.equal(fixed[at - 1], "  end)", "after the handler's own end");
  assert.equal(fixed[at - 2], "    end)", "the callback's end stays inside it");
  assert.equal(fixed[at - 4], "    design.after(1, function()");
});

test("an arena update is offered only where the count goes on across arenas, and is one undo step", () => {
  const chain = { id: "c", when: "kill.mine", within: 3, cond: { chain_is: 2 }, actions: [] };
  const d = (runtime, rules) => ({ ...design([]), runtime, rules });
  assert.deepEqual(arenaUpdate(d("1.11.0", [chain])), { runtime: true, turned: 0, from: "1.11.0" });
  assert.deepEqual(arenaUpdate(d("1.8.0", [chain])), { runtime: true, turned: 0, from: "1.8.0" });
  assert.equal(arenaUpdate(d("1.11.1", [chain])), null, "already on it");
  assert.equal(arenaUpdate(d("1.11.0", [{ ...chain, when: "kill" }])), null, "every pilot's kills go on");
  assert.equal(arenaUpdate(d("1.11.0", [{ ...chain, within: undefined }])), null, "not in a row");
  assert.equal(arenaUpdate(d("1.11.0", [])), null);
  // A design that also needs a newer runtime (the game's clock, 1.12.0) still counts across arenas.
  const clocked = { ...d("1.10.0", [chain]), elements: [{ id: "t", kind: "text", anchor: "top-left", x: 0, y: 0, opts: {}, text: "{game.clock:clock}" }] };
  assert.deepEqual(arenaUpdate(clocked), { runtime: true, turned: 0, from: "1.10.0" });
  assert.equal(arenaUpdate({ ...clocked, rules: [] }), null, "the clock alone isn't the arena's update");
  const main = { [MAIN_PATH]: "local n = design.chain('kill.mine', 3)\n" };
  assert.deepEqual(arenaUpdate(d("1.11.0", []), main), { runtime: true, turned: 0, from: "1.11.0" }, "its own Lua asks for the count");
  // A design turned before 1.11.1, and on an older runtime too: one step brings both up.
  const { before } = turnedChain();
  const ed = new Editor(d("1.10.0", [chain]), { scripts: { [MAIN_PATH]: before } });
  assert.deepEqual(arenaUpdate(ed.design, ed.scripts), { runtime: true, turned: 1, from: "1.10.0" });
  applyArenaUpdate(ed);
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
  assert.equal(ed.scripts[MAIN_PATH], addArenaEnds(before));
  assert.equal(arenaUpdate(ed.design, ed.scripts), null);
  ed.undo();
  assert.equal(ed.design.runtime, "1.10.0", "one undo step");
  assert.equal(ed.scripts[MAIN_PATH], before);
  // Only a turned layer behind: its Lua gets the arena's end, and the runtime the design chose stays.
  const turnedOnly = new Editor(d("1.10.0", []), { scripts: { [MAIN_PATH]: before } });
  assert.deepEqual(arenaUpdate(turnedOnly.design, turnedOnly.scripts), { runtime: false, turned: 1, from: "1.10.0" });
  applyArenaUpdate(turnedOnly);
  assert.equal(turnedOnly.scripts[MAIN_PATH], addArenaEnds(before));
  assert.equal(turnedOnly.design.runtime, "1.10.0");
  assert.equal(arenaUpdate(turnedOnly.design, turnedOnly.scripts), null);
  // Only the runtime behind: one edit moves it.
  const rulesOnly = new Editor(d("1.10.0", [chain]));
  applyArenaUpdate(rulesOnly);
  assert.equal(rulesOnly.design.runtime, RUNTIME_VERSION);
  assert.equal(arenaUpdate(rulesOnly.design, rulesOnly.scripts), null);
});

test("what a turned layer's Lua can't follow stays in the design, naming the rule", () => {
  const T = { ...TITLE, outline: undefined };
  const blockedBy = (rules, counters = [], els = [T], scripts = {}) => {
    const t = turnLayer({ ...design(els), rules, counters }, "hud", undefined, scripts);
    return t.ok ? null : t.blocked.map((b) => `${b.id}: ${b.why}`);
  };
  assert.deepEqual(blockedBy([{ id: "r", when: "kill.mine", actions: [{ act: "burst", spec: { at: "element:title" } }] }]),
    ["title: Rule “r” bursts where it's drawn, and only the design knows where that is."]);
  assert.deepEqual(blockedBy([{ when: "goal", actions: [{ act: "sound", asset: "sounds/a.wav", place: "element:title" }] }]),
    ["title: Rule 1 (goal) plays a sound where it's drawn, and only the design knows where that is."]);
  assert.deepEqual(blockedBy([{ id: "r", when: "goal", actions: [{ act: "set", target: "title", field: "x", value: 5 }] }]),
    ["title: Rule “r” sets its x: the Lua keeps a Set of its text, colour or another option, not that."]);
  assert.equal(blockedBy([{ id: "r", when: "goal", actions: [{ act: "set", target: "title", field: "opts.scale", value: 2 }] }]), null, "any option");
  // A counter changed at the same moment after a turned rule that reads it.
  const c = [{ id: "c" }];
  const show = { act: "show", target: "title" };
  const add = { act: "add", counter: "c", value: 1 };
  assert.deepEqual(blockedBy([{ id: "r", when: "goal", cond: { counter: "c", above: 1 }, actions: [show] }, { id: "s", when: "goal", actions: [add] }], c),
    ["title: Rule “r” would run after rule “s”'s change to counter “c”, not before: plain Lua beside the design runs after the design's rules for a moment."]);
  // In its own rule: the test comes before every action, a show's vars only after the actions before it.
  const reading = { ...show, vars: { n: "{counter.c}" } };
  assert.deepEqual(blockedBy([{ id: "r", when: "goal", actions: [reading, add] }], c),
    ["title: Rule “r” would run after its own change to counter “c”, not before: plain Lua beside the design runs after the design's rules for a moment."]);
  assert.equal(blockedBy([{ id: "r", when: "goal", actions: [add, reading] }], c), null, "the show already saw the change");
  assert.deepEqual(blockedBy([{ id: "r", when: "goal", cond: { counter: "c", above: 1 }, actions: [add, show] }], c),
    ["title: Rule “r” would run after its own change to counter “c”, not before: plain Lua beside the design runs after the design's rules for a moment."]);
  assert.equal(blockedBy([{ id: "s", when: "goal", actions: [add] }, { id: "r", when: "goal", cond: { counter: "c", above: 1 }, actions: [show] }], c), null, "a change before it is seen by both");
  assert.equal(blockedBy([{ id: "r", when: "goal", cond: { counter: "c", above: 1 }, actions: [show] }, { id: "s", when: "flag_victory", actions: [add] }], c), null, "another moment");
  assert.equal(blockedBy([{ id: "r", when: "goal", actions: [show] }, { id: "s", when: "goal", actions: [add] }], c), null, "one that doesn't read it");
  // ...or that ends a counter whose end a turned rule follows (it would run first).
  const ends = [{ id: "c", stop_at: 3, step: 1 }];
  assert.deepEqual(blockedBy([{ id: "r", when: "goal", actions: [show] }, { id: "s", when: "goal", actions: [add] },
    { id: "e", when: "counter.c.end", actions: [{ act: "hide", target: "title" }] }], ends),
  ["title: Rule “r” would run after rule “s”'s change to counter “c”, not before: plain Lua beside the design runs after the design's rules for a moment."]);
  // A chain counted only by a rule that leaves the design, with a {chain} the runtime fills from
  // the last chain it saw.
  const chain = { id: "r", when: "kill.mine", within: 2, actions: [show] };
  const LAST = ["title: Rule “r” counts in a row, and a {chain} that the runtime fills from the last such count would stop counting it."];
  const shownT = { ...T, visible: "shown" };
  assert.deepEqual(blockedBy([chain], [], [T, { ...BOX, id: "n", kind: "text", text: "{chain}" }]), LAST, "a text no chain shows");
  assert.equal(blockedBy([chain]), null, "no {chain} to fill");
  assert.equal(blockedBy([{ ...chain, actions: [show, { act: "sound", asset: "sounds/a.wav" }] }], [], [T, { ...BOX, id: "n", kind: "text", text: "{chain}" }]), null, "the rule stays, and counts");
  // The usual banner: shown by the chain alone, its own {chain} filled from that show.
  const banner = { ...shownT, text: "{chain} {chain.title}" };
  assert.equal(blockedBy([chain], [], [banner]), null, "a banner the chain shows");
  assert.equal(blockedBy([{ ...chain, actions: [{ ...show, vars: { n: "{chain}" } }] }], [], [shownT]), null, "and the chain's own show vars");
  const g = { id: "g", kind: "group", anchor: "top", visible: "shown" };
  assert.equal(blockedBy([{ ...chain, actions: [{ act: "show", target: "g" }] }], [], [g, { ...T, parent: "g", text: "{chain}" }]), null, "inside a group the chain shows");
  assert.deepEqual(blockedBy([chain, { id: "k", when: "goal", actions: [show] }], [], [banner]), LAST, "also shown by a rule with no chain");
  assert.deepEqual(blockedBy([chain, { id: "k", when: "goal", actions: [{ act: "show", target: "title", vars: { n: "{chain}" } }] }], [], [shownT]), LAST, "a show's vars with no chain");
  assert.deepEqual(blockedBy([chain], [], [shownT], { [MAIN_PATH]: "print(design.fill('{chain}'))" }), LAST, "the pack's own Lua");
  assert.deepEqual(blockedBy([chain], [], [shownT], { "scripts/hud.lua": "local s = '{chain} kills'" }), LAST, "another script");
  // Scripts are read as written: a comment counts too, and a "--" in a string hides nothing.
  assert.deepEqual(blockedBy([chain], [], [shownT], { "scripts/hud.lua": "-- {chain} is the count" }), LAST, "a comment");
  assert.deepEqual(blockedBy([chain], [], [shownT], { "scripts/hud.lua": "print(design.fill('-- {chain} --'))" }), LAST, "after -- in a string");
  assert.deepEqual(blockedBy([chain], [], [shownT], { "scripts/hud.lua": "---[[\nprint(design.fill('{chain}'))\n--]]" }), LAST, "between ---[[ and --]]");
});

test("a turned layer's own {chain} counts only where it relies on the runtime's last chain", () => {
  const T = { ...TITLE, outline: undefined };
  // The HUD turned first, then a World chain banner: does the HUD's Lua stop the World turning?
  const second = (hud, hudRules) => {
    const ed = new Editor(design([{ ...hud }]), { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
    ed.change((d) => { d.rules = hudRules; });
    const t1 = turnIntoLua(ed, "hud");
    assert.equal(t1.ok, true, t1.why);
    ed.change((d) => {
      d.elements.push({ id: "w", kind: "text", layer: "world", text: "{chain}", visible: "shown" });
      d.rules.push({ id: "wr", when: "kill.mine", within: 3, actions: [{ act: "show", target: "w" }] });
    });
    return { lua: ed.scripts[MAIN_PATH], t: turnLayer(ed.design, "world", ed.scripts[MAIN_PATH], ed.scripts) };
  };
  const OWN = /^-- It counts its own chain \(check [0-9a-f]{8}\): its \{chain\}s don't need the designer's "within" rules\.$/m;
  const chainOnly = [{ id: "r", when: "kill.mine", within: 2, actions: [{ act: "show", target: "title" }] }];
  const banner = second({ ...T, visible: "shown", text: "{chain} {chain.title}" }, chainOnly);
  assert.match(banner.lua, OWN, "a banner the chain alone shows counts its own chain");
  assert.match(banner.lua, /design\.fill\('\{chain\} \{chain\.title\}'/, "its {chain} is there, filled from its own show");
  assert.equal(banner.t.ok, true, banner.t.why);
  const plain = second({ ...T, text: "best {chain}" }, []);
  assert.doesNotMatch(plain.lua, OWN);
  assert.equal(plain.t.ok, false, "the HUD's {chain} still counts the World's rule");
  assert.deepEqual(plain.t.blocked.map((b) => b.id), ["w"]);
  // Only the layer's own elements and rules decide: a {chain} the design keeps elsewhere doesn't.
  const kept = { id: "k", kind: "text", layer: "world", text: "{chain}" };
  // (The chain rule keeps a sound, so it stays and counts for the World's {chain}.)
  const staying = { ...chainOnly[0], actions: [...chainOnly[0].actions, { act: "sound", asset: "sounds/a.wav" }] };
  const own = turnLayer({ ...design([{ ...T, visible: "shown", text: "{chain}" }, kept]), rules: [staying] }, "hud");
  assert.equal(own.ok, true, own.why);
  assert.match(own.lua, OWN, "its own {chain}");
  const ownOnly = turnLayer({ ...design([{ ...T, visible: "shown", text: "{chain}" }, kept]), rules: [staying,
    { id: "s", when: "goal", actions: [{ act: "show", target: "title" }] }] }, "hud");
  assert.equal(ownOnly.ok, true, ownOnly.why);
  assert.doesNotMatch(ownOnly.lua, OWN, "shown by a rule with no chain too: the last chain");
  assert.doesNotMatch(turnLayer(design([{ ...T }, kept]), "hud").lua, OWN, "no {chain} of its own: no line");
  // The line holds only while the Lua is as the turn wrote it.
  const world = (main) => {
    const d = design([{ id: "w", kind: "text", layer: "world", text: "{chain}", visible: "shown" }]);
    d.rules = [{ id: "wr", when: "kill.mine", within: 3, actions: [{ act: "show", target: "w" }] }];
    return turnLayer(d, "world", main, { [MAIN_PATH]: main }).ok;
  };
  assert.equal(world(banner.lua), true);
  assert.equal(world(banner.lua.replace("local W, H", "local W, H -- edited")), false, "an edited block");
  assert.equal(world(banner.lua.replace("local W, H = ui.width, ui.height", "local H, W = ui.width, ui.height")), false, "the same characters, moved");
  assert.equal(world(banner.lua.replace(OWN, "-- an older turn, without the line")), false, "a block without the line");
  const head = banner.lua.match(/^-- HUD layer, turned into Lua by the pack creator \(.*$/m)[0];
  assert.equal(world(banner.lua.replace("    local W, H", `${head}\n    local W, H`)), false, "a block holding a second turned layer's first line");
});

test("the pack's Lua that reads a chain, or names elements it can't be sure of, keeps them in the design", () => {
  const T = { ...TITLE, outline: undefined, visible: "shown" };
  // main.lua is the stub, with the line given after it.
  const why = (rules, scripts) => {
    const s = { ...scripts };
    if (s[MAIN_PATH] !== undefined) s[MAIN_PATH] = `${MAIN_LUA_STUB}\n${s[MAIN_PATH]}\n`;
    const t = turnLayer({ ...design([T]), rules }, "hud", s[MAIN_PATH], s);
    assert.ok(t.ok || t.blocked.length, t.why);
    return t.ok ? null : t.blocked.map((b) => `${b.id}: ${b.why}`);
  };
  const r = { id: "r", when: "kill.mine", within: 2, actions: [{ act: "show", target: "title" }] };
  const READS = "title: Rule “r” counts in a row, and the pack's own Lua reads that count with design.chain, which would stay 0.";
  for (const call of ["design.chain('kill.mine', 2)", 'design.chain("kill.mine", 2.0)', "design.chain('kill.mine', secs)", "local c = design.chain",
    "design.chain('kill.' .. 'mine', 2)", "design.chain(m, 2)", "design.chain('kill.mine')"])
    assert.deepEqual(why([r], { [MAIN_PATH]: `print(${call})` }), [READS], call);
  assert.deepEqual(why([r], { [MAIN_PATH]: "-- design.chain('kill.mine', 2)" }), [READS], "a comment counts too");
  assert.deepEqual(why([r], { [MAIN_PATH]: "print('-- ' .. design.chain('kill.mine', 2))" }), [READS], "after -- in a string");
  assert.deepEqual(why([r], { [MAIN_PATH]: "---[[\nprint(design.chain('kill.mine', 2))\n--]]" }), [READS], "between ---[[ and --]]");
  assert.equal(why([r], { [MAIN_PATH]: "print(design.chain('kill.mine', 5))" }), null, "another count");
  assert.equal(why([r], { [MAIN_PATH]: "print(design.chain('flag', 2))" }), null, "another moment");
  assert.equal(why([r, { id: "s", when: "kill.mine", within: 2, actions: [{ act: "sound", asset: "sounds/a.wav" }] }],
    { [MAIN_PATH]: "print(design.chain('kill.mine', 2))" }), null, "a rule that stays counts it");
  assert.equal(why([{ ...r, actions: [...r.actions, { act: "sound", asset: "sounds/a.wav" }] }],
    { [MAIN_PATH]: "print(design.chain('kill.mine', 2))" }), null, "the rule stays, and counts it");
  // An id that isn't written out could be one of these.
  const UNSURE = "scripts/more.lua: It calls design.show, hide or set with an id that isn't written out, which could be one of these: once they're Lua, those calls wouldn't reach them.";
  const shown = [r];
  for (const call of ["design.show(id)", "design.hide(ids[1])", "design.set(name, 'text', 'x')", "local show = design.show",
    "design.show('slot' .. i)", "design.hide('a\\'b')", "-- design.show(id)", "print('--', design.show(id))"])
    assert.deepEqual(why(shown, { "scripts/more.lua": call }), [UNSURE], call);
  // design other than as design.member (or :member) on the same line could hide any of them,
  // design.chain too: as a value, in prose, anywhere.
  for (const call of ["local d = design\nd.show('title')", "local d = design\nprint(d.chain('kill.mine', 2))", "x = design or y", "x = y or design",
    "if x then d = design end", "f(design)", "return design", "t = { design }", "design['show']('title')", "design\n.show('other')",
    "-- what the design does", "-- it connects to the design.\nprint(1)"])
    assert.deepEqual(why(shown, { [MAIN_PATH]: call }), [UNSURE.replace("scripts/more.lua", MAIN_PATH), READS], call);
  for (const call of ["design.show('other')", "design.show('other', { n = 1 })", "design.set('other', 'text', 'x')", "design.settings = 1", "design.install()",
    "local design_x = design.x", "x = design.now()", "x = design:now()", "x = design . now()", "-- see designer.lua", "local mydesign = 1"])
    assert.equal(why(shown, { "scripts/more.lua": call }), null, call);
  // What a turn writes passes a later one: its comments say "designer", never design alone.
  const ed = new Editor({ ...design([{ ...T, shake: { amp: 4, rate: 12 } }, { id: "w", kind: "text", layer: "world", text: "w" }]),
    rules: [{ id: "k", when: "goal", actions: [{ act: "show", target: "title" }, { act: "sound", asset: "sounds/a.wav" }] }] },
  { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
  assert.equal(turnIntoLua(ed, "hud").ok, true);
  assert.match(ed.scripts[MAIN_PATH], /its other actions stay in the designer/);
  assert.match(ed.scripts[MAIN_PATH], /on the designer's clock/);
  const again = turnLayer(ed.design, "world", ed.scripts[MAIN_PATH], ed.scripts);
  assert.equal(again.ok, true, JSON.stringify(again.blocked));
  // The stub main.lua starts with, and the comments an older turn wrote above its Lua, are prose.
  assert.equal(why(shown, { [MAIN_PATH]: "" }), null, "the stub");
  assert.equal(why(shown, { "scripts/main.lua": `function on_draw_hud(ui) end\n${ON_TOP_LINES.join("\n")}\n` }), null, "the lines added on top of a pack's own");
  const older = [
    "-- HUD layer, turned into Lua by the pack creator (1 element: x).",
    "-- It's yours now: the creator won't change it, and design.show, hide and set no longer reach these.",
    "-- The rules that showed, hid or set them are here too, as design.on handlers; the design keeps the rest.",
    "-- It draws where the layer drew: before the rest of the design's on_draw_hud, inside design.install's hooks.",
    "-- It draws where the layer drew: as on_draw_world did, inside design.install's hooks.",
    "      -- Where a shaking text is now, in whole units, on the design's clock.",
    "    -- rule “k” (its other actions stay in the design)",
    "    -- rule 3 (its other actions stay in the design)",
  ];
  for (const line of older) assert.equal(why(shown, { [MAIN_PATH]: line }), null, line);
  assert.notEqual(why(shown, { [MAIN_PATH]: `${older[1]} design.show(id)` }), null, "only the whole line");
  for (const line of older.slice(1)) assert.notEqual(why(shown, { [MAIN_PATH]: `print(design) ${line.trim()}` }), null, `code before: ${line}`);
  // A rule's name can't hold "]": after a long comment's "--[[", the "]]" would end it and what
  // follows on that line would be code, so the line is read as code.
  const closing = "    -- rule “x]] design.show(id) --” (its other actions stay in the design)";
  assert.notEqual(why(shown, { [MAIN_PATH]: `--[[\n${closing}` }), null, "a long comment closed in the name");
  assert.notEqual(why(shown, { [MAIN_PATH]: "    -- rule “a]” (its other actions stay in the design)" }), null, "any ] in the name");
  const t = turnLayer({ ...design([T]), rules: shown }, "hud", undefined, { "scripts/more.lua": "design.show(id)" });
  assert.equal(t.why, "The layer can't be drawn the same by plain Lua beside the design.");
});

test("an element only the pack's own Lua shows or changes stays in the design", () => {
  const T = { ...TITLE, outline: undefined };
  const why = (els, rules = [], scripts = {}) => {
    const t = turnLayer({ ...design(els), rules }, "hud", scripts[MAIN_PATH], scripts);
    return t.ok ? null : t.blocked.map((b) => `${b.id}: ${b.why}`);
  };
  const WAITS = "It waits to be shown, and no rule shows it: only the pack's own Lua could, and design.show wouldn't reach it as Lua.";
  const NAMED = "The pack's own Lua shows, hides or sets it with design.show, hide or set, which wouldn't reach it as Lua.";
  assert.deepEqual(why([{ ...T, visible: "shown" }]), [`title: ${WAITS}`]);
  const g = { id: "g", kind: "group", anchor: "top", one_at_a_time: true };
  assert.deepEqual(why([g, { ...T, parent: "g" }], [{ id: "x", when: "goal", actions: [{ act: "hide", target: "title" }] }]), [`title: ${WAITS}`], "a hide isn't a show");
  assert.equal(why([g, { ...T, parent: "g" }], [{ id: "x", when: "goal", actions: [{ act: "show", target: "title" }] }]), null);
  for (const call of ["design.show('title', { n = 1 })", 'design.hide("title")', "design . set ( 'title', 'text', 'x')"])
    assert.deepEqual(why([T], [], { [MAIN_PATH]: `${MAIN_LUA_STUB}\n${call}\n` }), [`title: ${NAMED}`], call);
  assert.deepEqual(why([T], [], { "scripts/more.lua": "design.set('title', 'opts.color', '#ff0000')" }), [`title: ${NAMED}`], "any script");
  assert.equal(why([T], [], { [MAIN_PATH]: `${MAIN_LUA_STUB}\ndesign.show('titles')\n` }), null, "another id");
  // A value from the pack's look: the runtime reads it as the look changes, plain Lua couldn't.
  const LOOK = "It takes a value from the pack's look, which the runtime reads as the look changes: plain Lua would draw one value.";
  const bound = [
    { opts: { ...T.opts, color: { look: "team_colors", default: ["#FF0000", "#0000FF"] } } },
    { text: { look: "title", default: "GO" } },
    { anchor: { look: "place", default: { anchor: "br", dx: 0, dy: 0 } } },
    { shown_if: { look: "banners", equals: true, default: true } },
  ];
  for (const b of bound) assert.deepEqual(why([{ ...T, ...b }]), [`title: ${LOOK}`], JSON.stringify(b));
  assert.deepEqual(why([{ id: "flag", kind: "image", anchor: "top", x: 0, y: 0, asset: { set: "skin", file: "f.png", default: "assets/skin/a/f.png" } }]),
    [`flag: ${LOOK}`]);
  assert.deepEqual(why([g, { ...T, parent: "g", text: { look: "title", default: "GO" } }], [{ id: "x", when: "goal", actions: [{ act: "show", target: "title" }] }]),
    [`title: ${LOOK}`], "inside a group too");
});

test("an id or a rule's name with a line break stays on its comment's line in the Lua", () => {
  const d = design([{ ...TITLE, id: "a\nos.exit()", visible: "shown" }]);
  d.rules = [{ id: "r\nos.exit()", when: "goal", actions: [{ act: "show", target: "a\nos.exit()" }] }];
  const t = turnLayer(d, "hud");
  assert.equal(t.ok, true, t.why);
  assert.doesNotMatch(t.lua, /^\s*os\.exit\(\)/m);
  assert.match(t.lua, /-- rule “r os\.exit\(\)”/);
  assert.match(t.lua, /do -- shown a os\.exit\(\)/);
});

test("Turn into Lua takes the rules and moves the design to the runtime the Lua needs, in one undo step", () => {
  const d = { ...design([{ ...TITLE, visible: "shown" }]), runtime: "1.3.0" };
  d.rules = [{ id: "k", when: "key.F5", actions: [{ act: "show", target: "title" }] }];
  const ed = new Editor(d, { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
  const t = turnIntoLua(ed, "hud");
  assert.equal(t.ok, true, t.why);
  assert.deepEqual(ed.design.elements, []);
  assert.deepEqual(ed.design.rules, []);
  assert.deepEqual(ed.design.keys, ["F5"]);
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
  assert.match(ed.scripts[MAIN_PATH], /design\.on\('key\.F5'/);
  ed.undo();
  assert.deepEqual(ed.design, d);
  assert.equal(ed.scripts[MAIN_PATH], MAIN_LUA_STUB);
  const plain = { ...design([BOX]), runtime: "1.1.0" };
  const ed2 = new Editor(plain, { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
  turnIntoLua(ed2, "hud");
  assert.equal(ed2.design.runtime, "1.1.0", "a layer nothing drives keeps the design's runtime");
  assert.equal(ed2.design.keys, undefined);
});

test("a copy's key past 64 bytes is cut as the runtime cuts it: on a character, never inside one", () => {
  const ascii = "a".repeat(63);
  assert.match(fitKey(`${ascii}~o1`), /^a{55}~[0-9a-f]{8}$/);
  assert.equal(fitKey("short~s"), "short~s");
  const wide = fitKey(`${"é".repeat(32)}~s`);
  assert.match(wide, /^é{27}~[0-9a-f]{8}$/);
  assert.ok(new TextEncoder().encode(wide).length <= 64);
  assert.match(fitKey(`${"€".repeat(21)}~s`), /^€{18}~[0-9a-f]{8}$/, "three-byte letters: back to 54 bytes");
  assert.match(fitKey(`${"😀".repeat(16)}~s`), /^(😀){13}~[0-9a-f]{8}$/u, "four-byte letters: back to 52 bytes");
  assert.notEqual(fitKey(`${ascii}~o1`), fitKey(`${ascii}~o2`), "each copy keeps a key of its own");
});

test("owner tags: the designer's file, the runtime with its version, and yours", () => {
  assert.equal(ownerOf(DESIGN_PATH).tag, "made by the designer");
  assert.equal(ownerOf("scripts/designer/runtime.lua", "-- runtime 1.2.3: the designer's\n").tag, "runtime 1.2.3");
  assert.equal(ownerOf("scripts/designer/runtime.lua", "-- something else\n").tag, "runtime");
  assert.equal(ownerOf("scripts/hud.lua").tag, "yours");
  assert.equal(ownerOf("assets/a.png").tag, "yours");
});

test("a script with CRLF endings: opening, leaving it and saving change nothing; an edit keeps CRLF and undoes", async () => {
  const crlf = MAIN_LUA_STUB.replace(/\n/g, "\r\n") + "print('mine')\r\n";
  const t = await openFiles(await designZip(design([TITLE]), undefined, crlf));
  assert.equal(t.ed.scripts[MAIN_PATH], crlf);
  assert.equal(t.$("script-text").value, crlf.replace(/\r\n/g, "\n"), "a textarea keeps only LF");
  // Leaving the script, saving (flush, as a save from any tab does) and coming back: no change.
  await t.$("script-text").fire("blur");
  t.view.flush();
  await t.row("scripts/designer/design.lua, made by the designer").fire("click");
  await t.row("scripts/main.lua, yours").fire("click");
  t.view.flush();
  assert.equal(t.ed.canUndo, false, "nothing to undo: the pack wasn't changed");
  assert.equal(t.ed.scripts[MAIN_PATH], crlf);
  assert.deepEqual((await t.files()).find((f) => f.path === MAIN_PATH).data, enc.encode(crlf));
  // A real edit is written with the endings the file had, as one undo step.
  await t.$("script-text").type(t.$("script-text").value + "print('more')\n");
  t.view.flush();
  assert.equal(t.ed.scripts[MAIN_PATH], crlf + "print('more')\r\n");
  t.ed.undo();
  await tick();
  assert.equal(t.ed.scripts[MAIN_PATH], crlf);
  assert.equal(t.ed.canUndo, false, "undo isn't trapped by a write-back");
  t.view.flush();
  assert.equal(t.ed.canUndo, false);
});

test("a script with mixed line endings is left exactly as it is until it's edited", async () => {
  const mixed = MAIN_LUA_STUB + "print('a')\r\nprint('b')\nprint('c')\r\n";
  const t = await openFiles(await designZip(design([TITLE]), undefined, mixed));
  await t.$("script-text").fire("blur");
  t.view.flush();
  assert.equal(t.ed.scripts[MAIN_PATH], mixed);
  assert.equal(t.ed.canUndo, false);
  // An edit in the middle: every untouched line keeps its own ending, the new one takes the main one.
  const text = t.$("script-text").value.replace("print('b')\n", "print('b')\nprint('new')\n");
  await t.$("script-text").type(text);
  t.view.flush();
  assert.equal(t.ed.scripts[MAIN_PATH], MAIN_LUA_STUB + "print('a')\r\nprint('b')\nprint('new')\nprint('c')\r\n");
  // Turn into Lua leaves every line of main.lua as it was too.
  t.ed.undo();
  await tick();
  await t.turn("HUD").fire("click");
  const lua = turnLayer(design([TITLE]), "hud", mixed).lua;
  assert.equal(t.ed.scripts[MAIN_PATH], insertAfterLoad(mixed, lua));
  assert.ok(t.ed.scripts[MAIN_PATH].endsWith("print('a')\r\nprint('b')\nprint('c')\r\n"), "its own lines untouched");
});

test("keepEndings: the lines that didn't change keep their endings; new ones take the file's main one", () => {
  assert.equal(keepEndings("a\r\nb\nc\r\n", "a\nb\nc\n"), "a\r\nb\nc\r\n", "unchanged: byte for byte");
  assert.equal(keepEndings("a\r\nb\r\nc\n", "a\nx\nb\nc\n"), "a\r\nx\r\nb\r\nc\n", "an added line: the main ending");
  assert.equal(keepEndings("a\r\nb\nc", "a\nc"), "a\r\nc", "a removed line");
  assert.equal(keepEndings("a\rb\r", "a\nb\nz\n"), "a\rb\rz\r", "old Mac endings are a file's main one too");
  assert.equal(keepEndings("", "a\nb"), "a\nb");
  assert.equal(keepEndings("a\r\n", "a\n"), "a\r\n");
  assert.deepEqual(splitLines("a\r\nb\rc\n"), [{ text: "a", eol: "\r\n" }, { text: "b", eol: "\r" }, { text: "c", eol: "\n" }, { text: "", eol: "" }]);
  assert.equal(mainEnding(splitLines("a\r\nb\r\nc\n")), "\r\n");
  assert.equal(mainEnding(splitLines("a\r\nb\nc")), "\n", "a tie is LF");
});

test("a script with a BOM keeps it on save, unedited and edited, and the editor doesn't show it", async () => {
  const bom = "\uFEFF" + MAIN_LUA_STUB;
  const raw = new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode(MAIN_LUA_STUB)]);
  const t = await openFiles(await designZip(design([TITLE]), undefined, raw));
  assert.equal(t.ed.scripts[MAIN_PATH], bom);
  assert.equal(t.$("script-text").value, MAIN_LUA_STUB, "no invisible character at the start of the editor");
  await t.$("script-text").fire("blur");
  t.view.flush();
  assert.equal(t.ed.canUndo, false);
  assert.deepEqual((await t.files()).find((f) => f.path === MAIN_PATH).data, raw, "saved as it came");
  await t.$("script-text").type(MAIN_LUA_STUB + "print('x')\n");
  t.view.flush();
  assert.equal(t.ed.scripts[MAIN_PATH], bom + "print('x')\n");
  t.ed.undo();
  await tick();
  await t.turn("HUD").fire("click");
  assert.ok(t.ed.scripts[MAIN_PATH].startsWith("\uFEFF-- Your pack's own script."), "a turned layer keeps it too");
  assert.match(t.ed.scripts[MAIN_PATH], /-- HUD layer, turned into Lua/);
});

test("Turn into Lua reads main.lua when it's clicked, not as it was drawn", async () => {
  const t = await openFiles(await designZip(design([TITLE])));
  const b = t.turn("HUD");
  assert.equal(b.disabled, false);
  // main.lua changes after the tab was drawn: it no longer loads the design.
  t.ed.setScript(MAIN_PATH, "print('mine only')\n");
  await b.fire("click");
  assert.equal(t.ed.scripts[MAIN_PATH], "print('mine only')\n", "nothing written at the top of a file that no longer loads the design");
  assert.equal(t.ed.design.elements.length, 1);
  assert.match(t.$("f-msg").textContent, /has no line loading the design/);
  // Typed in the script editor but not yet saved: saved first, then the layer goes in after it.
  t.ed.undo();
  await tick();
  const typed = t.$("script-text").value + "print('typed')\n";
  t.$("script-text").value = typed;
  await t.$("script-text").fire("input");
  await t.turn("HUD").fire("click");
  assert.match(t.ed.scripts[MAIN_PATH], /print\('typed'\)\n$/, "what was typed is kept");
  assert.match(t.ed.scripts[MAIN_PATH], /-- HUD layer, turned into Lua/);
});

test("a main.lua that isn't text is left as it is: Turn into Lua and New script refuse to replace it", async () => {
  const raw = new Uint8Array([0x2d, 0x2d, 0x20, 0xff, 0xfe, 0x0a, 0x70, 0x72, 0x69, 0x6e, 0x74, 0x0a]);
  const t = await openFiles(await designZip(design([TITLE]), undefined, raw));
  assert.equal(MAIN_PATH in t.ed.scripts, false);
  assert.equal(t.view.selected, DESIGN_PATH, "it doesn't open in the script editor");
  await t.row("scripts/main.lua, yours").fire("click");
  assert.equal(t.$("f-script").hidden, true);
  assert.match(t.$("f-show").textContent, /not text the creator can read \(UTF-8\)\. It stays in the pack as it is/);
  const b = t.turn("HUD");
  assert.equal(b.disabled, true);
  assert.match(t.$("f-turn").textContent, /scripts\/main\.lua isn't text the creator can read \(UTF-8\)/);
  await b.fire("click");
  assert.equal(MAIN_PATH in t.ed.scripts, false);
  assert.equal(t.ed.design.elements.length, 1);
  // New script with no name makes main.lua when there's no script: here that would replace it.
  await t.$("script-new").fire("click");
  assert.equal(MAIN_PATH in t.ed.scripts, false);
  assert.match(t.$("f-msg").textContent, /scripts\/main\.lua is in the pack but isn't text .* Give the new script another name\./);
  t.$("script-name").value = "main";
  await t.$("script-new").fire("click");
  assert.equal(MAIN_PATH in t.ed.scripts, false);
  assert.equal(t.$("script-name").value, "main", "the name is kept to change");
  assert.deepEqual((await t.files()).find((f) => f.path === MAIN_PATH).data, raw, "saved as it came");
  t.$("script-name").value = "hud";
  await t.$("script-new").fire("click");
  assert.equal(t.ed.scripts["scripts/hud.lua"], "");
});

test("New script: the heading, the owner note and the tree follow the script the editor opened", async () => {
  const t = await openFiles(await designZip(design([TITLE])));
  assert.equal(t.view.selected, MAIN_PATH);
  t.$("script-name").value = "Score board";
  await t.$("script-new").fire("click");
  await tick();
  assert.equal(t.$("script-text").value, "");
  assert.equal(t.view.selected, "scripts/score-board.lua");
  assert.match(t.$("f-head").textContent, /^scripts\/score-board\.lua.*yours/s);
  assert.equal(t.row("scripts/score-board.lua, yours").getAttribute("aria-pressed"), "true");
  assert.equal(t.row("scripts/main.lua, yours").getAttribute("aria-pressed"), "false");
  // The picker does the same.
  t.$("script-file").value = MAIN_PATH;
  await t.$("script-file").fire("change");
  await tick();
  assert.equal(t.view.selected, MAIN_PATH);
  assert.match(t.$("f-head").textContent, /^scripts\/main\.lua/);
});

test("Turn into Lua keeps the drawing order or says why it can't", () => {
  const PANEL = { id: "board", kind: "panel", anchor: "center", w: 300, h: 120, title: "Board" };
  const order = (els, g) => { const t = turnLayer(design(els), g, MAIN_LUA_STUB); return t.ok ? (t.before ? "before" : "after") : t.why; };
  assert.equal(order([TITLE, BOX, PANEL], "hud"), "before");
  assert.equal(order([PANEL, TITLE, BOX], "hud"), "after", "text over a panel stays over it");
  assert.equal(order([PANEL, TITLE, BOX], "panels"), "before");
  assert.equal(order([TITLE, PANEL, BOX], "hud"), "The HUD layer draws in between the rest of on_draw_hud (board), so plain Lua beside the design can't keep that order. In the Layers list, move its elements all up or all down past that one first.");
  // The Layers list's own move puts it right: moving the box down passes the panel.
  const ed = new Editor(design([TITLE, PANEL, BOX]), { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
  ed.move("box", "down");
  assert.equal(turnLayer(ed.design, "hud", MAIN_LUA_STUB).ok, true);
  assert.match(order([TITLE, PANEL, BOX], "panels"), /in between/);
  // A world layer doesn't share the HUD's hook.
  assert.equal(order([TITLE, { ...BOX, id: "w", layer: "world" }, BOX], "world"), "before");
  // main.lua must still load the design before installing it.
  const t = turnLayer(design([TITLE]), "hud", "print('nothing loaded here')\n");
  assert.match(t.why, /has no line loading the design followed by design\.install/);
  const noInstall = MAIN_LUA_STUB.replace("design.install()  -- designer\n", "");
  assert.match(turnLayer(design([TITLE]), "hud", noInstall).why, /followed by design\.install/, "loaded but never installed");
  const installFirst = noInstall.replace("local design = ", "design.install()  -- designer\nlocal design = ");
  assert.match(turnLayer(design([TITLE]), "hud", installFirst).why, /followed by design\.install/, "installed before it's loaded");
  assert.equal(turnLayer(design([TITLE]), "hud", false).ok, false);
  assert.equal(turnLayer(design([TITLE]), "hud", null).ok, true, "no main.lua: the stub is written");
});

test("the caps count the whole hook, and a new element never takes a turned element's id", () => {
  // 26 outlined texts are 234 keyed shapes, under 250; 20 panels in the same hook take it past.
  const hud = Array.from({ length: 26 }, (_, i) => ({ id: `t${i}`, kind: "text", anchor: "top-left", text: "x", outline: { color: "#000000", width: 1 } }));
  const panels = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, kind: "panel", anchor: "center", w: 10, h: 10 }));
  assert.equal(turnLayer(design(hud), "hud").ok, true);
  const t = turnLayer(design([...hud, ...panels]), "hud");
  assert.match(t.why ?? "", /^The design draws too much in on_draw_hud to write this layer out the same: 254 draws and 254 keyed shapes, past the runtime's 990 and 250, where it starts leaving outline and shadow copies out\.$/);
  assert.equal(turnLayer(design([...hud, ...panels.map((p) => ({ ...p, layer: "world" }))]), "hud").ok, true, "another hook's elements don't count");
  const ed = new Editor(design([{ id: "text", kind: "text", anchor: "top", text: "Hi" }]), { scripts: { [MAIN_PATH]: MAIN_LUA_STUB } });
  assert.ok(turnIntoLua(ed, "hud").ok);
  assert.equal(ed.design.elements.length, 0);
  assert.equal(ed.add("text", "hud"), "text2", "“text” is a key the turned Lua draws with");
});

test("a design.lua that doesn't read and isn't UTF-8 is saved byte for byte until it's edited", async () => {
  const bad = (s) => {
    const b = enc.encode(s.replace("y = 40,", "y = 40 + 2, -- \u00e9"));
    const at = b.indexOf(0xc3);
    b[at] = 0xe9; b[at + 1] = 0x20; // Latin-1 "é" and a space: not UTF-8
    return b;
  };
  const zip = await designZip(design([TITLE]), bad);
  const t = await openFiles(zip);
  const sent = (await openPack(zip)).files.find((f) => f.path === DESIGN_PATH).data;
  assert.ok(t.session.broken);
  assert.deepEqual((await t.files()).find((f) => f.path === DESIGN_PATH).data, sent);
  assert.deepEqual(brokenBytes(t.session.broken), sent);
  const area = t.$("f-show").labelled("design.lua text");
  await area.type(area.value.replace("40 + 2", "42"));
  assert.deepEqual(brokenBytes(t.session.broken), enc.encode(area.value), "edited: what's typed");
});

test("keepEndings: untouched lines between two edits keep their own endings", () => {
  // b and c changed in one save; m1 (LF) and m2 (CRLF) between them are untouched
  assert.equal(keepEndings("a\r\nb\r\nm1\nm2\r\nc\r\nd\r\n", "a\nB\nm1\nm2\nC\nd\n"), "a\r\nB\r\nm1\nm2\r\nC\r\nd\r\n");
  // and with lines added and removed in both places
  assert.equal(keepEndings("a\r\nb\r\nm1\nm2\r\nc\r\nd\r\n", "a\nb\nnew\nm1\nm2\nd\n"), "a\r\nb\r\nnew\r\nm1\nm2\r\nd\r\n");
});

test("keepEndings: a split, a join and an edit inside a line", () => {
  // split: the two halves are new lines and take the main ending (CRLF); x (LF) and z (LF) keep theirs
  assert.equal(keepEndings("p\r\nx\nabcd\r\ny\r\nz\n", "p\nx\nab\ncd\ny\nz\n"), "p\r\nx\nab\r\ncd\r\ny\r\nz\n");
  // join: the joined line is new and takes the main ending
  assert.equal(keepEndings("p\r\nx\nab\r\ncd\r\ny\r\nz\n", "p\nx\nabcd\ny\nz\n"), "p\r\nx\nabcd\r\ny\r\nz\n");
  // edited in place: the line keeps its own ending (LF in a CRLF file)
  assert.equal(keepEndings("p\r\nab\ny\r\nz\r\n", "p\naXb\ny\nz\n"), "p\r\naXb\ny\r\nz\r\n");
  // two lines edited in place at once, each keeps its own
  assert.equal(keepEndings("p\r\nab\ncd\ry\r\n", "p\nAB\nCD\ny\n"), "p\r\nAB\nCD\ry\r\n");
});

test("keepEndings: a blank line next to a lone CR stays a line of its own, and the CR stays alone", () => {
  // an LF file: the new blank line's LF would join the CR into one CRLF, losing the line
  const lf = keepEndings("a\nb\rc\n", "a\nb\n\nc\n");
  assert.equal(lf, "a\nb\r\r\nc\n");
  assert.deepEqual(splitLines(lf).map((l) => l.text), ["a", "b", "", "c", ""]);
  assert.equal(splitLines(lf)[1].eol, "\r", "b's CR as it was");
  // a CRLF file, as the review had it
  assert.equal(keepEndings("a\r\nb\rc\r\n", "a\nb\n\nc\n"), "a\r\nb\r\r\nc\r\n");
  // a blank line added before the CR line
  assert.equal(keepEndings("a\nb\rc\n", "a\n\nb\nc\n"), "a\n\nb\rc\n");
  // a new line ending in a lone CR (a CR file) before an untouched blank LF line: the new one takes
  // CRLF, and the blank line keeps its LF
  const cr = keepEndings("a\rb\r\n\nc\rd\r", "a\nb\nN\n\nc\nd\n");
  assert.equal(cr, "a\rb\r\nN\r\n\nc\rd\r");
  assert.deepEqual(splitLines(cr).map((l) => l.text), ["a", "b", "N", "", "c", "d", ""]);
  // a line removed from between a lone-CR line and a blank LF line
  const cut = keepEndings("b\rX\n\nc\n", "b\n\nc\n");
  assert.equal(cut, "b\r\r\nc\n");
  assert.deepEqual(splitLines(cut).map((l) => l.text), ["b", "", "c", ""]);
});

test("keepEndings: any edit keeps every line, and an unedited script comes back byte for byte", () => {
  let seed = 0x2545f491;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const ENDS = ["\n", "\r\n", "\r"];
  const WORDS = ["", "", "end", "x = 1", "print(x)", "-- note"];
  for (let run = 0; run < 2000; run++) {
    const lines = Array.from({ length: 1 + rnd(12) }, () => WORDS[rnd(WORDS.length)]);
    let old = "";
    lines.forEach((t, k) => { old += t + (k < lines.length - 1 || rnd(2) ? ENDS[rnd(3)] : ""); });
    // the file as a textarea would show it: unedited, it is written back as it was
    const shown = old.replace(/\r\n?/g, "\n");
    assert.equal(keepEndings(old, shown), old, JSON.stringify(old));
    // a few random edits: insert, delete or change lines
    const now = shown.split("\n");
    for (let e = 1 + rnd(3); e > 0; e--) {
      const at = rnd(now.length + 1), what = rnd(3);
      if (what === 0) now.splice(at, 0, WORDS[rnd(WORDS.length)]);
      else if (what === 1 && now.length > 1) now.splice(Math.min(at, now.length - 1), 1);
      else now[Math.min(at, now.length - 1)] = WORDS[rnd(WORDS.length)] + "!";
    }
    const out = keepEndings(old, now.join("\n"));
    assert.deepEqual(splitLines(out).map((l) => l.text), now, `${JSON.stringify(old)} -> ${JSON.stringify(now)}: ${JSON.stringify(out)}`);
  }
});

test("keepEndings: a script too big to diff line by line still keeps its lines", () => {
  const old = Array.from({ length: 1500 }, (_, k) => `a${k}` + (k % 2 ? "\r\n" : "\n")).join("");
  const now = old.replace(/\r\n?/g, "\n").split("\n").map((t, k) => (k % 3 ? t : `${t}!`));
  const out = keepEndings(old, now.join("\n"));
  assert.deepEqual(splitLines(out).map((l) => l.text), now);
  assert.equal(keepEndings(old, old.replace(/\r\n?/g, "\n")), old);
});
