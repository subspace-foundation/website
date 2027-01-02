// node --test tests/gamemode   (no packages needed). The game mode editor (website#339): making a
// mode, the locked settings, and Apply through the zone, on the zones tests' small DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { page, tick } from "../zones/dom.mjs";
import * as E from "../../static/gamemode-editor.js";
import { intended } from "../../static/gamemode-locks.js";
import * as A from "../../static/gamemode-armory.js";

function store(initial = null, { refuse = false } = {}) {
  const m = new Map(initial ? [[E.STORE_KEY, JSON.stringify(initial)]] : []);
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (refuse) throw new Error("full"); m.set(k, v); }, map: m };
}

const int = (min, max) => ({ type: "int", min, max });
const OFFERED = [
  { section: "Team", key: "DesiredTeams", type: int(1, 8), value: "1" },
  { section: "Warbird", key: "MaximumSpeed", type: int(0, 5000), value: "3250" },
];

function mount({ settings = OFFERED, all = false, storage = store(), answers = {}, extra = {} } = {}) {
  const { doc } = page();
  globalThis.document = doc;
  const box = doc.createElement("div");
  const calls = [];
  const ask = async (op, args) => {
    calls.push({ op, args: JSON.parse(JSON.stringify(args)) });
    const a = answers[args.dry_run ? "dry" : "write"];
    if (typeof a === "function") return a(args);
    if (a !== undefined) return a;
    return args.dry_run
      ? { ok: true, data: { ok: { changes: args.changes.map((c) => ({ section: c.section, key: c.key, from: null, to: c.value })), refused: [] } } }
      : { ok: true, data: { ok: { settings: args.changes } } };
  };
  const ed = E.showGameModeEditor(box, { arena: "Duel", settings: () => settings, all, ask, storage, timersHref: "/my-arenas/#tab=timers", ...extra });
  return { box, calls, storage, ed };
}

async function makeCtf(box, name = "My CTF") {
  await box.button("Make a game mode").click();
  await box.byText("Classic CTF").parent.click();
  await box.button("Yes, walk me through it").click();
  const input = box.querySelector(".gm-name");
  input.value = name;
  await box.button("Make it").click();
}

test("a new mode starts from a starting point, asks first time, and is kept in this browser", async () => {
  const { box, storage } = mount();
  assert.ok(box.button("Make a game mode"));
  await makeCtf(box);
  const kept = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.equal(kept.length, 1);
  assert.equal(kept[0].name, "My CTF");
  assert.equal(kept[0].data.wizard.template, "ctf");
  assert.equal(kept[0].data.wizard.experience, "first");
  assert.equal(kept[0].data.game.objective, "ctf");
  // walked through one step at a time: the first step is the objective
  assert.ok(box.button("1 Objective"));
  assert.ok(box.button("Next: Teams"));
});

test("modes kept earlier open again, the first one shown", async () => {
  const data = E.newData("rabbit", "expert");
  const { box } = mount({ storage: store([{ id: "a1", name: "Bunny", data }]) });
  assert.equal(box.querySelector(".gm-pick").value, "a1");
  assert.ok(box.button("Objective"), "as tabs");
});

test("a value the zone doesn't offer is shown locked with the reason, never left out", async () => {
  const { box } = mount();
  await makeCtf(box);
  await box.button("Next: Teams").click();
  const changes = box.querySelector(".gm-changes");
  assert.ok(changes, "the Teams panel lists what it changes");
  assert.match(changes.textContent, /Team:DesiredTeams = 2(?! \(locked)/);
  assert.match(changes.textContent, /Team:MaxPerTeam = \d+ \(locked: this zone doesn't let arena owners set it\)/);
  assert.match(box.querySelector(".gm-foot").textContent, /locked here/);
});

test("a panel whose every setting is locked says so", async () => {
  const { box } = mount({ settings: [] });
  await makeCtf(box);
  await box.button("Next: Teams").click();
  assert.match(box.querySelector(".gm-lock").textContent, /^Locked: Duel's zone doesn't let arena owners set what this panel sets/);
});

test("fine-tuning a ship: an offered setting is editable, a locked one disabled with its reason", async () => {
  const { box } = mount();
  await makeCtf(box);
  for (let i = 0; i < 5; i++) await box.button(box.querySelector(".gm-nav").children[1]._text).click(); // to Ships
  assert.ok(box.querySelector(".gm-shipcards"), "on the Ships step");
  await box.all().filter((e) => e.tagName === "BUTTON" && e._text === "Fine-tune")[0].click();
  const rows = box.querySelectorAll(".gm-row");
  const speed = rows.find((r) => r.children[0]._text.startsWith("Max Speed"));
  const thrust = rows.find((r) => r.children[0]._text.startsWith("Max Thrust"));
  assert.equal(speed.children[1].disabled, false);
  assert.equal(thrust.children[1].disabled, true);
  assert.equal(thrust.children[1].getAttribute("title"), "Locked: this zone doesn't let arena owners set it");
  assert.match(thrust.className, /gm-locked/);
  assert.match(box.querySelector(".gm-drawer").textContent, /Faint rows are locked: Duel's zone doesn't let arena owners set them/);
});

test("Escort is a bundle here: its card is disabled and says where to add it", async () => {
  const { box } = mount();
  await makeCtf(box);
  const card = box.byText("Escort");
  assert.ok(card, "the Escort card is shown");
  assert.equal(card.parent.disabled, true);
  assert.match(card.parent.textContent, /bundle on this zone/);
});

test("Apply previews with a dry run, then writes only what the zone offers, locked values never sent", async () => {
  const { box, calls } = mount();
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, "set_arena_settings");
  assert.equal(calls[0].args.dry_run, true);
  assert.equal(calls[0].args.name, "Duel");
  const sent = calls[0].args.changes.map((c) => `${c.section}:${c.key}`).sort();
  assert.deepEqual(sent, ["Team:DesiredTeams"], "Warbird:MaximumSpeed is already 3250, the rest are locked");
  assert.match(box.querySelector(".gm-preview").textContent, /What would change in Duel:/);
  await box.button("Apply 1 change").click();
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].args.dry_run, undefined);
  assert.deepEqual(calls[1].args.changes, [{ section: "Team", key: "DesiredTeams", value: "2" }]);
  assert.match(box.querySelector(".gm-msg").textContent, /^Applied My CTF to Duel: 1 setting changed\. \d+ settings stay as they are/);
});

test("with OwnerSettings all, Apply writes every value in batches of 64", async () => {
  const { box, calls } = mount({ settings: [], all: true });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  const n = Object.keys(intended(E.newData("ctf", "first"))).filter((k) => !k.startsWith("GameMode:")).length;
  const dry = calls.filter((c) => c.args.dry_run);
  assert.equal(dry.length, Math.ceil(n / 64));
  assert.ok(dry.every((c) => c.args.changes.length <= 64));
  await box.button(`Apply ${n} changes`).click();
  await tick();
  const writes = calls.filter((c) => !c.args.dry_run);
  assert.equal(writes.reduce((a, c) => a + c.args.changes.length, 0), n);
});

test("a zone's refusal in the dry run stops before anything is written", async () => {
  const { box, calls } = mount({ answers: { dry: { ok: false, error: { code: "zone_error", message: "Not now." } } } });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  assert.equal(calls.length, 1);
  assert.match(box.querySelector(".gm-preview").textContent, /The zone refused: Not now\./);
  assert.equal(box.button("Apply 1 change"), null);
});

test("nothing to apply when the arena has every offered value already", async () => {
  const { box, calls } = mount({ settings: [{ section: "Team", key: "DesiredTeams", type: int(1, 8), value: "2" }] });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  assert.equal(calls.length, 0);
  assert.match(box.querySelector(".gm-preview").textContent, /nothing to apply/);
});

test("rename, duplicate and delete work on the browser's list", async () => {
  const { box, storage } = mount();
  await makeCtf(box);
  await box.button("Rename").click();
  box.querySelector(".gm-name").value = "Flags!";
  await box.button("Rename").click();
  await box.button("Duplicate").click();
  let kept = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.deepEqual(kept.map((m) => m.name), ["Flags! (copy)", "Flags!"]);
  await box.button("Delete").click();
  await box.button("Delete").click();
  kept = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.deepEqual(kept.map((m) => m.name), ["Flags!"]);
});

