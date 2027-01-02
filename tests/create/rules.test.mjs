import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MOMENTS, ACTIONS, KEYS, CATALOGUE, BURSTS, burstLook, parseMoment, momentId, momentOf, ruleTitle,
  ruleProblems, neverShown, newRule, newAction, trySteps, actionKind, MAX_WITHIN, SOUND_LIMITS, soundUse, PLACES, UNKNOWN_SOUND_SECONDS, soundKey,
} from "../../static/create/rules.js";

const runtime = readFileSync(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");

test("moments round-trip through their runtime names", () => {
  for (const [when, kind, param] of [
    ["key.F9", "key", "F9"], ["counter.round.end", "counter", "round"], ["every.5", "every", 5],
    ["every.0.5", "every", 0.5], ["kill.mine", "kill.mine", null], ["chat.arena", "chat.arena", null],
    ["round_start", "custom", "round_start"], ["hill.hold", "custom", "hill.hold"],
  ]) {
    assert.deepEqual(parseMoment(when), { kind, param });
    assert.equal(momentId(kind, param), when);
  }
});

test("every built-in moment is one the runtime fires", () => {
  for (const m of MOMENTS) {
    if (m.param) continue;
    assert.ok(runtime.includes(`'${m.id}'`), `${m.id} not in runtime.lua`);
  }
  // An action's runtime act is its id, or its `act` where the When tab names it apart (Set counter).
  for (const a of ACTIONS) assert.ok(runtime.includes(`'${a.act ?? a.id}'`), `${a.act ?? a.id} not in runtime.lua`);
});

test("the catalogue's tokens are ones the runtime fills", () => {
  const heads = new Set(["me", "streak", "arena", "scores", "counter", "vars", "chain", "event", "game"]);
  for (const h of heads) assert.ok(runtime.includes(`head == '${h}'`), `the runtime fills {${h}}`);
  for (const c of CATALOGUE.filter((x) => x.token)) {
    const head = c.token.slice(1).split(/[.:}]/)[0];
    assert.ok(heads.has(head), c.token);
    assert.ok(c.where.length > 10, `${c.token} says where it's shown`);
  }
  assert.ok(CATALOGUE.some((c) => c.token === "{game.clock:clock}" && /-:--/.test(c.where) && /1\.12\.0/.test(c.where)), "the game's clock, its fallback and its runtime");
});

test("rule titles say what the rule waits for", () => {
  assert.equal(ruleTitle({ when: "streak", cond: { streak_at_least: 2 } }), "My streak reaches 2 or more");
  assert.equal(ruleTitle({ when: "kill.mine" }), "I make a kill");
  assert.equal(ruleTitle({ when: "kill", cond: { mine: false } }), "A kill that isn't mine");
  assert.equal(ruleTitle({ when: "chat.arena", cond: { contains: "round over" } }), "Arena message says “round over”");
  assert.equal(ruleTitle({ when: "key.F9" }), "Key F9 pressed");
  assert.equal(ruleTitle({ when: "every.1", cond: { counter: "round", below: 10 } }), "Every 1 s, round below 10");
  assert.equal(ruleTitle({ when: "death", cond: { streak_at_least: 5 } }), "I die, streak 5+");
  assert.equal(ruleTitle({ when: "x", title: "Mine" }), "Mine");
});

const base = () => ({
  elements: [{ id: "banner", kind: "text", visible: "shown" }, { id: "score", kind: "text" }],
  counters: [{ id: "round", from: 120, step: -1, every: 1, stop_at: 0 }],
  rules: [],
});

test("a sound design has no problems", () => {
  const d = base();
  d.rules = [
    { id: "r1", when: "streak", cond: { streak_at_least: 2 }, actions: [
      { act: "show", target: "banner" }, { act: "burst", spec: { ...BURSTS.sparks.spec, at: "element:banner" } },
      { act: "sound", asset: "sounds/streak.wav", volume: 0.8 }] },
    { id: "r2", when: "counter.round.end", actions: [{ act: "reset", counter: "round" }] },
    { id: "r3", when: "every.1", cond: { counter: "round", below: 10 }, actions: [{ act: "set", target: "score", field: "opts.color", value: "#ff0000" }] },
  ];
  assert.deepEqual(ruleProblems(d, { sounds: ["sounds/streak.wav"] }), []);
});

