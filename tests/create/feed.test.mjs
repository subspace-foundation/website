// Runtime 1.9.0: tokens naming the kill that showed an element ({event.killer.name} and the rest)
// and the feed element: when a design moves to 1.9.0, the inspector's fields and the editor's
// line parts, design.lua's round trip, the rule and element checks, the stage's box and "Turn
// into Lua". Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { writeDesign, readDesign, DESIGN_FORMAT, RUNTIME_VERSION } from "../../static/create/design.js";
import { Editor, KINDS, runtimeNeeded, EVENT_TOKENS, eventTokensIn } from "../../static/create/editor.js";
import { fieldsFor, fieldProblem, fieldByKey } from "../../static/create/help.js";
import { ruleProblems, elementProblems, neverShown, CATALOGUE, KILL_MOMENTS } from "../../static/create/rules.js";
import { layoutBoxes } from "../../static/create/layout.js";
import { turnLayer } from "../../static/create/files-page.js";

const runtime = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");
const blank = (runtime = "1.1.0") => ({ format: DESIGN_FORMAT, runtime, elements: [], counters: [], rules: [] });
const design = (elements, rules = []) => ({ ...blank(RUNTIME_VERSION), elements, rules });
const feed = (fields = {}) => ({ id: "kills", kind: "feed", anchor: "top-right", x: -10, y: 40, ...structuredClone(KINDS.feed.start), ...fields });
const showOn = (when, target, vars) => ({ id: `r-${when}`, when, actions: [{ act: "show", target, ...(vars ? { vars } : {}) }] });

test("the runtime and the page agree on their version, and on the kill's tokens", () => {
  assert.equal(RUNTIME_VERSION, "1.11.0");
  assert.match(runtime, /local M = \{ version = '1\.11\.0' \}/);
  assert.match(runtime, /^-- Foundation pack designer runtime 1\.11\.0\./);
  // Every token the page offers is one the runtime reads and keeps from the kill, and no more:
  // the players' fields from EVENT_PLAYER and eventOf's copy, the rest from lookup's own names.
  const players = EVENT_TOKENS.filter((t) => t.includes("."));
  const keys = (src) => [...src.matchAll(/(\w+) = /g)].map((m) => m[1]).sort();
  const playerTable = runtime.match(/local EVENT_PLAYER = \{([^}]*)\}/)[1];
  const whats = [...new Set(players.map((t) => t.split(".")[1]))].sort();
  assert.deepEqual(keys(playerTable), whats, "EVENT_PLAYER");
  const kept = runtime.match(/local function player\(p\)[\s\S]*?return \{([^\n]*)\}/)[1];
  assert.deepEqual(keys(kept), whats, "eventOf's copy of a player");
  for (const who of new Set(players.map((t) => t.split(".")[0]))) assert.match(runtime, new RegExp(`who == '${who}'`), who);
  const plain = EVENT_TOKENS.filter((t) => !t.includes("."));
  const read = runtime.match(/if (rest == '\w+'(?: or rest == '\w+')*) then return ev\[rest\] end/)[1];
  assert.deepEqual([...read.matchAll(/rest == '(\w+)'/g)].map((m) => m[1]).sort(), [...plain].sort(), "lookup's plain names");
  const event = runtime.match(/return \{ killer = player\(ev\.killer\), killed = player\(ev\.killed\),([^\n]*)\}/)[1];
  for (const p of plain) assert.match(event, new RegExp(`\\b${p} = tonumber\\(ev\\.${p}\\)`), p);
});

// A design that starts needing 1.9.0 moves to the page's runtime (RUNTIME_VERSION), which draws it.
test("a feed, or a token naming the kill, needs 1.9.0 and moves a design to the page's runtime", () => {
  const ed = new Editor(blank("1.1.0"));
  const t = ed.add("text");
  assert.equal(ed.design.runtime, "1.1.0");
  ed.set(t, "text", "{event.killer.name}");
  assert.equal(runtimeNeeded(ed.design), "1.9.0");
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
  ed.undo();
  assert.equal(ed.design.runtime, "1.1.0", "undo takes it back");
  ed.set(t, "text", "{vars.event}");
  assert.equal(ed.design.runtime, "1.1.0", "a var called event isn't the kill");
  // A show's vars.
  ed.set(t, "visible", "shown");
  ed.addRule({ id: "r", when: "kill", actions: [] });
  ed.addAction(0, { act: "show", target: t, vars: { who: "{counter.c}" } });
  assert.equal(ed.design.runtime, "1.1.0");
  ed.setAction(0, 0, "vars.who", "{event.killed.name:upper}");
  assert.equal(ed.design.runtime, RUNTIME_VERSION, "a show's vars naming the kill");
  ed.undo();
  assert.equal(ed.design.runtime, "1.1.0");
  ed.addAction(0, { act: "set", target: t, field: "text", value: "by {event.killer.name}" });
  assert.equal(ed.design.runtime, RUNTIME_VERSION, "a Set's text naming the kill");
  // A feed.
  const other = new Editor(blank("1.5.1"));
  other.add("feed");
  assert.equal(runtimeNeeded(other.design), "1.9.0");
  assert.equal(other.design.runtime, RUNTIME_VERSION);
  other.undo();
  assert.equal(other.design.runtime, "1.5.1");
});