test("a browser that won't keep the mode says so, and the mode stays on the page", async () => {
  const { box } = mount({ storage: store(null, { refuse: true }) });
  await makeCtf(box);
  assert.match(box.querySelector(".gm-msg").textContent, /^Not kept: this browser won't keep it/);
  assert.ok(box.button("1 Objective"));
});

test("at most MAX_MODES modes", async () => {
  const full = Array.from({ length: E.MAX_MODES }, (_, i) => ({ id: `m${i}`, name: `M${i}`, data: E.newData("blank", "expert") }));
  const { box } = mount({ storage: store(full) });
  const pick = box.querySelector(".gm-pick");
  pick.value = "new";
  await pick.fire("change");
  assert.match(box.querySelector(".gm-msg").textContent, new RegExp(`^You have ${E.MAX_MODES} game modes`));
});

test("Timers lead to the arena's Timers tab; Graphics is locked and says why", async () => {
  const { box } = mount();
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Timers").click();
  assert.equal(box.link("Open Duel's timers").href, "/my-arenas/#tab=timers");
  await box.button("Graphics").click();
  assert.match(box.querySelector(".gm-lock").textContent, /^Locked: on this zone a game mode's pictures/);
});

test("pure parts: names, kept modes and steps", () => {
  assert.equal(E.cleanName("  a\u0007b  "), "ab");
  assert.equal(E.cleanName("x".repeat(60)).length, E.NAME_CHARS);
  assert.deepEqual(E.loadModes(store()), []);
  assert.deepEqual(E.loadModes({ getItem: () => "not json" }), []);
  assert.deepEqual(E.loadModes({ getItem: () => JSON.stringify([{ id: 1, name: "x", data: {} }]) }), [], "a bad entry is not opened");
  assert.ok(!E.steps(E.newData("blank", "first").game).includes("flags"), "a plain fight has no flags step");
  assert.ok(E.steps(E.newData("powerball", "first").game).includes("flags"));
});

test("the wizard's mode step ends with Make your own when the page offers the editor", async () => {
  const { showModeWizard, OWN } = await import("../../static/mode-wizard.js");
  const { doc } = page();
  globalThis.document = doc;
  const el = (tag, cls = "", text = "") => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const button = (text, cls = "btn") => { const b = el("button", cls, text); b.type = "button"; return b; };
  const say = (node, text) => { node.textContent = text; };
  const entries = [{ id: "foundation.duel", name: "Duel", summary: "One on one." }];
  const show = async (extra) => {
    const box = el("div");
    showModeWizard(box, { el, button, say, msg: el("p"), arena: "Duel", entries, fieldsOf: () => [], fieldsForm: () => el("form"), ...extra });
    await box.all().find((e) => e.tagName === "BUTTON" && e.className.includes("mw-how-btn") && e._text === "Yes").click();
    return box;
  };
  let opened = 0;
  const box = await show({ makeOwn: () => { opened++; } });
  const own = box.all().find((e) => e.tagName === "BUTTON" && e.className.includes("mw-own"));
  assert.ok(own, "the card is there");
  assert.equal(own.getAttribute("aria-label"), `${OWN.name}: ${OWN.line}`);
  await own.click();
  assert.equal(opened, 1);
  const plain = await show({});
  assert.equal(plain.all().find((e) => e.className.includes("mw-own")), undefined, "no card without the editor");
});

/* ------------------------------------------------------------ review fixes (website#577) */

const ctfDuel = { section: "Team", key: "DesiredTeams", type: int(1, 8), value: "1" };
const applyButton = (box) => box.all().find((e) => e.tagName === "BUTTON" && /^Apply \d+ changes?$/.test(e._text));

test("an edit after the preview closes it, so Apply can't write the old plan", async () => {
  const { box, calls } = mount();
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  assert.ok(box.button("Apply 1 change"));
  await box.button("Teams").click();
  await box.button("3").click();
  await tick();
  assert.equal(box.querySelector(".gm-preview"), null, "the preview is gone");
  assert.equal(applyButton(box), undefined);
  await box.button("Apply to Duel…").click();
  await tick();
  const dry = calls.filter((c) => c.args.dry_run);
  assert.deepEqual(dry.at(-1).args.changes, [{ section: "Team", key: "DesiredTeams", value: "3" }], "the new plan");
});

test("an edit during the dry run stops it: no Apply for the old plan", async () => {
  let release;
  const { box, calls } = mount({ answers: { dry: (args) => new Promise((ok) => { release = () => ok({ ok: true, data: { ok: { changes: args.changes.map((c) => ({ ...c, from: "1", to: c.value })), refused: [] } } }); }) } });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  const asking = box.button("Apply to Duel…").click(); // settles only once the dry run answers
  await tick();
  assert.match(box.textContent, /Asking the zone what would change/);
  await box.button("Teams").click();
  await box.button("3").click();
  release();
  await asking;
  await tick();
  assert.equal(box.querySelector(".gm-preview"), null);
  assert.equal(applyButton(box), undefined);
  assert.equal(calls.filter((c) => !c.args.dry_run).length, 0, "nothing written");
});

test("what the dry run says the zone would refuse is left out, and the rest can still be applied", async () => {
  const settings = [ctfDuel, { section: "Team", key: "MaxPerTeam", type: int(1, 50), value: "1" }];
  const { box, calls } = mount({ settings, answers: { dry: (args) => ({ ok: true, data: { ok: {
    changes: args.changes.filter((c) => c.key !== "MaxPerTeam").map((c) => ({ ...c, from: "1", to: c.value })),
    refused: [{ section: "Team", key: "MaxPerTeam", code: "bad_value" }] } } }) } });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  assert.match(box.querySelector(".gm-preview").textContent, /The zone would refuse 1 of these, so it is left out: the other 1 can still be applied\./);
  await box.button("Apply 1 change").click();
  await tick();
  const writes = calls.filter((c) => !c.args.dry_run);
  assert.deepEqual(writes.map((c) => c.args.changes.map((x) => x.key)), [["DesiredTeams"]], "MaxPerTeam never sent");
  assert.match(box.querySelector(".gm-msg").textContent, /1 setting changed\. 1 the zone would refuse was left out\./, "the count left out is said again");
});

test("when every change would be refused, no Apply is offered", async () => {
  const { box } = mount({ answers: { dry: (args) => ({ ok: true, data: { ok: { changes: [], refused: args.changes.map((c) => ({ section: c.section, key: c.key, code: "forbidden" })) } } }) } });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  assert.match(box.querySelector(".gm-preview").textContent, /so it is left out\./);
  assert.equal(applyButton(box), undefined);
  assert.ok(box.button("Cancel"));
});

test("a write that stops partway still tells the page what the earlier batches set", async () => {
  let n = 0;
  const applied = [];
  const { box, calls } = mount({ settings: [], all: true, extra: { onApplied: (w) => applied.push(w) },
    answers: { write: (args) => (++n === 1 ? { ok: true, data: { ok: { settings: args.changes } } } : { ok: false, error: { code: "zone_error", message: "Too many writes." } }) } });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  await applyButton(box).click();
  await tick();
  const first = calls.filter((c) => !c.args.dry_run)[0].args.changes;
  assert.equal(applied.length, 1);
  assert.deepEqual(applied[0], first, "the first batch, as the zone set it");
  assert.match(box.querySelector(".gm-msg").textContent, /^64 settings were applied, then the zone refused: Too many writes\./);
});

test("under OwnerSettings all the preview says how many writes, and warns past the zone's WritesPerMinute", async () => {
  const { box } = mount({ settings: [], all: true, extra: { writesPerMinute: 1 } });
  await makeCtf(box);
  await box.button("Show as tabs").click();
  await box.button("Apply to Duel…").click();
  await tick();
  assert.match(box.querySelector(".gm-preview").textContent, /Applying takes \d+ writes, more than the 1 a minute this zone allows: it would stop partway, with the first 1 applied\./);
  const calm = mount({ settings: [], all: true, extra: { writesPerMinute: 20 } });
  await makeCtf(calm.box);
  await calm.box.button("Show as tabs").click();
  await calm.box.button("Apply to Duel…").click();
  await tick();
  assert.match(calm.box.querySelector(".gm-preview").textContent, /Applying takes \d+ writes \(at most 64 settings each\)\./);
});

test("kept modes that can't be read are never written over", async () => {
  for (const raw of ["{not json", JSON.stringify({ modes: [] }), JSON.stringify("x")]) {
    const s = store();
    s.map.set(E.STORE_KEY, raw);
    assert.deepEqual(E.readModes(s), { modes: [], readable: false, other: [] });
    const { box } = mount({ storage: s });
    await makeCtf(box);
    assert.equal(s.map.get(E.STORE_KEY), raw, "left as it was");
    assert.match(box.querySelector(".gm-msg").textContent, /couldn't be read, so they aren't written over/);
    assert.ok(box.button("Rename"), "the mode is still on the page");
  }
  assert.deepEqual(E.readModes(store()), { modes: [], readable: true, other: [] }, "nothing kept is fine");
  const throws = { getItem: () => { throw new Error("denied"); }, setItem: () => {} };
  assert.equal(E.readModes(throws).readable, false);
});

test("Powerball's goal layout is locked: never sent, with the reason", async () => {
  const { box, calls } = mount({ settings: [ctfDuel, { section: "Soccer", key: "Mode", type: { type: "text" }, value: null }], all: true });
  await box.button("Make a game mode").click();
  await box.byText("Powerball").parent.click();
  await box.button("I know what I'm doing").click();
  box.querySelector(".gm-name").value = "Ball";
  await box.button("Make it").click();
  await box.button("Flags / ball").click();
  const layout = box.all().find((e) => e.tagName === "BUTTON" && e._text === "Left vs right");
  assert.ok(layout, "the layout buttons are shown");
  assert.equal(layout.disabled, true);
  assert.match(box.textContent, /Locked: the server and the clients read which goal is whose differently until oss-server#572/);
  await box.button("Apply to Duel…").click();
  await tick();
  assert.ok(calls.length > 0);
  for (const c of calls) assert.ok(!c.args.changes.some((x) => /^soccer$/i.test(x.section) && /^mode$/i.test(x.key)), "no Soccer:Mode");
});

test("the map check says what the objective lacks on the arena's map, as the Dare zone's editor did", async () => {
  const flag = (x, y) => ((170 << 24) | (y << 12) | x) >>> 0;
  const goal = (x, y) => ((172 << 24) | (y << 12) | x) >>> 0;
  assert.deepEqual(E.mapFacts([flag(3, 4), goal(1, 1), goal(2, 2), 0x01001001], []), { flags: 1, goals: 2, flagTiles: [[3, 4]], labels: [] });
  const ctf = E.newData("ctf", "first").game;
  const none = E.mapCheck(ctf, E.mapFacts([], []), "Duel");
  assert.equal(none.warn, true);
  assert.match(none.text, /Capture the flag needs a base and a flag spot for Red, a base and a flag spot for Blue\./);
  const labels = [
    { kind: "base", team: 0, x: 10, y: 10, w: 5, h: 5 }, { kind: "base", team: 1, x: 900, y: 900, w: 5, h: 5 },
    { kind: "flagspot", team: 0, x: 12, y: 12 }, { kind: "flagspot", team: 1, x: 902, y: 902 },
  ];
  assert.deepEqual(E.mapCheck(ctf, E.mapFacts([], labels), "Duel"), { warn: false, text: "Your map has 2 bases and 2 flag spots." });
  const turf = E.newData("turf", "first").game;
  assert.deepEqual(E.mapCheck(turf, E.mapFacts([], []), "Duel"), { warn: true, text: "Turf needs flags on the map, and Duel's map has none." });
  const ball = E.newData("powerball", "first").game;
  assert.match(E.mapCheck(ball, E.mapFacts([], []), "Duel").text, /Powerball needs goals on the map/);
  assert.equal(E.mapCheck(ctf, null, "Duel"), null, "no check while the map is unread");

  const { box } = mount({ extra: { map: async () => ({ tiles: [], labels: [] }), mapHref: "/create/map/?arena=Duel" } });
  await makeCtf(box);
  await tick(); await tick();
  assert.match(box.textContent, /Capture the flag needs a base and a flag spot for Red/);
  assert.equal(box.link("Fix the map").href, "/create/map/?arena=Duel");
  await box.button("Next: Teams").click();
  await box.button("Next: Scoring").click();
  await box.button("Next: Time").click();
  await box.button("Next: Flags / ball").click();
  assert.match(box.textContent, /Capture the flag needs a base and a flag spot/, "on Flags too");
});

test("kept entries the editor can't open are written back as they were, not dropped on the next save", async () => {
  const odd = [{ id: 7, name: "From a newer version", data: { v: 2 } }, "not a mode", null];
  const good = { id: "g1", name: "Kept", data: E.newData("rabbit", "expert") };
  const s = store();
  s.map.set(E.STORE_KEY, JSON.stringify([odd[0], good, odd[1], odd[2]]));
  const read = E.readModes(s);
  assert.deepEqual(read.modes.map((m) => m.id), ["g1"]);
  assert.deepEqual(read.other, odd, "kept as they were, in order");
  const { box } = mount({ storage: s });
  await box.button("Duplicate").click();
  const kept = JSON.parse(s.map.get(E.STORE_KEY));
  assert.deepEqual(kept.slice(0, 2).map((m) => m.name), ["Kept (copy)", "Kept"]);
  assert.deepEqual(kept.slice(2), odd, "the entries it can't open are still there");
  const many = Array.from({ length: E.MAX_MODES + 2 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, data: E.newData("rabbit", "expert") }));
  const over = E.readModes({ getItem: () => JSON.stringify(many) });
  assert.equal(over.modes.length, E.MAX_MODES);
  assert.deepEqual(over.other.map((m) => m.id), [`m${E.MAX_MODES}`, `m${E.MAX_MODES + 1}`], "past the limit: kept, not opened");
});

// ---- the account's Armory (website#576) --------------------------------------------------------

/** An Armory as zone-owner-features.js's armoryCtx gives the editor: items by id, the calls made. */
function armoryOf({ names = ["Nova"], items = [], fail = {} } = {}) {
  const held = new Map(items.map((x) => [x.id, x]));
  const calls = [];
  let n = 0;
  const item = (id, mode) => ({ id, kind: "mode", name: mode.name, made_by: mode.made_by, feature: mode.feature, mode });
  const answer = (op, fn) => (fail[op] ? fail[op] : fn());
  return {
    calls, held,
    names: async () => names,
    list: async () => { calls.push(["list"]); return { ok: true, data: { items: [...held.values()].map(({ mode, ...x }) => x) } }; },
    load: async (id) => { calls.push(["load", id]); return held.has(id) ? { ok: true, data: held.get(id) } : { ok: false, status: 404, error: { code: "no_such_item" } }; },
    save: async (mode) => { calls.push(["save", mode]); return answer("save", () => { const x = item(`a${++n}`, mode); held.set(x.id, x); return { ok: true, status: 201, data: x }; }); },
    replace: async (id, mode) => {
      calls.push(["replace", id, mode]);
      if (!held.has(id)) return { ok: false, status: 404, error: { code: "no_such_item" } };
      return answer("replace", () => { const x = item(id, mode); held.set(id, x); return { ok: true, data: x }; });
    },
    share: async (id) => { calls.push(["share", id]); return answer("share", () => ({ ok: true, data: { fid: "f1" } })); },
  };
}
const hint = (box) => box.querySelector(".gm-top").querySelector(".hint").textContent;

test("Save to my Armory keeps the open mode there as a classic.custom mode, and saves it again in place", async () => {
  const armory = armoryOf();
  const { box, storage, ed } = mount({ extra: { armory } });
  await ed.ready;
  await makeCtf(box);
  assert.equal(hint(box), "Kept in this browser.");
  const moved = box.querySelector(".gm-move");
  if (moved) await moved.button("Not now").click();
  await box.button("Save to my Armory").click();
  await tick();
  const [op, mode] = armory.calls.find((c) => c[0] === "save");
  assert.equal(op, "save");
  assert.equal(mode.name, "My CTF");
  assert.equal(mode.made_by, "Nova");
  assert.deepEqual(mode.feature, { id: "classic.custom", version: "1.0.0" });
  assert.equal(mode.settings["game.objective"], "ctf");
  assert.match(box.querySelector(".gm-msg").textContent, /Saved My CTF to your Armory/);
  assert.equal(hint(box), "Kept in this browser and your Armory.");
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].armory, "a1", "the browser's copy remembers its item");
  assert.equal(box.ownerDocument.activeElement.textContent, "Save to my Armory", "focus on the rebuilt button");
  // an edit: the top says so, and saving again replaces the same item
  await box.button("Rename").click();
  box.querySelector(".gm-name").value = "Flags at dusk";
  await box.button("Rename").click();
  assert.equal(hint(box), "Kept in this browser. Changed since saved to your Armory.");
  await box.button("Save to my Armory").click();
  await tick();
  const again = armory.calls.filter((c) => c[0] === "replace");
  assert.equal(again.length, 1);
  assert.equal(again[0][1], "a1");
  assert.equal(again[0][2].name, "Flags at dusk");
  assert.equal(armory.calls.filter((c) => c[0] === "save").length, 1, "no second item");
  assert.equal(hint(box), "Kept in this browser and your Armory.");
  // an answer changed in a panel says so too
  await box.byText("Rabbit").parent.click();
  assert.equal(ed.modes()[0].data.game.objective, "rabbit");
  assert.equal(hint(box), "Kept in this browser. Changed since saved to your Armory.");
});