test("problems point at the rule, action and field", () => {
  const d = base();
  d.rules = [
    { when: "key.Q", actions: [{ act: "show", target: "gone" }] },
    { when: "chat.arena", cond: { contains: " " }, actions: [] },
    { when: "counter.nope.end", cond: { counter: "round" }, actions: [{ act: "start" }] },
    { when: "every.0.05", actions: [{ act: "sound", asset: "sounds/x.wav", volume: 2 }, { act: "set", target: "banner", field: "x" }] },
    { when: "Bad Name", actions: [{ act: "burst", spec: { count: 100, at: "element:gone" } }] },
  ];
  const got = ruleProblems(d, { sounds: [] }).map((p) => `${p.rule}.${p.action ?? "-"}.${p.field}`);
  assert.deepEqual(got, [
    "0.-.when", "0.0.target",
    "1.-.contains", "1.-.actions",
    "2.-.when", "2.-.counter", "2.0.counter",
    "3.-.when", "3.0.asset", "3.0.volume", "3.1.field",
    "4.-.when", "4.0.at", "4.0.count",
  ]);
});

test("counter problems", () => {
  const d = base();
  d.counters.push({ id: "round" }, { id: "Bad" }, { id: "fast", every: 0.01, step: 0 });
  const got = ruleProblems(d).map((p) => `${p.counter}.${p.field}`);
  assert.deepEqual(got, ["round.id", "Bad.id", "fast.every", "fast.step"]);
});

test("the keys offered are ones a pack can bind", () => {
  assert.ok(KEYS.includes("F9") && !KEYS.includes("A") && !KEYS.includes("Space"));
});

test("elements waiting for a rule that never comes", () => {
  const d = base();
  assert.deepEqual(neverShown(d), ["banner"]);
  d.rules = [{ when: "load", actions: [{ act: "show", target: "banner" }] }];
  assert.deepEqual(neverShown(d), []);
});

test("new rules and actions start filled in", () => {
  const d = base();
  d.rules = [{ id: "r1", when: "load", actions: [] }];
  assert.deepEqual(newRule("streak", d), { id: "r2", when: "streak", cond: { streak_at_least: 2 }, actions: [] });
  assert.equal(newRule("key", d).when, "key.F9");
  assert.equal(newRule("counter", d).when, "counter.round.end");
  assert.equal(newRule("every", d).when, "every.5");
  assert.deepEqual(newAction("show", d), { act: "show", target: "banner" });
  assert.deepEqual(newAction("reset", d), { act: "reset", counter: "round" });
  assert.equal(newAction("burst", d).spec.at, "me");
  assert.equal(momentOf("key.F2").id, "key");
});

test("trying a rule on the live stage fires its moment", () => {
  assert.deepEqual(trySteps({ when: "streak", cond: { streak_at_least: 3 } }), [["kill.mine", ""], ["kill.mine", ""], ["kill.mine", ""]]);
  assert.deepEqual(trySteps({ when: "death", cond: { streak_at_least: 2 } }), [["kill.mine", ""], ["kill.mine", ""], ["death", ""]]);
  assert.deepEqual(trySteps({ when: "kill", cond: { mine: false } }), [["kill", ""]]);
  assert.deepEqual(trySteps({ when: "chat.arena", cond: { contains: "round over" } }), [["arena", "round over"]]);
  assert.equal(trySteps({ when: "chat.arena" }), null);
  assert.equal(trySteps({ when: "key.F9" }), null);
  assert.equal(trySteps({ when: "streak", cond: { streak_at_least: 50 } }).length, 8, "capped");
});

test("burstLook: a look keeps its name after its count, colour or place change", () => {
  for (const id of Object.keys(BURSTS)) assert.equal(burstLook({ ...BURSTS[id].spec, at: "me" }), id);
  assert.equal(burstLook({ ...BURSTS.confetti.spec, count: 64, color: "#ffd700", at: "element:x10" }), "confetti");
  assert.equal(burstLook({ ...BURSTS.ring.spec, count: 8 }), "ring");
  // a changed shape is no look's, and so is a spec with a field no look has
  assert.equal(burstLook({ ...BURSTS.confetti.spec, gravity: 50 }), "");
  assert.equal(burstLook({ ...BURSTS.sparks.spec, gravity: 10 }), "");
  assert.equal(burstLook(undefined), "");
});

