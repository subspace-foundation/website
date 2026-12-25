import { test } from "node:test";
import assert from "node:assert/strict";
import { unbound, freshBinding, BIND, isBinding, plainValue, settingsFor, bindTo, bindShown, shownValues, variantFiles, bindVariant,
  bindingsOf, bindingProblem, bindingProblems, withLookDefaults, withDefaults, anchorName, hasBindings } from "../../static/create/bind.js";
import { loadLook } from "../../static/create/look.js";
import { TomlFloat } from "../../static/create/toml.js";
import { writeDesign, readDesign, DESIGN_FORMAT } from "../../static/create/design.js";
import { Editor } from "../../static/create/editor.js";
import { layoutBoxes } from "../../static/create/layout.js";
import { ruleProblems, soundKey, soundUse } from "../../static/create/rules.js";
import { usesOf } from "../../static/create/assets.js";
import { fieldProblem, fieldByKey } from "../../static/create/help.js";

const SETTINGS = [
  { key: "team_colors", type: "color", name: "Team colours", per_team: 2, default: ["#FF0000", "#0000FF"] },
  { key: "hi", type: "color", name: "Highlight", default: "#FFCC00" },
  { key: "title", type: "text", name: "Title", tokens: ["team"], default: "GO {team}" },
  { key: "size", type: "scale", name: "Size", default: new TomlFloat(1.5) },
  { key: "fade", type: "number", name: "Opacity", min: 0, max: 1, default: 0.5 },
  { key: "banners", type: "bool", name: "Banners", default: true },
  { key: "mode", type: "choice", name: "Mode", choices: [{ id: "big", name: "Big" }, { id: "small", name: "Small" }], default: "big" },
  { key: "place", type: "anchor", name: "Place", default: { anchor: "br", dx: -10, dy: 4 } },
  { key: "skin", type: "variant", name: "Skin", from: "skin" },
];
const VARIANTS = [
  { set: "skin", id: "red", name: "Red", dir: "assets/skin/red" },
  { set: "skin", id: "blue", name: "Blue", dir: "assets/skin/blue" },
  { set: "hits", id: "loud", name: "Loud", dir: "sounds/hits/loud" },
];
const PATHS = ["assets/skin/red/flag.png", "assets/skin/red/sub/x.png", "assets/skin/red/readme.txt",
  "assets/skin/blue/flag.png", "sounds/hits/loud/hit.wav", "sounds/hits/loud/hit.png"];
const lookOf = (settings = SETTINGS, variants = VARIANTS) => loadLook(settings, variants, PATHS);
const LOOK = lookOf();
const s = (k, look = LOOK) => look.settings.find((x) => x.key === k);

test("this test's look loads clean", () => assert.deepEqual(LOOK.problems, []));

test("a binding is a table with a setting's look, or a variant set and file", () => {
  assert.equal(isBinding({ look: "a", default: 1 }), true);
  assert.equal(isBinding({ set: "a", file: "b.png", default: "x" }), true);
  for (const v of [null, undefined, "#fff", 3, [1, 2], { set: "a" }, { file: "b" }, { look: 3 }, { rate: 1 }])
    assert.equal(isBinding(v), false, JSON.stringify(v));
});

test("each field binds to the setting types the runtime reads for it", () => {
  const keys = (k) => settingsFor(k, LOOK).map((x) => x.key);
  assert.deepEqual(keys("opts.color"), ["team_colors", "hi"]);
  assert.deepEqual(keys("opts.tint"), ["team_colors", "hi"]);
  assert.deepEqual(keys("text"), ["title"]);
  assert.deepEqual(keys("title"), ["title"]);
  assert.deepEqual(keys("opts.alpha"), ["size", "fade"]);
  assert.deepEqual(keys("opts.scale"), ["size", "fade"]);
  assert.deepEqual(keys("anchor"), ["place"]);
  assert.deepEqual(keys("shown_if"), ["banners", "mode", "skin"]);
  assert.deepEqual(keys("x"), []);
  assert.deepEqual(keys("asset"), [], "an image binds to a variant set, not a setting");
  assert.equal(BIND.asset.set, "image");
});