test("the tokens in a text are found with or without a format", () => {
  assert.deepEqual(eventTokensIn("{event.killer.name} got {event.bounty:upper} on {me.name}"), ["killer.name", "bounty"]);
  assert.deepEqual(eventTokensIn("{event.nope}"), ["nope"]);
  assert.deepEqual(eventTokensIn(undefined), []);
  assert.deepEqual(eventTokensIn("{events.x}"), []);
  assert.deepEqual(eventTokensIn("{event.bounty:Int}"), ["bounty"], "a format in any case, as the runtime reads it");
});

test("a feed is added to the HUD only, with lines a kill fills", () => {
  const ed = new Editor(blank());
  const id = ed.add("feed");
  const e = ed.element(id);
  assert.equal(e.kind, "feed");
  assert.equal(e.anchor, "center");
  assert.deepEqual(e.feed.line.map((p) => p.color), ["killer", "feed", "killed"]);
  assert.equal(e.feed.max, 5);
  assert.throws(() => ed.add("feed", "world"), /HUD only/);
  // Added with a one-at-a-time group selected, it goes beside the group.
  const one = ed.add("group");
  ed.set(one, "one_at_a_time", true);
  assert.equal(ed.element(ed.add("feed", "hud", one)).parent, undefined);
  // Beside it in the group it's in.
  const outer = ed.add("group");
  const inner = ed.add("group", "hud", outer);
  ed.set(inner, "one_at_a_time", true);
  assert.equal(ed.element(ed.add("feed", "hud", inner)).parent, outer);
});

test("the inspector's line parts edit the list, and empty ones at the end go", () => {
  const ed = new Editor(blank());
  const id = ed.add("feed");
  ed.set(id, "feed.line.1.text", " fragged ");
  assert.ok(Array.isArray(ed.element(id).feed.line), "still a list");
  assert.equal(ed.get(id, "feed.line.1.text"), " fragged ");
  assert.equal(ed.get(id, "feed.line.1.color"), "feed", "its colour stays");
  ed.set(id, "feed.line.2.text", "");
  assert.deepEqual(ed.element(id).feed.line[2], { text: "", color: "killed" }, "its colour waits for a text");
  ed.set(id, "feed.line.2.color", undefined);
  assert.equal(ed.element(id).feed.line.length, 2, "an empty last part goes");
  ed.set(id, "feed.line.2.color", "killed");
  ed.set(id, "feed.line.2.text", "{event.killed.name}");
  assert.deepEqual(ed.element(id).feed.line[2], { text: "{event.killed.name}", color: "killed" });
  ed.set(id, "feed.line.0.text", "");
  assert.equal(ed.element(id).feed.line[0].text, "", "a part in the middle keeps its place");
  assert.equal(ed.element(id).feed.line.length, 3);
  // Undo is one step per field.
  ed.undo();
  assert.equal(ed.get(id, "feed.line.0.text"), "{event.killer.name}");
  // Several fields at once go the same way.
  ed.setFields(id, { "feed.line.1.text": " got ", "feed.max": 3 });
  assert.ok(Array.isArray(ed.element(id).feed.line));
  assert.equal(ed.get(id, "feed.line.1.text"), " got ");
  assert.equal(ed.get(id, "feed.max"), 3);
});

