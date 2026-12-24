// The Timers tab of an arena's page (static/arena-timers.js, website#494, zone-link 0.32.0 "Owner
// timers"): the site's check of a timer list against the spec's vectors, the editor's cards (name,
// length, looks, place, team, what runs it, what it does when it runs out), Save with the zone's
// answer, the zone's refusals on the timer and field they name, and a read-only list while the
// zone's operator has timer changes off. Against a stub zone. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { El, tick } from "./dom.mjs";
import {
  zoneHasTimers, ownerTimers, timersMax, timersProblem, shapeProblem, withDefaults, lengthText, parseLength, lengthWords,
  idFor, toRows, toTimers, newRow, removeRow, timerRefusal, showTimers, TIMERS_OFF_NOTE, FIELD_WORDS,
} from "../../static/arena-timers.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };
const ON = { owner_writes: ["settings", "timers"] };
const vectors = JSON.parse(readFileSync(new URL("../vectors/zone-link/arena-timers.json", import.meta.url))).cases;

const WAVE = { id: "wave", label: "Next wave", seconds: 300, place: { anchor: "tc", dx: 0, dy: 40 }, look: "clock", colour: "#ffcc00", team: null, start: ["set"], stop: ["empty"], restart: ["end:wave"], on_end: [{ do: "banner", style: "alert", text: "Here they come" }] };

/** The tab's helpers, as my-arenas.js gives them, over the fake DOM. */
function kit() {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let n = 0;
  return {
    doc, el, id: (p) => `${p}-${++n}`,
    button: (words, cls = "btn") => { const b = el("button", cls, words); b.type = "button"; return b; },
    status: () => el("p", "formmsg"),
    say: (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; },
    refused: (r) => `refused: ${r.data?.error?.zone_code || r.status}`,
  };
}

/** A stub zone keeping one arena's timers. `refuse`: an op's refusal, [zone_code, detail]. */
function timerZone({ timers = [WAVE], refuse = {}, max = 8 } = {}) {
  let have = structuredClone(timers);
  const calls = [];
  const no = (zone_code, detail) => ({ ok: false, status: 409, error: { code: "zone_error" }, data: { error: { code: "zone_error", message: "", zone_code, ...(detail ? { detail } : {}) } } });
  const yes = (ok) => ({ ok: true, status: 200, data: { ok } });
  const answer = (op, a) => {
    if (refuse[op]) return no(...refuse[op]);
    if (op === "get_arena_timers") return yes({ arena: a.name, timers: have.map(withDefaults) });
    if (op === "set_arena_timers") {
      if (a.timers.length > max) return no("limit_reached", { limit: "timers" });
      have = structuredClone(a.timers);
      return yes({ arena: a.name, timers: have.map(withDefaults) });
    }
    return no("bad_request");
  };
  const ask = async (op, args) => { calls.push({ op, args: structuredClone(args) }); await tick(); return answer(op, args); };
  return { ask, calls, sets: () => calls.filter((c) => c.op === "set_arena_timers").map((c) => c.args.timers), have: () => have };
}

async function open({ policy = ON, write = true, zone = timerZone(), register } = {}) {
  const k = kit();
  const sec = k.el("div", "ma-part");
  const handle = await showTimers(sec, "duel-pit", { ...k, ask: zone.ask, policy, write, register });
  await settle();
  const cards = () => sec.all().filter((e) => e.tagName === "LI" && e.dataset.timer);
  const byLabel = (root, text) => {
    const l = root.all().find((e) => e.tagName === "LABEL" && e.textContent === text);
    return l ? root.all().find((e) => e.id === l.getAttribute("for")) : null;
  };
  const aria = (root, text) => root.all().find((e) => e.getAttribute("aria-label") === text) || null;
  const msg = () => sec.all().filter((e) => e.className === "formmsg").at(-1);
  const save = async () => { await sec.button("Save the timers").click(); await settle(); };
  return { sec, zone, handle, cards, byLabel, aria, msg, save, k };
}

/* ------------------------------------------------------------ pure parts */

