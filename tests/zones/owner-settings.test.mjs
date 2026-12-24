// The arena's All settings editor (static/owner-settings.js, website#121, website#250): panels from
// the operator's groups, else families by [Section]; the settings' names, labels and help
// (zone-link 0.14.0); bool, choice and int types; search, group chips and Only changed; reset to
// the default; one bar collecting every edit; and the preview (set_arena_settings with dry_run) in
// a dialog before one Apply, against a stub zone.
// Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import {
  typeWords, valueProblem, panelOf, panels, missingNote, previewLines, localPreview, settingsEditor, nameOf,
  familyOf, matches, slides, byOperator,
} from "../../static/owner-settings.js";

const settle = async (n = 20) => { for (let i = 0; i < n; i++) await tick(); };

/** The editor's helpers, as zone-owner.js gives them, over the fake DOM. */
function kit() {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let n = 0;
  return {
    el, id: (p) => `${p}-${++n}`,
    button: (words, cls = "btn") => { const b = el("button", cls, words); b.type = "button"; return b; },
    status: () => el("p", "formmsg"),
    say: (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; },
    refused: (r) => `refused: ${r.data?.error?.zone_code || r.status}`,
  };
}

const SETTINGS = () => [
  { section: "Team", key: "MaxPerTeam", type: { type: "int", min: 1, max: 16 }, value: "8" },
  { section: "Flag", key: "FlagReward", type: { type: "int", min: 0, max: 10000 }, value: null },
  { section: "Misc", key: "TimedGame", type: { type: "int", min: 0, max: 360000 }, value: null, label: "Game length", help: "In hundredths of a second; 0 for no time limit.", group: "Time" },
  { section: "Flag", key: "FlagDropOnDeath", type: { type: "bool" }, value: null, label: "Drop flags on death", group: "Rules" },
  { section: "Soccer", key: "Mode", type: { type: "choice", options: ["0", "1", "2", "3"] }, value: "1", group: "Scoring" },
  { section: "Warbird", key: "BulletSpeed", type: { type: "int", min: 1000, max: 5000 }, value: "2000" },
  { section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: "Hi." },
];

/** A stub zone keeping `settings`; `dry`: what a dry run answers, a function of the changes, or
    "old" for a zone that refuses dry_run as bad_request. */
function zone(settings, { dry } = {}) {
  const calls = [];
  const ask = async (op, args) => {
    calls.push({ op, args: structuredClone(args) });
    await tick();
    if (op !== "set_arena_settings") return { ok: false, status: 404, data: {} };
    if (args.dry_run) {
      if (dry === "old") return { ok: false, status: 409, data: { error: { code: "zone_error", zone_code: "bad_request" } } };
      if (typeof dry === "function") return { ok: true, data: { ok: dry(args.changes) } };
      const changes = args.changes.map((c) => ({ section: c.section, key: c.key, from: settings.find((s) => s.key === c.key).value ?? null, to: c.value }));
      return { ok: true, data: { ok: { arena: args.name, dry_run: true, changes, refused: [] } } };
    }
    for (const c of args.changes) settings.find((s) => s.section === c.section && s.key === c.key).value = c.value;
    return { ok: true, data: { ok: { arena: args.name, settings: args.changes } } };
  };
  return { ask, calls };
}

function open(settings, opts = {}) {
  const k = kit();
  const z = zone(settings, opts);
  const sec = k.el("div", "ow-part");
  const editor = settingsEditor(sec, settings, { ...k, name: "duel-pit", op: "set_arena_settings", ask: opts.ask || z.ask, restart: opts.restart });
  const box = (id) => sec.all().find((e) => e.dataset.setting === id);
  return { sec, z, box, editor };
}

test("types in words and values checked by type, bool and choice included", () => {
  assert.equal(typeWords({ type: "bool" }), "On or off.");
  assert.equal(typeWords({ type: "choice", options: ["a", "b"] }), "One of a, b.");
  assert.equal(valueProblem({ type: "bool" }, "1"), "");
  assert.match(valueProblem({ type: "bool" }, "true"), /On \(1\) or off \(0\)/);
  assert.equal(valueProblem({ type: "choice", options: ["On", "off"] }, "On"), "");
  assert.match(valueProblem({ type: "choice", options: ["On", "off"] }, "on"), /One of On, off/, "options keep their case");
  assert.equal(valueProblem({ type: "choice", options: ["a"] }, ""), "", "empty: the default");
});

