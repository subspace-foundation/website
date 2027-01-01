// Groups the player can move (runtime 1.8.0): the pack's id written beside them, where the client
// asks to put their panels, what goes past a panel's edge, the names the client refuses, and the
// inspector's checks. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withPack, isPanelGroup, writeDesign, readDesign, DESIGN_FORMAT, RUNTIME_VERSION } from "../../static/create/design.js";
import { layoutBoxes, panelRect, panelBoxes, panelSize } from "../../static/create/layout.js";
import { panelProblems, panelName, panelNameOf, MAX_PANELS, Editor } from "../../static/create/editor.js";
import { fieldProblem, PANEL_FIELD } from "../../static/create/help.js";
import { turnLayer, lineNotes } from "../../static/create/files-page.js";

const design = (elements) => ({ format: DESIGN_FORMAT, runtime: RUNTIME_VERSION, elements, counters: [], rules: [] });
const group = (id, fields = {}) => ({ id, kind: "group", layer: "hud", ...fields });
const SCREEN = { width: 1024, height: 768 };

test("a group the player moves is one at the top of the HUD with a panel table", () => {
  assert.ok(isPanelGroup(group("g", { panel: { w: 80, h: 20 } })));
  assert.ok(!isPanelGroup(group("g")), "no panel");
  assert.ok(!isPanelGroup(group("g", { parent: "top", panel: { w: 80, h: 20 } })), "inside another group");
  assert.ok(!isPanelGroup(group("g", { layer: "world", panel: { w: 80, h: 20 } })), "on the map");
  assert.ok(!isPanelGroup({ id: "t", kind: "text", layer: "hud", panel: { w: 80, h: 20 } }), "not a group");
  assert.ok(!isPanelGroup(group("g", { panel: [80, 20] })), "a list isn't a panel table");
});

test("the pack's id is written beside a group the player moves, and only then", () => {
  const moved = design([group("g", { panel: { w: 80, h: 20 } })]);
  assert.equal(withPack(moved, "my.pack").pack, "my.pack");
  assert.equal(withPack(moved, "").pack, undefined);
  assert.equal(withPack(moved, undefined).pack, undefined);
  const plain = design([group("g")]);
  assert.ok(!("pack" in withPack(plain, "my.pack")), "nothing to read a panel for");
  assert.ok(!("pack" in withPack({ ...plain, pack: "old.id" }, "my.pack")), "an old id goes");
  assert.equal(withPack({ ...moved, pack: "old.id" }, "new.id").pack, "new.id", "it follows the pack's id");
  // Written right after the runtime, and dropped when the design is read: it's the pack's.
  const text = writeDesign(withPack(moved, "my.pack"));
  assert.match(text, /\n {2}runtime = '[\d.]+',\n {2}pack = 'my\.pack',\n/);
  const read = readDesign(text);
  assert.ok(read.ok);
  assert.ok(!("pack" in read.design));
  assert.deepEqual(read.design.elements[0].panel, { w: 80, h: 20 });
});

test("where a panel asks to start: the group's anchor and offset, kept on screen", () => {
  assert.deepEqual(panelRect(group("g", { anchor: "top-right", x: -8, y: 120, panel: { w: 80, h: 20 } }), 1024, 768),
    { x: 936, y: 120, w: 80, h: 20, fx: 1, fy: 0 });
  assert.deepEqual(panelRect(group("g", { anchor: "center", panel: { w: 61, h: 21 } }), 1024, 768),
    { x: 481, y: 373, w: 61, h: 21, fx: 0.5, fy: 0.5 }, "rounded down, as the client places it");
  assert.deepEqual(panelRect(group("g", { anchor: "top-left", x: -50, y: -5, panel: { w: 80, h: 20 } }), 1024, 768),
    { x: 0, y: 0, w: 80, h: 20, fx: 0, fy: 0 }, "kept on screen");
  assert.deepEqual(panelRect(group("g", { anchor: "bottom-right", x: 50, y: 50, panel: { w: 80, h: 20 } }), 1024, 768),
    { x: 944, y: 748, w: 80, h: 20, fx: 1, fy: 1 });
  assert.deepEqual(panelRect(group("g", { panel: { w: 1000, h: 1000 } }), 640, 360),
    { x: 0, y: 0, w: 640, h: 360, fx: 0, fy: 0 }, "cut to the screen");
});

