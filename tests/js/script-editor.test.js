// The arena scripts editor on an arena's page on My arenas (static/script.js and
// static/script-editor.js, website#353; spec zone-link "Arena scripts"): the zone's owner policy,
// the checks and wording, and the editor's controls against a stub zone. Run: node --test tests/js/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ownerScripts, SCRIPT_MAX, scriptProblem, compileWords, scriptRefusal, logTime, scriptLogWords, SCRIPTS_OFF_NOTE,
} from "../../static/script.js";
import { fakeZone, policy, scriptsPart, ops, note, runBox, codeBox } from "./harness.mjs";

/* ------------------------------------------------------------ pure parts */

test("the zone's owner scripts: owner_scripts on and scripts among the owner writes", () => {
  assert.equal(ownerScripts(null), false);
  assert.equal(ownerScripts({}), false);
  assert.equal(ownerScripts({ owner_scripts: "off", owner_writes: ["scripts"] }), false);
  assert.equal(ownerScripts({ owner_scripts: "on", owner_writes: ["settings"] }), false);
  assert.equal(ownerScripts({ owner_scripts: "on", owner_writes: ["settings", "scripts"] }), true);
  assert.equal(ownerScripts({ owner_scripts: "on" }), false);
});

test("a script's size, as the zone checks it; an empty script is fine", () => {
  assert.equal(scriptProblem(""), "");
  assert.equal(scriptProblem("function on_load() end"), "");
  assert.equal(scriptProblem("x", SCRIPT_MAX + 1), `The script is ${SCRIPT_MAX + 1} bytes; the most is 256 KiB (${SCRIPT_MAX} bytes).`);
});

test("a compile result in words", () => {
  assert.equal(compileWords([{ line: 3, message: "unexpected symbol" }]), "The script didn't compile: line 3 unexpected symbol.");
  assert.equal(compileWords([{ message: "boom" }, { message: "and again" }]), "The script didn't compile: boom (and 1 more).");
  assert.equal(compileWords([]), "The script didn't compile.");
  assert.equal(compileWords([{ line: 1 }]), "The script didn't compile.");
});

test("each refusal in words, and the compile result with it", () => {
  const z = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code, detail } } });
  const fb = () => "fallback";
  assert.match(scriptRefusal(z("forbidden"), fb), /doesn't let you change this arena's scripts/);
  assert.match(scriptRefusal(z("wrong_state"), fb), /not open now/);
  assert.match(scriptRefusal(z("limit_reached", { limit: "per_minute" }), fb), /a lot of changes in a minute/);
  assert.match(scriptRefusal(z("limit_reached", { limit: "size" }), fb), /larger than the zone takes/);
  assert.match(scriptRefusal(z("compile_failed", { errors: [{ line: 2, message: "bad" }] }), fb), /didn't compile: line 2 bad\./);
  assert.match(scriptRefusal(z("no_data"), fb), /no saved data to wipe/);
  assert.equal(scriptRefusal(z("something_else"), fb), "fallback");
});

test("log events in words: the time, then the line", () => {
  assert.equal(logTime(0), "00:00 UTC");
  assert.equal(logTime(60), "00:01 UTC");
  assert.equal(logTime(NaN), "");
  assert.equal(scriptLogWords({ at: 60, line: "compiled." }), "00:01 UTC  compiled.");
  assert.equal(scriptLogWords({ line: "no time" }), "no time");
});

/* ------------------------------------------------------------ which zones */

test("a zone that doesn't let owners do this: the part says so, and nothing is asked", async () => {
  for (const pol of [policy({ scripts: "off" }), policy({ writes: ["settings"] })]) {
    const fetch = fakeZone();
    const sec = await scriptsPart(fetch, pol);
    assert.match(sec.textContent, new RegExp(SCRIPTS_OFF_NOTE.slice(0, 40)));
    assert.equal(sec.button("Save the scripts"), null);
    assert.equal(ops(fetch, "arena_scripts").length, 0);
  }
});

test("scripts on: the editor reads the arena's scripts and shows the controls", async () => {
  const fetch = fakeZone({ start: { on: true, script: "function on_load() end" } });
  const sec = await scriptsPart(fetch, policy());
  assert.equal(runBox(sec).checked, true);
  assert.equal(codeBox(sec).value, "function on_load() end");
  assert.ok(sec.button("Save the scripts"));
  assert.match(sec.textContent, /Nothing has happened yet/);
  assert.match(sec.textContent, /no saved data/);
});