test("the Armory's editor modes are offered in the list; opening one keeps a linked copy in this browser", async () => {
  const d = E.newData("rabbit", "expert");
  d.ships.tweaks["Warbird:MaximumSpeed"] = "4000";
  const kept = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Ace", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Ace") };
  const bundle = { id: "k2", kind: "mode", name: "A bundle's", made_by: "Nova", feature: { id: "foundation.ctf", version: "1.0.0" }, mode: {} };
  const armory = armoryOf({ items: [kept, bundle] });
  const { box, storage, ed } = mount({ extra: { armory } });
  await ed.ready;
  const pick = box.querySelector(".gm-pick");
  const og = pick.querySelector("optgroup");
  assert.equal(og.getAttribute("label"), "In your Armory");
  assert.deepEqual(og.children.map((o) => o.textContent), ["Bunny hop"], "only the editor's modes");
  pick.value = "armory:k1";
  await pick.fire("change");
  await tick();
  assert.deepEqual(armory.calls.at(-1), ["load", "k1"]);
  assert.equal(ed.modes()[0].name, "Bunny hop");
  assert.deepEqual(ed.modes()[0].data, d, "the answers it was saved with");
  assert.equal(hint(box), "Kept in this browser and your Armory.");
  const copy = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(copy.armory, "k1");
  assert.equal(copy.maker, "Ace");
  assert.equal(box.querySelector(".gm-pick").querySelector("optgroup"), null, "no longer offered twice");
  // saving it again keeps the kept copy's maker, as the service allows
  await box.button("Save to my Armory").click();
  await tick();
  assert.equal(armory.calls.at(-1)[0], "replace");
  assert.equal(armory.calls.at(-1)[2].made_by, "Ace");
});