test("a panel's group is laid out from the panel, and follows it when the client keeps it on screen", () => {
  const kid = { id: "t", kind: "text", layer: "hud", parent: "g", x: -4, y: 2, text: "AB" };
  const at = (g) => layoutBoxes(design([g, kid]), SCREEN).find((b) => b.id === "t");
  const where = (b) => [b.x, b.y, b.w, b.h];
  // The panel's top-right point is the anchor's: the text right-aligned 4 in and 2 down from it.
  assert.deepEqual(where(at(group("g", { anchor: "top-right", x: -8, y: 120, panel: { w: 80, h: 20 } }))), [996, 122, 16, 16]);
  assert.deepEqual(where(at(group("g", { anchor: "top-right", x: -8, y: 120 }))), [996, 122, 16, 16], "the same as without a panel");
  // Pushed past the right edge, the client holds the panel on screen, and the text with it.
  assert.equal(at(group("g", { anchor: "top-right", x: 40, y: 120, panel: { w: 80, h: 20 } })).x, 1004);
  assert.equal(at(group("g", { anchor: "top-right", x: 40, y: 120 })).x, 1044, "without a panel it leaves the screen");
});

test("what goes past a panel's edge, its nested groups included", () => {
  const els = [
    group("g", { anchor: "top-left", x: 10, y: 10, panel: { w: 20, h: 20 } }),
    { id: "wide", kind: "rect", layer: "hud", parent: "g", w: 40, h: 10 },
    { id: "in", kind: "rect", layer: "hud", parent: "g", w: 10, h: 10 },
    group("n", { parent: "g" }),
    { id: "deep", kind: "rect", layer: "hud", parent: "n", x: 15, w: 10, h: 10 },
    { id: "free", kind: "rect", layer: "hud", w: 500, h: 10 },
  ];
  assert.deepEqual(panelBoxes(design(els), SCREEN), [{ id: "g", x: 10, y: 10, w: 20, h: 20, outside: ["wide", "deep"] }]);
});

test("a new panel's size holds what's in the group, from its anchor point, with 4 units to spare", () => {
  const els = [
    group("g", { anchor: "top-left", x: 30, y: 30 }),
    { id: "a", kind: "rect", layer: "hud", parent: "g", x: 10, w: 40, h: 10 },
    { id: "b", kind: "rect", layer: "hud", parent: "g", y: 20, w: 10, h: 10 },
    group("corner", { anchor: "bottom-right", x: -8, y: -8 }),
    { id: "c", kind: "rect", layer: "hud", parent: "corner", w: 40, h: 10 },
    group("mid", { anchor: "center" }),
    { id: "m", kind: "rect", layer: "hud", parent: "mid", x: 6, w: 20, h: 10 },
    group("empty"),
  ];
  // From the top-left point: a reaches 10 + 40 across, b 20 + 10 down.
  assert.deepEqual(panelSize(design(els), "g", SCREEN), { w: 54, h: 34 });
  // From the bottom-right point: c hangs up and to the left of it.
  assert.deepEqual(panelSize(design(els), "corner", SCREEN), { w: 44, h: 14 });
  // From the centre: m reaches 16 past it to the right, so the panel is twice that and the spare.
  assert.deepEqual(panelSize(design(els), "mid", SCREEN), { w: 40, h: 18 });
  assert.deepEqual(panelSize(design(els), "empty", SCREEN), { w: 96, h: 24 });
  // Made at that size, nothing in it is past its edge.
  const made = design(els.map((e) => (["g", "corner", "mid"].includes(e.id) ? { ...e, panel: panelSize(design(els), e.id, SCREEN) } : e)));
  assert.deepEqual(panelBoxes(made, SCREEN).map((p) => [p.id, p.outside]), [["g", []], ["corner", []], ["mid", []]]);
});