test("a binding carries its setting's default as plain data, a per_team one its team", () => {
  assert.deepEqual(bindTo(s("hi")), { look: "hi", default: "#FFCC00" });
  assert.deepEqual(bindTo(s("team_colors")), { look: "team_colors", default: ["#FF0000", "#0000FF"] });
  assert.deepEqual(bindTo(s("team_colors"), 1), { look: "team_colors", team: 1, default: ["#FF0000", "#0000FF"] });
  assert.deepEqual(bindTo(s("hi"), 1), { look: "hi", default: "#FFCC00" }, "a team only for a per_team setting");
  const size = bindTo(s("size"));
  assert.equal(typeof size.default, "number", "a TOML float is written as a number");
  assert.equal(size.default, 1.5);
  assert.deepEqual(bindTo(s("place")), { look: "place", default: { anchor: "br", dx: -10, dy: 4 } });
  assert.deepEqual(bindShown(s("banners"), true), { look: "banners", equals: true, default: true });
});

test("plainValue is the default the stage draws: team 0's, or the binding's team", () => {
  assert.equal(plainValue("#fff"), "#fff");
  assert.equal(plainValue(undefined), undefined);
  assert.equal(plainValue(bindTo(s("hi"))), "#FFCC00");
  assert.equal(plainValue(bindTo(s("team_colors"))), "#FF0000");
  assert.equal(plainValue(bindTo(s("team_colors"), 1)), "#0000FF");
  assert.equal(plainValue({ look: "t", team: 7, default: ["#1", "#2"] }), "#2", "past the last team: the last");
  assert.equal(plainValue({ set: "skin", file: "flag.png", default: "assets/skin/red/flag.png" }), "assets/skin/red/flag.png");
});

test("shown_if offers on/off, a choice's choices or a variant set's variants", () => {
  assert.deepEqual(shownValues(s("banners"), LOOK).map((v) => v.value), [true, false]);
  assert.deepEqual(shownValues(s("mode"), LOOK).map((v) => v.value), ["big", "small"]);
  assert.deepEqual(shownValues(s("skin"), LOOK).map((v) => v.value), ["red", "blue"]);
  assert.deepEqual(shownValues(s("hi"), LOOK), []);
});

test("a variant set's files are its default variant's, by kind, not in a folder under it", () => {
  assert.deepEqual(variantFiles("image", LOOK, PATHS), [
    { set: "skin", file: "flag.png", path: "assets/skin/red/flag.png" },
    { set: "hits", file: "hit.png", path: "sounds/hits/loud/hit.png" },
  ]);
  assert.deepEqual(variantFiles("sound", LOOK, PATHS), [{ set: "hits", file: "hit.wav", path: "sounds/hits/loud/hit.wav" }]);
  assert.deepEqual(bindVariant("skin", "flag.png", LOOK), { set: "skin", file: "flag.png", default: "assets/skin/red/flag.png" });
});

function bound() {
  return {
    format: DESIGN_FORMAT, runtime: "1.7.0", counters: [],
    elements: [
      { id: "t", kind: "text", layer: "hud", x: 10, y: 20, text: bindTo(s("title")),
        opts: { color: bindTo(s("team_colors"), 1), alpha: bindTo(s("fade")), scale: bindTo(s("size")) },
        shown_if: bindShown(s("mode"), "big") },
      { id: "p", kind: "text", layer: "hud", x: 5, y: 6, anchor: bindTo(s("place")), text: "P" },
      { id: "f", kind: "image", layer: "hud", x: 0, y: 0, asset: bindVariant("skin", "flag.png", LOOK) },
      { id: "plain", kind: "rect", layer: "hud", x: 0, y: 0, w: 4, h: 4, opts: { color: "#fff" } },
    ],
    rules: [{ id: "r", when: "kill.mine", actions: [{ act: "sound", asset: { set: "hits", file: "hit.wav", default: "sounds/hits/loud/hit.wav" } }] }],
  };
}