test("the site checks a timer list as the zone does: every set_arena_timers vector that bad_request, the limit or bad_timer decides", () => {
  let n = 0;
  for (const c of vectors) {
    const req = c.input.request;
    if (!req || req.op !== "set_arena_timers") continue;
    const e = c.expect.ok.frames[0].error;
    let want;
    if (!e) want = null;
    else if (e.code === "bad_request") want = { shape: true };
    else if (e.code === "limit_reached" && e.limit === "timers") want = { limit: true };
    else if (e.code === "bad_timer") want = { index: e.index, field: e.field };
    else continue; // rights, state and the per-minute limit are the zone's to say
    n++;
    assert.deepEqual(timersProblem(req.args.timers, c.input.policy.timers_max ?? 8), want, c.id);
  }
  assert.equal(n, 44, "every such case is checked");
});

test("the zone's timers go into the editor and back unchanged: each answer's list round-trips", () => {
  let n = 0;
  for (const c of vectors) {
    const f = c.expect.ok.frames ? c.expect.ok.frames[0] : null;
    const list = f && f.ok && Array.isArray(f.ok.timers) ? f.ok.timers : null;
    if (!list || !list.length) continue;
    n++;
    assert.deepEqual(toTimers(toRows(list)), list, c.id);
  }
  assert.ok(n >= 5, `${n} answers with timers`);
});

test("the zone's switch, its limit, and the ops it knows", () => {
  assert.equal(ownerTimers(ON), true);
  assert.equal(ownerTimers({ owner_writes: ["settings"] }), false);
  assert.equal(ownerTimers(null), false);
  assert.equal(zoneHasTimers({ ops: ["zone_info", "get_arena_timers"] }), true);
  assert.equal(zoneHasTimers({ ops: ["zone_info"] }), false, "a zone older than 0.32.0");
  assert.equal(timersMax({}), 8);
  assert.equal(timersMax({ timers_max: 0 }), 0);
  assert.equal(timersMax({ timers_max: 16 }), 16);
  assert.equal(timersMax({ timers_max: 17 }), 8, "out of range: the default");
  assert.equal(timersMax({ timers_max: 2.5 }), 8);
});

test("lengths typed, shown and said; ids made from names", () => {
  assert.equal(parseLength("90"), 90);
  assert.equal(parseLength("5:00"), 300);
  assert.equal(parseLength(" 1:30:00 "), 5400);
  assert.ok(Number.isNaN(parseLength("5:60")));
  assert.ok(Number.isNaN(parseLength("1.5")));
  assert.ok(Number.isNaN(parseLength("")));
  assert.equal(lengthText(300), "5:00");
  assert.equal(lengthText(45), "0:45");
  assert.equal(lengthText(5400), "1:30:00");
  assert.equal(lengthWords(90), "90 seconds");
  assert.equal(lengthWords(300), "5 minutes");
  assert.equal(lengthWords(5430), "1 hour 30 minutes 30 seconds");
  assert.equal(lengthWords(NaN), "");
  assert.equal(idFor("Boss fight!", new Set()), "boss-fight");
  assert.equal(idFor("Boss fight", new Set(["boss-fight"])), "boss-fight-2");
  assert.equal(idFor("!!!", new Set()), "timer");
  assert.equal(idFor("x".repeat(40), new Set(["x".repeat(32)])), `${"x".repeat(30)}-2`);
  assert.equal(shapeProblem([{ id: "a", label: "A", seconds: 1, extra: 1 }]), true);
  // a name is at most 32 bytes of UTF-8, not characters
  const named = (label) => timersProblem([{ id: "a", label, seconds: 1 }]);
  assert.equal(named("x".repeat(32)), null);
  assert.deepEqual(named("x".repeat(33)), { index: 0, field: "label" });
  assert.deepEqual(named("é".repeat(17)), { index: 0, field: "label" }, "17 two-byte letters are 34 bytes");
});

test("a removed timer takes with it the triggers and steps of others that named it", () => {
  const rows = toRows([WAVE, { id: "boss", label: "Boss", seconds: 60, start: ["end:wave"], on_end: [{ do: "start", timer: "wave" }] }]);
  const gone = removeRow(rows, rows[0].key);
  assert.equal(gone, 2);
  assert.deepEqual(toTimers(rows), [{ id: "boss", label: "Boss", seconds: 60, place: { anchor: "tc", dx: 0, dy: 0 }, look: "clock", colour: "#ffffff", team: null, start: [], stop: [], restart: [], on_end: [] }]);
  assert.deepEqual(toTimers([newRow()]).map((t) => [t.id, t.start]), [["timer", ["set"]]], "a new timer starts when the timers are saved");
});