test("an Armory link opens its mode in the editor; a deleted item is saved anew; a bundle's mode is refused", async () => {
  const kept = { id: "k1", kind: "mode", name: "Linked", made_by: "Nova", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Linked", E.newData("turf", "expert"), "Nova") };
  const armory = armoryOf({ items: [kept] });
  const { box, ed } = mount({ extra: { armory, openArmory: "k1" } });
  await ed.ready;
  assert.equal(ed.modes()[0].name, "Linked");
  assert.equal(box.querySelector(".gm-pick").value, ed.modes()[0].id);
  assert.match(box.querySelector(".gm-msg").textContent, /Opened Linked from your Armory/);
  // deleted from the Armory since: Save keeps it there again, as a new item
  armory.held.delete("k1");
  await box.button("Save to my Armory").click();
  await tick();
  assert.deepEqual(armory.calls.slice(-2).map((c) => c[0]), ["replace", "save"]);
  assert.equal(ed.modes()[0].armory, "a1");
  // a bundle's mode is the wizard's
  const other = armoryOf({ items: [{ id: "b1", kind: "mode", name: "Bundle", made_by: "Nova", feature: { id: "foundation.ctf", version: "1.0.0" }, mode: { name: "Bundle", feature: { id: "foundation.ctf", version: "1.0.0" } } }] });
  const m2 = mount({ extra: { armory: other, openArmory: "b1" } });
  await m2.ed.ready;
  assert.equal(m2.ed.modes().length, 0);
  assert.match(m2.box.querySelector(".gm-msg").textContent, /Bundle is set up in the game mode wizard, not the editor/);
  // signed out: nothing to open, and no Armory buttons
  const out = mount({ extra: { armory: { ...armoryOf(), names: async () => null }, openArmory: "k1" } });
  await out.ed.ready;
  assert.match(out.box.querySelector(".gm-msg").textContent, /Sign in to open game modes from your Armory/);
  await makeCtf(out.box);
  assert.equal(out.box.button("Save to my Armory"), null);
});

test("the browser's modes are offered for moving to the Armory once", async () => {
  const one = { id: "m1", name: "First", data: E.newData("ctf", "expert") };
  const two = { id: "m2", name: "Second", data: E.newData("turf", "expert") };
  const storage = store([one, two]);
  const armory = armoryOf();
  const { box, ed } = mount({ storage, extra: { armory } });
  await ed.ready;
  const offer = box.querySelector(".gm-move");
  assert.match(offer.textContent, /Save the 2 game modes this browser keeps to your Armory, so they're on your account\?/);
  await offer.button("Save to my Armory").click();
  await tick(); await tick();
  assert.deepEqual(armory.calls.filter((c) => c[0] === "save").map((c) => c[1].name), ["First", "Second"]);
  assert.match(box.querySelector(".gm-msg").textContent, /Saved all 2 game modes to your Armory/);
  assert.equal(box.querySelector(".gm-move"), null);
  assert.deepEqual(ed.modes().map((m) => m.armory), ["a1", "a2"]);
  assert.equal(storage.map.get(E.MOVED_KEY), "1");
  // once: a new browser mode later isn't offered again, nor after Not now
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  assert.equal(again.box.querySelector(".gm-move"), null);
  const fresh = store([one]);
  const later = mount({ storage: fresh, extra: { armory: armoryOf() } });
  await later.ed.ready;
  await later.box.querySelector(".gm-move").button("Not now").click();
  assert.equal(later.box.querySelector(".gm-move"), null);
  assert.equal(fresh.map.get(E.MOVED_KEY), "1");
  // a move that stops partway says how far it got
  const full = armoryOf({ fail: {} });
  let left = 1;
  const save = full.save;
  full.save = async (mode) => (left-- > 0 ? save(mode) : { ok: false, status: 409, error: { code: "armory_full" } });
  const part = mount({ storage: store([one, two]), extra: { armory: full } });
  await part.ed.ready;
  await part.box.querySelector(".gm-move").button("Save to my Armory").click();
  await tick(); await tick();
  assert.match(part.box.querySelector(".gm-msg").textContent, /^Saved 1 of 2 game modes to your Armory; Second isn't saved to your Armory\. .*Save the others one by one\.$/);
});

test("Share to the Foundry saves a changed mode first, then shares it", async () => {
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store(null), extra: { armory } });
  await ed.ready;
  await makeCtf(box);
  assert.equal(box.button("Share to the Foundry"), null, "only once it is in the Armory");
  await box.button("Save to my Armory").click();
  await tick();
  await box.button("Rename").click();
  box.querySelector(".gm-name").value = "Shared one";
  await box.button("Rename").click();
  await box.button("Share to the Foundry").click();
  await tick(); await tick();
  assert.deepEqual(armory.calls.slice(-2).map((c) => c[0]), ["replace", "share"]);
  assert.equal(armory.calls.at(-1)[1], "a1");
  assert.match(box.querySelector(".gm-msg").textContent, /^Shared Shared one in the Foundry\./);
  assert.equal(box.ownerDocument.activeElement.textContent, "Share to the Foundry");
  // a refused share says so
  armory.share = async () => ({ ok: false, status: 429, error: { code: "rate_limited" } });
  await box.button("Share to the Foundry").click();
  await tick();
  assert.match(box.querySelector(".gm-msg").textContent, /^Shared one isn't shared\./);
});

test("a mode past the Armory's limits isn't saved, and stays in this browser", async () => {
  const big = E.newData("blank", "expert");
  for (let i = 0; i < 201; i++) big.ships.tweaks[`Warbird:Setting${i}`] = String(i);
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store([{ id: "m1", name: "Huge", data: big }]), extra: { armory } });
  await ed.ready;
  await box.querySelector(".gm-move").button("Not now").click();
  await box.button("Save to my Armory").click();
  await tick();
  assert.equal(armory.calls.filter((c) => c[0] === "save").length, 0);
  assert.match(box.querySelector(".gm-msg").textContent, /^Huge isn't saved to your Armory: it changes 201 things from a blank mode, and the Armory keeps at most 200\. It stays kept in this browser\.$/);
});

test("deleting a mode kept in the Armory deletes this browser's copy only, and says so", async () => {
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store([{ id: "m1", name: "Kept", data: E.newData("ctf", "expert"), armory: "a9", saved: "x" }]), extra: { armory } });
  await ed.ready;
  await box.button("Delete").click();
  assert.match(box.textContent, /Delete Kept from this browser\? It stays in your Armory, to open again\./);
  await box.button("Delete").click();
  assert.match(box.querySelector(".gm-msg").textContent, /Deleted Kept from this browser; it is still in your Armory\./);
  assert.equal(ed.modes().length, 0);
});

test("an Armory link to a mode this browser has: its copy takes the Armory's answers, unless it has changes of its own", async () => {
  const old = E.newData("ctf", "expert");
  const now = E.newData("ctf", "expert");
  now.game.teams.count = 4;
  const item = (name, data) => ({ id: "k1", kind: "mode", name, made_by: "Nova", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory(name, data, "Nova") });
  // unchanged here since saved: the Armory's version, changed elsewhere, opens
  const copy = { id: "m1", name: "Flags", data: old, armory: "k1", saved: E.signature("Flags", E.normalise(old)) };
  const armory = armoryOf({ items: [item("Flags at four", now)] });
  const { box, ed } = mount({ storage: store([copy]), extra: { armory, openArmory: "k1" } });
  await ed.ready;
  assert.equal(ed.modes().length, 1, "no second copy");
  assert.equal(ed.modes()[0].name, "Flags at four");
  assert.equal(ed.modes()[0].data.game.teams.count, 4);
  assert.equal(hint(box), "Kept in this browser and your Armory.");
  // the item the page already read is used, not read again
  const given = armoryOf({ items: [item("Flags at four", now)] });
  const once = mount({ storage: store([copy]), extra: { armory: given, openArmory: "k1", openItem: item("Flags at four", now) } });
  await once.ed.ready;
  assert.equal(given.calls.filter((c) => c[0] === "load").length, 0);
  assert.equal(once.ed.modes()[0].name, "Flags at four");
  // changed here and not saved: this browser's copy stays, and the editor says so
  const edited = { ...copy, name: "Flags (mine)" };
  const mine = mount({ storage: store([edited]), extra: { armory: armoryOf({ items: [item("Flags at four", now)] }), openArmory: "k1" } });
  await mine.ed.ready;
  assert.equal(mine.ed.modes()[0].name, "Flags (mine)");
  assert.equal(mine.ed.modes()[0].data.game.teams.count, 2);
  assert.match(mine.box.querySelector(".gm-msg").textContent, /Flags \(mine\) has changes in this browser not saved to your Armory yet: Save to my Armory keeps them there\./);
});

test("an edit made while the Armory saves isn't marked saved, and opening the mode from the Armory then keeps it", async () => {
  const armory = armoryOf();
  const storage = store(null);
  const { box, ed } = mount({ storage, extra: { armory } });
  await ed.ready;
  await makeCtf(box);
  await box.button("Save to my Armory").click();
  await tick();
  // the next save waits: the pilot edits meanwhile
  let answer;
  const replace = armory.replace;
  armory.replace = (id, mode) => new Promise((resolve) => { answer = () => resolve(replace(id, mode)); });
  await box.byText("Rabbit").parent.click();
  const saving = box.button("Save to my Armory").click();
  await tick();
  await box.byText("Turf").parent.click();
  answer();
  await saving; await tick(); await tick();
  assert.equal(armory.held.get("a1").mode.settings["game.objective"], "rabbit", "the Armory has what was sent");
  assert.equal(ed.modes()[0].data.game.objective, "turf");
  assert.equal(hint(box), "Kept in this browser. Changed since saved to your Armory.");
  // an Armory link to it now keeps this browser's edit, and says so
  const again = mount({ storage, extra: { armory: armoryOf({ items: [armory.held.get("a1")] }), openArmory: "a1" } });
  await again.ed.ready;
  assert.equal(again.ed.modes()[0].data.game.objective, "turf");
  assert.match(again.box.querySelector(".gm-msg").textContent, /has changes in this browser not saved to your Armory yet/);
});