test("the inspector shows a feed its own fields, and no Shown, life or fade", () => {
  const keys = fieldsFor(feed(), "hud").map((f) => f.key);
  for (const k of ["feed.max", "feed.newest", "feed.gap", "feed.life", "feed.fade", "feed.mine", "feed.enemy",
    "feed.line.0.text", "feed.line.0.color", "feed.line.2.text", "opts.color", "opts.scale", "opts.font", "outline", "shadow", "anchor"])
    assert.ok(keys.includes(k), k);
  for (const k of ["visible", "life", "fade", "text", "asset"]) assert.ok(!keys.includes(k), k);
  // A text doesn't get them.
  assert.ok(!fieldsFor({ id: "t", kind: "text", text: "x" }, "hud").some((f) => f.key.startsWith("feed.")));
  // Their ranges.
  assert.match(fieldProblem(fieldByKey("feed.max"), 7), /1 to 6|6/);
  assert.equal(fieldProblem(fieldByKey("feed.max"), 6), null);
  assert.match(fieldProblem(fieldByKey("feed.mine"), "red") ?? "", /hex/);
  assert.match(fieldProblem(fieldByKey("feed.line.0.text"), "x".repeat(41)) ?? "", /40/);
});

test("design.lua keeps a feed as it was, its line a list", () => {
  const d = design([feed({ feed: { ...KINDS.feed.start.feed, newest: "bottom", line: [{ text: "{event.killer.name} {x}", color: "#ff00ff" }] } })],
    [showOn("kill", "kills", { x: "{event.bounty}" })]);
  const text = writeDesign(d);
  assert.match(text, /kind = 'feed'/);
  const back = readDesign(text);
  assert.ok(back.ok, back.message);
  assert.deepEqual(back.design, d);
  assert.equal(writeDesign(back.design), text, "the same file again");
});