test("chains: a repeating moment counts itself in a row", () => {
  const design = { elements: [{ id: "b", visible: "shown" }], counters: [], rules: [] };
  const rule = (extra) => ({ id: "r", when: "kill.mine", actions: [{ act: "show", target: "b" }], ...extra });
  const probs = (r) => ruleProblems({ ...design, rules: [r] }).map((p) => p.field);
  assert.deepEqual(probs(rule({ within: 3, cond: { chain_is: 2 } })), []);
  assert.deepEqual(probs(rule({ within: 3, cond: { chain_at_least: 10 } })), []);
  assert.deepEqual(probs(rule({ within: 0 })), ["within"]);
  assert.deepEqual(probs(rule({ within: MAX_WITHIN + 1 })), ["within"]);
  assert.deepEqual(probs(rule({ when: "load", within: 3 })), ["within"]); // load happens once
  assert.deepEqual(probs(rule({ cond: { chain_is: 2 } })), ["chain_is"]); // a count needs "within"
  assert.deepEqual(probs(rule({ within: 3, cond: { chain_is: 1.5 } })), ["chain_is"]);
  for (const id of ["kill.mine", "kill", "death", "goal", "chat.arena", "key"]) assert.ok(MOMENTS.find((m) => m.id === id).chain, id);
  for (const id of ["load", "streak", "counter", "every", "arena_enter"]) assert.ok(!MOMENTS.find((m) => m.id === id).chain, id);
  assert.equal(ruleTitle(rule({ within: 3, cond: { chain_is: 4 } })), "I make a kill, 4 in a row within 3 s");
  assert.equal(ruleTitle(rule({ within: 3, cond: { chain_at_least: 10 } })), "I make a kill, 10+ in a row within 3 s");
  // The stage tries a chain rule with as many of its moment as the chain needs.
  assert.equal(trySteps(rule({ within: 3, cond: { chain_is: 4 } })).length, 4);
  assert.equal(trySteps({ when: "goal", within: 5, cond: { chain_at_least: 3 } }).length, 3);
  assert.equal(trySteps(rule({ within: 3, cond: { chain_is: 40 } })).length, 10);
});

test("counters: Add and Set, running and range tests", () => {
  const design = { elements: [{ id: "b" }], counters: [{ id: "c" }], rules: [] };
  const probs = (r) => ruleProblems({ ...design, rules: [{ id: "r", when: "load", actions: [{ act: "show", target: "b" }], ...r }] })
    .map((p) => `${p.field}${p.action !== undefined ? p.action : ""}`);
  assert.deepEqual(newAction("add", design), { act: "add", counter: "c", value: 1 });
  assert.deepEqual(newAction("setcounter", design), { act: "set", counter: "c", value: 0 });
  assert.equal(actionKind({ act: "set", counter: "c", value: 0 }), "setcounter");
  assert.equal(actionKind({ act: "set", target: "b", field: "text", value: "" }), "set");
  assert.deepEqual(probs({ actions: [{ act: "add", counter: "c", value: -2 }, { act: "set", counter: "c", value: 4 }] }), []);
  assert.deepEqual(probs({ actions: [{ act: "add", counter: "c" }] }), ["value0"]);
  assert.deepEqual(probs({ actions: [{ act: "set", counter: "x", value: 1 }] }), ["counter0"]);
  assert.deepEqual(probs({ cond: { counter: "c", running: true } }), []);
  assert.deepEqual(probs({ cond: { counter: "c", above: 1, below: 3 } }), []);
  assert.deepEqual(probs({ cond: { counter: "c", above: 3, below: 3 } }), ["counter"]); // no number fits
  assert.equal(ruleTitle({ when: "load", cond: { counter: "c", running: false } }), "The pack starts, while c is stopped");
  assert.equal(ruleTitle({ when: "load", cond: { counter: "c", above: 1, below: 3 } }), "The pack starts, c between 1 and 3");
});

test("the kill moments say what counting in a row covers", () => {
  const help = (id) => MOMENTS.find((m) => m.id === id).chainHelp;
  assert.match(help("kill"), /every pilot's kills together, not one pilot's/);
  assert.match(help("kill"), /I make a kill/);
  assert.match(help("kill.mine"), /Your death ends it, like your streak, and so does entering another arena: the next kill counts 1 again\./);
  for (const m of MOMENTS) if (m.chainHelp) assert.ok(m.chain, `${m.id} has chain help but can't count in a row`);
});

/** One action on a rule of its own, as "field: message" in the order the row checks them. */
function actionProblems(a, sounds = ["sounds/a.wav"]) {
  const d = { elements: [], counters: [], rules: [{ id: "r", when: "load", actions: [a] }] };
  return ruleProblems(d, { sounds }).map((p) => `${p.field}: ${p.message}`);
}