test("the same during the move: a mode edited while it is moved reads as changed since saved", async () => {
  const one = { id: "m1", name: "First", data: E.newData("ctf", "expert") };
  const armory = armoryOf();
  let answer;
  const save = armory.save;
  armory.save = (mode) => new Promise((resolve) => { answer = () => resolve(save(mode)); });
  const { box, ed } = mount({ storage: store([one]), extra: { armory } });
  await ed.ready;
  const moving = box.querySelector(".gm-move").button("Save to my Armory").click();
  await tick();
  await box.byText("Rabbit").parent.click();
  answer();
  await moving; await tick(); await tick();
  assert.equal(ed.modes()[0].armory, "a1");
  assert.equal(hint(box), "Kept in this browser. Changed since saved to your Armory.");
});

test("a copy kept from someone else's share has no Share; one deleted from the Armory meanwhile is saved anew, and the pilot is told", async () => {
  const d = E.newData("rabbit", "expert");
  const kept = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Ace", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Ace") };
  const armory = armoryOf({ items: [kept] });
  const { box, ed } = mount({ extra: { armory, openArmory: "k1" } });
  await ed.ready;
  assert.ok(box.button("Save to my Armory"));
  assert.equal(box.button("Share to the Foundry"), null, "the service won't share someone else's work");
  armory.held.delete("k1");
  await box.button("Save to my Armory").click();
  await tick();
  assert.equal(armory.calls.at(-1)[1].made_by, "Nova");
  assert.match(box.querySelector(".gm-msg").textContent, /^Bunny hop was no longer in your Armory, so it is kept there again as a new game mode, made by Nova now, not Ace\.$/);
  assert.ok(box.button("Share to the Foundry"), "yours now, so it can be shared");
});

test("changing only how the mode is shown isn't a change since saved", async () => {
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store(null), extra: { armory } });
  await ed.ready;
  await makeCtf(box);
  await box.button("Save to my Armory").click();
  await tick();
  await box.button("Show everything on one page").click();
  assert.equal(ed.modes()[0].data.wizard.experience, "some");
  assert.equal(hint(box), "Kept in this browser and your Armory.");
});

// ---- website#658: the notes left from PR 657's review ------------------------------------------
const hold = (obj, op) => {
  const waiting = [];
  const real = obj[op];
  obj[op] = (...a) => new Promise((resolve) => waiting.push(() => resolve(real(...a))));
  return { release: () => waiting.shift()(), restore: () => { obj[op] = real; }, get count() { return waiting.length; } };
};
const ticks = async (n = 6) => { for (let i = 0; i < n; i++) await tick(); };

test("a re-save refused after the item was deleted from the Armory leaves the mode linked and credited as it was", async () => {
  const d = E.newData("rabbit", "expert");
  const kept = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Ace", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Ace") };
  const fail = { save: { ok: false, status: 429, error: { code: "rate_limited", message: "" } } };
  const armory = armoryOf({ items: [kept], fail });
  const { box, ed } = mount({ extra: { armory, openArmory: "k1" } });
  await ed.ready;
  armory.held.delete("k1");
  await box.button("Save to my Armory").click();
  await ticks();
  assert.match(box.querySelector(".gm-msg").textContent, /^Bunny hop isn't saved to your Armory\./);
  assert.equal(ed.modes()[0].armory, "k1", "still linked");
  assert.equal(ed.modes()[0].maker, "Ace", "still credited to Ace");
  assert.equal(box.button("Share to the Foundry"), null);
  // the next try saves it anew, under your name
  delete fail.save;
  await box.button("Save to my Armory").click();
  await ticks();
  assert.equal(ed.modes()[0].armory, "a1");
  assert.equal(ed.modes()[0].maker, undefined);
  assert.match(box.querySelector(".gm-msg").textContent, /made by Nova now, not Ace\.$/);
});

test("the same Armory item picked twice while it is read is opened as one linked copy", async () => {
  const d = E.newData("rabbit", "expert");
  const item = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Nova", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Nova") };
  const armory = armoryOf({ items: [item] });
  const { box, ed } = mount({ storage: store(null), extra: { armory } });
  await ed.ready;
  const reads = hold(armory, "load");
  const pick = box.querySelector(".gm-pick");
  pick.value = "armory:k1";
  await pick.fire("change");
  pick.value = "armory:k1";
  await pick.fire("change");
  assert.equal(reads.count, 2);
  reads.release(); await ticks();
  reads.release(); await ticks();
  assert.equal(ed.modes().filter((m) => m.armory === "k1").length, 1);
  assert.equal(ed.modes().length, 1);
  assert.match(box.querySelector(".gm-msg").textContent, /^Opened Bunny hop from your Armory\.$/);
});

test("an editor closed and shown again: the old one's late Armory answer doesn't write over the modes the new one keeps", async () => {
  const storage = store(null);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  await makeCtf(first.box, "First");
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  // the pilot leaves and comes back: a new editor on the same browser
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  await again.box.button("Rename").click();
  again.box.querySelector(".gm-name").value = "Renamed";
  await again.box.querySelector(".gm-ask").button("Rename").click();
  saves.release(); await saving; await ticks();
  assert.deepEqual(E.readModes(storage).modes.map((m) => m.name), ["Renamed"], "the new editor's rename stays");
});

test("the move skips a mode deleted from this browser meanwhile", async () => {
  const one = { id: "m1", name: "First", data: E.newData("ctf", "expert") };
  const two = { id: "m2", name: "Second", data: E.newData("rabbit", "expert") };
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store([one, two]), extra: { armory } });
  await ed.ready;
  const saves = hold(armory, "save");
  const moving = box.querySelector(".gm-move").button("Save to my Armory").click();
  await tick();
  const pick = box.querySelector(".gm-pick");
  pick.value = "m2";
  await pick.fire("change");
  await box.button("Delete").click();
  await box.querySelector(".gm-ask").button("Delete").click();
  saves.restore(); // a later save answers at once
  saves.release();
  await moving; await ticks();
  assert.equal(armory.calls.filter((c) => c[0] === "save").length, 1, "Second isn't saved");
  assert.deepEqual(ed.modes().map((m) => m.name), ["First"]);
  assert.equal(box.querySelector(".gm-msg").textContent, "Saved your game mode to your Armory. This browser keeps it too, as you work on it.");
});

test("a rename box being typed in stays when the Armory answers", async () => {
  const one = { id: "m1", name: "First", data: E.newData("ctf", "expert") };
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store([one]), extra: { armory } });
  await ed.ready;
  const saves = hold(armory, "save");
  const moving = box.querySelector(".gm-move").button("Save to my Armory").click();
  await tick();
  await box.button("Rename").click();
  const input = box.querySelector(".gm-name");
  input.value = "Renamed";
  saves.release();
  await moving; await ticks();
  assert.ok(box.querySelector(".gm-name") === input, "the box is still there");
  assert.equal(input.value, "Renamed");
  await box.querySelector(".gm-ask").button("Rename").click();
  assert.equal(ed.modes()[0].name, "Renamed");
  assert.equal(hint(box), "Kept in this browser. Changed since saved to your Armory.");
});

// ---- website#661: a replaced editor's late Armory answer, and an open box through an Armory read --

test("a replaced editor's late Armory save still records its link in the mode the new one keeps, and writes nothing else", async () => {
  const storage = store(null);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  await makeCtf(first.box, "First");
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  // a new editor, which renames it; and an entry this editor can't read, kept as it was
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  await again.box.button("Rename").click();
  again.box.querySelector(".gm-name").value = "Renamed";
  await again.box.querySelector(".gm-ask").button("Rename").click();
  const raw = JSON.parse(storage.map.get(E.STORE_KEY));
  raw.push({ note: "not a mode", n: 1 });
  storage.map.set(E.STORE_KEY, JSON.stringify(raw));
  saves.release(); await saving; await ticks();
  const after = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.equal(after[0].name, "Renamed", "the new editor's rename stays");
  assert.equal(after[0].armory, "a1", "the link the old editor learned");
  assert.equal(after[0].saved, E.signature("First", first.ed.modes()[0].data), "what was sent: the old name");
  const { armory: _a, saved: _s, ...rest } = after[0];
  const { armory: _b, saved: _t, ...was } = raw[0];
  assert.deepEqual(rest, was, "nothing else of the mode changed");
  assert.deepEqual(after.slice(1), raw.slice(1), "nor the other entries");
  // the new editor, shown again, reads it as linked and renamed since
  const third = mount({ storage, extra: { armory } });
  await third.ed.ready;
  assert.equal(hint(third.box), "Kept in this browser. Changed since saved to your Armory.");
});

test("a replaced editor's late answer for a mode the new one deleted writes nothing", async () => {
  const storage = store(null);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  await makeCtf(first.box, "First");
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  await again.box.button("Delete").click();
  await again.box.querySelector(".gm-ask").button("Delete").click();
  const before = storage.map.get(E.STORE_KEY);
  saves.release(); await saving; await ticks();
  assert.equal(storage.map.get(E.STORE_KEY), before);
});

