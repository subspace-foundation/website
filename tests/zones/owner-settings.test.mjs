// The arena's Settings editor (static/owner-settings.js, website#121): panels from the operator's
// groups and the settings' names, labels and help (zone-link 0.14.0), bool and choice types, and
// the preview (set_arena_settings with dry_run) before Apply, against a stub zone.
// Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import {
  typeWords, valueProblem, panelOf, panels, missingNote, previewLines, localPreview, settingsEditor, nameOf,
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
  const editor = settingsEditor(sec, settings, { ...k, name: "duel-pit", op: "set_arena_settings", ask: z.ask });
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
  const only = panels([s[0], s[6]]);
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
  assert.equal(box("Flag:FlagDropOnDeath").tagName, "SELECT");
  assert.deepEqual(box("Flag:FlagDropOnDeath").children.map((o) => [o.value, o._text]), [["", "Default"], ["1", "On"], ["0", "Off"]]);
  assert.deepEqual(box("Soccer:Mode").children.map((o) => o.value), ["", "0", "1", "2", "3"]);
  assert.equal(box("Soccer:Mode").value, "1");
  assert.equal(box("Team:MaxPerTeam").tagName, "INPUT");
  assert.doesNotMatch(sec.textContent, /hidden/, "no note when every named panel has settings");
});

test("Teams, Scoring and Time are hidden with a note when the zone lists none of theirs", () => {
  const { sec } = open([{ section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: null }]);
  assert.deepEqual(sec.all().filter((e) => e.className === "os-legend").map((e) => e._text), ["Other"]);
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