test("a sound's pitch and the voice it names are checked", () => {
  const PITCH = "pitch: Pitch is 0.5 to 2: 1 is the sound's own rate.";
  const KEY = "key: A sound's name while it plays is 1 to 64 bytes.";
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", volume: 0.8, pitch: 1 }), []);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", pitch: 0.5 }), [], "the bounds are in");
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", pitch: 2 }), []);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: "ding" }), []);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", pitch: 0.4 }), [PITCH]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", pitch: 2.1 }), [PITCH]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", pitch: "high" }), [PITCH]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: "" }), [KEY]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: 7 }), [KEY]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: "k".repeat(65) }), [KEY]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: "k".repeat(64) }), []);
  // Bytes, as the client counts: 32 two-byte characters fit, 33 don't.
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: "é".repeat(32) }), []);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/a.wav", key: "é".repeat(33) }), [KEY]);
  assert.deepEqual(actionProblems({ act: "sound" }), ["asset: Pick a sound."]);
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/gone.wav" }), ["asset: The pack has no sounds/gone.wav."]);
  // With no list of the pack's sounds, only a missing file is a problem.
  assert.deepEqual(actionProblems({ act: "sound", asset: "sounds/gone.wav" }, null), []);
  // The fields are checked in the order the row offers them.
  assert.deepEqual(actionProblems({ act: "sound", asset: "", volume: 2, pitch: 9, key: 7 }),
    ["asset: Pick a sound.", "volume: Volume is 0 to 1.", PITCH, KEY]);
});

test("a music action's track, volume and fades are checked", () => {
  const FADE = "fade: A fade is 0 to 10 seconds.";
  const CROSS = "crossfade: A fade is 0 to 10 seconds.";
  const THEME = ["sounds/theme.ogg"];
  const probs = (a, sounds = THEME) => actionProblems(a, sounds);
  const pick = { act: "music", asset: "sounds/theme.ogg", volume: 1, loop: true, fade: 2, crossfade: 3 };
  assert.deepEqual(probs(pick), []);
  // Stopping the music is an action too: no track, and nothing else to say.
  assert.deepEqual(probs({ act: "music", volume: 0.5, loop: false }, []), []);
  assert.deepEqual(probs({ act: "music", asset: "" }), ["asset: Pick a track to play, or stop the music."]);
  assert.deepEqual(probs({ act: "music", asset: "sounds/gone.ogg" }), ["asset: The pack has no sounds/gone.ogg."]);
  assert.deepEqual(probs({ ...pick, volume: 1.5 }), ["volume: Volume is 0 to 1."]);
  assert.deepEqual(probs({ ...pick, fade: 11 }), [FADE]);
  assert.deepEqual(probs({ ...pick, crossfade: -1 }), [CROSS]);
  assert.deepEqual(probs({ act: "music", asset: "", volume: 2, fade: 11, crossfade: 11 }),
    ["asset: Pick a track to play, or stop the music.", "volume: Volume is 0 to 1.", FADE, CROSS]);
  // A pitch and a voice name are a sound's; music is one track and has neither.
  assert.deepEqual(probs({ ...pick, pitch: 9, key: 7 }), []);
});

test("a new Music action starts as a looping track at full volume", () => {
  assert.deepEqual(newAction("music", base()), { act: "music", asset: "", volume: 1, loop: true });
  const help = (id) => ACTIONS.find((a) => a.id === id).help;
  assert.match(help("music"), /ten-second limit/);
  assert.match(help("music"), /Play nothing to stop it/);
  assert.match(help("sound"), /8 starts a second/);
});