test("the rule checks know the kill's tokens and the feed", () => {
  const f = feed();
  // A Show on a kill moment with the kill's tokens: fine.
  assert.deepEqual(ruleProblems(design([f], [showOn("kill", "kills", { x: "{event.killer.name}" })])), []);
  for (const when of KILL_MOMENTS) assert.deepEqual(ruleProblems(design([f], [showOn(when, "kills", { x: "{event.bounty}" })])), [], when);
  // A moment that isn't a kill: its tokens are empty.
  const load = ruleProblems(design([f], [showOn("load", "kills", { x: "{event.killer.name}" })]));
  assert.ok(load.some((p) => p.field === "vars" && /isn't a kill/.test(p.message)), JSON.stringify(load));
  // A token that isn't the kill's.
  const bad = ruleProblems(design([f], [showOn("kill", "kills", { x: "{event.killer.health}" })]));
  assert.ok(bad.some((p) => /isn't one of the kill's/.test(p.message)), JSON.stringify(bad));
  // A Set can't change a feed's lines; its colour and opacity it can.
  const setOn = (field, value) => ruleProblems(design([f], [{ id: "s", when: "kill", actions: [{ act: "set", target: "kills", field, value }] }]));
  const set = setOn("text", "x");
  assert.ok(set.some((p) => p.field === "field" && /is a feed/.test(p.message)), JSON.stringify(set));
  assert.deepEqual(setOn("opts.color", "#ff0000"), []);
  assert.deepEqual(setOn("opts.alpha", 0.5), []);
  // A Set's new text naming something that isn't the kill's.
  const t = { id: "t", kind: "text", layer: "hud", text: "x" };
  const setText = ruleProblems(design([t], [{ id: "s", when: "kill", actions: [{ act: "set", target: "t", field: "text", value: "{event.killer.hp}" }] }]));
  assert.ok(setText.some((p) => p.field === "value" && /isn't one of the kill's/.test(p.message)), JSON.stringify(setText));
  // A Set's text naming the kill is filled from the kill that showed the element: always drawn,
  // or shown by a rule that isn't a kill, it's empty.
  const setKill = (els, rules) => ruleProblems(design(els, [...rules, { id: "s", when: "kill", actions: [{ act: "set", target: "t", field: "text", value: "{event.killer.name}" }] }]))
    .filter((p) => p.rule === rules.length);
  assert.match(setKill([t], []).map((p) => p.message).join(" "), /no rule shows it/);
  const shownT = { ...t, visible: "shown" };
  assert.deepEqual(setKill([shownT], [showOn("kill", "t")]), []);
  assert.match(setKill([shownT], [showOn("load", "t")]).map((p) => p.message).join(" "), /isn't a kill/);
  // In a group a kill rule shows, it's the group's show.
  const sg = { id: "sg", kind: "group", layer: "hud", visible: "shown" };
  assert.deepEqual(setKill([sg, { ...t, parent: "sg", layer: undefined }], [showOn("kill", "sg")]), []);
  // A line's {vars.…} come only from the show that adds it: a show without them draws nothing in
  // their place, the feed recipe's escaped brace ({vars.brace}, a { kept as typed) among them.
  const braced = feed({ feed: { ...f.feed, line: [{ text: "{event.killer.name}", color: "killer" }, { text: " shot {vars.brace}me.name} ", color: "feed" }] } });
  const showBraced = (vars) => ruleProblems(design([braced], [showOn("kill", "kills", vars)]));
  assert.deepEqual(showBraced({ brace: "{" }), [], "the recipe's own show gives it");
  assert.deepEqual(showBraced({ brace: "{", other: "x" }), []);
  for (const vars of [undefined, {}, { x: "{" }]) {
    assert.deepEqual(showBraced(vars), [{ rule: 0, action: 0, field: "vars",
      message: "kills's lines keep a { as typed with {vars.brace}, and this show gives no brace: there they draw nothing in its place. Add the var brace, set to {." }], JSON.stringify(vars));
  }
  const named = feed({ feed: { ...f.feed, line: [{ text: "{vars.who:upper} and", color: "feed" }, { text: "{vars.n}", color: "feed" }] } });
  assert.deepEqual(ruleProblems(design([named], [showOn("kill", "kills", { who: "a", n: "1" })])), []);
  assert.deepEqual(ruleProblems(design([named], [showOn("kill", "kills", { n: "1" })])).map((p) => p.message),
    ["kills's lines use {vars.who}, and this show gives no who: there it draws as nothing."], "with a format or without, the name");
  assert.deepEqual(ruleProblems(design([f], [showOn("kill", "kills")])), [], "a feed with no {vars.…} needs none");
  const chained = feed({ feed: { ...f.feed, line: [{ text: "x{vars._chain}", color: "feed" }] } });
  assert.deepEqual(ruleProblems(design([chained], [showOn("kill", "kills")])), [], "the runtime fills _chain itself");
  const t2 = { id: "t2", kind: "text", layer: "hud", text: "{vars.who}", visible: "shown" };
  assert.deepEqual(ruleProblems(design([t2], [showOn("kill", "t2")])), [], "only a feed's lines are checked");
  // A feed no rule shows is never shown: the When tab lists it.
  assert.deepEqual(neverShown(design([f])), ["kills"]);
  assert.deepEqual(neverShown(design([f], [showOn("kill", "kills")])), []);
});

test("the inspector's checks say what a feed or a kill's token won't do", () => {
  const p = (els, rules = []) => elementProblems(design(els, rules));
  assert.deepEqual(p([feed()], [showOn("kill", "kills")]), {});
  assert.match(p([feed()]).kills.join(" "), /No rule shows it/);
  assert.match(p([feed()], [showOn("load", "kills")]).kills.join(" "), /isn't a kill/);
  assert.match(p([feed({ feed: { line: [{ text: "{event.killer.nam}" }] } })], [showOn("kill", "kills")]).kills.join(" "), /isn't one of the kill's/);
  assert.match(p([feed({ feed: { line: [{ text: " " }] } })], [showOn("kill", "kills")]).kills.join(" "), /nothing in them/);
  const four = Array.from({ length: 4 }, () => ({ text: "x" }));
  assert.match(p([feed({ feed: { line: four } })], [showOn("kill", "kills")]).kills.join(" "), /at most 3 parts/);
  // A text naming the kill: shown by a rule, from a kill.
  const t = { id: "t", kind: "text", layer: "hud", text: "{event.killer.name}" };
  assert.match(p([t]).t.join(" "), /When a rule shows it/);
  assert.deepEqual(p([{ ...t, visible: "shown" }], [showOn("kill.mine", "t")]), {});
  assert.match(p([{ ...t, visible: "shown" }], [showOn("every.1", "t")]).t.join(" "), /isn't a kill/);
  // In a group a kill rule shows, it's filled from the group's show: nothing to say. From a rule
  // that isn't a kill, the group is named.
  const g = { id: "g", kind: "group", layer: "hud", visible: "shown" };
  const kid = { id: "kid", kind: "text", parent: "g", text: "{event.killed.name}" };
  assert.deepEqual(p([g, kid], [showOn("kill", "g")]), {});
  assert.match(p([g, kid], [showOn("load", "g")]).kid.join(" "), /shows g, and isn't a kill/);
  assert.match(p([{ ...g, visible: undefined }, kid]).kid.join(" "), /or put it in a group that is/);
  // In a group on the map, it's on the map.
  assert.match(p([{ id: "w", kind: "group", layer: "world" }, feed({ parent: "w", anchor: undefined })], [showOn("kill", "kills")]).kills.join(" "), /HUD only/);
  // A feed in a one-at-a-time group isn't one of its turns.
  assert.match(p([{ id: "one", kind: "group", layer: "hud", one_at_a_time: true }, feed({ parent: "one" })], [showOn("kill", "kills")]).kills.join(" "), /isn't one of one's turns/);
  // A one-at-a-time group's child is shown itself.
  const one = { id: "one", kind: "group", layer: "hud", one_at_a_time: true };
  assert.deepEqual(p([one, { ...kid, parent: "one" }], [showOn("kill.mine", "kid")]), {});
});

test("the When tab's catalogue lists the kill's tokens", () => {
  const tokens = CATALOGUE.filter((c) => c.group === "The kill").map((c) => c.token);
  for (const t of ["{event.killer.name}", "{event.killed.name}", "{event.bounty}", "{event.killer.freq}"]) assert.ok(tokens.includes(t), t);
});

test("the stage gives a feed a box its lines tall", () => {
  const boxes = layoutBoxes(design([feed({ anchor: "top-right", x: -10, y: 40 })]), { width: 1024, height: 768 });
  const b = boxes.find((x) => x.id === "kills");
  assert.ok(b, JSON.stringify(boxes));
  assert.equal(b.h, 5 * 18);
  assert.equal(b.y, 40);
  assert.ok(b.x + b.w <= 1014 + 0.5 && b.w > 0, JSON.stringify(b));
});

test("the stage's rough width counts a { that starts no token, and what follows it, as typed", () => {
  // A feed's box: its first three parts with a name as "Pilot" and any other token as "00".
  const width = (...texts) => layoutBoxes(design([feed({ feed: { ...KINDS.feed.start.feed, line: texts.map((text) => ({ text, color: "feed" })) } })]),
    { width: 1024, height: 768 }).find((x) => x.id === "kills").w;
  const chars = (n) => width("x".repeat(n));
  assert.equal(width("{event.killer.name}"), chars(5));
  assert.equal(width("{event.killed.name:upper}"), chars(5), "a format too");
  assert.equal(width("{event.bounty}"), chars(2));
  assert.equal(width("a { b }"), chars(7), "a { before a space starts no token: all of it is drawn");
  assert.equal(width("{ab{cd}"), chars(5), "only the { that starts one: {ab and 00");
  assert.equal(width("{a:b:c}"), chars(7));
  assert.equal(width(" shot {vars.brace}me.name} "), chars(17), "the feed recipe's escape: 00 for the brace, then me.name} as typed");
  // A text's box the same way.
  const text = (t) => layoutBoxes(design([{ id: "t", kind: "text", layer: "hud", anchor: "top-left", x: 0, y: 0, text: t }]), { width: 1024, height: 768 })[0].w;
  assert.equal(text("a { b }"), text("x".repeat(7)));
  assert.equal(text("{x {team}"), text("x".repeat(5)), "{x and 00: the old pattern took all of it as one token");
});

test("Turn into Lua refuses a feed and an element filled from the kill, saying why", () => {
  const f = feed();
  const r = turnLayer(design([f], [showOn("kill", "kills")]), "hud", null);
  assert.equal(r.ok, false);
  assert.ok(r.blocked.some((b) => b.id === "kills" && /a feed/.test(b.why)), JSON.stringify(r.blocked));
  const t = { id: "t", kind: "text", layer: "hud", visible: "shown", text: "{event.killer.name}" };
  const rt = turnLayer(design([t], [showOn("kill", "t")]), "hud", null);
  assert.ok(rt.blocked?.some((b) => b.id === "t" && /kill that showed it/.test(b.why)), JSON.stringify(rt));
  // A Set of its text naming the kill fills from its show as well.
  const m = { id: "m", kind: "text", layer: "hud", visible: "shown", text: "x" };
  const rm = turnLayer(design([m], [showOn("kill", "m"), { id: "s", when: "kill", actions: [{ act: "set", target: "m", field: "text", value: "{event.killer.name} died" }] }]), "hud", null);
  assert.ok(rm.blocked?.some((b) => b.id === "m" && /kill that showed it/.test(b.why)), JSON.stringify(rm));
  const v = { id: "v", kind: "text", layer: "hud", visible: "shown", text: "{vars.who}" };
  const rv = turnLayer(design([v], [showOn("kill", "v", { who: "{event.killed.name}" })]), "hud", null);
  assert.ok(rv.blocked?.some((b) => b.id === "v" && /kill that showed it/.test(b.why)), JSON.stringify(rv));
});
