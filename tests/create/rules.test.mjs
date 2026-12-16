import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MOMENTS, ACTIONS, KEYS, CATALOGUE, BURSTS, burstLook, parseMoment, momentId, momentOf, ruleTitle,
  ruleProblems, neverShown, newRule, newAction, trySteps, actionKind, MAX_WITHIN,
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
  const heads = new Set(["me", "streak", "arena", "scores", "counter", "vars", "chain"]);
  for (const h of heads) assert.ok(runtime.includes(`head == '${h}'`), `the runtime fills {${h}}`);
  for (const c of CATALOGUE.filter((x) => x.token)) {
    const head = c.token.slice(1).split(/[.:}]/)[0];
    assert.ok(heads.has(head), c.token);
    assert.ok(c.where.length > 10, `${c.token} says where it's shown`);
  }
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
  assert.match(help("kill.mine"), /Your death ends it/);
  for (const m of MOMENTS) if (m.chainHelp) assert.ok(m.chain, `${m.id} has chain help but can't count in a row`);
});