test("SOUND_LIMITS are the client's own, and soundUse counts what the rules could ask for", () => {
  assert.deepEqual(SOUND_LIMITS, { starts: 8, voices: 16 });
  assert.equal(UNKNOWN_SOUND_SECONDS, 10);
  const lengths = { "sounds/a.wav": 0.5, "sounds/long.wav": 3, "sounds/huge.wav": 30 };
  const use = (rules, seconds = (p) => lengths[p] ?? null) => soundUse({ elements: [], counters: [], rules }, { seconds });
  const on = (when, actions, extra = {}) => ({ id: "r", when, actions, ...extra });
  const one = { act: "sound", asset: "sounds/a.wav" };
  assert.deepEqual(use([]), { starts: 0, voices: 0 });
  assert.deepEqual(use([on("load", [one])]), { starts: 1, voices: 1 });
  // A rule the design repeats starts as many times as fit in the second: every 5 s is still one
  // start in the worst second, never a fifth of one; every 0.3 s is four.
  assert.deepEqual(use([on("every.0.5", [one])]), { starts: 2, voices: 1 });
  assert.deepEqual(use([on("every.5", [one])]), { starts: 1, voices: 1 });
  assert.deepEqual(use([on("every.0.3", [one])]), { starts: 4, voices: 2 });
  assert.deepEqual(use([on("every.0.05", [one])]), { starts: 20, voices: 10 });
  // A voice is held as long as the sound plays: 3 s every 0.5 s holds 6; a 3 s sound on a kill
  // (the game's moments count once a second) holds 3.
  const long = { act: "sound", asset: "sounds/long.wav" };
  assert.deepEqual(use([on("every.0.5", [long])]), { starts: 2, voices: 6 });
  assert.deepEqual(use([on("kill.mine", [long])]), { starts: 1, voices: 3 });
  // Pitch changes how long it plays: twice as fast is half as long, half as fast twice.
  assert.deepEqual(use([on("every.0.5", [{ ...long, pitch: 2 }])]), { starts: 2, voices: 3 });
  assert.deepEqual(use([on("every.0.5", [{ ...long, pitch: 0.5 }])]), { starts: 2, voices: 12 });
  // A length not known (an .ogg, a file the pack lacks) is taken as the most a sound plays, 10 s,
  // and a longer one is cut there.
  const unknown = { act: "sound", asset: "sounds/theme.ogg" };
  assert.deepEqual(use([on("kill.mine", [unknown])]), { starts: 1, voices: 10 });
  assert.deepEqual(use([on("kill.mine", [{ act: "sound", asset: "sounds/huge.wav" }])]), { starts: 1, voices: 10 });
  assert.deepEqual(use([on("kill.mine", [one])], () => null), { starts: 1, voices: 10 }, "no lengths at all");
  // Exactly N in a row runs once a chain, and the next chain starts after a gap of its "within".
  const chainIs = (within, sound = long) => use([on("kill.mine", [sound], { within, cond: { chain_is: 3 } })]);
  assert.deepEqual(chainIs(2), { starts: 1, voices: 2 });
  assert.deepEqual(chainIs(0.5), { starts: 1, voices: 3 }, "never more than the game's own rate");
  assert.deepEqual(chainIs(5), { starts: 1, voices: 1 });
  // At least N in a row runs on every one after the Nth: the game's rate.
  assert.deepEqual(use([on("kill.mine", [long], { within: 2, cond: { chain_at_least: 3 } })]), { starts: 1, voices: 3 });
  // A sound the design names holds one voice however often it starts; one it doesn't, a voice each.
  const named = { act: "sound", asset: "sounds/long.wav", key: "ding" };
  assert.deepEqual(use([on("every.0.5", [named, { ...named }])]), { starts: 4, voices: 1 });
  assert.deepEqual(use([on("load", [one]), on("load", [{ ...one }])]), { starts: 2, voices: 2 });
  // Music is one track and has no such limit; a sound with no file starts nothing.
  assert.deepEqual(use([on("load", [{ act: "music", asset: "sounds/theme.ogg" }])]), { starts: 0, voices: 0 });
  assert.deepEqual(use([on("load", [{ act: "sound", asset: "" }])]), { starts: 0, voices: 0 });
  assert.deepEqual(use([on("load", [{ act: "show", target: "b" }, one])]), { starts: 1, voices: 1 });
});

test("every place a burst or sound can be at is one the runtime places", () => {
  assert.deepEqual(PLACES.map((p) => p.id), ["me", "killed", "killer", "flag"]);
  for (const p of PLACES) {
    const named = p.id === "killed" || p.id === "killer"
      ? runtime.includes("where == 'killed' or where == 'killer'")
      : runtime.includes(`where == '${p.id}'`);
    assert.ok(named, `runtime.lua places ${p.id}`);
  }
  assert.match(runtime, /oss\.flags and oss\.flags\(\)/, "the flag comes from what the client draws");
});

test("soundKey: a short name for a sound's voice, the same for the same file", () => {
  assert.equal(soundKey("sounds/a.wav"), soundKey("sounds/a.wav"));
  assert.notEqual(soundKey("sounds/a.wav"), soundKey("sounds/b.wav"));
  assert.equal(soundKey(""), "sound:811c9dc5", "FNV-1a's offset basis for nothing");
  assert.equal(soundKey("a"), "sound:e40c292c", "FNV-1a of one byte");
  for (const p of ["sounds/a.wav", `sounds/${"x".repeat(500)}.wav`, `sounds/${"é".repeat(100)}.ogg`]) {
    const k = soundKey(p);
    assert.match(k, /^sound:[0-9a-f]{8}$/);
    // A key the rule check takes is one the client takes: 1 to 64 bytes.
    const d = { elements: [], counters: [], rules: [{ id: "r", when: "load", actions: [{ act: "sound", asset: p, key: k }] }] };
    assert.deepEqual(ruleProblems(d, { sounds: [p] }), []);
  }
});