test("the names the client won't make a panel of: its own HUD parts, a name taken, past 16", () => {
  assert.equal(panelName("two-part"), "two_part");
  const panel = { w: 40, h: 16 };
  const els = [group("radar", { panel }), group("a-b", { panel }), group("a_b", { panel }), group("plain")];
  for (let i = 1; i <= MAX_PANELS; i++) els.push(group(`p${i}`, { panel }));
  const out = panelProblems(design(els));
  assert.deepEqual(Object.keys(out), ["radar", "a_b", `p${MAX_PANELS}`]);
  assert.match(out.radar, /HUD part called radar/);
  assert.match(out.a_b, /a_b, like a-b's/);
  assert.match(out[`p${MAX_PANELS}`], /at most 16 panels/);
  // A hand-written id the client can't take as a panel name: not counted either.
  const odd = panelProblems(design([group("Clock", { panel }), group("x".repeat(33), { panel })]));
  assert.deepEqual(Object.keys(odd), ["Clock", "x".repeat(33)]);
  assert.match(odd.Clock, /1 to 32 lower-case letters, digits and _/);
});

test("a panel's name: its own when the client takes it, else from the group's id", () => {
  assert.equal(panelNameOf(group("two-part", { panel: { w: 8, h: 8 } })), "two_part");
  assert.equal(panelNameOf(group("renamed", { panel: { w: 8, h: 8, name: "face" } })), "face");
  assert.equal(panelNameOf(group("g-1", { panel: { w: 8, h: 8, name: "Face" } })), "g_1", "one the client refuses");
  // Names are compared as the runtime asks for them: a kept name can clash with an id's.
  const out = panelProblems(design([group("face", { panel: { w: 8, h: 8 } }), group("clock", { panel: { w: 8, h: 8, name: "face" } })]));
  assert.match(out.clock, /called face, like face's/);
});

test("the sketch lays out a group whose panel the client refuses at its anchor, as the runtime draws it", () => {
  const panel = { w: 40, h: 16 };
  // At the top centre, 40 down: the client won't make a panel called radar.
  const d = design([group("radar", { anchor: "top", y: 40, panel }), { id: "t", kind: "rect", layer: "hud", parent: "radar", w: 10, h: 10 }]);
  assert.deepEqual(panelBoxes(d, SCREEN), [], "no panel outline");
  const t = layoutBoxes(d, SCREEN).find((b) => b.id === "t");
  assert.deepEqual([t.x, t.y], [507, 40]);
});

test("a group keeps its panel's name when renamed or put in a group; a copy and a refused name take new ones", () => {
  const ed = new Editor(design([group("clock", { panel: { w: 80, h: 20, name: "clock" } }), { id: "t", kind: "text", layer: "hud", parent: "clock", text: "T" }]));
  assert.equal(ed.rename("clock", "timer"), null);
  assert.equal(ed.element("timer").panel.name, "clock", "the player keeps their place");
  const outer = ed.group("timer");
  assert.equal(ed.element(outer).panel.name, "clock");
  const copy = ed.duplicate(outer);
  assert.equal(ed.element(copy).panel.name, panelName(copy));
  // A panel without a name of its own keeps the one it had through a rename and Put in a group.
  const old = new Editor(design([group("old-one", { panel: { w: 40, h: 16 } })]));
  old.rename("old-one", "new-one");
  assert.equal(old.element("new-one").panel.name, "old_one");
  const bare = new Editor(design([group("bare", { panel: { w: 40, h: 16 } })]));
  assert.equal(bare.element(bare.group("bare")).panel.name, "bare");
  // A taken name is put right by renaming the group it's refused for, which takes the new id's.
  const twice = new Editor(design([group("face", { panel: { w: 8, h: 8 } }), group("clock", { panel: { w: 8, h: 8, name: "face" } })]));
  assert.match(panelProblems(twice.design).clock, /rename this group/);
  twice.rename("clock", "clock-2");
  assert.deepEqual(panelProblems(twice.design), {});
  assert.equal(twice.element("clock-2").panel.name, "clock_2");
  // A name the client refuses is put right by renaming.
  const bad = new Editor(design([group("radar", { panel: { w: 40, h: 16 } })]));
  bad.rename("radar", "radar-2");
  assert.equal(bad.element("radar-2").panel.name, "radar_2");
  // Taking it apart would lose the panel: it's refused, with what to do.
  assert.match(ed.ungroup(outer), /switch "Player moves it" off first/);
  assert.ok(ed.element(outer));
  ed.set(outer, "panel", undefined);
  assert.equal(ed.ungroup(outer), null);
});

test("the inspector's panel: whole sizes of 8 to 1000, and a box or nothing", () => {
  assert.equal(fieldProblem(PANEL_FIELD, { w: 80, h: 20 }), null);
  assert.equal(fieldProblem(PANEL_FIELD, { w: 8, h: 1000, frame: "box" }), null);
  assert.equal(fieldProblem(PANEL_FIELD, undefined), null, "off");
  assert.match(fieldProblem(PANEL_FIELD, { w: 80, h: 20, name: "Clock" }) ?? "", /1 to 32 lower-case/);
  assert.equal(fieldProblem(PANEL_FIELD, { w: 80, h: 20, name: "clock_2" }), null);

  assert.match(fieldProblem(PANEL_FIELD, "big"), /has a size/);
  assert.match(fieldProblem(PANEL_FIELD, { w: 7, h: 20 }), /8 to 1000/);
  assert.match(fieldProblem(PANEL_FIELD, { w: 80.5, h: 20 }), /whole units/);
  assert.match(fieldProblem(PANEL_FIELD, { w: 80 }), /8 to 1000/);
  assert.match(fieldProblem(PANEL_FIELD, { w: 80, h: 20, frame: "none" }), /box behind it, or nothing/);
});

test("a layer with a group the player moves isn't turned into Lua", () => {
  const els = [group("g", { anchor: "top-right", panel: { w: 80, h: 20 } }), { id: "t", kind: "text", layer: "hud", parent: "g", text: "T" }];
  const r = turnLayer(design(els), "hud", null);
  assert.equal(r.ok, false);
  assert.ok(r.blocked.some((b) => b.id === "g" && /player can move it/.test(b.why)), JSON.stringify(r.blocked));
  assert.equal(turnLayer(design([group("g"), els[1]]), "hud", null).ok, true, "the same layer without the panel turns");
});

test("the Files tab notes the pack's id and a group's panel", () => {
  // Long enough that the element is written a field a line.
  const g = group("the-round-clock-in-the-corner", { anchor: "top-right", x: -8, y: 120, panel: { w: 80, h: 20, frame: "box" } });
  const notes = lineNotes(withPack(design([g]), "my.pack"));
  assert.match(notes.find((l) => l.text.includes("pack = 'my.pack'")).note, /pack's id, written at each save/);
  assert.match(notes.find((l) => l.text.includes("panel = {")).note, /player can move it/);
});

test("the page writes the pack's id at each save, and the Files tab shows it as the save writes it", async () => {
  const page = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  // A save's design, the editor's unless a save took it first (so its files and manifest agree).
  assert.match(page, /async function filesNow\(design = ed\.design\) \{/);
  assert.match(page, /return editorFiles\(own, withPack\(withLookDefaults\(design, lookNow\(\)\), session\.packId\)\);/);
  const files = await readFile(new URL("../../static/create/files-page.js", import.meta.url), "utf8");
  assert.match(files, /lineNotes\(withPack\(ed\(\)\.design, session\(\)\?\.packId\)\)/);
});
