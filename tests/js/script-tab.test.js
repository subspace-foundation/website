// The Scripts tab of an arena's editors on My arenas (static/script-editor.js, website#353): which
// zones get the editor and which get the "this zone doesn't let owners do this" note, by zone_info's
// arenas policy (owner_scripts and owner_writes). Run: node --test tests/js/
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCRIPTS_OFF_NOTE } from "../../static/script.js";
import { fakeZone, policy, scriptsPart, ops, note } from "./harness.mjs";

test("the tab is locked, with the reason, unless the zone has both switches on", async () => {
  const cases = [
    { scripts: "off", writes: ["scripts"] },
    { scripts: "on", writes: ["settings"] },
    { scripts: "off", writes: ["settings"] },
    { scripts: "on", writes: [] },
  ];
  for (const c of cases) {
    const fetch = fakeZone({ writes: c.writes });
    const sec = await scriptsPart(fetch, policy(c));
    assert.match(sec.textContent, /doesn't let owners do this/, JSON.stringify(c));
    assert.equal(sec.button("Save the scripts"), null);
    assert.equal(sec.button("Wipe the saved data"), null);
    assert.equal(ops(fetch, "arena_scripts").length, 0, "nothing asked when locked");
  }
});

test("a zone older than the scripts feature (no owner_scripts) is locked too", async () => {
  const pol = policy({ scripts: "on" });
  delete pol.owner_scripts;
  const fetch = fakeZone();
  const sec = await scriptsPart(fetch, pol);
  assert.match(sec.textContent, new RegExp(SCRIPTS_OFF_NOTE.slice(0, 40)));
  assert.equal(ops(fetch, "arena_scripts").length, 0);
});

test("with both switches on the tab is open and the editor works", async () => {
  const fetch = fakeZone({ start: { script: "function on_load() end" } });
  const sec = await scriptsPart(fetch, policy());
  assert.doesNotMatch(sec.textContent, /doesn't let owners do this/);
  const code = sec.all().find((e) => e.tagName === "TEXTAREA");
  assert.ok(code && sec.button("Save the scripts"));
  await sec.button("Save the scripts").click();
  assert.deepEqual(ops(fetch, "set_arena_scripts").at(-1), { name: "duel-pit", on: false, script: "function on_load() end" });
});

test("a refusal reading the scripts is said in the part", async () => {
  const fetch = fakeZone({ refuse: { arena_scripts: ["forbidden"] } });
  const sec = await scriptsPart(fetch, policy());
  assert.match(note(sec)._text, /doesn't let you change this arena's scripts/);
});
