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
// and empty titles. Each is built three ways: into a blank design, again over parts made before,
// and beside another panel named "streak" (so the banner is streak_2). Each build's hash
// (its files by their bytes' hash) was taken at d7a5d70, from the streak banner before
// `bannerGroup`; the same answers must make exactly the same parts.
//
// When this fails during a refactor that shouldn't change what the banner makes, the fix is in the
// code, not here. Update PINNED only for a deliberate change to the streak banner's parts (its
// copy, sizes or sounds): run pinCases() and pinHash() as they are here against the new code (a
// short script importing STREAK_BANNER and BLANK_DESIGN from static/create), and paste the 144
// hashes it prints in their order. Say in the PR what changed and why.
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
  const way = Math.floor(i / 6) % 3;
  const design = way === 1
    ? { ...blank(), elements: [{ id: "streak", kind: "text" }, { id: "streak-title", kind: "text" }], rules: [{ id: "r1" }, { id: "r2" }] }
    : way === 2 ? { ...blank(), elements: [{ id: "g", kind: "group", panel: { w: 10, h: 10, name: "streak" } }] }
    : blank();
  const before = way === 1 ? { elements: ["streak", "streak-title"], rules: ["r1"], files: [] } : null;
  const parts = await STREAK_BANNER.build({ ...STREAK_BANNER.start(blank()), ...change }, design,
    { before, fonts: { "assets/big.png": PIN_FONT }, paths: ["sounds/streak-kill.wav"] });
  const hash = (d) => createHash("sha256").update(typeof d === "string" ? d : Buffer.from(d)).digest("hex").slice(0, 16);
  return hash(JSON.stringify({ ...parts, files: parts.files.map((f) => ({ path: f.path, data: hash(f.data) })) }));
}

const PINNED = [
  "545d66a499b8f725", "cbce0ac630dd5ff0", "67df2bdf25cdea2a", "88f9c4054d8c1fe4", "aff9d37d45b755b7", "6bbefc7d2777bc6e",
  "0da7b626690230da", "4352b38ecdf0343a", "64716007fc2f3b0f", "dbf59e2e454c82b7", "30ab6dcb13922ddf", "101b9f53d57bdc75",
  "7105d04a2b06c226", "15c0489d809a72a3", "b82fac79b25225a3", "2c7d86c743db13f4", "508aa92a92cb0d37", "ff1b4cc742298e3b",
  "df09bebafceec579", "37830bb9546ea866", "fa3dbec1048453f0", "7dc9671c5ca55681", "9c30bcbabcbeae26", "dd565c125f6bc5a7",
  "323375fd56f906b7", "86a1d9a6760f3f82", "24eabc2f05976720", "af87f7760b9f07c6", "b58df78d5deee4c5", "0076575663e0388f",
  "2356983a49bd281d", "e1f2ea36d86a2aa2", "da9eb44211b13ba8", "b6cbe83195ceaf98", "3b7663e2ebab9f02", "e1df142b1c60d5d1",
  "a1771a8e82a7d65d", "7da75e94bca11e72", "543508550be22c6a", "dfe269f0fba7268f", "0b145fd0d6440dac", "08acae52408153bc",
  "5943f7c9529bc030", "93fbe7bb6486dfaf", "82d2cf3bbd3efd0d", "ae41d0b844e43dbd", "cdad940905995ed5", "88d24b927c769bae",
  "3e6f33ea20fab955", "401f1c1f51afdb85", "7a45b15e3701aa0c", "3df2bebd71d33c04", "9deb930e19c5cab9", "f46f37e3e91beb2c",
  "2aa1e37025e2f9b0", "847e6bd78c43e1d8", "81091297a6a5901f", "34873418753777a5", "a9e0992d1d0f0f81", "e543a996f1180ae8",
  "cb6704aaa24b78de", "4f3d15bba1a7f306", "df820b178c545642", "b84cbdd4511dbac2", "efb96540b4a69417", "ea975a6141e4ca12",
  "2e5ed8ed07d724c8", "424b3d42318f0fe3", "aea9909a44483b9a", "4b6f445ac634fd3c", "e1658c198c0a4731", "f7e2963678a85c7e",
  "3cdeff6906d50e88", "254d10d8ee1dcc5a", "c4cbb413518de68f", "4897d0de7b81f57f", "574cb0d3cec8160b", "66673d4e282e6800",
  "e33873110111e3e4", "1a1fcf7463d4aecc", "9b054ceab626df9c", "42ff42d0ffef667d", "0f8ba42067a328bf", "fee427f1fc03ce44",
  "ef33519ff2891e41", "4060fa71b74d49f2", "fdbd91555fee95c6", "d2b76765b6130844", "5ebee495fd727274", "3af215172b798551",
  "46605dadc1c327a4", "dc8e530ad5b28d99", "74997d49741371b8", "97c956c3698ca3ec", "ff6b057b092c9bf7", "46f807f0fd2c6eab",
  "37fd0be7cbdc7b9b", "153896e8ebbeaef8", "99ea8f063e0b6194", "c91d169f30e05622", "9be83b702ee9b7fe", "a3c7c4b998a3c52b",
  "8cebd87ec7c470f3", "cc19b2cad9c41db6", "3335ab181f1801f6", "f552b660c97c9d11", "84285acd7804c74a", "4d726caf4b4218d4",
  "4839d5a6832db76c", "74187cbd81c31128", "c39c27e4f9ed869f", "00bffcd1734534af", "767eda669a281428", "16b712848dbedbaf",
  "dfe7c345a7cbfc30", "d7b511f9628c74ce", "d18d09a81c044a63", "d55a4b72b3987bf7", "b939b018549507d0", "7b242dc3b9764773",
  "164cd323301ec6bd", "60fef0420265558c", "955c04ce67f403d1", "cab58ac1bd78db6f", "117606e3d88e90ac", "c393a4f32bd4e2c1",
  "6b99b536866bbab6", "2a90a199f53eb675", "0f428cbaa5cf4c57", "33651e64139c5f5a", "306dcd378b63ab14", "6876b2824adb5a84",
  "b9bc8a94f2cce79b", "143d86b883046210", "15b3d3245ca6c47b", "f3d3a2db6443fa9e", "36cfae94f326e51a", "40e3fb19e375cef8",
  "90507014d51d69b7", "d358b5085b9e7b62", "1348baf65e5e7755", "fe98b90ca2943758", "d389060c989a0d04", "a991bd980689b0f4",
];

test("the streak banner builds exactly as before its banner was shared", async () => {
  const cases = pinCases();
  assert.equal(cases.length, PINNED.length);
  for (const [i, c] of cases.entries()) assert.equal(await pinHash(STREAK_BANNER, blank, c, i), PINNED[i], `case ${i}: ${JSON.stringify(c)}`);
});
