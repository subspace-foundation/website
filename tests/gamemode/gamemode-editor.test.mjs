// node --test tests/gamemode   (no packages needed). The game mode editor (website#339): making a
// mode, the locked settings, and Apply through the zone, on the zones tests' small DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { page, tick } from "../zones/dom.mjs";
import * as E from "../../static/gamemode-editor.js";
import { intended } from "../../static/gamemode-locks.js";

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