test("refusals in words: bad_timer names the timer and the field", () => {
  const r = (zone_code, detail) => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code, detail } } });
  assert.equal(timerRefusal(r("bad_timer", { index: 1, field: "seconds" }), ON, () => "x", ["Wave", "Boss"]), `Boss (timer 2): ${FIELD_WORDS.seconds}`);
  assert.equal(timerRefusal(r("bad_timer", { index: 0, field: "label" }), ON, () => "x", [""]), `Timer 1: ${FIELD_WORDS.label}`);
  assert.equal(timerRefusal(r("limit_reached", { limit: "timers" }), { timers_max: 1 }, () => "x"), "The arena can have at most 1 timer.");
  assert.equal(timerRefusal(r("limit_reached", { limit: "timers" }), { timers_max: 0 }, () => "x"), "This zone allows no timers in an arena.");
  assert.match(timerRefusal(r("limit_reached", { limit: "per_minute" }), ON, () => "x"), /a lot of changes in a minute/);
  assert.match(timerRefusal(r("forbidden"), ON, () => "x"), /doesn't let you change this arena's timers/);
  assert.match(timerRefusal(r("wrong_state"), ON, () => "x"), /not open now/);
  assert.equal(timerRefusal({ ok: false, error: { code: "network" }, data: null }, ON, () => "fallback"), "fallback");
});

/* ------------------------------------------------------------ the editor */

test("on: the arena's timers as cards, each said by name, length and look; reading writes nothing", async () => {
  const { sec, cards, byLabel, zone } = await open();
  assert.match(sec.textContent, /1 of the 8 timers the zone allows in an arena\./);
  assert.equal(cards().length, 1);
  assert.match(cards()[0].querySelector("summary").textContent, /^Next wave · 5 minutes · clock$/);
  assert.equal(byLabel(cards()[0], "Name").value, "Next wave");
  assert.equal(byLabel(cards()[0], "Length").value, "5:00");
  assert.equal(byLabel(cards()[0], "Colour").value, "#ffcc00");
  assert.equal(byLabel(cards()[0], "Nudge down").value, "40");
  assert.equal(byLabel(cards()[0], "When the last player leaves").value, "stop");
  assert.equal(byLabel(cards()[0], "When this timer runs out").value, "restart");
  assert.equal(byLabel(cards()[0], "When the first player enters the empty arena").value, "");
  assert.equal(zone.sets().length, 0);
});

test("Add a timer, name it, chain it to the first and give it a step; Save sends the whole list and the zone's answer is shown", async () => {
  const { sec, cards, byLabel, aria, msg, save, zone } = await open();
  await sec.button("Add a timer").click();
  const card = cards()[1];
  await byLabel(card, "Name").type_("Boss fight!");
  await byLabel(card, "Length").type_("1:30");
  const after = byLabel(card, "When Next wave runs out");
  after.value = "start";
  await after.fire("change");
  const set = byLabel(card, "When the timers are saved, and when the arena starts");
  set.value = "";
  await set.fire("change");
  await card.button("Add a step").click();
  const step = cards()[1];
  await aria(step, "Message, step 1").type_("Fight!");
  await save();
  assert.deepEqual(zone.sets(), [[
    WAVE,
    { id: "boss-fight", label: "Boss fight!", seconds: 90, place: { anchor: "tc", dx: 0, dy: 0 }, look: "clock", colour: "#ffffff", team: null, start: ["end:wave"], stop: [], restart: [], on_end: [{ do: "message", text: "Fight!" }] },
  ]]);
  assert.equal(msg().textContent, "Saved: 2 timers, in place now.");
  assert.match(sec.textContent, /2 of the 8 timers/);
  assert.equal(cards()[1].querySelector("summary").textContent, "Boss fight! · 90 seconds · clock");
});