test("keepLink writes a mode's link into the kept mode with its id: a maker gone goes, and an unchanged link writes nothing", () => {
  const kept = [{ id: "m1", name: "A", data: { x: 1 }, armory: "a1", saved: "s0", maker: "Ace", extra: "kept" }, { id: "m2", name: "B", data: {} }];
  const storage = store(kept);
  assert.equal(E.keepLink(storage, { id: "m1", armory: "a2", saved: "s1" }), true);
  assert.deepEqual(JSON.parse(storage.map.get(E.STORE_KEY)), [{ id: "m1", name: "A", data: { x: 1 }, armory: "a2", saved: "s1", extra: "kept" }, kept[1]]);
  const writes = [];
  const watched = { getItem: storage.getItem, setItem: (k, v) => { writes.push(k); storage.setItem(k, v); } };
  assert.equal(E.keepLink(watched, { id: "m1", armory: "a2", saved: "s1" }), false);
  assert.equal(E.keepLink(watched, { id: "m9", armory: "a9", saved: "s9" }), false, "not kept here");
  assert.deepEqual(writes, []);
  assert.equal(E.keepLink(store(null), { id: "m1", armory: "a1" }), false);
  const broken = { getItem: () => "{not json", setItem: () => { throw new Error("no"); } };
  assert.equal(E.keepLink(broken, { id: "m1", armory: "a1" }), false);
});

test("an Armory mode opened while a delete box is answered: the box stays, and its answer deletes the mode it asked about", async () => {
  const d = E.newData("rabbit", "expert");
  const item = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Nova", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Nova") };
  const one = { id: "m1", name: "First", data: E.newData("ctf", "expert") };
  const armory = armoryOf({ items: [item] });
  const { box, ed } = mount({ storage: store([one]), extra: { armory } });
  await ed.ready;
  const reads = hold(armory, "load");
  const pick = box.querySelector(".gm-pick");
  pick.value = "armory:k1";
  await pick.fire("change");
  await box.button("Delete").click();
  const ask = box.querySelector(".gm-ask");
  assert.match(ask.textContent, /Delete the game mode First\?/);
  reads.release(); await ticks();
  assert.ok(box.querySelector(".gm-ask") === ask, "the delete box is still there");
  assert.match(box.querySelector(".gm-msg").textContent, /^Opened Bunny hop from your Armory\.$/);
  assert.deepEqual(ed.modes().map((m) => m.name), ["Bunny hop", "First"], "kept meanwhile");
  await ask.button("Delete").click();
  assert.deepEqual(ed.modes().map((m) => m.name), ["Bunny hop"], "First goes, as the box asked");
  assert.equal(box.querySelector(".gm-pick").value, ed.modes()[0].id);
});

test("an Armory read that fails while a delete box is answered leaves the box too", async () => {
  const one = { id: "m1", name: "First", data: E.newData("ctf", "expert") };
  const armory = armoryOf();
  const { box, ed } = mount({ storage: store([one]), extra: { armory } });
  await ed.ready;
  const reads = hold(armory, "load");
  const opening = ed.openArmory("gone");
  await box.button("Delete").click();
  const ask = box.querySelector(".gm-ask");
  reads.release(); await opening; await ticks();
  assert.ok(box.querySelector(".gm-ask") === ask);
  await ask.button("Cancel").click();
  assert.ok(!/Delete the game mode/.test(box.textContent), "its answer closes it");
  assert.deepEqual(ed.modes().map((m) => m.name), ["First"]);
});

test("the browser's 25 modes are counted again after the Armory read: one made meanwhile leaves no room", async () => {
  const d = E.newData("rabbit", "expert");
  const item = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Nova", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Nova") };
  const modes = Array.from({ length: E.MAX_MODES - 1 }, (_, i) => ({ id: `m${i}`, name: `Mode ${i}`, data: E.newData("ctf", "expert") }));
  const armory = armoryOf({ items: [item] });
  const { box, ed } = mount({ storage: store(modes), extra: { armory } });
  await ed.ready;
  const reads = hold(armory, "load");
  const pick = box.querySelector(".gm-pick");
  pick.value = "armory:k1";
  await pick.fire("change");
  assert.equal(reads.count, 1, "room for one when it was picked");
  await box.button("Duplicate").click();
  assert.equal(ed.modes().length, E.MAX_MODES);
  reads.release(); await ticks();
  assert.equal(ed.modes().length, E.MAX_MODES, "nothing added past the limit");
  assert.ok(!ed.modes().some((m) => m.armory === "k1"));
  assert.equal(box.querySelector(".gm-msg").textContent, `This browser keeps ${E.MAX_MODES} game modes; delete one to open another from your Armory.`);
});

/** A browser mode linked to Armory item k1, saved as it is, and the item; `by` made the item. */
function linkedPair(by = "Nova") {
  const d = E.newData("rabbit", "expert");
  const item = { id: "k1", kind: "mode", name: "Bunny hop", made_by: by, feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, by) };
  const linked = { id: "m1", name: "Bunny hop", data: d, armory: "k1", saved: E.signature("Bunny hop", d), maker: "Nova" };
  return { item, linked };
}

test("the browser's copy of an Armory mode, opened again while a delete box is answered: the box stays", async () => {
  const { item, linked } = linkedPair();
  const other = { id: "m2", name: "Other", data: E.newData("ctf", "expert") };
  const armory = armoryOf({ items: [item] });
  const { box, ed } = mount({ storage: store([other, linked]), extra: { armory } });
  await ed.ready;
  const reads = hold(armory, "load");
  const opening = ed.openArmory("k1");
  await box.button("Delete").click();
  const ask = box.querySelector(".gm-ask");
  assert.match(ask.textContent, /Delete the game mode Other\?/);
  reads.release(); await opening; await ticks();
  assert.ok(box.querySelector(".gm-ask") === ask, "the delete box is still there");
  assert.match(box.querySelector(".gm-msg").textContent, /^Opened Bunny hop from your Armory\.$/);
  await ask.button("Delete").click();
  assert.deepEqual(ed.modes().map((m) => m.name), ["Bunny hop"]);
});

test("a replaced editor's late Armory read of a linked copy records its link (the maker too), not its answers", async () => {
  const { item, linked } = linkedPair("Ace");
  const storage = store([linked]);
  const armory = armoryOf({ items: [item] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const reads = hold(armory, "load");
  const opening = first.ed.openArmory("k1");
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  const before = JSON.parse(storage.map.get(E.STORE_KEY));
  reads.release(); await opening; await ticks();
  const after = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.equal(after[0].maker, "Ace", "who made it, as the Armory says");
  const { maker: _m, ...rest } = after[0];
  const { maker: _n, ...was } = before[0];
  assert.deepEqual(rest, was, "nothing else written");
});

// ---- website#661, after review: the newer editor keeps the link; a late answer never overwrites ----

/** Two editors on one browser: the first's save of "First" held, the second shown meanwhile. */
async function lateSave({ againArmory = armoryOf() } = {}) {
  const storage = store(null);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  await makeCtf(first.box, "First");
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: againArmory } });
  await again.ed.ready;
  const answer = async () => { saves.release(); await saving; await ticks(); };
  return { storage, first, again, answer };
}

test("the newer editor keeps the link a late save recorded through its own next edit", async () => {
  const { storage, again, answer } = await lateSave();
  await answer();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].armory, "a1");
  await again.box.button("Rename").click();
  again.box.querySelector(".gm-name").value = "Renamed";
  await again.box.querySelector(".gm-ask").button("Rename").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(kept.name, "Renamed");
  assert.equal(kept.armory, "a1", "the link stays");
  assert.equal(hint(again.box), "Kept in this browser. Changed since saved to your Armory.");
});

test("the newer editor's Save after a late save replaces that Armory item, with no second one", async () => {
  const mine = armoryOf();
  const { again, answer } = await lateSave({ againArmory: mine });
  await answer();
  await again.box.button("Save to my Armory").click();
  await ticks();
  assert.equal(mine.calls.filter((c) => c[0] === "save" || c[0] === "replace")[0][0], "replace");
  assert.equal(mine.calls.find((c) => c[0] === "replace")[1], "a1");
});

test("a late save doesn't overwrite a link the newer editor made meanwhile", async () => {
  const mine = armoryOf();
  mine.save = async (mode) => { mine.calls.push(["save", mode]); return { ok: true, status: 201, data: { id: "b7", kind: "mode", name: mode.name, made_by: mode.made_by, feature: mode.feature, mode } }; };
  const { storage, again, answer } = await lateSave({ againArmory: mine });
  await again.box.button("Save to my Armory").click();
  await ticks();
  const mid = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(mid.armory, "b7");
  await answer();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(kept.armory, "b7", "the newer link stays");
  assert.equal(kept.saved, mid.saved);
});