test("every binding is found, an element's and a sound action's", () => {
  const found = bindingsOf(bound()).map(({ b, ...at }) => at);
  assert.deepEqual(found, [
    { id: "t", key: "text" }, { id: "t", key: "opts.color" }, { id: "t", key: "opts.alpha" }, { id: "t", key: "opts.scale" },
    { id: "t", key: "shown_if" }, { id: "p", key: "anchor" }, { id: "f", key: "asset" },
    { rule: 0, action: 0, key: "asset" },
  ]);
  assert.equal(hasBindings(bound()), true);
  assert.equal(hasBindings({ elements: [{ id: "a", opts: { color: "#fff" } }], rules: [] }), false);
});

test("design.lua keeps a binding as a small table with its default beside it, and reads it back", () => {
  const d = bound();
  const lua = writeDesign(d);
  assert.match(lua, /color = \{ look = 'team_colors', team = 1, default = \{ '#FF0000', '#0000FF' \} \}/);
  assert.match(lua, /shown_if = \{ look = 'mode', equals = 'big', default = 'big' \}/);
  assert.match(lua, /asset = \{ set = 'skin', file = 'flag.png', default = 'assets\/skin\/red\/flag.png' \}/);
  assert.match(lua, /anchor = \{ look = 'place', default = \{ anchor = 'br', dx = -10, dy = 4 \} \}/);
  const back = readDesign(lua);
  assert.deepEqual(back.design ?? back, d);
});

