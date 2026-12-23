// The Scripts tab of an arena's page (static/script.js, static/script-editor.js, website#492,
// zone-link 0.27.0 "Owner scripts"): the list with each script's state and switch, the editor with
// Save and the compile result, the log, and the wipe of the saved data after the arena's name is
// typed; read only for a co-mod, and only switching off, removing and wiping while the zone has
// owner scripts off. Against a stub zone. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import {
  ownerScripts, zoneHasScripts, nameProblem, scriptProblem, compileWords, scriptRefusal, scriptLogWords, stateWords, sizeWords,
  SCRIPT_MAX,
} from "../../static/script.js";
import { showScripts } from "../../static/script-editor.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };
const ON = { owner_writes: ["settings", "scripts"], owner_scripts: "on" };
const OFF = { owner_writes: ["settings", "scripts"], owner_scripts: "off" };

/** The editor's helpers, as my-arenas.js gives them, over the fake DOM. */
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

/** A stub zone keeping one arena's scripts, as zone-link 0.27.0 has them. `on`: owner scripts on. */
function scriptZone({ on = true, scripts = { game: { source: "print('round')\n", enabled: true } }, store = 120, max = 65536 } = {}) {
  const have = new Map(Object.entries(scripts));
  const calls = [];
  let bytes = store;
  const sha = (s) => `sha-${s.length}`;
  const entry = (name) => {
    const s = have.get(name);
    return { script: name, size: new TextEncoder().encode(s.source).length, sha256: sha(s.source), enabled: s.enabled, state: !on ? "off" : !s.enabled ? "disabled" : "running" };
  };
  const list = () => [...have.keys()].sort((a, b) => (a === "game" ? -1 : b === "game" ? 1 : a < b ? -1 : 1)).map(entry);
  const no = (zone_code, detail) => ({ ok: false, status: 409, error: { code: "zone_error" }, data: { error: { code: "zone_error", message: "", zone_code, ...(detail ? { detail } : {}) } } });
  const yes = (ok) => ({ ok: true, status: 200, data: { ok } });
  const answer = (op, a) => {
    switch (op) {
      case "list_arena_scripts": return yes({ arena: a.name, scripts: list(), store_bytes: bytes, store_max: max });
      case "get_arena_script": return have.has(a.script) ? yes({ arena: a.name, script: entry(a.script), source: have.get(a.script).source }) : no("no_such_script");
      case "set_arena_script":
        if (!on) return no("forbidden");
        if (!have.has(a.script) && have.size >= 8) return no("limit_reached", { limit: "scripts" });
        if (a.source.includes("syntax error")) return no("compile_failed", { errors: [{ line: 2, message: "'=' expected near 'error'" }] });
        have.set(a.script, { source: a.source, enabled: have.has(a.script) ? have.get(a.script).enabled : true });
        return yes({ arena: a.name, script: entry(a.script) });
      case "remove_arena_script":
        if (!have.has(a.script)) return no("no_such_script");
        have.delete(a.script);
        return yes({ arena: a.name, scripts: list() });
      case "set_arena_script_enabled":
        if (!have.has(a.script)) return no("no_such_script");
        if (a.enabled === true && !on) return no("forbidden");
        have.get(a.script).enabled = a.enabled;
        return yes({ arena: a.name, script: entry(a.script) });
      case "arena_script_log": return yes({ arena: a.name, lines: [
        { at: 1800000000, script: "game", line: "round" },
        { at: 1800000060, script: "game", line: "<b>not markup</b>" },
      ] });
      case "wipe_arena_script_data":
        if (String(a.confirm).toLowerCase() !== a.name.toLowerCase()) return no("bad_request");
        bytes = 0;
        return yes({ arena: a.name, store_bytes: 0 });
      default: return no("bad_request");
    }
  };
  const ask = async (op, args) => { calls.push({ op, args: structuredClone(args) }); await tick(); return answer(op, args); };
  return { ask, calls, have, writes: () => calls.filter((c) => !["list_arena_scripts", "get_arena_script", "arena_script_log"].includes(c.op)) };
}

