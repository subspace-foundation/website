// The streak banner recipe (recipes.js): the parts it makes from its answers, checked as the editor,
// design.lua and the runtime's rules take them. Run with: node --test tests/create/

import { test } from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { STREAK_BANNER, STREAK_TIERS, STREAK_TITLES, bannerProblems, bannerTiers, bannerStyles, bannerSoundRoles, applyRecipe, partIds, stepsFor, recipeById }
  from "../../static/create/recipes.js";
import { ruleProblems, parseMoment, MOMENTS, BURSTS } from "../../static/create/rules.js";
import { panelProblems, writeDesign, readDesign, withPack, RUNTIME_VERSION } from "../../static/create/design.js";
import { runtimeNeeded, ANCHORS } from "../../static/create/editor.js";
import { readWave } from "../../static/create/sounds.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => {
  const a = STREAK_BANNER.start(blank());
  return { ...a, ...change, titles: { ...a.titles, ...(change.titles || {}) }, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};
const build = (a, design = blank(), opts) => STREAK_BANNER.build(a, design, opts);
const byId = (parts, id) => parts.elements.find((e) => e.id === id);
const show = (r) => r.actions.find((x) => x.act === "show");

test("the streak banner is listed after the timer, with six steps", () => {
  assert.equal(recipeById("streak-banner"), STREAK_BANNER);
  assert.deepEqual(stepsFor(STREAK_BANNER, answers()).map((s) => s.id), ["when", "words", "look", "place", "effects", "try"]);
  assert.equal(STREAK_BANNER.noun, "banner");
});

test("the first answers make a banner from a streak of 3: a title for each streak, the last for every one above", async () => {
  const parts = await build(answers());
  assert.deepEqual(parts.elements.map((e) => e.id), ["streak", "streak-ribbon", "streak-title", "streak-count"]);
  assert.deepEqual(parts.counters, []);
  assert.deepEqual(parts.files, []);
  const group = byId(parts, "streak");
  assert.equal(group.visible, "shown", "rules show it");
  assert.equal(group.life, 2);
  assert.equal(group.fade, 0.4);
  assert.equal(group.panel.name, "streak", "a panel the player moves and resizes");
  assert.equal(group.anchor, "top");
  assert.deepEqual([group.x, group.y], [0, 36], "just under the energy bar");
  assert.deepEqual(parts.rules.map((r) => [r.when, r.cond]), [
    ["kill.mine", { streak_is: 3 }], ["kill.mine", { streak_is: 4 }], ["kill.mine", { streak_is: 5 }], ["kill.mine", { streak_at_least: 6 }]]);
  assert.deepEqual(parts.rules.map((r) => show(r).vars), [
    { title: "TRIPLE KILL", count: "3 IN A ROW" }, { title: "RAMPAGE", count: "4 IN A ROW" },
    { title: "UNSTOPPABLE", count: "5 IN A ROW" }, { title: "GODLIKE", count: "{me.streak} IN A ROW" }]);
  for (const r of parts.rules) {
    assert.equal(show(r).target, "streak");
    assert.deepEqual(r.actions.find((x) => x.act === "burst").spec, { ...BURSTS.sparks.spec, at: "me" });
  }
  assert.equal(byId(parts, "streak-title").text, "{vars.title}");
  assert.equal(byId(parts, "streak-count").text, "{vars.count}");
  // Each part comes in and fades on its own: the client eases what it draws, not the group.
  for (const id of ["streak-ribbon", "streak-title", "streak-count"]) {
    assert.equal(byId(parts, id).fade, 0.4, id);
    assert.ok(byId(parts, id).opts.from && byId(parts, id).opts.ease > 0, id);
  }
  assert.ok(byId(parts, "streak-title").opts.from.scale > byId(parts, "streak-title").opts.scale, "the title pops in");
  assert.deepEqual(parts.made.map((m) => m.what), [
    "The banner: layer group streak, with streak-ribbon, streak-title, streak-count",
    "Rule r1: shows TRIPLE KILL at a streak of 3", "Rule r2: shows RAMPAGE at a streak of 4",
    "Rule r3: shows UNSTOPPABLE at a streak of 5", "Rule r4: shows GODLIKE at a streak of 6 and up"]);
});