test("a replaced editor's late open of a linked copy, when the Armory item changed elsewhere: only who made it is recorded", async () => {
  const d = E.newData("rabbit", "expert");
  const linked = { id: "m1", name: "Bunny hop", data: d, armory: "k1", saved: E.signature("Bunny hop", d), maker: "Nova" };
  const other = E.newData("ctf", "expert");
  const item = { id: "k1", kind: "mode", name: "Bunny hop 2", made_by: "Ace", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop 2", other, "Ace") };
  const storage = store([linked]);
  const armory = armoryOf({ items: [item] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const reads = hold(armory, "load");
  const opening = first.ed.openArmory("k1");
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  const before = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  reads.restore(); // later reads answer at once
  reads.release(); await opening; await ticks();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(kept.maker, "Ace");
  assert.equal(kept.saved, before.saved, "saved untouched: the copy wasn't updated here");
  assert.equal(kept.name, "Bunny hop");
  // the copy still reads as saved, so the next open takes the Armory's answers
  const third = mount({ storage, extra: { armory } });
  await third.ed.ready;
  assert.equal(hint(third.box), "Kept in this browser and your Armory.");
  await third.ed.openArmory("k1"); await ticks();
  assert.equal(third.ed.modes()[0].name, "Bunny hop 2");
});

test("keepLink fills in a link only while it is as it was when the request was made", () => {
  const at = (link) => store([{ id: "m1", name: "A", data: {}, ...link }]);
  const late = { id: "m1", armory: "a1", saved: "s1" };
  let st = at({ armory: "b7", saved: "s9" });
  assert.equal(E.keepLink(st, late, { asked: { armory: undefined, saved: undefined } }), false, "linked meanwhile");
  assert.equal(JSON.parse(st.map.get(E.STORE_KEY))[0].armory, "b7");
  st = at({ armory: "a1", saved: "s2" });
  assert.equal(E.keepLink(st, { ...late, saved: "s1b" }, { asked: { armory: "a1", saved: "s1" } }), false, "saved again meanwhile");
  st = at({ armory: "a0", saved: "s0" });
  assert.equal(E.keepLink(st, late, { asked: { armory: "a0", saved: "s0" } }), true, "as asked: a re-save anew replaces it");
  assert.equal(JSON.parse(st.map.get(E.STORE_KEY))[0].armory, "a1");
  st = at({});
  assert.equal(E.keepLink(st, late, { asked: { armory: undefined, saved: undefined } }), true, "none yet");
  st = at({ armory: "k1", saved: "s0", maker: "Nova" });
  assert.equal(E.keepLink(st, { id: "m1", armory: "k1", saved: "sX", maker: "Ace" }, { asked: { armory: "k1" }, fields: ["maker"] }), true);
  assert.deepEqual(JSON.parse(st.map.get(E.STORE_KEY))[0], { id: "m1", name: "A", data: {}, armory: "k1", saved: "s0", maker: "Ace" }, "only the maker");
  st = at({ armory: "k2", saved: "s0", maker: "Nova" });
  assert.equal(E.keepLink(st, { id: "m1", armory: "k1", maker: "Ace" }, { asked: { armory: "k1" }, fields: ["maker"] }), false, "linked elsewhere now");
});

test("a replaced editor's late open doesn't record a maker once the newer editor linked the copy to another item", async () => {
  const d = E.newData("rabbit", "expert");
  const linked = { id: "m1", name: "Bunny hop", data: d, armory: "k1", saved: E.signature("Bunny hop", d), maker: "Nova" };
  const item = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Ace", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Ace") };
  const storage = store([linked]);
  const armory = armoryOf({ items: [item] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const reads = hold(armory, "load");
  const opening = first.ed.openArmory("k1");
  // the newer editor's Armory has no k1: its Save keeps the mode there anew, as a1, made by Nova
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  await again.box.button("Save to my Armory").click();
  await ticks();
  const mid = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(mid.armory, "a1");
  assert.equal(mid.maker, undefined);
  reads.release(); await opening; await ticks();
  assert.deepEqual(JSON.parse(storage.map.get(E.STORE_KEY))[0], mid, "nothing written over the newer link");
});

// ---- website#661, second review: the newer editor takes up a changed link too, not only a missing one

/** A browser mode linked to a0 (made by Ace), which the first editor's Armory no longer has: its
    Save's replace is held, then answers 404, and the mode is saved anew as a1. A second editor is
    shown meanwhile, on `againArmory`. */
async function lateResave(againArmory) {
  const d = E.newData("rabbit", "expert");
  const storage = store([{ id: "m1", name: "Bunny hop", data: d, armory: "a0", saved: E.signature("Bunny hop", d), maker: "Ace" }]);
  const armory = armoryOf({ names: ["Nova"] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const replaces = hold(armory, "replace");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: againArmory } });
  await again.ed.ready;
  replaces.release(); await saving; await ticks();
  return { storage, again };
}

test("after a replaced editor's late 404 re-save, the newer editor's edit keeps the new link", async () => {
  const { storage, again } = await lateResave(armoryOf());
  const mid = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(mid.armory, "a1", "saved anew");
  assert.equal(mid.maker, undefined, "under Nova's name now");
  await again.box.button("Rename").click();
  again.box.querySelector(".gm-name").value = "Hop";
  await again.box.querySelector(".gm-ask").button("Rename").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(kept.name, "Hop");
  assert.equal(kept.armory, "a1", "not the old a0 written back");
  assert.equal(kept.saved, mid.saved);
  assert.equal(kept.maker, undefined, "nor the old maker");
});

test("after a replaced editor's late 404 re-save, the newer editor's Save replaces the new item", async () => {
  const mine = armoryOf({ names: ["Nova"] });
  const { storage, again } = await lateResave(mine);
  await again.box.button("Save to my Armory").click();
  await ticks();
  const calls = mine.calls.filter((c) => c[0] === "save" || c[0] === "replace");
  assert.deepEqual([calls[0][0], calls[0][1]], ["replace", "a1"]);
  assert.equal(calls[0][2].made_by, "Nova", "credited as the re-save was");
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].armory !== "a0", true);
});

test("after a replaced editor's late open records who made the mode, the newer editor's edit keeps it", async () => {
  const d = E.newData("rabbit", "expert");
  const linked = { id: "m1", name: "Bunny hop", data: d, armory: "k1", saved: E.signature("Bunny hop", d), maker: "Nova" };
  const item = { id: "k1", kind: "mode", name: "Bunny hop", made_by: "Ace", feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory("Bunny hop", d, "Ace") };
  const storage = store([linked]);
  const armory = armoryOf({ items: [item] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const reads = hold(armory, "load");
  const opening = first.ed.openArmory("k1");
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  reads.release(); await opening; await ticks();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].maker, "Ace");
  await again.box.button("Duplicate").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.equal(kept.find((m) => m.id === "m1").maker, "Ace", "not Nova written back");
  assert.equal(kept.find((m) => m.id === "m1").armory, "k1");
});

test("a link the newer editor changed itself since it read it isn't replaced by what's stored", async () => {
  // the newer editor saves the mode (a1 in its Armory) while the old one's late save of it answers a9:
  // the newer editor's write came last, and its own link stays in memory and in storage
  const mine = armoryOf();
  const old = armoryOf();
  old.save = async (mode) => { old.calls.push(["save", mode]); return { ok: true, status: 201, data: { id: "a9", kind: "mode", name: mode.name, made_by: mode.made_by, feature: mode.feature, mode } }; };
  const storage = store(null);
  const first = mount({ storage, extra: { armory: old } });
  await first.ed.ready;
  await makeCtf(first.box, "First");
  const saves = hold(old, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: mine } });
  await again.ed.ready;
  await again.box.button("Save to my Armory").click();
  await ticks();
  saves.release(); await saving; await ticks();
  await again.box.button("Duplicate").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY)).find((m) => m.name === "First");
  assert.equal(kept.armory, "a1");
  assert.equal(again.ed.modes().find((m) => m.name === "First").armory, "a1");
});

test("the newer editor's own save answering after a replaced editor's late one: its link stands", async () => {
  const old = armoryOf();
  old.save = async (mode) => { old.calls.push(["save", mode]); return { ok: true, status: 201, data: { id: "a9", kind: "mode", name: mode.name, made_by: mode.made_by, feature: mode.feature, mode } }; };
  const mine = armoryOf();
  const storage = store(null);
  const first = mount({ storage, extra: { armory: old } });
  await first.ed.ready;
  await makeCtf(first.box, "First");
  const oldSaves = hold(old, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: mine } });
  await again.ed.ready;
  const mySaves = hold(mine, "save");
  const mySaving = again.box.button("Save to my Armory").click();
  await tick();
  oldSaves.release(); await saving; await ticks();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].armory, "a9", "the late answer filled in the missing link");
  mySaves.release(); await mySaving; await ticks();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].armory, "a1", "the newer editor's answer came last");
  assert.equal(again.ed.modes()[0].armory, "a1");
});

test("a stored link that changes after this editor wrote its own is taken up at its next write", async () => {
  const storage = store(null);
  const { box, ed } = mount({ storage, extra: { armory: armoryOf() } });
  await ed.ready;
  await makeCtf(box, "First");
  await box.button("Save to my Armory").click();
  await ticks();
  const list = JSON.parse(storage.map.get(E.STORE_KEY));
  assert.equal(list[0].armory, "a1");
  list[0].armory = "a2"; list[0].saved = "elsewhere";
  storage.map.set(E.STORE_KEY, JSON.stringify(list));
  await box.button("Duplicate").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY)).find((m) => m.name === "First");
  assert.equal(kept.armory, "a2");
  assert.equal(kept.saved, "elsewhere");
});

// ---- website#669: a late link taken up before it is read; an unchanged re-save stands ------------

/** A browser mode linked to `armory`, saved as it is, made by `maker`. */
function linkedMode(armory = "a0", maker = "Nova", name = "Bunny hop") {
  const d = E.newData("rabbit", "expert");
  return { id: "m1", name, data: d, armory, saved: E.signature(name, d), maker };
}
const itemOf = (id, m, by = "Nova") => ({ id, kind: "mode", name: m.name, made_by: by, feature: { id: "classic.custom", version: "1.0.0" }, mode: A.toArmory(m.name, m.data, by) });