async function open({ policy = ON, comod = false, zone = scriptZone() } = {}) {
  const k = kit();
  const sec = k.el("div", "ma-part");
  const handle = await showScripts(sec, "duel-pit", { ...k, ask: zone.ask, policy, comod });
  await settle();
  const row = (name) => sec.all().find((e) => e.className === "sc-row" && e.dataset.script === name);
  const code = sec.querySelector(".sc-code");
  return { sec, zone, handle, row, code, k };
}

/* ------------------------------------------------------------ pure parts */

test("ownerScripts and zoneHasScripts: on only with owner_scripts on and scripts among the writes", () => {
  assert.equal(ownerScripts(ON), true);
  assert.equal(ownerScripts(OFF), false);
  assert.equal(ownerScripts({ owner_writes: ["settings"], owner_scripts: "on" }), false, "scripts must be a write too");
  assert.equal(ownerScripts(null), false);
  assert.equal(zoneHasScripts({ ops: ["zone_info", "list_arena_scripts"] }), true);
  assert.equal(zoneHasScripts({ ops: ["zone_info"] }), false, "an older zone");
});

test("names, sources, states, sizes, compile results, refusals and log lines in words", () => {
  assert.equal(nameProblem("greeting", ["game"]), "");
  assert.match(nameProblem("", []), /Give the script a name/);
  assert.match(nameProblem("1st", []), /starting with a letter/);
  assert.match(nameProblem("a".repeat(33), []), /1 to 32/);
  assert.match(nameProblem("game", ["game"]), /already has a script called game/);
  assert.match(nameProblem("ninth", ["a", "b", "c", "d", "e", "f", "g", "h"]), /at most 8 scripts/);
  assert.equal(scriptProblem("print(1)"), "");
  assert.match(scriptProblem("x".repeat(SCRIPT_MAX + 1)), /65537 bytes; the most is 64 KiB/);
  assert.match(scriptProblem("a\u0000b"), /zero byte/);
  assert.match(scriptProblem("\u001bLua"), /compiled chunk/);
  assert.equal(stateWords("failed"), "Failed: see the log");
  assert.equal(stateWords("off"), "Off for the whole zone");
  assert.equal(sizeWords(800), "800 bytes");
  assert.equal(sizeWords(1536), "1.5 KiB");
  assert.equal(compileWords([{ line: 3, message: "unexpected symbol" }]), "The script didn't compile: line 3: unexpected symbol");
  assert.equal(compileWords([]), "The script didn't compile.");
  const r = (zone_code, detail) => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code, detail } } });
  assert.match(scriptRefusal(r("limit_reached", { limit: "scripts" }), () => "x"), /at most 8 scripts/);
  assert.match(scriptRefusal(r("too_large"), () => "x"), /64 KiB/);
  assert.match(scriptRefusal(r("forbidden"), () => "x"), /Only its owner can/);
  assert.equal(scriptRefusal({ ok: false, error: { code: "network" }, data: null }, () => "fallback"), "fallback");
  assert.equal(scriptLogWords({ at: 1800000000, script: "game", line: "hi" }), "08:00 UTC  game: hi");
  assert.equal(scriptLogWords({ line: 5 }), "");
});

/* ------------------------------------------------------------ the editor */

test("on: the list with state and switch, the first script opened, the log newest first as text", async () => {
  const { sec, row, code, zone } = await open();
  assert.match(sec.textContent, /Scripts \(1 of 8\)/);
  assert.match(row("game").textContent, /Running/);
  assert.ok(row("game").querySelector(".sc-enabled").checked);
  assert.equal(code.value, "print('round')\n", "game is opened");
  assert.equal(code.readOnly, false);
  const lines = sec.querySelector(".sc-events").children.map((li) => li.textContent);
  assert.deepEqual(lines, ["08:01 UTC  game: <b>not markup</b>", "08:00 UTC  game: round"]);
  assert.equal(sec.querySelector(".sc-events").children[0].children.length, 0, "a log line is text, never markup");
  assert.deepEqual(zone.writes(), [], "reading writes nothing");
});