test("a new timer's name shows at once in the others' triggers; renaming a saved one keeps its id", async () => {
  const { sec, cards, byLabel, save, zone } = await open();
  await sec.button("Add a timer").click();
  await byLabel(cards()[1], "Name").type_("Boss");
  assert.ok(byLabel(cards()[0], "When Boss runs out"), "the first timer's triggers name the new one");
  await byLabel(cards()[0], "Name").type_("Wave two");
  assert.ok(byLabel(cards()[1], "When Wave two runs out"));
  await save();
  assert.deepEqual(zone.sets()[0].map((t) => [t.id, t.label]), [["wave", "Wave two"], ["boss", "Boss"]]);
});

test("the site's own check stops a Save: the field is marked and focused, and the zone isn't asked", async () => {
  const { sec, cards, byLabel, msg, save, zone, k } = await open();
  await byLabel(cards()[0], "Length").type_("0:00");
  await save();
  assert.equal(zone.sets().length, 0);
  assert.equal(msg().textContent, `Next wave: ${FIELD_WORDS.seconds}`);
  assert.equal(cards()[0].className, "tm-card tm-bad");
  assert.ok(k.doc.focused === byLabel(cards()[0], "Length"), "the length box has the focus");
  assert.ok(cards()[0].querySelector("details").open, "the card is shown open");
  assert.match(cards()[0].textContent, /The length has to be from 1 second to 24 hours/, "said under the field, as a sentence");
  // fixed, it saves, and the mark goes
  await byLabel(cards()[0], "Length").type_("10:00");
  await save();
  assert.equal(zone.sets()[0][0].seconds, 600);
  assert.equal(cards()[0].className, "tm-card");
  assert.match(sec.textContent, /Saved: 1 timer, in place now\./);
});

test("the zone's bad_timer is shown on the timer and field it names", async () => {
  const zone = timerZone({ refuse: { set_arena_timers: ["bad_timer", { index: 0, field: "colour" }] } });
  const { cards, byLabel, msg, save, k } = await open({ zone });
  await save();
  assert.equal(msg().textContent, `Next wave (timer 1): ${FIELD_WORDS.colour}`);
  assert.equal(cards()[0].className, "tm-card tm-bad");
  assert.ok(k.doc.focused === byLabel(cards()[0], "Colour"), "the colour has the focus");
});

test("Remove and Move: the order sent follows, and a removed timer's triggers go from the others", async () => {
  const boss = { id: "boss", label: "Boss", seconds: 60, start: ["end:wave"], on_end: [{ do: "start", timer: "wave" }] };
  const { sec, cards, save, zone, msg } = await open({ zone: timerZone({ timers: [WAVE, boss] }) });
  await cards()[1].button("Move up").click();
  assert.equal(cards()[0].querySelector("summary").textContent, "Boss · 60 seconds · clock");
  await save();
  assert.deepEqual(zone.sets()[0].map((t) => t.id), ["boss", "wave"]);
  await cards()[1].button("Remove the timer").click();
  assert.equal(msg().textContent, "Next wave is taken out, with 2 triggers or steps of other timers that named it. Save to put this into effect.");
  await save();
  assert.deepEqual(zone.sets()[1], [{ id: "boss", label: "Boss", seconds: 60, place: { anchor: "tc", dx: 0, dy: 0 }, look: "clock", colour: "#ffffff", team: null, start: [], stop: [], restart: [], on_end: [] }]);
  assert.match(sec.textContent, /The arena has no timers\.|1 of the 8/);
});

test("the place, look, team and the steps' kinds are sent as picked", async () => {
  const { cards, byLabel, aria, save, zone } = await open();
  const c = cards()[0];
  const pick = async (node, v) => { node.value = v; await node.fire("change"); };
  await pick(byLabel(c, "Where on the screen"), "br");
  await byLabel(c, "Nudge right").type_("-20");
  await pick(byLabel(c, "Looks"), "bar");
  await byLabel(c, "Only for team").type_("1");
  await pick(aria(c, "What happens, step 1"), "start");
  await cards()[0].button("Add a step").click();
  await pick(aria(cards()[0], "What happens, step 2"), "reset_flags");
  await save();
  const t = zone.sets()[0][0];
  assert.deepEqual(t.place, { anchor: "br", dx: -20, dy: 40 });
  assert.equal(t.look, "bar");
  assert.equal(t.team, 1);
  assert.deepEqual(t.on_end, [{ do: "start", timer: "wave" }, { do: "reset_flags" }]);
});