/** The first editor re-saves m1 (linked to a0, which its Armory no longer has): its replace is held,
    the second editor is shown on `againArmory`, then the replace answers 404 and it is saved anew
    as a1. */
async function resavedLate(againArmory, maker = "Nova") {
  const storage = store([linkedMode("a0", maker)]);
  const armory = armoryOf({ names: ["Nova"] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const replaces = hold(armory, "replace");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: againArmory } });
  await again.ed.ready;
  replaces.release(); await saving; await ticks();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].armory, "a1");
  return { storage, again };
}

test("Share in the newer editor, before it writes anything, shares the item a late re-save linked", async () => {
  const mine = armoryOf({ names: ["Nova"] });
  const { again } = await resavedLate(mine);
  await again.box.button("Share to the Foundry").click();
  await ticks();
  assert.deepEqual(mine.calls.filter((c) => c[0] === "share"), [["share", "a1"]]);
});

test("the delete box, and what its answer says, know a link a late save recorded", async () => {
  const storage = store([{ id: "m1", name: "First", data: E.newData("ctf", "expert") }]);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  saves.release(); await saving; await ticks();
  await again.box.button("Delete").click();
  const ask = again.box.querySelector(".gm-ask");
  assert.match(ask.textContent, /^Delete First from this browser\? It stays in your Armory, to open again\./);
  await ask.button("Delete").click();
  assert.equal(again.box.querySelector(".gm-msg").textContent, "Deleted First from this browser; it is still in your Armory.");
});

test("opening from the Armory the item a late save linked finds the browser's copy: no second one", async () => {
  const storage = store([{ id: "m1", name: "First", data: E.newData("ctf", "expert") }]);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory } });
  await again.ed.ready;
  saves.restore();
  saves.release(); await saving; await ticks();
  await again.ed.openArmory("a1"); await ticks();
  assert.equal(again.ed.modes().length, 1);
  assert.equal(again.ed.modes()[0].armory, "a1");
  assert.match(again.box.querySelector(".gm-msg").textContent, /^Opened First from your Armory\.$/);
});

test("the newer editor's top shows a link a late save recorded once it redraws", async () => {
  const storage = store([{ id: "m1", name: "First", data: E.newData("ctf", "expert") }]);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  const saves = hold(armory, "save");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  assert.equal(hint(again.box), "Kept in this browser.");
  saves.release(); await saving; await ticks();
  again.ed.open("m1");
  assert.equal(hint(again.box), "Kept in this browser and your Armory.");
});

test("the newer editor's unchanged re-save answering after a replaced editor's late save: its own link stands", async () => {
  const mode = linkedMode("a1");
  const storage = store([mode]);
  const old = armoryOf({ items: [itemOf("a1", mode)] });
  const first = mount({ storage, extra: { armory: old } });
  await first.ed.ready;
  const mine = armoryOf({ items: [itemOf("a1", mode)] });
  const again = mount({ storage, extra: { armory: mine } });
  await again.ed.ready;
  // the old editor (replaced now) edits and saves; the newer one re-saves its unchanged copy
  const oldSaves = hold(old, "replace");
  await first.box.button("Rename").click();
  first.box.querySelector(".gm-name").value = "Old name";
  await first.box.querySelector(".gm-ask").button("Rename").click();
  const oldSaving = first.box.button("Save to my Armory").click();
  await tick();
  const mySaves = hold(mine, "replace");
  const mySaving = again.box.button("Save to my Armory").click();
  await tick();
  oldSaves.release(); await oldSaving; await ticks();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].saved, E.signature("Old name", mode.data), "the late save filled it in");
  mySaves.release(); await mySaving; await ticks();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY))[0];
  assert.equal(kept.saved, mode.saved, "the newer editor's own answer, though its value didn't change");
  assert.equal(hint(again.box), "Kept in this browser and your Armory.");
});

test("a replaced editor's late replace records its saved, and the newer editor's next edit keeps it", async () => {
  const mode = linkedMode("a1");
  const storage = store([mode]);
  const armory = armoryOf({ items: [itemOf("a1", mode)] });
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  // a rename the first editor keeps, then its Save, held
  await first.box.button("Rename").click();
  first.box.querySelector(".gm-name").value = "Hop";
  await first.box.querySelector(".gm-ask").button("Rename").click();
  const replaces = hold(armory, "replace");
  const saving = first.box.button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory: armoryOf() } });
  await again.ed.ready;
  assert.equal(hint(again.box), "Kept in this browser. Changed since saved to your Armory.");
  replaces.release(); await saving; await ticks();
  assert.equal(JSON.parse(storage.map.get(E.STORE_KEY))[0].saved, E.signature("Hop", mode.data));
  await again.box.button("Duplicate").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY)).find((m) => m.id === "m1");
  assert.equal(kept.saved, E.signature("Hop", mode.data), "kept through the edit");
  again.ed.open("m1");
  assert.equal(hint(again.box), "Kept in this browser and your Armory.");
});

/** Two editors on one browser's modes and one Armory: the first's Save of `id` is held, the second
    is mounted; `release` lets the first's save answer (linking `id` to a1 in what's stored). */
async function twoEditors(modes, id = "m1") {
  const storage = store(modes);
  const armory = armoryOf();
  const first = mount({ storage, extra: { armory } });
  await first.ed.ready;
  first.ed.open(id);
  const saves = hold(armory, "save");
  const saving = first.box.querySelector(".gm-top").button("Save to my Armory").click();
  await tick();
  const again = mount({ storage, extra: { armory } });
  await again.ed.ready;
  return { storage, armory, first, again, saves, release: async () => { saves.release(); await saving; await ticks(); } };
}
const plain = (id, name, kind = "ctf") => ({ id, name, data: E.newData(kind, "expert") });

test("a late save landing while the delete box is open: its answer says the mode is still in the Armory", async () => {
  const { again, saves, release } = await twoEditors([plain("m1", "First")]);
  saves.restore();
  await again.box.button("Delete").click();
  await release();
  await again.box.querySelector(".gm-ask").button("Delete").click();
  assert.equal(again.box.querySelector(".gm-msg").textContent, "Deleted First from this browser; it is still in your Armory.");
});

test("a late save landing while an Armory item is read: the open finds the copy it linked", async () => {
  const { armory, again, saves, release } = await twoEditors([plain("m1", "First")]);
  saves.restore();
  const loads = hold(armory, "load");
  const opening = again.ed.openArmory("a1");
  await tick();
  await release();
  loads.restore();
  loads.release(); await opening; await ticks();
  assert.equal(again.ed.modes().length, 1);
  assert.equal(again.ed.modes()[0].armory, "a1");
});

test("a browser keeping its most game modes opens the item a late save linked to one of them", async () => {
  const modes = Array.from({ length: E.MAX_MODES }, (_, i) => plain(`m${i + 1}`, `Mode ${i + 1}`));
  const { again, saves, release } = await twoEditors(modes);
  saves.restore();
  await release();
  await again.ed.openArmory("a1"); await ticks();
  assert.equal(again.ed.modes().length, E.MAX_MODES);
  assert.match(again.box.querySelector(".gm-msg").textContent, /^Opened Mode 1 from your Armory\.$/);
});

test("a late save landing during Save all: the mode it linked is saved to that item, not as a second one", async () => {
  const { armory, again, saves, release } = await twoEditors([plain("m1", "First"), plain("m2", "Second", "turf")], "m2");
  const moving = again.box.querySelector(".gm-move").button("Save to my Armory").click();
  await tick();
  await release(); // the first editor's Second: a1
  saves.restore();
  saves.release(); await moving; await ticks(); // the second's First: a2, then Second
  assert.deepEqual(armory.calls.filter((c) => c[0] === "save").map((c) => c[1].name), ["Second", "First"]);
  assert.deepEqual(armory.calls.filter((c) => c[0] === "replace").map((c) => c[1]), ["a1"]);
  assert.equal(again.ed.modes().find((m) => m.id === "m2").armory, "a1");
});

test("a stored link taken up by a redraw, then changed again in storage: the next edit keeps the second", async () => {
  const mode = linkedMode("a1");
  const storage = store([mode]);
  const { box, ed } = mount({ storage, extra: { armory: armoryOf() } });
  await ed.ready;
  const relink = (armory, name) => {
    const list = JSON.parse(storage.map.get(E.STORE_KEY));
    Object.assign(list[0], { armory, saved: E.signature(name, mode.data) });
    storage.map.set(E.STORE_KEY, JSON.stringify(list));
  };
  relink("a2", "Other");
  ed.open("m1");
  assert.equal(ed.modes()[0].armory, "a2");
  assert.match(hint(box), /Changed since saved to your Armory\.$/);
  relink("a3", mode.name);
  await box.button("Duplicate").click();
  const kept = JSON.parse(storage.map.get(E.STORE_KEY)).find((m) => m.id === "m1");
  assert.equal(kept.armory, "a3", "the second link, not written over");
  assert.equal(kept.saved, mode.saved);
  ed.open("m1");
  assert.equal(ed.modes().find((m) => m.id === "m1").armory, "a3");
  assert.doesNotMatch(hint(box), /Changed since/, "the second link's saved, shown");
});