test("Start a script, then Save: the zone compiles it; a compile error is said with its line and the text stays", async () => {
  const { sec, row, code, zone, handle } = await open();
  sec.querySelector(".sc-new-name").value = "Greeting";
  await sec.querySelector(".sc-new-go").click();
  assert.match(sec.textContent, /New script: greeting \(not saved yet\)/);
  await code.type_("x = \nsyntax error");
  assert.equal(handle.dirty(), true);
  await sec.querySelector(".sc-save").click();
  await settle();
  assert.match(sec.textContent, /The script didn't compile: line 2: '=' expected near 'error'/);
  assert.equal(code.value, "x = \nsyntax error", "the text stays to be fixed");
  assert.equal(zone.have.has("greeting"), false);
  await code.type_("print('welcome')");
  await sec.querySelector(".sc-save").click();
  await settle();
  assert.match(sec.textContent, /It compiled, and the zone keeps it\./);
  assert.deepEqual(zone.writes().at(-1), { op: "set_arena_script", args: { name: "duel-pit", script: "greeting", source: "print('welcome')" } });
  assert.ok(row("greeting"), "in the list");
  assert.match(sec.textContent, /Scripts \(2 of 8\)/);
  assert.equal(handle.dirty(), false);
});

test("the switch sends only the switch, never the unsaved text, and the draft stays", async () => {
  const { row, code, zone, handle, sec } = await open();
  await code.type_("print('draft not saved')");
  const sw = row("game").querySelector(".sc-enabled");
  sw.checked = false;
  await sw.fire("change");
  await settle();
  assert.deepEqual(zone.writes(), [{ op: "set_arena_script_enabled", args: { name: "duel-pit", script: "game", enabled: false } }]);
  assert.equal(zone.have.get("game").source, "print('round')\n", "the zone keeps the saved source");
  assert.equal(code.value, "print('draft not saved')", "the draft stays in the editor");
  assert.equal(handle.dirty(), true);
  assert.match(row("game").textContent, /Off/);
  assert.match(sec.textContent, /game is off\./);
});

test("the wipe needs the arena's name typed, sends it as confirm, and keeps unsaved edits", async () => {
  const { sec, code, zone, handle } = await open();
  await code.type_("print('unsaved')");
  assert.match(sec.textContent, /keep 120 bytes of 64 KiB of saved data/);
  await sec.querySelector(".sc-wipe").click();
  sec.querySelector(".sc-wipe-name").value = "pub";
  await sec.querySelector(".sc-wipe-yes").click();
  assert.match(sec.textContent, /Type the arena's name, duel-pit, to wipe\./);
  assert.equal(zone.writes().length, 0, "nothing sent");
  sec.querySelector(".sc-wipe-name").value = "Duel-Pit";
  await sec.querySelector(".sc-wipe-yes").click();
  await settle();
  assert.deepEqual(zone.writes(), [{ op: "wipe_arena_script_data", args: { name: "duel-pit", confirm: "duel-pit" } }]);
  assert.match(sec.textContent, /The saved data is wiped\./);
  assert.match(sec.textContent, /keep 0 bytes/);
  assert.equal(code.value, "print('unsaved')", "the editor is left as it was");
  assert.equal(handle.dirty(), true);
});

test("Remove asks first, then removes; the arena's data stays", async () => {
  const zone = scriptZone({ scripts: { game: { source: "a", enabled: true }, greeting: { source: "b", enabled: false } } });
  const { sec, row } = await open({ zone });
  assert.equal(row("greeting").querySelector(".sc-state").textContent, "Off");
  assert.equal(row("greeting").querySelector(".sc-enabled").getAttribute("aria-label"), "Run greeting", "each switch names its script");
  await row("greeting").querySelector(".sc-remove").click();
  assert.match(sec.textContent, /Remove the script greeting\? It stops and its source is gone; the arena's saved data stays\./);
  await sec.querySelector(".sc-remove-yes").click();
  await settle();
  assert.deepEqual(zone.writes(), [{ op: "remove_arena_script", args: { name: "duel-pit", script: "greeting" } }]);
  assert.equal(row("greeting"), undefined);
  assert.match(sec.textContent, /greeting is removed\./);
});

test("opening another script with unsaved text says so and keeps the text", async () => {
  const zone = scriptZone({ scripts: { game: { source: "a", enabled: true }, greeting: { source: "b", enabled: true } } });
  const { row, code, sec } = await open({ zone });
  await code.type_("a changed");
  await row("greeting").querySelector(".sc-open").click();
  await settle();
  assert.match(sec.textContent, /game has changes you haven't saved/);
  assert.equal(code.value, "a changed");
  await sec.querySelector(".sc-discard").click();
  await row("greeting").querySelector(".sc-open").click();
  await settle();
  assert.equal(code.value, "b");
});

test("off: the note, nothing saved or switched on, but switching off, removing and wiping still work", async () => {
  const zone = scriptZone({ on: false, scripts: { game: { source: "a", enabled: true }, greeting: { source: "b", enabled: false } } });
  const { sec, row, code } = await open({ policy: OFF, zone });
  assert.match(sec.textContent, /This zone doesn't let owners do this/);
  assert.match(sec.textContent, /you can still switch them off, remove them and wipe their data/);
  assert.match(row("game").textContent, /Off for the whole zone/);
  assert.equal(sec.querySelector(".sc-save"), null, "no Save");
  assert.equal(sec.querySelector(".sc-new-go"), null, "no new script");
  assert.equal(code.readOnly, true);
  assert.equal(row("greeting").querySelector(".sc-enabled").disabled, true, "can't switch one on");
  const sw = row("game").querySelector(".sc-enabled");
  assert.equal(sw.disabled, false, "can switch one off");
  sw.checked = false;
  await sw.fire("change");
  await settle();
  assert.equal(zone.have.get("game").enabled, false);
  await row("greeting").querySelector(".sc-remove").click();
  await sec.querySelector(".sc-remove-yes").click();
  await settle();
  assert.equal(zone.have.has("greeting"), false, "removing works while off");
  await sec.querySelector(".sc-wipe").click();
  sec.querySelector(".sc-wipe-name").value = "duel-pit";
  await sec.querySelector(".sc-wipe-yes").click();
  await settle();
  assert.match(sec.textContent, /The saved data is wiped\./, "wiping works while off");
});

test("a new draft can be discarded, which closes it", async () => {
  const { sec, code, handle } = await open();
  sec.querySelector(".sc-new-name").value = "temp";
  await sec.querySelector(".sc-new-go").click();
  await code.type_("print(1)");
  await sec.querySelector(".sc-discard").click();
  assert.equal(handle.dirty(), false);
  assert.match(sec.textContent, /The new script is discarded\./);
  assert.equal(sec.querySelector(".sc-editor").hidden, true);
});

test("a co-mod reads the scripts, their source and the log, and changes nothing", async () => {
  const { sec, code, row, zone } = await open({ comod: true });
  assert.match(sec.textContent, /Only the arena's owner can change its scripts/);
  assert.equal(code.value, "print('round')\n");
  assert.equal(code.readOnly, true);
  assert.match(sec.textContent, /Script: game \(read only\)/);
  for (const c of [".sc-save", ".sc-new-go", ".sc-wipe", ".sc-remove", ".sc-enabled"]) assert.equal(sec.querySelector(c), null, c);
  assert.match(row("game").textContent, /Running/);
  assert.ok(sec.querySelector(".sc-events"), "the log");
  assert.deepEqual(zone.writes(), []);
});

test("a refused read is said in words; eight scripts leave no Start a script", async () => {
  const k = kit();
  const sec = k.el("div");
  await showScripts(sec, "duel-pit", { ...k, policy: ON, ask: async () => ({ ok: false, status: 409, error: { code: "zone_error" }, data: { error: { zone_code: "forbidden" } } }) });
  assert.match(sec.textContent, /doesn't let you see this arena's scripts/);
  const eight = Object.fromEntries(["game", "a", "b", "c", "d", "e", "f", "g"].map((n) => [n, { source: n, enabled: true }]));
  const { sec: full } = await open({ zone: scriptZone({ scripts: eight }) });
  assert.equal(full.querySelector(".sc-new-go"), null);
  assert.match(full.textContent, /The arena has 8 scripts, the most it keeps/);
});

/* ------------------------------------------------------------ slow answers, focus and Enter */

/** `zone`'s ask with the answers to `ops` held until release() (each call waits for its own release). */
function held(zone, ops) {
  const waiting = [];
  const ask = async (op, args) => {
    if (ops.includes(op)) await new Promise((r) => waiting.push(r));
    return zone.ask(op, args);
  };
  return { ask, release: async () => { waiting.shift()?.(); await settle(); } };
}

test("text typed while another script loads is kept; the late answer doesn't overwrite it", async () => {
  const zone = scriptZone({ scripts: { game: { source: "a", enabled: true }, greeting: { source: "b", enabled: true } } });
  const k = kit();
  const sec = k.el("div");
  const h = held(zone, ["get_arena_script"]);
  const p = showScripts(sec, "duel-pit", { ...k, ask: h.ask, policy: ON });
  await settle();
  await h.release(); // game opens
  await p;
  const code = sec.querySelector(".sc-code");
  const row = (n) => sec.all().find((e) => e.className === "sc-row" && e.dataset.script === n);
  const opening = row("greeting").querySelector(".sc-open").click();
  await settle();
  await code.type_("a, typed while greeting loads");
  await h.release();
  await opening;
  assert.equal(code.value, "a, typed while greeting loads", "kept");
  assert.match(sec.textContent, /Script: game/);
});

test("a slow save lands on its own script: Discard and Open meanwhile don't get its source", async () => {
  const zone = scriptZone({ scripts: { game: { source: "a", enabled: true }, greeting: { source: "b", enabled: true } } });
  const k = kit();
  const sec = k.el("div");
  const h = held(zone, ["set_arena_script"]);
  const handle = await showScripts(sec, "duel-pit", { ...k, ask: h.ask, policy: ON });
  await settle();
  const code = sec.querySelector(".sc-code");
  sec.querySelector(".sc-new-name").value = "temp";
  await sec.querySelector(".sc-new-go").click();
  await code.type_("print('temp')");
  const saving = sec.querySelector(".sc-save").click();
  await settle();
  await sec.querySelector(".sc-discard").click();
  const row = (n) => sec.all().find((e) => e.className === "sc-row" && e.dataset.script === n);
  await row("greeting").querySelector(".sc-open").click();
  await settle();
  assert.equal(code.value, "b");
  await h.release();
  await saving;
  assert.equal(code.value, "b", "the editor still holds greeting's source");
  assert.match(sec.textContent, /Script: greeting/);
  assert.equal(handle.dirty(), false);
  assert.equal(zone.have.get("greeting").source, "b", "greeting untouched");
  assert.equal(zone.have.get("temp").source, "print('temp')");
  assert.match(sec.textContent, /temp compiled, and the zone keeps it\./);
});

test("focus: the switch keeps it after a toggle; Remove moves it to the confirm, and Cancel back", async () => {
  const zone = scriptZone({ scripts: { game: { source: "a", enabled: true }, greeting: { source: "b", enabled: true } } });
  const { sec, k, row } = await open({ zone });
  const sw = row("greeting").querySelector(".sc-enabled");
  sw.checked = false;
  await sw.fire("change");
  await settle();
  assert.equal(k.doc.focused, row("greeting").querySelector(".sc-enabled"), "the new switch has focus");
  await row("greeting").querySelector(".sc-remove").click();
  assert.equal(k.doc.focused, sec.querySelector(".sc-remove-yes"));
  await sec.all().find((e) => e.tagName === "BUTTON" && e._text === "Cancel").click();
  assert.equal(k.doc.focused, row("greeting").querySelector(".sc-remove"));
});

test("Enter in the new name and in the wipe's name submits", async () => {
  const { sec, zone } = await open();
  sec.querySelector(".sc-new-name").value = "greeting";
  await sec.querySelector(".sc-new-form").fire("submit");
  assert.match(sec.textContent, /New script: greeting/);
  await sec.querySelector(".sc-wipe").click();
  sec.querySelector(".sc-wipe-name").value = "duel-pit";
  await sec.querySelector(".sc-wipe-form").fire("submit");
  await settle();
  assert.equal(zone.writes().filter((c) => c.op === "wipe_arena_script_data").length, 1);
});

test("the handle is registered at once, before any answer", () => {
  const k = kit();
  const got = [];
  const sec = k.el("div");
  showScripts(sec, "duel-pit", { ...k, policy: ON, ask: () => new Promise(() => {}), register: (h) => got.push(h) });
  assert.equal(got.length, 1);
  assert.equal(got[0].what, "A script");
});