test("every banner the answers make is a design the editor, design.lua and the runtime take", async () => {
  const cases = [
    answers(),
    answers({ from: 2, ended: true, count: false, shape: "text", size: "l", anchor: "bottom-right", burst: "none" }),
    answers({ from: 6, ended: true, endedText: "SHUT DOWN", style: "font:assets/big.png", seconds: 4.5, anchor: "center", burst: "confetti",
      sounds: { kill: { kind: "tone", tone: "up" }, ended: { kind: "pack", path: "sounds/mine.wav" } } }),
  ];
  for (const a of cases) {
    const parts = await build(a, blank(), { fonts: { "assets/big.png": { width: 512, height: 192 } }, paths: ["assets/big.png", "sounds/mine.wav"] });
    const design = applyRecipe(blank(), parts);
    const paths = [...parts.files.map((f) => f.path), "assets/big.png", "sounds/mine.wav"];
    assert.deepEqual(ruleProblems(design, { sounds: paths.filter((p) => p.startsWith("sounds/")), paths }), [], JSON.stringify(a));
    assert.deepEqual(panelProblems(design), {});
    assert.ok(((v) => !v || v.localeCompare(RUNTIME_VERSION, "en", { numeric: true }) <= 0)(runtimeNeeded(design)), "it needs no runtime newer than the page's");
    const read = readDesign(writeDesign(withPack(design, "my.banner")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
    for (const r of design.rules) assert.ok(MOMENTS.some((m) => m.id === parseMoment(r.when).kind), r.when);
    for (const f of parts.files) assert.ok(readWave(f.data).ok, f.path);
    assert.ok(ANCHORS.includes(design.elements[0].anchor));
  }
});

test("a streak's end: a banner on my death after a streak as long as the first", async () => {
  const parts = await build(answers({ from: 4, ended: true, endedText: " STREAK OVER ", sounds: { ended: { kind: "tone", tone: "down" } } }));
  const end = parts.rules.at(-1);
  assert.equal(end.when, "death");
  assert.deepEqual(end.cond, { streak_at_least: 4 }, "the runtime tests the streak that ended");
  // With the count line, the end's words are a line of their own in the middle of the banner: the
  // death shows it and hides the title and count, and each kill hides it again.
  assert.deepEqual(end.actions.filter((x) => x.act !== "sound"), [
    { act: "show", target: "streak" }, { act: "show", target: "streak-ended" },
    { act: "hide", target: "streak-title" }, { act: "hide", target: "streak-count" }]);
  const line = byId(parts, "streak-ended"), title = byId(parts, "streak-title"), group = byId(parts, "streak");
  assert.equal(line.text, "STREAK OVER");
  assert.equal(line.visible, "shown");
  assert.equal(title.visible, "shown");
  assert.equal(byId(parts, "streak-count").visible, "shown");
  assert.deepEqual(line.opts, title.opts, "the same lettering as the titles");
  // Centred in the whole banner (the client's font: a 16-unit line), where the title sits higher.
  assert.equal(line.y, group.panel.h / 2 - 8);
  assert.ok(title.y < line.y);
  for (const r of parts.rules.slice(0, -1)) {
    assert.deepEqual(r.actions.filter((x) => x.act === "show" || x.act === "hide").map((x) => [x.act, x.target]),
      [["show", "streak"], ["show", "streak-title"], ["show", "streak-count"], ["hide", "streak-ended"]]);
  }
  assert.deepEqual(parts.rules[0].actions[1].vars, { title: "RAMPAGE" });
  assert.deepEqual(parts.rules[0].actions[2].vars, { count: "4 IN A ROW" });
  // Without the count line the title is in the middle already: the end shows the group with its words.
  const bare = await build(answers({ from: 4, ended: true, count: false }));
  assert.ok(!byId(bare, "streak-ended"));
  assert.deepEqual(show(bare.rules.at(-1)).vars, { title: "STREAK OVER" });
  assert.deepEqual(end.actions.find((x) => x.act === "sound"), { act: "sound", asset: "sounds/streak-ended.wav", volume: 0.9 });
  assert.ok(!end.actions.some((x) => x.act === "burst"), "no burst for the end");
  assert.deepEqual(parts.files.map((f) => f.path), ["sounds/streak-ended.wav"]);
  assert.deepEqual(bannerSoundRoles(answers({ ended: true })), ["kill", "ended"]);
  assert.deepEqual(bannerSoundRoles(answers()), ["kill"]);
});

test("the tiers start where the answers say, and the last stands for every streak above", async () => {
  assert.deepEqual(bannerTiers(2), STREAK_TIERS);
  assert.deepEqual(bannerTiers(6), [6]);
  const six = await build(answers({ from: 6 }));
  assert.deepEqual(six.rules.map((r) => r.cond), [{ streak_at_least: 6 }]);
  const two = await build(answers({ from: 2, titles: { 2: "  TWO  " }, count: false }));
  assert.deepEqual(two.rules.map((r) => show(r).vars.title), ["TWO", "TRIPLE KILL", "RAMPAGE", "UNSTOPPABLE", "GODLIKE"]);
  assert.ok(two.rules.every((r) => !("count" in show(r).vars)), "no count without its line");
  assert.deepEqual(two.elements.map((e) => e.id), ["streak", "streak-ribbon", "streak-title"]);
  assert.deepEqual(STREAK_TITLES[6], "GODLIKE");
});

test("the look: just the words has an outline and no ribbon; a grid font sets the title's font and scale; sizes grow the box", async () => {
  const plain = await build(answers({ shape: "text" }));
  assert.ok(!byId(plain, "streak-ribbon"));
  assert.deepEqual(byId(plain, "streak-title").outline, { color: "#000000", width: 1 });
  const font = await build(answers({ style: "font:assets/big.png" }), blank(), { fonts: { "assets/big.png": { width: 512, height: 192 } } });
  const t = byId(font, "streak-title");
  assert.equal(t.opts.font, "assets/big.png");
  assert.equal(t.opts.scale, 0.75, "a 32-high line in a 36-high banner, less its padding");
  const s = await build(answers({ size: "s" })), l = await build(answers({ size: "l" }));
  assert.ok(byId(l, "streak").panel.h > byId(s, "streak").panel.h);
  assert.ok(byId(l, "streak").panel.w > byId(s, "streak").panel.w, "longer titles in bigger letters");
  const long = await build(answers({ titles: { 6: "THE UNSTOPPABLE ONE" } }));
  assert.ok(byId(long, "streak").panel.w > byId(await build(answers()), "streak").panel.w, "it fits the longest title");
  assert.equal(bannerStyles([]).length, 1, "only the client's font: the digit styles have no letters");
  assert.deepEqual(bannerStyles(["assets/big.png"]).map((x) => x.id), ["client", "font:assets/big.png"]);
});

test("beside a design's own parts the banner takes ids, a panel name and rules of its own, and its last build's again", async () => {
  const design = { ...blank(),
    elements: [{ id: "streak", kind: "text", text: "mine" }, { id: "g", kind: "group", panel: { w: 10, h: 10, name: "streak_2" } }],
    rules: [{ id: "r1", when: "load", actions: [] }] };
  const parts = await build(answers(), design);
  assert.equal(parts.elements[0].id, "streak_3", "streak is taken, and streak_2 is a panel's name");
  assert.deepEqual(parts.rules.map((r) => r.id), ["r2", "r3", "r4", "r5"]);
  const again = await build(answers({ from: 5 }), applyRecipe(design, parts), { before: partIds(parts) });
  assert.equal(again.elements[0].id, "streak_3");
  assert.deepEqual(again.rules.map((r) => r.id), ["r2", "r3"]);
  const tone = await build(answers({ sounds: { kill: { kind: "tone", tone: "up" } } }), design, { paths: ["sounds/streak-3-kill.wav"] });
  assert.deepEqual(tone.files.map((f) => f.path), ["sounds/streak-3-kill-2.wav"], "a file of the author's is never written over");
});

test("the problems say which step to mend", () => {
  assert.deepEqual(bannerProblems(answers()), {});
  assert.match(bannerProblems(answers({ from: 7 })).when, /2 to 6/);
  assert.match(bannerProblems(answers({ titles: { 4: "  " } })).words, /streak of 4 a title/);
  assert.match(bannerProblems(answers({ from: 2, titles: { 6: "" } })).words, /6 and up/);
  assert.deepEqual(bannerProblems(answers({ from: 5, titles: { 3: "" } })), {}, "a title the banner doesn't show holds nothing");
  assert.match(bannerProblems(answers({ ended: true, endedText: " " })).words, /streak ends/);
  assert.match(bannerProblems(answers({ color: "red" })).look, /#rrggbb/);
  assert.match(bannerProblems(answers({ seconds: 9 })).look, /1 to 5 seconds/);
  assert.match(bannerProblems(answers({ anchor: "middle" })).place, /where the banner starts/);
  assert.match(bannerProblems(answers({ burst: "fireworks" })).effects, /a burst/);
  assert.match(bannerProblems(answers({ sounds: { kill: { kind: "pack", path: "" } } })).effects, /pack's sounds/);
  assert.deepEqual(bannerProblems(answers({ sounds: { ended: { kind: "pack", path: "" } } })), {}, "the end's sound is asked only with the end");
});

// ---- the streak banner builds exactly as before the banner was shared with Multi Kill ----

// Answer sets covering every answer a streak banner has: each first streak's shape, count line and
// end line, with fonts (one read, one missing), sizes, anchors, bursts, sounds of each kind, long
// and empty titles, and every other one a second build over parts made before. Each build's hash
// (its files by their bytes' hash) was taken from the streak banner before `bannerGroup`; the
// same answers must make exactly the same parts.
const PIN_FONT = { width: 256, height: 96 };
function pinCases() {
  const extra = [
    {},
    { style: "font:assets/big.png", size: "l", anchor: "bottom-left", burst: "ring", seconds: 4.5 },
    { style: "font:assets/missing.png", size: "s", anchor: "left", burst: "none", seconds: 1 },
    { style: "client", size: "m", anchor: "top", burst: "confetti", color: "#ABCDEF", back: "#010203",
      sounds: { kill: { kind: "tone", tone: "chime" }, ended: { kind: "pack", path: "sounds/x.wav" } } },
    { titles: { 2: "  TWO  ", 3: "A VERY VERY LONG TITLE HERE!", 4: "", 5: "FIVE", 6: "SIX" }, endedText: " OVER " },
    { sounds: { kill: { kind: "pack", path: "sounds/k.ogg" }, ended: { kind: "tone", tone: "down" } } },
  ];
  const cases = [];
  for (const from of [2, 3, 6]) for (const shape of ["ribbon", "text"]) for (const count of [true, false]) for (const ended of [true, false])
    for (const x of extra) cases.push({ from, shape, count, ended, ...x });
  return cases;
}
async function pinHash(STREAK_BANNER, blank, change, i) {
  const again = i % 2 === 1;
  const design = again
    ? { ...blank(), elements: [{ id: "streak", kind: "text" }, { id: "streak-title", kind: "text" }], rules: [{ id: "r1" }, { id: "r2" }] }
    : blank();
  const before = again ? { elements: ["streak", "streak-title"], rules: ["r1"], files: [] } : null;
  const parts = await STREAK_BANNER.build({ ...STREAK_BANNER.start(blank()), ...change }, design,
    { before, fonts: { "assets/big.png": PIN_FONT }, paths: ["sounds/streak-kill.wav"] });
  const hash = (d) => createHash("sha256").update(typeof d === "string" ? d : Buffer.from(d)).digest("hex").slice(0, 16);
  return hash(JSON.stringify({ ...parts, files: parts.files.map((f) => ({ path: f.path, data: hash(f.data) })) }));
}

const PINNED = [
  "545d66a499b8f725", "816d3bb61b3fc682", "67df2bdf25cdea2a", "5231a6bcb3e73a0b", "aff9d37d45b755b7", "141b0a898471dd65",
  "c07d06bdd2766a12", "4352b38ecdf0343a", "6e3adf69be426752", "dbf59e2e454c82b7", "571f47b55c8d35b3", "101b9f53d57bdc75",
  "14e01aae386307c3", "054bfaec5e708f5c", "c6fc53488569b9db", "91791db0dd401988", "7fbe7d79170fc743", "780d195fe45a4147",
  "df09bebafceec579", "954eb56328b653d1", "fa3dbec1048453f0", "51712fed2d01803e", "9c30bcbabcbeae26", "c1d4f392f1126a55",
  "4b52d63b2e0b9b11", "86a1d9a6760f3f82", "c4a1bfd6ba44b959", "af87f7760b9f07c6", "76f7f45b5c9cc62d", "0076575663e0388f",
  "3bbb409584918fce", "4e54c173ca9987e3", "5904bdb6516822b3", "77f14dc38ee33ccb", "ed974eea1ad0a2ce", "9446216a18184ced",
  "a1771a8e82a7d65d", "fd105ae2e982e0e7", "543508550be22c6a", "7077b17c7a505ddb", "0b145fd0d6440dac", "a79b01f1ff2225a3",
  "8a6bc1a79186fa76", "93fbe7bb6486dfaf", "1337861fd0cdb136", "ae41d0b844e43dbd", "d55b8dac1eddd291", "88d24b927c769bae",
  "ac850898b3879108", "2cd128b313be22d5", "50251b41107eb3a5", "f027afe8f23f6852", "7b9c0e51dc6e8fc3", "15bbec7be401c9fb",
  "2aa1e37025e2f9b0", "a2bfcbf6db519cd1", "81091297a6a5901f", "e978b921bc0360a9", "a9e0992d1d0f0f81", "ded03dc8ada002ca",
  "b22c9107aa71fff0", "4f3d15bba1a7f306", "c29d33a39320ea18", "b84cbdd4511dbac2", "458fefc98576d083", "ea975a6141e4ca12",
  "ef8e20a56b9df88e", "2a1ad79fe6a3c6a3", "b3f9a9d68c6c5cf5", "9775a36f587eecd4", "6ca8e8e3a6f1b1bc", "d1fe0ce8c416dd29",
  "3cdeff6906d50e88", "a7049ca2c53878f0", "c4cbb413518de68f", "8084c5f78fe41ee3", "574cb0d3cec8160b", "991aa3947f614655",
  "42944a6df86ef518", "1a1fcf7463d4aecc", "230b932735204803", "42ff42d0ffef667d", "c88902a44e93e650", "fee427f1fc03ce44",
  "b89c5e010a0435ee", "1a14f258adc5da18", "284b7a0d16e942e1", "ad03e618c95864e0", "1821502d8b3956b9", "238fc7fd42515d41",
  "46605dadc1c327a4", "754ac0bdeec80f96", "74997d49741371b8", "db0b669c4069bae5", "ff6b057b092c9bf7", "081842af44a5ec85",
  "6f5b7ef77318f743", "153896e8ebbeaef8", "483b5a903daa2bda", "c91d169f30e05622", "6c2feef9d74ee457", "a3c7c4b998a3c52b",
  "8ab001736d427d2e", "d1370f32b68319df", "72365e162a4ece39", "5901b1f1289b5284", "de025e717b2ffcfe", "9e5f431c4aead4c2",
  "4839d5a6832db76c", "c0d181e70e839c4e", "c39c27e4f9ed869f", "38ef755a1e11c75f", "767eda669a281428", "fc525362856edaf4",
  "dfe7c345a7cbfc30", "d7b511f9628c74ce", "d18d09a81c044a63", "d55a4b72b3987bf7", "b939b018549507d0", "7b242dc3b9764773",
  "91c9fb6eeb5d40ec", "545ab2fb30514d79", "6874ece0eb3ac134", "5e416528380f710e", "fdae8bf649345b86", "7521c2998a9478e2",
  "6b99b536866bbab6", "2a90a199f53eb675", "0f428cbaa5cf4c57", "33651e64139c5f5a", "306dcd378b63ab14", "6876b2824adb5a84",
  "1a0a737041369ce3", "143d86b883046210", "21987f060a471ab6", "f3d3a2db6443fa9e", "27acaa823f59ccd2", "40e3fb19e375cef8",
  "b9b40a87de70e7a8", "eb88679f42461616", "1f1caa59e32187f6", "313f5c9f395662d7", "49e91d6208310f00", "2ef4989328090d76",
];

test("the streak banner builds exactly as before its banner was shared", async () => {
  const cases = pinCases();
  assert.equal(cases.length, PINNED.length);
  for (const [i, c] of cases.entries()) assert.equal(await pinHash(STREAK_BANNER, blank, c, i), PINNED[i], `case ${i}: ${JSON.stringify(c)}`);
});