/* ------------------------------------------------------------ edit and save */

test("edit and save: the script and the switch are sent, and the compile result is said", async () => {
  const fetch = fakeZone();
  const sec = await scriptsPart(fetch, policy());
  codeBox(sec).value = "function on_load() oss.bind_key('F8') end";
  await codeBox(sec).fire("input");
  await sec.button("Save the scripts").click();
  assert.deepEqual(ops(fetch, "set_arena_scripts").at(-1), { name: "duel-pit", on: false, script: "function on_load() oss.bind_key('F8') end" });
  assert.match(note(sec)._text, /Compiled and saved\./);
  assert.match(sec.textContent, /compiled\./);
});

test("a script that doesn't compile is caught and said with its line", async () => {
  const fetch = fakeZone();
  const sec = await scriptsPart(fetch, policy());
  codeBox(sec).value = "local x = syntax_error";
  await codeBox(sec).fire("input");
  await sec.button("Save the scripts").click();
  assert.match(note(sec)._text, /didn't compile: line 3 unexpected symbol\./);
});

test("the switch: turning the scripts on sends on, and off sends off", async () => {
  const fetch = fakeZone({ start: { script: "function on_load() end" } });
  const sec = await scriptsPart(fetch, policy());
  const run = runBox(sec);
  run.checked = true;
  await run.fire("change");
  assert.deepEqual(ops(fetch, "set_arena_scripts").at(-1), { name: "duel-pit", on: true, script: "function on_load() end" });
  assert.match(note(sec)._text, /The scripts are on\./);
  run.checked = false;
  await run.fire("change");
  assert.deepEqual(ops(fetch, "set_arena_scripts").at(-1), { name: "duel-pit", on: false, script: "function on_load() end" });
  assert.match(note(sec)._text, /The scripts are off\./);
});

test("turning the scripts on with nothing written is refused before asking", async () => {
  const fetch = fakeZone();
  const sec = await scriptsPart(fetch, policy());
  const run = runBox(sec);
  run.checked = true;
  await run.fire("change");
  assert.match(note(sec)._text, /Write the script first/);
  assert.equal(run.checked, false);
  assert.equal(ops(fetch, "set_arena_scripts").length, 0);
});

test("saving a script over the size limit is refused before asking", async () => {
  const fetch = fakeZone();
  const sec = await scriptsPart(fetch, policy());
  codeBox(sec).value = "x".repeat(SCRIPT_MAX + 1);
  await codeBox(sec).fire("input");
  await sec.button("Save the scripts").click();
  assert.match(note(sec)._text, /most is 256 KiB/);
  assert.equal(ops(fetch, "set_arena_scripts").length, 0);
});

/* ------------------------------------------------------------ the log and wiping data */

test("the log shows the zone's events, newest first", async () => {
  const fetch = fakeZone({ start: { log: [
    { at: 0, line: "first." },
    { at: 60, line: "second." },
  ] } });
  const sec = await scriptsPart(fetch, policy());
  const items = sec.querySelectorAll(".sc-event").map((e) => e.textContent);
  assert.deepEqual(items, ["00:01 UTC  second.", "00:00 UTC  first."]);
});

test("wipe data asks first, then wipes and says so", async () => {
  const fetch = fakeZone({ start: { has_data: true } });
  const sec = await scriptsPart(fetch, policy());
  const wipe = sec.button("Wipe the saved data");
  assert.ok(wipe);
  await wipe.click();
  assert.match(sec.textContent, /Wipe the saved data of duel-pit's scripts\?/);
  assert.equal(ops(fetch, "wipe_arena_data").length, 0, "nothing until confirmed");
  await sec.button("Wipe duel-pit's data").click();
  assert.deepEqual(ops(fetch, "wipe_arena_data"), [{ name: "duel-pit" }]);
  assert.match(note(sec)._text, /The saved data is wiped\./);
  assert.equal(sec.button("Wipe the saved data"), null, "nothing left to wipe");
});

test("wipe data can be cancelled, and asks only once", async () => {
  const fetch = fakeZone({ start: { has_data: true } });
  const sec = await scriptsPart(fetch, policy());
  await sec.button("Wipe the saved data").click();
  await sec.button("Cancel").click();
  assert.equal(ops(fetch, "wipe_arena_data").length, 0);
  assert.equal(sec.button("Wipe duel-pit's data"), null);
});