test("panels: the operator's group first, else by section and key; named panels the zone lacks are noted", () => {
  const s = SETTINGS();
  assert.deepEqual(s.map(panelOf), ["Teams", "Scoring", "Time", "Rules", "Scoring", "Ships", "Other"]);
  assert.equal(panelOf({ section: "Ship3", key: "X" }), "Ships");
  assert.equal(panelOf({ section: "Misc", key: "X", group: "teams" }), "Teams", "a known name in any case");
  const p = panels(s);
  assert.deepEqual(p.panels.map((x) => x.name), ["Teams", "Scoring", "Time", "Ships", "Rules", "Other"]);
  assert.deepEqual(p.missing, []);
  const only = panels([{ ...s[0], group: "Teams" }, s[6]]);
  assert.deepEqual(only.missing, ["Scoring", "Time"]);
  assert.match(missingNote(only.missing), /^Scoring and Time: this zone doesn't let owners change any of these settings/);
  assert.equal(nameOf(s[2]), "Game length");
  assert.equal(nameOf(s[0]), "Team:MaxPerTeam");
});

test("the editor: panels as fieldsets, labels and help shown, bool and choice as selects", () => {
  const { sec, box } = open(SETTINGS());
  const legends = sec.all().filter((e) => e.className === "os-legend").map((e) => e._text);
  assert.deepEqual(legends, ["Teams", "Scoring", "Time", "Ships", "Rules", "Other"]);
  assert.match(sec.textContent, /Game length/);
  assert.match(sec.textContent, /In hundredths of a second; 0 for no time limit\./);
  assert.match(sec.textContent, /Misc:TimedGame/, "the key is still shown beside a label");
  const sw = box("Flag:FlagDropOnDeath");
  assert.equal(sw.tagName, "BUTTON");
  assert.equal(sw.getAttribute("role"), "switch");
  assert.equal(sw.dataset.state, "default", "untouched: the arena's default");
  assert.deepEqual(box("Soccer:Mode").children.map((o) => o.value), ["", "0", "1", "2", "3"]);
  assert.equal(box("Soccer:Mode").value, "1");
  assert.equal(box("Team:MaxPerTeam").tagName, "INPUT");
  assert.doesNotMatch(sec.textContent, /hidden/, "no note when every named panel has settings");
});

test("with the operator's groups, Teams, Scoring and Time are hidden with a note when the zone lists none of theirs", () => {
  const { sec } = open([{ section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: null, group: "Messages" }]);
  assert.deepEqual(sec.all().filter((e) => e.className === "os-legend").map((e) => e._text), ["Messages"]);
  assert.match(sec.textContent, /Teams, Scoring and Time: this zone doesn't let owners change any of these settings, so those panels are hidden\./);
  assert.match(sec.textContent, /Ships: this zone doesn't let owners change ship settings, so the ship wizard is off\./);
});

test("Save previews with a dry run, and only Apply writes", async () => {
  const settings = SETTINGS();
  const { sec, z, box } = open(settings);
  box("Team:MaxPerTeam").value = "10";
  await box("Flag:FlagDropOnDeath").fire("change");
  box("Flag:FlagDropOnDeath").value = "1";
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.equal(z.calls.length, 1);
  assert.equal(z.calls[0].args.dry_run, true);
  assert.match(sec.textContent, /Team:MaxPerTeam: 8 → 10/);
  assert.match(sec.textContent, /Drop flags on death: \(default\) → On/);
  assert.equal(settings[0].value, "8", "nothing written yet");
  await sec.button("Apply 2 changes").click();
  await settle();
  assert.equal(z.calls.length, 2);
  assert.equal(z.calls[1].args.dry_run, undefined);
  assert.equal(settings[0].value, "10");
  assert.equal(settings[3].value, "1");
  assert.match(sec.textContent, /Saved 2 settings\./);
});

test("refused rows in the preview are shown, and Apply stays off", async () => {
  const { sec, z, box } = open(SETTINGS(), {
    dry: (changes) => ({ changes: [], refused: changes.map((c) => ({ section: c.section, key: c.key, code: "forbidden" })) }),
  });
  box("Misc:GreetMessage").value = "Hello.";
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.match(sec.textContent, /The zone would refuse some of these/);
  assert.match(sec.textContent, /Misc:GreetMessage: owners may not change it/);
  const apply = sec.button("Apply 1 change");
  assert.equal(apply.disabled, true);
  await apply.click();
  assert.equal(z.calls.length, 1, "nothing written");
});

test("a zone that can't preview (before zone-link 0.14.0): the site's own diff, then Apply", async () => {
  const settings = SETTINGS();
  const { sec, z, box } = open(settings, { dry: "old" });
  box("Misc:GreetMessage").value = "";
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.match(sec.textContent, /This zone can't preview changes, so this is what the site will send:/);
  assert.match(sec.textContent, /Misc:GreetMessage: Hi\. → \(default\)/);
  await sec.button("Apply 1 change").click();
  await settle();
  assert.deepEqual(z.calls[1].args, { name: "duel-pit", changes: [{ section: "Misc", key: "GreetMessage", value: null }] });
  assert.equal(settings[6].value, null);
});

test("Keep editing drops the preview; a wrong value is caught before the zone is asked", async () => {
  const { sec, z, box } = open(SETTINGS());
  box("Team:MaxPerTeam").value = "99";
  await sec.querySelector("form").fire("submit");
  assert.equal(z.calls.length, 0);
  assert.match(sec.textContent, /Team:MaxPerTeam: From 1 to 16\./);
  box("Team:MaxPerTeam").value = "12";
  await sec.querySelector("form").fire("submit");
  await settle();
  await sec.button("Keep editing").click();
  assert.equal(sec.querySelector(".os-preview").hidden, true);
  assert.equal(sec.button("Apply 1 change"), null);
});

test("preview lines from a dry run's answer, and the site's own diff", () => {
  const s = SETTINGS();
  const lines = previewLines(s, { changes: [{ section: "flag", key: "flagdropondeath", from: "0", to: "1" }], refused: [{ section: "Soccer", key: "Mode", code: "bad_value" }] });
  assert.deepEqual(lines.map((l) => l.text), ["Drop flags on death: Off → On", "Soccer:Mode: the zone won't take that value"]);
  assert.deepEqual(localPreview(s, [{ section: "Team", key: "MaxPerTeam", value: null }]).changes, [{ section: "Team", key: "MaxPerTeam", from: "8", to: null }]);
});

/* ------------------------------------------------------------ the grid (website#250) */

/** A zone with no operator groups: the families by [Section]. */
const PLAIN = () => [
  { section: "Warbird", key: "InitialSpeed", type: { type: "int", min: 0, max: 5000 }, value: "2000" },
  { section: "Javelin", key: "InitialSpeed", type: { type: "int", min: 0, max: 5000 }, value: null },
  { section: "Bomb", key: "BombDamageLevel", type: { type: "int", min: 0, max: 2000 }, value: null },
  { section: "Bullet", key: "BulletDamageLevel", type: { type: "int", min: 0, max: 400 }, value: "200" },
  { section: "Prize", key: "PrizeDelay", type: { type: "int", min: 0, max: 100000 }, value: null },
  { section: "Team", key: "MaxPerTeam", type: { type: "int", min: 1, max: 16 }, value: "8" },
  { section: "Flag", key: "CarryFlags", type: { type: "choice", options: ["0", "1", "2"] }, value: null },
  { section: "Soccer", key: "BallBounce", type: { type: "bool" }, value: null },
  { section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: "Hi." },
  { section: "Chat", key: "MessageReliable", type: { type: "bool" }, value: "1" },
  { section: "Net", key: "AntiwarpSendPercent", type: { type: "int", min: 0, max: 100 }, value: null },
  { section: "Spawn", key: "Team0-Radius", type: { type: "int", min: 0, max: 500 }, value: null },
  { section: "Custom", key: "Thing", type: { type: "text", max: 8 }, value: null },
];

/** The set_arena_settings calls (the Spawns panel also reads the map with get_map). */
const writesOf = (z) => z.calls.filter((c) => c.op === "set_arena_settings");
const legends = (sec) => sec.all().filter((e) => e.className === "os-legend").map((e) => e._text);
const shownRows = (sec) => sec.all().filter((e) => e.dataset.row && !e.hidden && !e.parent.parent.hidden).map((e) => e.dataset.row);
const chip = (sec, group) => sec.all().find((e) => e.className === "os-chip" && e.dataset.group === group);

test("grouping: the operator's groups when given, else families by [Section], each a chip with its count", () => {
  const p = PLAIN();
  assert.equal(byOperator(p), false);
  assert.deepEqual(p.map(familyOf), ["Ships", "Ships", "Weapons", "Weapons", "Prizes", "Game rules", "Flags and balls", "Flags and balls", "Chat", "Chat", "Network", "Spawns", "Other"]);
  assert.deepEqual(panels(p).panels.map((x) => x.name), ["Ships", "Weapons", "Prizes", "Game rules", "Spawns", "Flags and balls", "Chat", "Network", "Other"]);
  assert.deepEqual(panels(p).missing, [], "no named-panel notes without the operator's groups");
  assert.equal(byOperator(SETTINGS()), true);
  const { sec } = open(p);
  assert.deepEqual(legends(sec), ["Ships", "Weapons", "Prizes", "Game rules", "Spawns", "Flags and balls", "Chat", "Network", "Other"]);
  const chips = sec.all().filter((e) => e.className === "os-chip").map((c) => c.textContent);
  assert.deepEqual(chips, ["All13", "Ships2", "Weapons2", "Prizes1", "Game rules1", "Spawns1", "Flags and balls2", "Chat2", "Network1", "Other1"]);
  assert.equal(chip(sec, "").getAttribute("aria-pressed"), "true");
  // the operator's groups: PANELS first, then their own, then Other
  const { sec: op } = open(SETTINGS());
  assert.deepEqual(op.all().filter((e) => e.className === "os-chip").map((c) => c.dataset.group), ["", "teams", "scoring", "time", "ships", "rules", "other"]);
});

test("a chip narrows to its group; search looks through every group, by label, Section:Key and help", async () => {
  const { sec } = open(PLAIN());
  await chip(sec, "weapons").click();
  assert.equal(chip(sec, "weapons").getAttribute("aria-pressed"), "true");
  assert.deepEqual(shownRows(sec), ["Bomb:BombDamageLevel", "Bullet:BulletDamageLevel"]);
  const q = sec.querySelector(".os-search");
  await q.type_("warbird speed");
  assert.deepEqual(shownRows(sec), ["Warbird:InitialSpeed"], "found outside the chosen chip");
  assert.match(sec.querySelector(".os-found").textContent, /1 setting shown\./);
  await q.type_("Team:MaxPerTeam");
  assert.deepEqual(shownRows(sec), ["Team:MaxPerTeam"]);
  await q.type_("zzz");
  assert.deepEqual(shownRows(sec), []);
  assert.match(sec.querySelector(".os-found").textContent, /No setting matches\./);
  await q.type_("");
  assert.deepEqual(shownRows(sec), ["Bomb:BombDamageLevel", "Bullet:BulletDamageLevel"], "back to the chip");
  // labels and help count too
  const t = { section: "Misc", key: "TimedGame", label: "Game length", help: "In hundredths of a second." };
  assert.ok(matches(t, "game length"));
  assert.ok(matches(t, "hundredths"));
  assert.ok(matches(t, "misc timedgame"));
  assert.ok(!matches(t, "warbird"));
});

test("Only changed keeps the settings with a value of their own, and those being edited", async () => {
  const { sec, box } = open(PLAIN());
  const only = sec.querySelector(".os-only").children[0];
  only.checked = true;
  await only.fire("change");
  assert.deepEqual(shownRows(sec), ["Warbird:InitialSpeed", "Bullet:BulletDamageLevel", "Team:MaxPerTeam", "Misc:GreetMessage", "Chat:MessageReliable"]);
  await box("Custom:Thing").type_("x");
  assert.ok(shownRows(sec).includes("Custom:Thing"));
});

test("rows: a slider for a small range, a switch for bool, a dot for a value of its own, and ↺ back to the default", async () => {
  assert.equal(slides({ type: "int", min: 0, max: 1000 }), true);
  assert.equal(slides({ type: "int", min: 0, max: 5000 }), false);
  const settings = PLAIN();
  const { sec, z, box } = open(settings);
  const slider = sec.all().find((e) => e.dataset.slider === "Team:MaxPerTeam");
  assert.ok(slider, "1 to 16 gets a slider");
  assert.equal(sec.all().find((e) => e.dataset.slider === "Warbird:InitialSpeed"), undefined, "0 to 5000 doesn't");
  slider.value = "12";
  await slider.fire("input");
  assert.equal(box("Team:MaxPerTeam").value, "12", "the slider fills the box");
  await box("Team:MaxPerTeam").type_("4");
  assert.equal(slider.value, "4", "and the box moves the slider");
  // the switch: Default until touched, then On and Off
  const sw = box("Soccer:BallBounce");
  assert.equal(sw.value, "");
  await sw.click();
  assert.equal(sw.value, "1");
  assert.equal(sw.getAttribute("aria-checked"), "true");
  await sw.click();
  assert.equal(sw.value, "0");
  // the dot and ↺
  const row = (id) => sec.all().find((e) => e.dataset.row === id);
  assert.equal(row("Warbird:InitialSpeed").dataset.own, "1");
  assert.equal(row("Javelin:InitialSpeed").dataset.own, "");
  const reset = row("Warbird:InitialSpeed").querySelector(".os-reset");
  assert.equal(row("Javelin:InitialSpeed").querySelector(".os-reset").disabled, true, "nothing to reset");
  await reset.click();
  assert.equal(box("Warbird:InitialSpeed").value, "");
  assert.equal(row("Warbird:InitialSpeed").dataset.own, "");
  assert.equal(row("Warbird:InitialSpeed").dataset.edited, "1");
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(writesOf(z)[0].args.changes.find((c) => c.key === "InitialSpeed"), { section: "Warbird", key: "InitialSpeed", value: null }, "reset is the empty value");
  // the (i): help, Section:Key, range and default, opened by a tap
  const info = row("Team:MaxPerTeam").querySelector(".os-info");
  assert.match(row("Team:MaxPerTeam").querySelector(".os-tip").textContent, /Team:MaxPerTeam.*A whole number from 1 to 16\..*Default/);
  await info.click();
  assert.equal(info.getAttribute("aria-expanded"), "true");
});

test("edits collect in one bar; Discard puts them back; several changes go in one set_arena_settings", async () => {
  const settings = PLAIN();
  const { sec, z, box } = open(settings);
  const bar = sec.querySelector(".os-bar");
  assert.equal(bar.hidden, true, "no bar without a change");
  await box("Warbird:InitialSpeed").type_("2500");
  await box("Bomb:BombDamageLevel").type_("900");
  await box("Soccer:BallBounce").click();
  await sec.querySelector(".os-select").fire("change"); // unchanged: still counts 3
  assert.equal(bar.hidden, false);
  assert.equal(sec.querySelector(".os-bar-count").textContent, "3 changes");
  await sec.button("Discard").click();
  assert.equal(bar.hidden, true);
  assert.equal(box("Warbird:InitialSpeed").value, "2000");
  assert.equal(box("Soccer:BallBounce").value, "");
  assert.equal(writesOf(z).length, 0, "nothing sent");

  await box("Warbird:InitialSpeed").type_("2500");
  await box("Bomb:BombDamageLevel").type_("900");
  await box("Misc:GreetMessage").type_("Welcome!");
  await sec.querySelector("form").fire("submit"); // the bar's Review and apply
  await settle();
  const dialog = sec.querySelector(".os-preview");
  assert.equal(dialog.tagName, "DIALOG");
  assert.equal(dialog.hidden, false);
  assert.match(dialog.textContent, /Warbird:InitialSpeed: 2000 → 2500/);
  assert.match(dialog.textContent, /Misc:GreetMessage: Hi\. → Welcome!/);
  await sec.button("Apply 3 changes").click();
  await settle();
  const writes = writesOf(z).filter((c) => !c.args.dry_run);
  assert.equal(writes.length, 1, "one write for every change");
  assert.deepEqual(writes[0].args.changes.map((c) => c.key), ["InitialSpeed", "BombDamageLevel", "GreetMessage"]);
  assert.equal(writesOf(z).length, 2, "one dry run, one write");
  assert.equal(dialog.hidden, true);
  assert.equal(bar.hidden, true, "applied: nothing left to apply");
  assert.match(sec.textContent, /Saved 3 settings\./);
  assert.equal(settings[0].value, "2500");
});

test("a refused Apply is said in the dialog and keeps the edits", async () => {
  const settings = PLAIN();
  const k = kit();
  let n = 0;
  const ask = async (op, args) => { if (op === "set_arena_settings") n++; await tick(); return args.dry_run ? { ok: true, data: { ok: { changes: args.changes.map((c) => ({ ...c, from: null, to: c.value })), refused: [] } } } : { ok: false, status: 409, data: { error: { code: "zone_error", zone_code: "limit_reached" } } }; };
  const sec = k.el("div");
  settingsEditor(sec, settings, { ...k, name: "duel-pit", op: "set_arena_settings", ask });
  const box = sec.all().find((e) => e.dataset.setting === "Team:MaxPerTeam");
  await box.type_("10");
  await sec.querySelector("form").fire("submit");
  await settle();
  await sec.button("Apply 1 change").click();
  await settle();
  assert.equal(n, 2);
  assert.match(sec.querySelector(".os-preview").textContent, /refused: limit_reached/);
  assert.equal(box.value, "10");
  assert.equal(settings[5].value, "8");
});

// ---- From a settings file, batches of 64, and the restart offer (website#338) ---------------------

test("a settings file fills the rows it may, says what it skipped and why, and nothing is sent until Review", async () => {
  const settings = SETTINGS();
  const { sec, z, box, editor } = open(settings);
  const out = editor.importText("arena.conf", "[Team]\nMaxPerTeam=10\n[Flag]\nFlagDropOnDeath=1\n[Javelin]\nBulletSpeed=3000\n[Warbird]\nBulletSpeed=99\n[Misc]\nGreetMessage=Hi.\n[Packs]\nRequired=x\nnonsense\n");
  assert.equal(z.calls.length, 0, "nothing sent");
  assert.deepEqual(out.changes.map((c) => c.key), ["MaxPerTeam", "FlagDropOnDeath"]);
  assert.equal(box("Team:MaxPerTeam").value, "10");
  assert.equal(box("Flag:FlagDropOnDeath").value, "1");
  assert.match(sec.textContent, /From arena\.conf: 2 settings filled in, 1 already the same, 4 lines skipped\. Review and apply to see what the zone would change\./);
  assert.match(sec.textContent, /Line 6: Javelin:BulletSpeed: this zone doesn't let owners change it\./, "a locked key, with the reason");
  assert.match(sec.textContent, /Line 8: Warbird:BulletSpeed: From 1000 to 5000\./, "a value its type refuses");
  assert.match(sec.textContent, /Line 12: Packs:Required: packs change only on the Look tab\./);
  assert.match(sec.textContent, /Line 13: nonsense: no value/);
  assert.match(sec.textContent, /2 changes/, "the bar counts them before Apply");
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.equal(z.calls[0].args.dry_run, true);
  assert.deepEqual(z.calls[0].args.changes.map((c) => c.key), ["MaxPerTeam", "FlagDropOnDeath"]);
});

test("a settings file over 256 KB is refused unread; one with no settings says so", async () => {
  const { sec, editor } = open(SETTINGS());
  let read = false;
  const r = await editor.importFile({ name: "huge.conf", size: 300 * 1024, text: async () => { read = true; return ""; } });
  assert.equal(r, null);
  assert.equal(read, false);
  assert.match(sec.textContent, /That file is 300 KB; a settings file must be 256 KB or smaller\./);
  await editor.importFile({ name: "empty.cfg", size: 10, text: async () => "; nothing\n" });
  assert.match(sec.textContent, /empty\.cfg has no settings in it/);
});

/** 70 int owner settings, all 0. */
const MANY = () => Array.from({ length: 70 }, (_, i) => ({ section: "Many", key: `K${i}`, type: { type: "int", min: 0, max: 9 }, value: "0" }));

test("more than 64 changes are previewed and applied in batches of at most 64", async () => {
  const settings = MANY();
  const { sec, z, editor } = open(settings);
  editor.importText("big.conf", "[Many]\n" + settings.map((s) => `${s.key}=5`).join("\n"));
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(z.calls.map((c) => [c.args.dry_run === true, c.args.changes.length]), [[true, 64], [true, 6]]);
  assert.match(sec.textContent, /Many:K69: 0 → 5/, "the second batch's answer is in the preview");
  await sec.button("Apply 70 changes").click();
  await settle(); await settle();
  assert.deepEqual(z.calls.slice(2).map((c) => [c.args.dry_run === true, c.args.changes.length]), [[false, 64], [false, 6]]);
  assert.ok(settings.every((s) => s.value === "5"));
  assert.match(sec.textContent, /Saved 70 settings\./);
});

test("a batch the zone refuses stops there: what was saved stays saved, and the message says how many", async () => {
  const settings = MANY();
  let writes = 0;
  const z = { calls: [] };
  const ask = async (op, args) => {
    z.calls.push(args); await tick();
    if (args.dry_run) return { ok: true, data: { ok: { changes: args.changes.map((c) => ({ section: c.section, key: c.key, from: "0", to: c.value })), refused: [] } } };
    if (++writes === 2) return { ok: false, status: 409, data: { error: { zone_code: "limit_reached" } } };
    for (const c of args.changes) settings.find((s) => s.key === c.key).value = c.value;
    return { ok: true, data: { ok: {} } };
  };
  const { sec, editor } = open(settings, { ask });
  editor.importText("big.conf", "[Many]\n" + settings.map((s) => `${s.key}=5`).join("\n"));
  await sec.querySelector("form").fire("submit");
  await settle();
  await sec.button("Apply 70 changes").click();
  await settle(); await settle();
  assert.equal(settings.filter((s) => s.value === "5").length, 64);
  assert.match(sec.textContent, /Saved 64 of 70 settings; the rest weren't: refused: limit_reached/);
});

test("after Apply, a zone that lets owners restart offers a restart; one that doesn't, doesn't", async () => {
  for (const restart of [true, false]) {
    const settings = SETTINGS();
    const z = zone(settings);
    const calls = [];
    const ask = async (op, args) => { calls.push(op); if (op === "restart_arena") { await tick(); return { ok: true, data: { ok: {} } }; } return z.ask(op, args); };
    const { sec, box } = open(settings, { ask, restart });
    box("Team:MaxPerTeam").value = "10";
    await sec.querySelector("form").fire("submit");
    await settle();
    await sec.button("Apply 1 change").click();
    await settle();
    const offer = sec.all().find((e) => e.className === "os-restart");
    assert.equal(offer.hidden, !restart);
    if (restart) {
      await sec.button("Restart arena now…").click();
      await settle();
      assert.deepEqual(calls.filter((o) => o === "restart_arena"), [], "asked first: nothing sent on one click");
      assert.match(sec.textContent, /Restart duel-pit now\? Everyone in it re-enters and the scores start over\./);
      await sec.button("Restart duel-pit").click();
      await settle();
      assert.deepEqual(calls.filter((o) => o === "restart_arena"), ["restart_arena"]);
      assert.match(sec.textContent, /duel-pit restarted\./);
    }
  }
});

test("a refused restart is worded as a control op's; Cancel sends nothing", async () => {
  const settings = SETTINGS();
  const z = zone(settings);
  const calls = [];
  const ask = async (op, args) => { calls.push(op); if (op === "restart_arena") return { ok: false, status: 409, data: { error: { zone_code: "not_running" } } }; return z.ask(op, args); };
  const k = kit();
  const sec = k.el("div", "ow-part");
  settingsEditor(sec, settings, { ...k, name: "duel-pit", op: "set_arena_settings", ask, restart: true, restartRefused: (r) => `control: ${r.data.error.zone_code}` });
  sec.all().find((e) => e.dataset.setting === "Team:MaxPerTeam").value = "10";
  await sec.querySelector("form").fire("submit"); await settle();
  await sec.button("Apply 1 change").click(); await settle();
  await sec.button("Restart arena now…").click();
  await sec.button("Cancel").click();
  assert.deepEqual(calls.filter((o) => o === "restart_arena"), []);
  await sec.button("Restart arena now…").click();
  await sec.button("Restart duel-pit").click(); await settle();
  assert.match(sec.textContent, /control: not_running/);
});

test("an older zone that can't preview, with more than 64 changes: the site's own diff, then a write in batches", async () => {
  const settings = MANY();
  const { sec, z, editor } = open(settings, { dry: "old" });
  editor.importText("big.conf", "[Many]\n" + settings.map((s) => `${s.key}=5`).join("\n"));
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.match(sec.textContent, /This zone can't preview changes/);
  await sec.button("Apply 70 changes").click();
  await settle(); await settle();
  assert.deepEqual(z.calls.map((c) => [c.args.dry_run === true, c.args.changes.length]), [[true, 64], [false, 64], [false, 6]]);
  assert.ok(settings.every((s) => s.value === "5"));
});

test("while Apply writes, Escape doesn't close the preview, and Keep editing is off", async () => {
  const settings = MANY();
  let release;
  const z = zone(settings);
  const ask = async (op, args) => { if (!args.dry_run && op === "set_arena_settings") await new Promise((r) => { release = r; }); return z.ask(op, args); };
  const { sec, editor } = open(settings, { ask });
  editor.importText("big.conf", "[Many]\nK1=5\n");
  await sec.querySelector("form").fire("submit");
  await settle();
  const dialog = sec.all().find((e) => e.tagName === "DIALOG");
  const applying = sec.button("Apply 1 change").click(); // held by the zone until release()
  await settle();
  let prevented = false;
  await dialog.fire("cancel", { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, "Escape is held while the save runs");
  assert.equal(sec.button("Keep editing").disabled, true);
  release(); await applying; await settle();
  assert.match(sec.textContent, /Saved 1 setting\./);
});

test("a refused Apply is said on the page too, so it shows when the preview was closed meanwhile", async () => {
  const settings = SETTINGS();
  const z = zone(settings);
  let release;
  const ask = async (op, args) => {
    if (op === "set_arena_settings" && !args.dry_run) { await new Promise((r) => { release = r; }); return { ok: false, status: 409, data: { error: { zone_code: "limit_reached" } } }; }
    return z.ask(op, args);
  };
  const { sec, box } = open(settings, { ask });
  box("Team:MaxPerTeam").value = "10";
  await sec.querySelector("form").fire("submit");
  await settle();
  const dialog = sec.all().find((e) => e.tagName === "DIALOG");
  const applying = sec.button("Apply 1 change").click();
  await settle();
  await dialog.fire("close"); // a second Escape in Chrome closes it anyway
  release(); await applying; await settle();
  assert.equal(settings[0].value, "8", "nothing written");
  const page = sec.all().find((e) => e.parent === sec.querySelector("form") && /formmsg/.test(e.className));
  assert.match(page.textContent, /^Nothing was saved: refused: limit_reached/);
});

/* ------------------------------------------------------------ OwnerSettings = all (website#493, zone-link 0.27.0) */

import { lockedReason, addProblem, ALL_TYPE } from "../../static/owner-settings.js";
import { shipOf } from "../../static/ship-wizard.js";

/** The arena's settings as arena_content gives them with `all`: a typed entry first, then the arena's
    others as text 1024. */
const ALL_SETTINGS = () => [
  { section: "Ship1", key: "InitialSpeed", type: { type: "int", min: 0, max: 5000 }, value: "2000" },
  { section: "Misc", key: "GreetMessage", type: { ...ALL_TYPE }, value: "Welcome." },
  { section: "Team", key: "MaxPerTeam", type: { ...ALL_TYPE }, value: "8" },
];

function openAll(settings, opts = {}) {
  const k = kit();
  const z = zone(settings, opts);
  const sec = k.el("div", "ow-part");
  const editor = settingsEditor(sec, settings, { ...k, name: "duel-pit", op: "set_arena_settings", ask: z.ask, all: opts.all ?? true });
  const box = (id) => sec.all().find((e) => e.dataset.setting === id);
  const adder = {
    section: sec.querySelector(".os-add-section"), key: sec.querySelector(".os-add-key"),
    go: sec.querySelector(".os-add-go"),
  };
  return { sec, z, box, editor, adder };
}

test("locked settings: the ones a site can tell from the name, each with its reason", () => {
  assert.match(lockedReason("Lua", "Modules"), /loads modules/);
  assert.match(lockedReason("modules", "AttachModules"), /loads modules/);
  assert.match(lockedReason("Packs", "Required"), /Look tab/);
  assert.match(lockedReason("Npc", "MaxPerArena"), /NPC limits/);
  assert.match(lockedReason("Grants", "Owner"), /rights/);
  assert.match(lockedReason("Security", "SecurityKickoff"), /rights/);
  for (const s of ["Arenas", "Features", "ZoneLink"]) assert.match(lockedReason(s, "X"), /zone's own policy/);
  assert.match(lockedReason("OwnerSettingText", "Misc.GreetMessage.Label"), /operator's wording/);
  assert.match(lockedReason("General", "Map"), /Map tab/);
  assert.match(lockedReason("general", "NEEDCAP"), /who may enter/);
  assert.match(lockedReason("General", "ScoreGroup"), /other arenas/);
  for (const k of ["AdminPassword", "passwd", "BotSecret", "ApiToken"]) assert.match(lockedReason("Misc", k), /password or secret/);
  assert.equal(lockedReason("General", "MaxPlayers"), "", "other General keys are not locked");
  assert.equal(lockedReason("Misc", "GreetMessage"), "");
  assert.equal(lockedReason("ctf_lite", "WinScore"), "", "a module's section is the zone's to refuse");
  assert.match(addProblem("", "X"), /both a section and a key/);
  assert.match(addProblem("My Section", "Key"), /1 to 64 letters/);
  assert.match(addProblem("Lua", "Modules"), /^Lua:Modules is locked: it loads modules\.$/);
  assert.equal(addProblem("Misc", "VictoryMusic"), "");
});

test("with all: the lead says so, Add a setting adds a text row under Added here, and Review sends it", async () => {
  const settings = ALL_SETTINGS();
  const { sec, z, box, adder } = openAll(settings);
  assert.match(sec.textContent, /every setting of their arena except the locked ones/);
  assert.doesNotMatch(sec.textContent, /doesn't let owners (move team spawns|change ship settings)/, "no notes that are false under all");
  assert.ok(adder.go, "Add a setting is there");
  const panel = sec.all().find((e) => e.dataset.added === "1");
  assert.equal(panel.hidden, true, "Added here waits for a setting");
  adder.section.value = "Misc"; adder.key.value = "VictoryMusic";
  await adder.go.click();
  assert.match(sec.textContent, /Misc:VictoryMusic added below, under Added here/);
  assert.equal(panel.hidden, false);
  assert.ok(box("Misc:VictoryMusic"), "a row for it");
  assert.match(sec.textContent, /Text, up to 1024 characters\./);
  await box("Misc:VictoryMusic").type_("2");
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(z.calls[0].args.changes, [{ section: "Misc", key: "VictoryMusic", value: "2" }]);
  assert.match(sec.textContent, /Misc:VictoryMusic: \(default\) → 2/);
  await sec.button("Apply 1 change").click();
  await settle();
  assert.equal(settings.find((s) => s.key === "VictoryMusic").value, "2");
});

test("with all: a locked setting is refused with its reason, and one the arena has is found, not doubled", async () => {
  const settings = ALL_SETTINGS();
  const { sec, box, adder, editor } = openAll(settings);
  adder.section.value = "Lua"; adder.key.value = "Modules";
  await adder.go.click();
  assert.match(sec.textContent, /Lua:Modules is locked: it loads modules\./);
  assert.equal(box("Lua:Modules"), undefined);
  adder.section.value = "Misc"; adder.key.value = "AdminPassword";
  await adder.go.click();
  assert.match(sec.textContent, /Misc:AdminPassword is locked: it holds a password or secret\./);
  adder.section.value = "team"; adder.key.value = "maxperteam";
  await adder.go.click();
  assert.match(sec.textContent, /Team:MaxPerTeam is already one of the arena's settings\./);
  assert.equal(settings.length, 3, "nothing added");
  assert.equal(editor.add("Security", "SecurityKickoff"), "", "add() refuses a locked one too");
});

test("with all: a typed entry still narrows its key; a text row takes up to 1024 characters", async () => {
  const settings = ALL_SETTINGS();
  const { sec, box, z, editor } = openAll(settings);
  await box("Ship1:InitialSpeed").type_("9000");
  await sec.querySelector("form").fire("submit");
  assert.match(sec.textContent, /From 0 to 5000\./);
  assert.equal(z.calls.length, 0, "nothing sent");
  assert.equal(editor.add("ship1", "initialspeed"), "Ship1:InitialSpeed", "Add finds the typed row");
  assert.equal(settings.length, 3, "no text row beside it");
  await box("Ship1:InitialSpeed").type_("2000");
  await box("Misc:GreetMessage").type_("x".repeat(1025));
  await sec.querySelector("form").fire("submit");
  assert.match(sec.textContent, /At most 1024 characters; this is 1025\./);
});

test("with all: a settings file's unknown lines become new settings; locked lines are skipped with the reason", async () => {
  const settings = ALL_SETTINGS();
  const { sec, box, editor } = openAll(settings);
  const out = editor.importText("arena.conf", "[Misc]\nVictoryMusic=3\nGreetMessage=Hi.\nAdminPassword=x\nEmptyOne=\n[Lua]\nModules=extra\n[Packs]\nRequired=x\n");
  assert.equal(box("Misc:VictoryMusic").value, "3");
  const added = sec.all().find((e) => e.dataset.added === "1");
  assert.equal(added.hidden, false, "the new rows are shown");
  assert.equal(box("Misc:VictoryMusic").parent.parent.hidden, false);
  assert.equal(box("Misc:EmptyOne"), undefined, "an empty line adds no row");
  assert.equal(sec.querySelector(".os-chip").children[1].textContent, "4", "the All count follows");
  assert.equal(box("Misc:GreetMessage").value, "Hi.");
  assert.deepEqual(out.changes.map((c) => `${c.section}:${c.key}`), ["Misc:VictoryMusic", "Misc:GreetMessage"]);
  assert.deepEqual(out.skipped.map((k) => k.why), ["locked: it holds a password or secret", "an empty value for a setting the arena doesn't have changes nothing", "locked: it loads modules", "packs change only on the Look tab"]);
  const long = editor.importText("long.conf", `[Misc]\nLongOne=${"x".repeat(1025)}\n`);
  assert.deepEqual(long.skipped.map((k) => k.why), ["At most 1024 characters; this is 1025"]);
  assert.equal(box("Misc:AdminPassword"), undefined);
});

test("with all: the zone's own refusal of a locked setting is worded with its reason when known", () => {
  const refused = [{ section: "Grants", key: "Owner", code: "forbidden" }, { section: "ctf_lite", key: "WinScore", code: "forbidden" }];
  const lines = previewLines(ALL_SETTINGS(), { changes: [], refused }, true);
  assert.deepEqual(lines.map((l) => l.text), ["Grants:Owner: locked: it gives players rights", "ctf_lite:WinScore: the zone locks it"]);
  assert.equal(previewLines(ALL_SETTINGS(), { changes: [], refused })[1].text, "ctf_lite:WinScore: owners may not change it", "without all, as before");
});

test("without all: no Add a setting, and a settings file's unknown lines are skipped as before", async () => {
  const settings = ALL_SETTINGS();
  const { sec, editor, adder } = openAll(settings, { all: false });
  assert.equal(adder.go, null);
  assert.equal(sec.all().find((e) => e.dataset.added === "1"), undefined);
  assert.match(sec.textContent, /The 3 settings this zone lets owners change/);
  const out = editor.importText("arena.conf", "[Misc]\nVictoryMusic=3\n[Lua]\nModules=x\n");
  assert.deepEqual(out.skipped.map((k) => k.why), ["this zone doesn't let owners change it", "locked: it loads modules"]);
  assert.equal(editor.add("Misc", "VictoryMusic"), "");
});

test("with all: a ship's name and ShipN are one ship, in a settings file and in Add, so the typed row is used", async () => {
  for (const [listed, file] of [["Ship1", "Warbird"], ["Warbird", "Ship1"]]) {
    const settings = [{ section: listed, key: "InitialSpeed", type: { type: "int", min: 0, max: 5000 }, value: "2000" }];
    const { sec, box, editor, adder, z } = openAll(settings);
    const id = `${listed}:InitialSpeed`;
    let out = editor.importText("ships.conf", `[${file}]\nInitialSpeed=9000\n`);
    assert.equal(settings.length, 1, `[${file}] adds no row beside ${listed}`);
    assert.equal(out.changes.length, 0);
    assert.match(out.skipped[0].why, /From 0 to 5000/, "the typed range applies");
    out = editor.importText("ships.conf", `[${file}]\nInitialSpeed=3000\n`);
    assert.deepEqual(out.changes.map((c) => `${c.section}:${c.key}=${c.value}`), [`${id}=3000`], "the write goes to the listed section");
    assert.equal(box(id).value, "3000");
    out = editor.importText("all.conf", "[All]\nInitialSpeed=2500\n");
    assert.equal(box(id).value, "2500");
    assert.equal(settings.filter((s) => shipOf(s.section) === 0).length, 1, "[All] adds no second row for this ship");
    adder.section.value = file.toLowerCase(); adder.key.value = "initialspeed";
    await adder.go.click();
    assert.match(sec.textContent, new RegExp(`${id} is already one of the arena's settings`));
    assert.equal(settings.filter((s) => shipOf(s.section) === 0).length, 1);
    assert.equal(z.calls.length, 0);
  }
});

test("with all: an operator group called New stays its own panel; Enter in Add adds", async () => {
  const settings = [{ section: "Misc", key: "A", type: { ...ALL_TYPE }, value: "1", group: "New" }];
  const { sec, box, adder } = openAll(settings);
  assert.ok(sec.all().find((e) => e.dataset.panel === "new" && !e.dataset.added), "the operator's New");
  adder.section.value = "Misc"; adder.key.value = "B";
  await adder.key.fire("keydown", { key: "Enter" });
  assert.ok(box("Misc:B"), "Enter adds");
  const chipNew = sec.all().find((e) => e.dataset.group === "new");
  await chipNew.click();
  assert.equal(sec.all().find((e) => e.dataset.added === "1").hidden, false, "Added here shows under any chip");
});