test("a removed, retyped or changed setting a binding uses is a problem; the runtime draws the default", () => {
  const paths = PATHS;
  assert.deepEqual(bindingProblems(bound(), LOOK, paths), []);
  const without = lookOf(SETTINGS.filter((x) => x.key !== "title"));
  assert.deepEqual(bindingProblems(bound(), without, paths).map((p) => [p.id, p.key]), [["t", "text"]]);
  assert.match(bindingProblem("text", bindTo(s("title")), without, paths), /no setting title now/);
  const retyped = lookOf(SETTINGS.map((x) => (x.key === "fade" ? { key: "fade", type: "bool", name: "Fade", default: true } : x)));
  assert.match(bindingProblem("opts.alpha", bindTo(s("fade")), retyped, paths), /fade is an on\/off setting now, and this takes a number or scale one/);
  const fewer = lookOf(SETTINGS.map((x) => (x.key === "mode" ? { ...x, choices: [{ id: "small", name: "Small" }], default: "small" } : x)));
  assert.match(bindingProblem("shown_if", bindShown(s("mode"), "big"), fewer, paths), /can't be "big" now/);
  assert.equal(bindingProblem("shown_if", bindShown(s("mode"), "small"), fewer, paths), null);
  const noSet = lookOf(SETTINGS.filter((x) => x.key !== "skin"), VARIANTS.filter((v) => v.set !== "skin"));
  assert.match(bindingProblem("asset", bindVariant("skin", "flag.png", LOOK), noSet, paths), /no variant set skin now, so this draws assets\/skin\/red\/flag.png/);
  assert.match(bindingProblem("asset", { set: "skin", file: "gone.png", default: "x" }, LOOK, paths), /has no gone.png now/);
  // A sound action's too, in the When tab's problems.
  const rp = ruleProblems(bound(), { sounds: [], look: noSet, paths });
  assert.deepEqual(rp.filter((p) => p.field === "asset"), []);
  const hitless = lookOf(SETTINGS, VARIANTS.filter((v) => v.set !== "hits"));
  assert.match(ruleProblems(bound(), { sounds: [], look: hitless, paths }).find((p) => p.field === "asset").message, /no variant set hits/);
  assert.equal(ruleProblems(bound(), { sounds: [] }).find((p) => p.field === "asset"), undefined, "no look given: not checked");
});

test("at save each binding takes its setting's default now; one whose setting is gone keeps its own", () => {
  const changed = lookOf(SETTINGS.map((x) => (x.key === "hi" ? x : x.key === "title" ? { ...x, default: "NEW" }
    : x.key === "fade" ? { key: "fade", type: "bool", name: "F", default: true } : x)), [VARIANTS[1], VARIANTS[0], VARIANTS[2]]);
  assert.deepEqual(changed.problems, []);
  const d = bound();
  const out = withLookDefaults(d, changed);
  assert.equal(out.elements[0].text.default, "NEW");
  assert.equal(out.elements[0].opts.alpha.default, 0.5, "retyped: the default it had");
  assert.equal(out.elements[2].asset.default, "assets/skin/blue/flag.png", "the set's default variant now");
  assert.equal(d.elements[0].text.default, "GO {team}", "a copy");
  assert.equal(typeof out.elements[0].opts.scale.default, "number");
});

test("the stage lays bound elements out at their defaults, an anchor's dx and dy added", () => {
  const plain = withDefaults(bound());
  const [t, p, f] = plain.elements;
  assert.equal(t.text, "GO {team}");
  assert.equal(t.opts.color, "#0000FF");
  assert.equal(t.opts.scale, 1.5);
  assert.equal(t.shown_if, undefined);
  assert.equal(p.anchor, "bottom-right");
  assert.deepEqual([p.x, p.y], [-5, 10]);
  assert.equal(f.asset, "assets/skin/red/flag.png");
  assert.deepEqual(plain.elements[3], bound().elements[3], "an element without a binding as it is");
  assert.equal(anchorName({ anchor: "mc" }), "center");
  assert.equal(anchorName(undefined), "top-left");
  const boxes = layoutBoxes(bound(), { width: 800, height: 600 });
  const pb = boxes.find((b) => b.id === "p");
  assert.ok(pb.x > 700 && pb.y > 550, `bottom-right: ${JSON.stringify(pb)}`);
});

test("a sound from a variant set: one voice name whichever variant, its default counted as used", () => {
  const a = { set: "hits", file: "hit.wav", default: "sounds/hits/loud/hit.wav" };
  assert.equal(soundKey(a), soundKey({ ...a, default: "sounds/hits/soft/hit.wav" }));
  assert.notEqual(soundKey(a), soundKey("sounds/hits/loud/hit.wav"));
  assert.notEqual(soundKey(a), soundKey({ ...a, file: "miss.wav" }), "another file, another voice");
  assert.notEqual(soundKey(a), soundKey({ ...a, set: "booms" }), "another set, another voice");
  const ed = new Editor(bound());
  assert.deepEqual(ed.soundUses("sounds/hits/loud/hit.wav"), [1]);
  assert.deepEqual(usesOf(bound(), "assets/skin/red/flag.png"), ["f"]);
  const secs = [];
  soundUse(bound(), { seconds: (p) => { secs.push(p); return 1; } });
  assert.deepEqual(secs, ["sounds/hits/loud/hit.wav"]);
  assert.equal(fieldProblem(fieldByKey("opts.color"), bindTo(s("hi"))), null, "a binding isn't a bad colour");
});

test("shown_if takes no per_team setting: it equals one value, and a per_team one has one a team", () => {
  const teams = lookOf([...SETTINGS, { key: "flags", type: "bool", name: "Flags", per_team: 2, default: [true, false] }]);
  assert.deepEqual(teams.problems, []);
  assert.ok(!settingsFor("shown_if", teams).some((x) => x.key === "flags"));
  assert.ok(settingsFor("shown_if", teams).some((x) => x.key === "banners"));
  // One bound before the setting became per_team (or by hand) is a problem.
  const was = { look: "flags", equals: true, default: true };
  assert.match(bindingProblem("shown_if", was, teams, PATHS), /has a value for each team now/);
});

test("a binding's team past the setting's teams is a problem; a team on a setting no longer per_team too", () => {
  const b = { look: "team_colors", team: 1, default: ["#FF0000", "#0000FF"] };
  assert.equal(bindingProblem("opts.color", b, LOOK, PATHS), null);
  assert.match(bindingProblem("opts.color", { ...b, team: 2 }, LOOK, PATHS), /has teams 0 to 1 now, not team 2/);
  const single = lookOf(SETTINGS.map((x) => (x.key === "team_colors" ? { key: x.key, type: "color", name: x.name, default: "#FF0000" } : x)));
  assert.deepEqual(single.problems, []);
  assert.match(bindingProblem("opts.color", b, single, PATHS), /one value for every team now, not team 1/);
  assert.equal(bindingProblem("opts.color", { look: "team_colors", default: "#FF0000" }, single, PATHS), null);
});

test("a look with a row that doesn't load reports no binding problems: the Look tab says what's wrong", () => {
  const broken = lookOf([...SETTINGS, { key: "bad", type: "nope", name: "Bad" }]);
  assert.ok(broken.problems.length);
  assert.deepEqual(bindingProblems(bound(), broken, PATHS), []);
  // And the defaults written stay as they are.
  assert.deepEqual(withLookDefaults(bound(), broken), bound());
});

test("a binding with its setting's default now; one gone or retyped keeps its own", () => {
  const older = { look: "place", default: { anchor: "tl", dx: 0, dy: 0 } };
  assert.deepEqual(freshBinding("anchor", older, LOOK), bindTo(s("place")));
  assert.deepEqual(freshBinding("opts.alpha", { look: "banners", default: 0.5 }, LOOK), { look: "banners", default: 0.5 }, "retyped");
  assert.deepEqual(freshBinding("text", { look: "gone", default: "x" }, LOOK), { look: "gone", default: "x" });
  assert.deepEqual(freshBinding("asset", { set: "skin", file: "flag.png", default: "old" }, LOOK).default, "assets/skin/red/flag.png");
  // Set here takes it: what the stage drew, not an older default written in design.lua.
  assert.deepEqual(unbound("anchor", freshBinding("anchor", older, LOOK), { x: 0, y: 0 }), { anchor: "bottom-right", x: -10, y: 4 });
});

test("set here: the value it drew, as the field takes it", () => {
  const e = { x: 5, y: 6 };
  assert.deepEqual(unbound("anchor", bindTo(s("place")), e), { anchor: "bottom-right", x: -5, y: 10 });
  assert.deepEqual(unbound("anchor", { look: "p", default: { anchor: "tl", dx: 3, dy: 0 } }, e), { anchor: undefined, x: 8, y: 6 });
  assert.deepEqual(unbound("text", { look: "t", default: "{player} ON {team}: {score} {me.kills}" }, e), { text: "{me.name} ON {me.freq}:  {me.kills}" });
  assert.deepEqual(unbound("title", { look: "t", default: "{player} ON {team}" }, e), { title: " ON " }, "a title fills no tokens");
  assert.deepEqual(unbound("opts.color", bindTo(s("team_colors"), 1), e), { "opts.color": "#0000FF" });
  // A line's end moves with its start: the runtime adds the offset to the base of both.
  const line = { kind: "line", x: 0, y: 0, x2: 120, y2: 0 };
  const mc = { look: "p", default: { anchor: "mc", dx: -16, dy: -8 } };
  assert.deepEqual(unbound("anchor", mc, line), { anchor: "center", x: -16, y: -8, x2: 104, y2: -8 });
  const laid = withDefaults({ elements: [{ id: "l", layer: "hud", ...line, anchor: mc }] }).elements[0];
  assert.deepEqual([laid.anchor, laid.x, laid.y, laid.x2, laid.y2], ["center", -16, -8, 104, -8]);
  assert.deepEqual(unbound("asset", bindVariant("skin", "flag.png", LOOK), e), { asset: "assets/skin/red/flag.png" });
  // In the editor, one undo step.
  const ed = new Editor(bound());
  ed.setFields("p", unbound("anchor", ed.get("p", "anchor"), ed.element("p")));
  assert.deepEqual([ed.get("p", "anchor"), ed.get("p", "x"), ed.get("p", "y")], ["bottom-right", -5, 10]);
  ed.undo();
  assert.deepEqual(ed.get("p", "anchor"), bindTo(s("place")));
});

test("a binding's keys go setting first and default last; an author's own keys stay alphabetical", () => {
  const d = { format: DESIGN_FORMAT, runtime: "1.1.0", counters: [], elements: [],
    rules: [{ id: "r", when: "load", actions: [{ act: "show", target: "x", vars: { team: 1, player: "a", default: 2, file: 3 } }] }] };
  assert.match(writeDesign(d), /vars = \{ default = 2, file = 3, player = 'a', team = 1 \}/);
  assert.match(writeDesign(bound()), /\{ set = 'hits', file = 'hit.wav', default = 'sounds\/hits\/loud\/hit.wav' \}/);
});