test("off: the note says the zone doesn't let owners do this; the timers are read, and nothing can be changed", async () => {
  const { sec, cards, byLabel, zone } = await open({ write: false, policy: { owner_writes: ["settings"] } });
  assert.match(sec.textContent, new RegExp(TIMERS_OFF_NOTE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(sec.textContent, /This zone doesn't let owners do this/);
  assert.equal(sec.button("Save the timers"), null);
  assert.equal(sec.button("Add a timer"), null);
  assert.equal(cards()[0].button("Remove the timer"), null);
  assert.equal(byLabel(cards()[0], "Name").disabled, true);
  assert.equal(byLabel(cards()[0], "When the last player leaves").disabled, true);
  assert.deepEqual(zone.calls.map((c) => c.op), ["get_arena_timers"]);
});

test("the zone's limit: Add stops at it, and a zone allowing none says so", async () => {
  const one = await open({ policy: { ...ON, timers_max: 1 } });
  assert.match(one.sec.textContent, /1 of the 1 timer the zone allows/);
  assert.equal(one.sec.button("Add a timer").disabled, true);
  const none = await open({ policy: { ...ON, timers_max: 0 }, zone: timerZone({ timers: [] }) });
  assert.match(none.sec.textContent, /This zone allows no timers in an arena\./);
  assert.match(none.sec.textContent, /The arena has no timers\./);
});

test("a refused read is said in words, and nothing else is drawn", async () => {
  const { sec } = await open({ zone: timerZone({ refuse: { get_arena_timers: ["forbidden"] } }) });
  assert.match(sec.textContent, /doesn't let you change this arena's timers/);
  assert.equal(sec.button("Save the timers"), null);
});

test("text from the zone is text: a label with markup shows as typed", async () => {
  const { cards, byLabel } = await open({ zone: timerZone({ timers: [{ ...WAVE, label: "<b>x</b>" }] }) });
  const sum = cards()[0].querySelector("summary");
  assert.match(sum.textContent, /^<b>x<\/b> · /);
  assert.equal(sum.all().filter((e) => e.tagName === "B").length, 0);
  assert.equal(byLabel(cards()[0], "Name").value, "<b>x</b>");
});

test("the handle: registered at once, dirty after an edit, clean again after a Save", async () => {
  const seen = [];
  const zone = timerZone();
  const k = kit();
  const sec = k.el("div");
  const shown = showTimers(sec, "duel-pit", { ...k, ask: zone.ask, policy: ON, write: true, register: (h) => seen.push(h) });
  assert.equal(seen.length, 1, "before any answer");
  await shown;
  await settle();
  const h = seen[0];
  assert.equal(h.dirty(), false);
  const name = sec.all().find((e) => e.tagName === "INPUT" && e.value === "Next wave");
  await name.type_("Wave");
  assert.equal(h.dirty(), true);
  await sec.button("Save the timers").click();
  await settle();
  assert.equal(h.dirty(), false);
  assert.equal(h.what, "The timers");
});

test("a stored timer naming one the arena no longer has keeps it, shown as naming no timer; the check asks to clear it before a Save", async () => {
  const odd = { ...WAVE, restart: ["end:gate-2"], on_end: [{ do: "start", timer: "gate-2" }] };
  const { cards, byLabel, aria, msg, save, zone } = await open({ zone: timerZone({ timers: [odd] }) });
  const t = byLabel(cards()[0], "When gate-2 runs out (no timer here has that id)");
  assert.equal(t.value, "restart");
  const pick = aria(cards()[0], "Timer to start, step 1");
  assert.equal(pick.value, "raw:gate-2");
  assert.match(pick.textContent, /gate-2 \(no timer here has that id\)/);
  await save();
  assert.equal(zone.sets().length, 0, "the zone would refuse it too");
  assert.equal(msg().textContent, `Next wave: ${FIELD_WORDS.restart}`);
  const t2 = byLabel(cards()[0], "When gate-2 runs out (no timer here has that id)");
  t2.value = "";
  await t2.fire("change");
  const p2 = aria(cards()[0], "Timer to start, step 1");
  p2.value = cards()[0].dataset.timer;
  await p2.fire("change");
  await save();
  assert.deepEqual(zone.sets()[0][0].restart, []);
  assert.deepEqual(zone.sets()[0][0].on_end, [{ do: "start", timer: "wave" }]);
});

/* ------------------------------------------------------------ website#511: the #510 review */

test("while a Save is asked nothing can be edited, so no edit is lost under the zone's answer; after it, all can again", async () => {
  const zone = timerZone();
  let release;
  const held = new Promise((r) => { release = r; });
  const ask = zone.ask;
  zone.ask = async (op, args) => { if (op === "set_arena_timers") await held; return ask(op, args); };
  const { sec, cards, byLabel } = await open({ zone });
  const controls = () => ["INPUT", "SELECT", "BUTTON"].flatMap((t) => sec.all().filter((e) => e.tagName === t));
  const saving = sec.button("Save the timers").click();
  await settle(5);
  assert.ok(controls().length > 10);
  assert.deepEqual(controls().filter((c) => !c.disabled).map((c) => c.textContent || c.getAttribute("aria-label") || c.id), [], "every control is locked");
  release();
  await saving;
  await settle();
  assert.equal(byLabel(cards()[0], "Name").disabled, false);
  assert.equal(sec.button("Add a timer").disabled, false);
  assert.equal(sec.button("Save the timers").disabled, false);
});

test("a team or nudge typed as text that isn't a whole number is refused, not saved as empty, and stays shown to correct", async () => {
  const { cards, byLabel, msg, save, zone } = await open();
  const team = byLabel(cards()[0], "Only for team");
  assert.equal(team.type, "text", "a browser's number box would read \"4e\" as empty");
  await team.type_("4e");
  await save();
  assert.equal(zone.sets().length, 0, "the zone isn't asked");
  assert.equal(msg().textContent, `Next wave: ${FIELD_WORDS.team}`);
  assert.ok(cards()[0].className.includes("tm-bad"));
  assert.equal(byLabel(cards()[0], "Only for team").value, "4e", "the redrawn box shows what was typed");
  for (const odd of ["1e2", "0x10", "2.5", " 7 x"]) {
    await byLabel(cards()[0], "Only for team").type_(odd);
    await save();
    assert.equal(zone.sets().length, 0, `${odd} isn't a freq`);
  }
  await byLabel(cards()[0], "Only for team").type_(" 7 ");
  await save();
  assert.equal(zone.sets()[0][0].team, 7);
  await byLabel(cards()[0], "Only for team").type_("");
  await byLabel(cards()[0], "Nudge right").type_("-0x5");
  await save();
  assert.equal(zone.sets().length, 1);
  assert.equal(msg().textContent, `Next wave: ${FIELD_WORDS.place}`);
  await byLabel(cards()[0], "Nudge right").type_("-5");
  await save();
  assert.deepEqual([zone.sets()[1][0].team, zone.sets()[1][0].place.dx], [null, -5], "emptied: everyone");
});

test("a new timer's id is never one that a kept reference to a missing timer names, in a trigger or a step", () => {
  const odd = { ...WAVE, restart: ["end:gate-2"], on_end: [{ do: "start", timer: "gate-3" }] };
  const rows = toRows([odd]);
  rows.push({ ...newRow(), label: "Gate 2" }, { ...newRow(), label: "Gate 3" });
  const out = toTimers(rows);
  assert.deepEqual(out.map((t) => t.id), ["wave", "gate-2-2", "gate-3-2"]);
  assert.deepEqual(out[0].restart, ["end:gate-2"], "the reference still names no timer, as stored");
  assert.deepEqual(out[0].on_end, [{ do: "start", timer: "gate-3" }]);
});

test("a step's timer to start is named as the timer is now: renamed, the option says the new name", async () => {
  const { sec, cards, byLabel, aria } = await open();
  await sec.button("Add a timer").click();
  await byLabel(cards()[1], "Name").type_("Boss");
  await cards()[0].button("Add a step").click();
  const kind = aria(cards()[0], "What happens, step 2");
  kind.value = "start";
  await kind.fire("change");
  const pick = () => aria(cards()[0], "Timer to start, step 2");
  assert.deepEqual(pick().children.map((o) => o.textContent), ["This timer again", "Boss"]);
  await byLabel(cards()[1], "Name").type_("Boss fight");
  assert.deepEqual(pick().children.map((o) => o.textContent), ["This timer again", "Boss fight"], "no redraw needed");
  await byLabel(cards()[1], "Name").type_("");
  assert.deepEqual(pick().children.map((o) => o.textContent), ["This timer again", "Timer 2"]);
});

test("a redraw keeps the focus: on a step's kind, on a new step, after a removed step, on a moved timer's button, and next to a removed timer", async () => {
  const { sec, cards, aria, k } = await open({ zone: timerZone({ timers: [WAVE, { ...WAVE, id: "gate", label: "Gate", on_end: [] }] }) });
  const focused = () => k.doc.activeElement;
  // the kind of step 1, changed: its redrawn select has the focus
  const kind = aria(cards()[0], "What happens, step 1");
  kind.focus();
  kind.value = "message";
  await kind.fire("change");
  assert.ok(focused() === aria(cards()[0], "What happens, step 1") && focused() !== kind, "the new select, not the old one");
  // Add a step: on to the new step's kind
  await cards()[0].button("Add a step").click();
  assert.ok(focused() === aria(cards()[0], "What happens, step 2"));
  // Remove step 2: on to step 1's Remove
  const rm2 = aria(cards()[0], "Remove step 2");
  rm2.focus();
  await rm2.click();
  assert.ok(focused() === aria(cards()[0], "Remove step 1"));
  // Remove the only step: on to Add a step
  await aria(cards()[0], "Remove step 1").click();
  assert.ok(focused() === cards()[0].button("Add a step"));
  // Move down: the focus goes with the timer; it is last now, so on its Move up
  const down = cards()[0].button("Move down");
  down.focus();
  await down.click();
  assert.equal(cards()[1].dataset.timer, focused().tmAt.key);
  assert.ok(focused() === cards()[1].button("Move up"));
  // Move up: first again, and Move up can't move it, so Move down
  await focused().click();
  assert.ok(focused() === cards()[0].button("Move down"));
  // Remove the timer: on the summary of the one after it
  const keep = cards()[1].dataset.timer;
  const rm = cards()[0].button("Remove the timer");
  rm.focus();
  await rm.click();
  assert.ok(focused() === cards()[0].querySelector("summary") && cards()[0].dataset.timer === keep);
  // the last one too: on Add a timer
  await cards()[0].button("Remove the timer").click();
  assert.ok(focused() === sec.button("Add a timer"));
});

test("a name, message or banner text of spaces alone is refused, as no name or text (subspace-extensions#389)", async () => {
  const { cards, byLabel, aria, msg, save, zone } = await open();
  await byLabel(cards()[0], "Name").type_("   ");
  await save();
  assert.equal(zone.sets().length, 0);
  assert.match(msg().textContent, /not only spaces/);
  await byLabel(cards()[0], "Name").type_("Next wave");
  await aria(cards()[0], "Banner text, step 1").type_("  ");
  await save();
  assert.equal(zone.sets().length, 0);
  assert.match(msg().textContent, /neither only spaces/);
});

test("text that isn't a number in an empty team box is unsaved work, though it sends as an empty one would", async () => {
  const { handle, cards, byLabel } = await open();
  assert.equal(handle.dirty(), false);
  await byLabel(cards()[0], "Only for team").type_("abc");
  assert.equal(handle.dirty(), true);
  await byLabel(cards()[0], "Only for team").type_("");
  assert.equal(handle.dirty(), false);
  await byLabel(cards()[0], "Nudge right").type_("x");
  assert.equal(handle.dirty(), true);
});

test("after a Save the focus is back on Save; a refusal naming a field moves it there", async () => {
  const zone = timerZone();
  let release;
  const held = new Promise((r) => { release = r; });
  const ask = zone.ask;
  zone.ask = async (op, args) => { if (op === "set_arena_timers") await held; return ask(op, args); };
  const { sec, cards, byLabel, save, k } = await open({ zone });
  const btn = () => sec.button("Save the timers");
  btn().focus();
  const saving = btn().click();
  await settle(5);
  k.doc.activeElement = k.doc.focused = null; // a browser takes the focus off a button it disables
  release();
  await saving;
  await settle();
  assert.ok(k.doc.activeElement === btn(), "saved: on Save");
  await byLabel(cards()[0], "Length").type_("0");
  btn().focus();
  await save();
  assert.ok(k.doc.activeElement === byLabel(cards()[0], "Length"), "refused: on the field");
});
