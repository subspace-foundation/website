// Unit tests for changing an installed feature on My zones' Features tab: Configure, Update and
// Remove (static/zone-features.js), against a stand-in site API. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, router, tick } from "./dom.mjs";
import { mount } from "../../static/zones.js";
import {
  cmpVersion, migrateSettings, changelogSince, targetsOf, touchedArenas, configureArgs, changeRows,
  migrationLines, needsValue, removeArgs, removeLines, changelogBlocks, afterWords,
  schemaFor, renamesBetween, settingsDiff, diffWords,
} from "../../static/zone-features.js";

// --- the pure parts

test("versions compare as numbers, part by part", () => {
  assert.ok(cmpVersion("0.10.0", "0.9.9") > 0);
  assert.equal(cmpVersion("1.2.3", "1.2.3"), 0);
  assert.ok(cmpVersion("1.0.0", "1.0.1") < 0);
  assert.ok(cmpVersion("x", "0.0.1") < 0, "text that is not a version sorts first");
});

test("migrating settings: entries after the installed version and up to the new one, in order", () => {
  const migrate = {
    "0.2.0": { rename: { RoundTime: "RoundSecs" }, drop: [] },
    "0.3.0": { rename: { Path: "Route" }, drop: ["OldMode"] },
    "0.4.0": { rename: {}, drop: ["Route"] },
  };
  const m = migrateSettings({ roundtime: "120", Path: "1, 1; 2, 2", oldmode: "x", Keep: "1" }, migrate, "0.1.0", "0.3.0");
  assert.deepEqual(m.texts, { RoundSecs: "120", Route: "1, 1; 2, 2", Keep: "1" }, "keys match without regard to case; 0.4.0 is not applied");
  assert.deepEqual(m.renamed, [["roundtime", "RoundSecs"], ["Path", "Route"]]);
  assert.deepEqual(m.dropped, ["oldmode"]);
  assert.deepEqual(m.conflicts, []);
  const from2 = migrateSettings({ RoundTime: "9" }, migrate, "0.2.0", "0.3.0");
  assert.deepEqual(from2.texts, { RoundTime: "9" }, "an entry at the installed version is already applied");
});

test("migrating settings: a rename onto a key that is there, or two spellings, are conflicts", () => {
  const migrate = { "1.0.0": { rename: { A: "B" } } };
  const taken = migrateSettings({ A: "1", b: "2" }, migrate, "0.9.0", "1.0.0");
  assert.deepEqual(taken.texts, { b: "2" });
  assert.deepEqual(taken.conflicts, ["A"]);
  const twice = migrateSettings({ a: "1", A: "2" }, migrate, "0.9.0", "1.0.0");
  assert.deepEqual(twice.texts, { B: "2" }, "the first in byte order is renamed");
  assert.deepEqual(twice.renamed, [["A", "B"]]);
  assert.deepEqual(twice.conflicts, ["a"]);
  assert.deepEqual(migrateSettings(null, null, "0.1.0", "0.2.0"), { texts: {}, renamed: [], dropped: [], conflicts: [] });
});

test("the changelog: only the entries newer than what is installed", () => {
  const log = "# Changes\n\n## 0.4.0\n\n- Laps.\n\n## [0.3.0] - 2026-11-01\n\n- A runner route.\n\n## 0.2.0\n\n- Seconds.\n";
  assert.equal(changelogSince(log, "0.2.0", "0.4.0"), "## 0.4.0\n\n- Laps.\n\n## [0.3.0] - 2026-11-01\n\n- A runner route.");
  assert.equal(changelogSince(log, "0.3.0", "0.3.0"), "");
  assert.equal(changelogSince("Fixed things.", "0.1.0", "0.2.0"), "Fixed things.", "no version headings: all of it");
  assert.equal(changelogSince("", "0.1.0", "0.2.0"), "");
});

test("targets and the arenas a change reloads", () => {
  const z = { scope: "zone", arenas: [], status: [{ arena: "0", state: "running" }, { arena: "duel", state: "stopped" }] };
  const a = { scope: "arena", arenas: ["duel", "pub"], status: [{ arena: "duel" }, { arena: "pub" }] };
  assert.deepEqual(targetsOf(z), ["zone"]);
  assert.deepEqual(targetsOf(a), ["duel", "pub"]);
  assert.deepEqual(touchedArenas(z, "zone"), ["0"], "duel is not running, so nothing reloads there");
  assert.deepEqual(touchedArenas(a, "pub"), ["pub"]);
});

const SCHEMA = [
  { key: "RoundSecs", type: "int", label: "Round length", unit: "seconds", default: 300, min: 60, max: 3600 },
  { key: "Mode", type: "choice", label: "Mode", choices: ["Tag", "Race"], default: "Tag" },
  { key: "Finish", type: "region", label: "Finish line" },
];

test("configure: only changed keys are sent; emptied ones go back to the default", () => {
  const now = { RoundSecs: "240", Finish: "Gate" };
  assert.deepEqual(configureArgs(now, { RoundSecs: "240", Mode: "Tag", Finish: "Gate" }, SCHEMA), {}, "a default the form filled in is not a change");
  assert.deepEqual(configureArgs(now, { RoundSecs: "600", Mode: "Race", Finish: "Gate" }, SCHEMA), { Mode: "Race", RoundSecs: "600" });
  assert.deepEqual(configureArgs(now, { RoundSecs: "", Mode: "Tag", Finish: "Gate" }, SCHEMA), { RoundSecs: null });
  assert.deepEqual(configureArgs({ Mode: "Tag" }, { Mode: "Tag" }, SCHEMA), {}, "set to its default on purpose, and left so");
  assert.deepEqual(configureArgs({ Extra: "1" }, {}, SCHEMA), {}, "a key the form does not show is left alone");
});

test("configure: the zone's changes in words, with labels and units", () => {
  assert.deepEqual(changeRows([{ key: "RoundSecs", old: "240", new: "600" }, { key: "Mode", old: "Race", new: null }, { key: "Odd", old: null, new: "1" }, null], SCHEMA), [
    { label: "Round length", key: "RoundSecs", old: "240 seconds", new: "600 seconds" },
    { label: "Mode", key: "Mode", old: "Race", new: "default (Tag)" },
    { label: "Odd", key: "Odd", old: "not set", new: "1" },
  ]);
});

test("update: what happens to the settings, by the new version's labels, per arena", () => {
  const schema = [{ key: "RoundSecs", type: "int", label: "Round length" }];
  assert.deepEqual(migrationLines({
    zone: { renamed: [["RoundTime", "RoundSecs"]], dropped: ["OldMode"], conflicts: [] },
    duel: { renamed: [["Path", "Route"]], dropped: [], conflicts: ["roundtime"] },
  }, schema), [
    "Round length (was RoundTime) keeps its value.",
    "The old setting OldMode is dropped: this version no longer has it.",
    "Route (was Path) keeps its value in duel.",
    "The old setting roundtime is dropped in duel: another spelling of it was kept.",
  ]);
  assert.deepEqual(migrationLines(undefined), []);
});

test("versions: the settings list of the installed version, from the entry or its older versions", () => {
  assert.deepEqual(schemaFor(WITH_OLD, "0.3.0").map((s) => s.key), ["RoundSecs", "Mode", "Finish"]);
  assert.deepEqual(schemaFor(WITH_OLD, "0.2.0").map((s) => s.key), ["RoundTime", "Mode", "OldMode"]);
  assert.equal(schemaFor(WITH_OLD, "0.1.0"), null);
  assert.equal(schemaFor(ENTRY, "0.2.0"), null);
  assert.equal(schemaFor(null, "0.2.0"), null);
  assert.equal(schemaFor({ version: "1.0.0", versions: { "0.9.0": { settings: "x" } } }, "0.9.0"), null);
});

test("versions: renames chain across versions, without regard to case", () => {
  const m = { "0.2.0": { rename: { A: "B" } }, "0.3.0": { rename: { b: "C", X: "Y" } }, "0.4.0": { rename: { C: "D" } } };
  assert.deepEqual(renamesBetween(m, "0.1.0", "0.3.0"), { A: "C", X: "Y" });
  assert.deepEqual(renamesBetween(m, "0.2.0", "0.4.0"), { b: "D", X: "Y" });
  assert.deepEqual(renamesBetween(undefined, "0.1.0", "0.3.0"), {});
});

test("versions: what is new, changed, renamed or removed between two settings lists", () => {
  const old = [{ key: "A", type: "int", default: 1 }, { key: "B", type: "text" }, { key: "Gone", type: "bool" }, { key: "Same", type: "int", default: 2 }];
  const neu = [{ key: "A2", type: "int", default: 1 }, { key: "B", type: "choice", choices: ["x", "y"] }, { key: "N", type: "int", default: 5, unit: "s" }, { key: "Same", type: "int", default: 2 }];
  const rows = settingsDiff(old, neu, { "0.2.0": { rename: { a: "A2" } } }, "0.1.0", "0.2.0");
  assert.deepEqual(rows.map((r) => [r.key, r.status, diffWords(r)]), [
    ["A2", "renamed", "Renamed from a"],
    ["B", "changed", "Changed: type text → choice; choices none → x, y"],
    ["N", "new", "New"],
    ["Same", "same", ""],
    ["Gone", "removed", "Removed"],
  ]);
});

test("update: the changelog as headings, bullets and paragraphs of text", () => {
  assert.deepEqual(changelogBlocks("## 0.3.0\n\n- Rounds in **seconds** (`RoundSecs`).\n  Still counts down.\n* A [route](https://example.org).\n\nSee <b>notes</b>.\n"), [
    { kind: "h", text: "0.3.0" },
    { kind: "li", text: "Rounds in seconds (RoundSecs). Still counts down." },
    { kind: "li", text: "A route." },
    { kind: "p", text: "See <b>notes</b>." },
  ]);
  assert.deepEqual(changelogBlocks(""), []);
});

test("update: each setting's value after it, per arena when they differ", () => {
  const secs = { key: "RoundSecs", type: "int", unit: "seconds", default: 300 };
  const finish = { key: "Finish", type: "region" };
  const stops = { key: "Stops", type: "stops", path: "Route" };
  assert.equal(afterWords(secs, ["duel", "league"], { duel: { RoundSecs: "240" }, league: {} }), "duel: 240 seconds; league: default (300 seconds)");
  assert.equal(afterWords(secs, ["duel", "league"], { duel: { RoundSecs: "240" }, league: { RoundSecs: "240" } }), "240 seconds in every arena");
  assert.equal(afterWords(secs, ["duel", "league"], {}), "Default (300 seconds) in every arena");
  assert.equal(afterWords(secs, ["zone"], { zone: { RoundSecs: "60" } }), "60 seconds");
  assert.equal(afterWords(finish, ["duel", "pub"], { duel: { Finish: "Gate" } }), "duel: Gate; pub: needs a value");
  assert.equal(afterWords(stops, ["zone"], {}), "Not set");
});

test("update: a setting needs a value when it has none and no default, or the new version refuses it", () => {
  assert.equal(needsValue(SCHEMA[2], undefined), true, "a map setting with no default");
  assert.equal(needsValue(SCHEMA[2], "Gate"), false, "map values are the zone's to check");
  assert.equal(needsValue(SCHEMA[0], undefined), false, "it has a default");
  assert.equal(needsValue(SCHEMA[0], "30"), true, "below the new minimum");
  assert.equal(needsValue(SCHEMA[1], "Chase"), true, "no longer a choice");
});

test("remove: the id typed to confirm; deleting data is a second yes", () => {
  assert.match(removeArgs("example.tag-run", { typed: "example.tag" }).error, /Type example\.tag-run/);
  assert.deepEqual(removeArgs("example.tag-run", { typed: " example.tag-run " }).args, { id: "example.tag-run", delete_data: false });
  assert.match(removeArgs("example.tag-run", { typed: "example.tag-run", deleteData: true }).error, /deleted for good/);
  assert.deepEqual(removeArgs("example.tag-run", { typed: "example.tag-run", deleteData: true, sure: true }).args,
    { id: "example.tag-run", delete_data: true, confirm: "example.tag-run" });
});

test("remove: what stops and what is kept", () => {
  const lines = removeLines({ module: "tag_run", pack: { id: "p" }, status: [{ arena: "duel" }, { arena: "pub" }] });
  assert.deepEqual(lines, [
    "Its scripts stop in duel, pub.",
    "Its settings are removed from the zone.",
    "Its pack comes off the arenas’ lists. Players who have it keep their copy.",
    "Its saved data is kept (under tag_run), so adding it again finds it, unless you choose to delete it below.",
    "Money and items players hold are never touched.",
  ]);
  assert.match(removeLines({ module: null, pack: null, status: [] })[0], /no scripts/);
});

// --- the flows, against a stand-in site API

const ZONE = { zone_id: "z0011223344556677", owner: true, online: true, software: "oss-server 0.6.0", ops: [], scopes: ["read", "features"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const OPS = `/api/me/zones/${ZONE.zone_id}/ops`;

const RUN = {
  id: "example.tag-run", version: "0.2.0", name: "Tag run", module: "tag_run", pack: { id: "example.tag-hud", version: "0.1.0", sha256: "a".repeat(64), required: false },
  scope: "arena", arenas: ["duel", "pub"], uses: {},
  settings: { duel: { RoundTime: "240", Mode: "Race", Finish: "Gate" }, pub: { RoundTime: "120" } },
  status: [{ arena: "duel", state: "running", error: null }, { arena: "pub", state: "running", error: null }],
};
const ENTRY = {
  id: "example.tag-run", version: "0.3.0", name: "Tag run", summary: "Tag the runner.", uses: { scope: ["arena"] }, pack: null,
  settings: [{ key: "RoundSecs", type: "int", label: "Round length", unit: "seconds", default: 300, min: 60, max: 3600 }, SCHEMA[1], SCHEMA[2]],
  migrate: { "0.3.0": { rename: { RoundTime: "RoundSecs" }, drop: [] } },
  changelog: "## 0.3.0\n\n- Rounds in <b>seconds</b>.\n\n## 0.2.0\n\n- Modes.\n",
  installed: "0.2.0", runnable: true, unmet: [], reason: null,
};
const OLD_SETTINGS = [{ key: "RoundTime", type: "int", label: "Round length", unit: "seconds", default: 300, min: 30, max: 3600 }, SCHEMA[1],
  { key: "OldMode", type: "text", label: "Old mode" }];
const WITH_OLD = { ...ENTRY, versions: { "0.2.0": { settings: OLD_SETTINGS, migrate: {} } } };
const SAME = { ...ENTRY, version: "0.2.0", settings: [{ key: "RoundTime", type: "int", label: "Round length", unit: "seconds", default: 300, min: 60, max: 3600 }, SCHEMA[1], SCHEMA[2]] };

function stream(chunks) {
  const enc = new TextEncoder();
  let i = 0;
  return {
    ok: true, status: 200, headers: { get: () => "text/event-stream" },
    body: { getReader: () => ({ read: async () => (i < chunks.length ? { done: false, value: enc.encode(chunks[i++]) } : { done: true }) }) },
  };
}

function site(over = {}) {
  const { entry = ENTRY, feats = [RUN], blocked = false, reply = {}, update = [] } = over;
  const calls = [];
  const state = { feats, blocked };
  const LVL = Buffer.from([10, 0xa0, 0, 1]).toString("base64"); // one wall tile
  const ops = {
    list_features: () => [200, { ok: { features: state.feats, blocked: state.blocked } }],
    list_arenas: () => [200, { ok: { arenas: [{ name: "duel", live: true, players: 0, map: over.map ? { name: "duel.lvl", size: 4 } : null }, { name: "pub", live: true, players: 2, map: null }] } }],
    get_map: () => [200, { ok: { map: { name: "duel.lvl", size: 4, sha256: "cd", data: LVL } } }],
    zone_info: () => [200, { ok: { name: "Example Zone" } }],
    ...reply,
  };
  const base = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`GET /api/me/zones/${ZONE.zone_id}/catalogue`]: [200, { features: [entry], blocked, installed_known: true }],
  });
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method, body, accept: init.headers.Accept });
    if (path === OPS) {
      if (body.op === "update_feature") {
        if (over.blockOnUpdate) state.blocked = true;
        return stream(update);
      }
      const [status, out] = (ops[body.op] || (() => [200, { ok: {} }]))(body.args || {}, state);
      return { ok: status < 300, status, headers: { get: () => "application/json" }, json: async () => out };
    }
    return base(path, init);
  };
  fetch.calls = calls;
  fetch.state = state;
  return fetch;
}

const zoneError = (zone_code, message, detail) => [502, { error: { code: "zone_error", message, zone_code, detail } }];
const primary = (body, text) => body.querySelectorAll("button").find((b) => b.textContent === text && b.className.includes("btn-primary"));
const sent = (fetch, op) => fetch.calls.filter((c) => c.body && c.body.op === op).map((c) => c.body.args);

async function settle(n = 25) { for (let i = 0; i < n; i++) await tick(); }

async function openTab(fetch) {
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}&tab=features` }, window: {} });
  await settle();
  return root.querySelector("#zone-body");
}

test("installed rows offer Configure, Update to the catalogue's newer version, and Remove", async () => {
  const body = await openTab(site());
  assert.ok(body.button("Configure"));
  assert.ok(body.button("Update to 0.3.0"), "in the row");
  assert.ok(body.button("Remove"));
  assert.match(body.textContent, /Version 0\.2\.0 is installed/);
  assert.equal(body.querySelectorAll("button").filter((b) => b.textContent === "Update to 0.3.0").length, 2, "and in the catalogue");
  const same = await openTab(site({ entry: SAME }));
  assert.equal(same.button("Update to 0.3.0"), null, "no newer version, no Update");
});

test("a blocked zone: Configure, Update and Remove are all off", async () => {
  const body = await openTab(site({ blocked: true }));
  assert.match(body.textContent, /This zone is blocked/);
  for (const b of body.querySelectorAll("button").filter((x) => /^(Configure|Remove|Update to)/.test(x.textContent))) {
    assert.equal(b.disabled, true, b.textContent);
  }
});

test("Configure: the form filled in, a preview of the zone's changes and the arenas touched, then Apply", async () => {
  const fetch = site({
    entry: SAME,
    reply: {
      configure_feature: (a, st) => {
        if (a.preview) return [200, { ok: { changes: [{ key: "Mode", old: "Race", new: null }, { key: "RoundTime", old: "240", new: "600" }] } }];
        st.feats = [{ ...RUN, settings: { ...RUN.settings, duel: { RoundTime: "600", Finish: "Gate" } } }];
        return [200, { ok: { changes: [], feature: st.feats[0] } }];
      },
    },
  });
  const body = await openTab(fetch);
  await body.button("Configure").click();
  await settle();
  assert.match(body.textContent, /Configure Tag run/);
  assert.equal(body.querySelector("#fx-target").value, "duel");
  const secs = body.querySelector("#fx-set-RoundTime");
  assert.equal(secs.value, "240", "what duel has now");
  assert.equal(body.querySelector("#fx-set-Finish").value, "Gate");
  await body.button("Preview changes").click();
  await settle();
  assert.match(body.textContent, /Nothing is changed yet\./);
  assert.equal(sent(fetch, "configure_feature").length, 0, "nothing to ask about");
  await secs.type_("30");
  await body.button("Preview changes").click();
  assert.match(body.textContent, /Fix 1 setting marked above first\./, "checked here before the zone is asked");
  await secs.type_("600");
  const mode = body.querySelector("#fx-set-Mode");
  mode.value = "Tag";
  await mode.fire("change");
  await body.button("Preview changes").click();
  await settle();
  assert.deepEqual(sent(fetch, "configure_feature")[0], { id: "example.tag-run", target: "duel", settings: { Mode: "Tag", RoundTime: "600" }, preview: true },
    "only what changed; Race set to Tag on purpose stays set");
  const text = body.textContent;
  assert.match(text, /What would change/);
  assert.match(text, /Round length/);
  assert.match(text, /240 seconds600 seconds/);
  assert.match(text, /Racedefault \(Tag\)/);
  assert.match(text, /Applying reloads only Tag run in duel\. Players stay in the game; nothing else restarts\./);
  await body.button("Apply").click();
  await settle();
  assert.deepEqual(sent(fetch, "configure_feature")[1], { id: "example.tag-run", target: "duel", settings: { Mode: "Tag", RoundTime: "600" } }, "Apply is the same without preview");
  assert.match(body.textContent, /Applied\. Tag run reloaded in duel\./);
  assert.ok(body.button("Done"));
  assert.equal(fetch.calls.filter((c) => c.body && c.body.op === "list_features").length, 2, "the installed list is read again");
});

test("Configure: another arena's settings, and a failed restart that the zone undid", async () => {
  const fetch = site({
    entry: SAME,
    reply: {
      configure_feature: (a) => (a.preview
        ? [200, { ok: { changes: [{ key: "Mode", old: null, new: "Race" }] } }]
        : zoneError("start_failed", "main.lua:9: <oops>", { stage: "starting", rolled_back: true, arena: "pub" })),
    },
  });
  const body = await openTab(fetch);
  await body.button("Configure").click();
  await settle();
  const pick = body.querySelector("#fx-target");
  pick.value = "pub";
  await pick.fire("change");
  assert.equal(body.querySelector("#fx-set-RoundTime").value, "120");
  const mode = body.querySelector("#fx-set-Mode");
  mode.value = "Race";
  await mode.fire("change");
  await body.button("Preview changes").click();
  assert.match(body.textContent, /Fix 1 setting marked above first\./, "pub has no finish line, and it has no default");
  assert.equal(sent(fetch, "configure_feature").length, 0);
  await body.querySelector("#fx-set-Finish").type_("Gate");
  await body.button("Preview changes").click();
  await settle();
  assert.deepEqual(sent(fetch, "configure_feature")[0], { id: "example.tag-run", target: "pub", settings: { Finish: "Gate", Mode: "Race" }, preview: true });
  await body.button("Apply").click();
  await settle();
  const text = body.textContent;
  assert.match(text, /Stopped at “Start the bundle”: The zone said: main\.lua:9: <oops>/);
  assert.match(text, /In the arena pub\./);
  assert.match(text, /The zone undid what it had done: nothing in the zone was changed\./);
  assert.ok(body.button("Preview changes"), "it can be tried again");
});

test("Configure: a version the catalogue has no settings list for is edited as text", async () => {
  const body = await openTab(site());
  await body.button("Configure").click();
  await settle();
  assert.match(body.textContent, /The catalogue does not keep the settings list of 0\.2\.0, the version installed here\./);
  assert.equal(body.querySelector("#fx-set-RoundTime").value, "240");
});

test("Configure: an older installed version gets its own typed settings from the catalogue", async () => {
  const body = await openTab(site({ entry: WITH_OLD }));
  await body.button("Configure").click();
  await settle();
  assert.doesNotMatch(body.textContent, /settings are shown as text/);
  const t = body.querySelector("#fx-set-RoundTime");
  assert.equal(t.value, "240");
  await t.type_("20");
  assert.match(body.textContent, /At least 30 seconds\./, "checked as 0.2.0 declares it, not with 0.3.0's bounds");
  assert.equal(body.querySelector("#fx-set-Mode").tagName, "SELECT", "a choice is a choice");
  assert.ok(body.querySelector("#fx-set-OldMode"), "a setting only 0.2.0 has");
  assert.equal(body.querySelector("#fx-set-RoundSecs"), null);
});

test("Update: settings marked new, renamed and changed, or removed, against the installed version", async () => {
  const body = await openTab(site({ entry: WITH_OLD }));
  await body.button("Update to 0.3.0").click();
  await settle();
  const marks = body.querySelectorAll(".fx-mark").map((d) => [d.className.split(" ")[1], d.textContent]);
  assert.deepEqual(marks, [
    ["fx-mark-renamed", "Renamed from RoundTime; lowest 30 → 60"],
    ["fx-mark-new", `New`],
    ["fx-mark-removed", "Removed in 0.3.0"],
  ]);
  assert.match(body.textContent, /Old modeOldModeRemoved in 0\.3\.0/);
  assert.doesNotMatch(body.textContent, /cannot mark what is new/);
});

test("Update: without the installed version's list it says it cannot mark what is new", async () => {
  const body = await openTab(site());
  await body.button("Update to 0.3.0").click();
  await settle();
  assert.match(body.textContent, /The catalogue does not keep the settings list of 0\.2\.0, so this cannot mark what is new in 0\.3\.0\./);
  assert.equal(body.querySelectorAll(".fx-mark").length, 0);
});

const UPDATE_OK = [
  'event: progress\ndata: {"stage":"fetching"}\n\nevent: progress\ndata: {"stage":"checking"}\n\n',
  'event: progress\ndata: {"stage":"installing"}\n\nevent: progress\ndata: {"stage":"starting"}\n\n',
  'event: done\ndata: {"ok":{"feature":{"id":"example.tag-run","version":"0.3.0"},"migrated":{"duel":{"renamed":[["RoundTime","RoundSecs"]],"dropped":[],"conflicts":[]},"pub":{"renamed":[["RoundTime","RoundSecs"]],"dropped":[],"conflicts":[]}}}}\n\n',
];

test("Update: the changelog, the settings moved, a value it needs, then progress; the old version runs meanwhile", async () => {
  const fetch = site({ update: UPDATE_OK, feats: [{ ...RUN, settings: { duel: { RoundTime: "240", Mode: "Race", Finish: "Gate" }, pub: { RoundTime: "120" } } }] });
  const body = await openTab(fetch);
  await body.button("Update to 0.3.0").click();
  await settle();
  let text = body.textContent;
  assert.match(text, /Update Tag run to 0\.3\.0/);
  assert.match(text, /0\.3\.0Rounds in <b>seconds<\/b>\./, "the changelog is text: a heading and a bullet");
  assert.doesNotMatch(text, /##/);
  assert.doesNotMatch(text, /Modes\./, "only what is newer than 0.2.0");
  assert.match(text, /Round length \(was RoundTime\) keeps its value in duel\./);
  assert.match(text, /Round length \(was RoundTime\) keeps its value in pub\./);
  assert.match(text, /Finish lineFinishduel: Gatepub: needs a value/, "one line per arena");
  assert.equal(body.querySelectorAll(".fx-afterline").filter((d) => d.textContent.startsWith("pub:")).length, 3);
  assert.match(text, /Round lengthRoundSecsduel: 240 secondspub: 120 seconds/, "under its new name");
  assert.match(text, /ModeModeduel: Racepub: default \(Tag\)/);
  assert.match(text, /0\.2\.0 keeps running until 0\.3\.0 has started in every arena\. If anything fails, the zone puts 0\.2\.0 back\./);
  assert.match(text, /Give this setting a value for 0\.3\.0\. What you give here is set in every arena it runs in \(duel, pub\), replacing what each has now\./, "pub has no Finish and it has no default");
  await primary(body, "Update to 0.3.0").click();
  assert.match(body.textContent, /Give Finish line a value first\./);
  assert.equal(fetch.calls.filter((c) => c.body && c.body.op === "update_feature").length, 0);
  await body.querySelector("#fx-up-Finish").type_("Gate");
  const click = primary(body, "Update to 0.3.0").click();
  assert.match(body.textContent, /Updating: 0\.2\.0 keeps running until the new version has started\./, "the installed row still shows the old version running");
  await click;
  await settle();
  const call = fetch.calls.find((c) => c.body && c.body.op === "update_feature");
  assert.deepEqual(call.body.args, { id: "example.tag-run", version: "0.3.0", settings: { Finish: "Gate" } });
  assert.equal(call.accept, "text/event-stream");
  text = body.textContent;
  assert.deepEqual(body.querySelector(".fx-progress").children.map((d) => d.className), Array(4).fill("check check-ok"));
  assert.match(text, /Tag run 0\.3\.0 is running\./);
  assert.match(text, /The zone moved your settings:/);
  assert.ok(body.button("Done"));
});

test("Update: a failure the zone rolled back says the old version runs as before", async () => {
  const fetch = site({
    feats: [{ ...RUN, settings: { duel: { RoundTime: "240", Finish: "Gate" }, pub: { RoundTime: "120", Finish: "Gate" } } }],
    update: [
      'event: progress\ndata: {"stage":"fetching"}\n\nevent: progress\ndata: {"stage":"checking"}\n\nevent: progress\ndata: {"stage":"installing"}\n\nevent: progress\ndata: {"stage":"starting"}\n\n',
      'event: failed\ndata: {"error":{"code":"zone_error","message":"main.lua:5: <bad>","zone_code":"start_failed","detail":{"stage":"starting","rolled_back":true,"arena":"pub"}}}\n\n',
    ],
  });
  const body = await openTab(fetch);
  await body.button("Update to 0.3.0").click();
  await settle();
  await primary(body, "Update to 0.3.0").click();
  await settle();
  const text = body.textContent;
  assert.deepEqual(body.querySelector(".fx-progress").children.map((d) => d.className), ["check check-ok", "check check-ok", "check check-ok", "check check-err"]);
  assert.match(text, /Stopped at “Start the bundle”: The zone said: main\.lua:5: <bad>/);
  assert.match(text, /The zone undid what it had done: nothing in the zone was changed\. 0\.2\.0 is running as before\./);
  assert.ok(body.button("Try the update again"));
  assert.doesNotMatch(text, /Updating: 0\.2\.0 keeps running/, "the row is back to normal");
});

test("Update: cut off mid-way, it may still finish", async () => {
  const fetch = site({
    feats: [{ ...RUN, settings: { duel: { Finish: "Gate" }, pub: { Finish: "Gate" } } }],
    update: ['event: progress\ndata: {"stage":"fetching"}\n\n'],
  });
  const body = await openTab(fetch);
  await body.button("Update to 0.3.0").click();
  await settle();
  await primary(body, "Update to 0.3.0").click();
  await settle();
  assert.match(body.textContent, /check the installed list before trying again/);
  assert.match(body.textContent, /It may still finish; check the installed list in a minute\./);
  assert.doesNotMatch(body.textContent, /0\.2\.0 is running as before/);
});

test("Remove: says what stops and what is kept, needs the id typed, and keeps data by default", async () => {
  const fetch = site({
    reply: { remove_feature: (a, st) => { st.feats = []; return [200, { ok: { removed: a.id, data_deleted: Boolean(a.delete_data) } }]; } },
  });
  const body = await openTab(fetch);
  await body.button("Remove").click();
  await settle();
  const text = body.textContent;
  assert.match(text, /Remove Tag run/);
  assert.match(text, /Its scripts stop in duel, pub\./);
  assert.match(text, /Its saved data is kept \(under tag_run\)/);
  const go = body.querySelector(".fx-danger");
  assert.equal(go.textContent, "Remove");
  assert.equal(go.disabled, true, "off until the id is typed");
  await body.querySelector("#fx-remove-id").type_("example.tag");
  assert.equal(go.disabled, true);
  await body.querySelector("#fx-remove-id").type_("example.tag-run");
  assert.equal(go.disabled, false);
  await go.click();
  await settle();
  assert.deepEqual(sent(fetch, "remove_feature"), [{ id: "example.tag-run", delete_data: false }]);
  assert.match(body.textContent, /Tag run is removed\. Its saved data is kept, so adding it again finds it\./);
  assert.match(body.textContent, /No bundles installed\./);
});

test("Remove: deleting saved data takes its own yes, and sends confirm", async () => {
  const fetch = site({ reply: { remove_feature: (a) => [200, { ok: { removed: a.id, data_deleted: Boolean(a.delete_data) } }] } });
  const body = await openTab(fetch);
  await body.button("Remove").click();
  await settle();
  await body.querySelector("#fx-remove-id").type_("example.tag-run");
  const del = body.querySelector("#fx-remove-data");
  del.checked = true;
  await del.fire("change");
  assert.equal(body.querySelector(".fx-danger-box").hidden, false);
  assert.match(body.textContent, /cannot be brought back/);
  const go = body.button("Remove and delete its data");
  assert.equal(go.disabled, true, "off until the second yes");
  const sure = body.querySelector("#fx-remove-sure");
  sure.checked = true;
  await sure.fire("change");
  assert.equal(go.disabled, false);
  del.checked = false;
  await del.fire("change");
  assert.equal(sure.checked, false, "unticking delete takes the yes back");
  del.checked = true;
  await del.fire("change");
  sure.checked = true;
  await sure.fire("change");
  await body.button("Remove and delete its data").click();
  await settle();
  assert.deepEqual(sent(fetch, "remove_feature"), [{ id: "example.tag-run", delete_data: true, confirm: "example.tag-run" }]);
  assert.match(body.textContent, /Its saved data was deleted\./);
});

test("Remove: a bundle others need is refused with their names, and nothing changed", async () => {
  const fetch = site({ reply: { remove_feature: () => zoneError("in_use", "Other installed features require example.tag-run.", { stage: null, rolled_back: false, by: ["example.league"] }) } });
  const body = await openTab(fetch);
  await body.button("Remove").click();
  await settle();
  await body.querySelector("#fx-remove-id").type_("example.tag-run");
  await body.querySelector(".fx-danger").click();
  await settle();
  // oss-server's own words say feature; the site says its own sentence (website#330).
  assert.match(body.textContent, /Another bundle the zone runs needs this one, so it can't be removed\./);
  assert.doesNotMatch(body.textContent, /\bfeatures?\b/i);
  assert.match(body.textContent, /Installed bundles need it: example\.league\./);
  assert.match(body.textContent, /Nothing in the zone was changed\./);
});

test("Configure: a click on the map clears a preview, as typing does", async () => {
  const entry = { ...SAME, settings: [{ key: "Spot", type: "point", label: "Spot", default: [1, 1] }] };
  const fetch = site({ entry, map: true, feats: [{ ...RUN, settings: { duel: { Spot: "5, 5" }, pub: {} } }],
    reply: { configure_feature: () => [200, { ok: { changes: [{ key: "Spot", old: "5, 5", new: "6, 6" }] } }] } });
  const body = await openTab(fetch);
  await body.button("Configure").click();
  await settle();
  const spot = body.querySelector("#fx-set-Spot");
  await spot.type_("6, 6");
  await body.button("Preview changes").click();
  await settle();
  assert.match(body.textContent, /What would change/);
  assert.ok(body.button("Apply"));
  await spot.fire("focus"); // the map now edits Spot
  const canvas = body.querySelector(".fx-canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 1024 });
  await canvas.fire("click", { clientX: 100, clientY: 200 });
  assert.equal(spot.value, "100, 200");
  assert.doesNotMatch(body.textContent, /What would change/, "the preview was of other values");
  assert.equal(body.button("Apply"), null);
});

const locked = (body) => {
  assert.match(body.querySelector(".fx-manage").textContent, /The zone is now blocked, so this cannot go on\./);
  const live = body.querySelector(".fx-manage").querySelectorAll("button").filter((b) => !b.disabled).map((b) => b.textContent);
  assert.ok(live.every((t) => ["Cancel", "Done", "Back"].includes(t)), `only leaving stays on: ${live}`);
};

test("Update: when the failure leaves the zone blocked, the panel goes off and says so", async () => {
  const fetch = site({
    blockOnUpdate: true,
    feats: [{ ...RUN, settings: { duel: { Finish: "Gate" }, pub: { Finish: "Gate" } } }],
    update: ['event: progress\ndata: {"stage":"installing"}\n\nevent: failed\ndata: {"error":{"code":"zone_error","message":"could not restore","zone_code":"rollback_failed","detail":{"stage":"installing","rolled_back":false}}}\n\n'],
  });
  const body = await openTab(fetch);
  await body.button("Update to 0.3.0").click();
  await settle();
  await primary(body, "Update to 0.3.0").click();
  await settle();
  assert.match(body.textContent, /could not undo its changes/);
  assert.equal(body.button("Try the update again").disabled, true);
  locked(body);
});

test("Configure and Remove: a zone blocked by the time they answer locks the panel", async () => {
  const fetch = site({ entry: SAME, reply: {
    configure_feature: (a, st) => (a.preview ? [200, { ok: { changes: [{ key: "Mode", old: "Race", new: "Tag" }] } }]
      : (st.blocked = true, zoneError("blocked", "The zone is blocked.", { stage: null, rolled_back: false }))),
    remove_feature: (a, st) => (st.blocked = true, zoneError("blocked", "The zone is blocked.", { stage: null, rolled_back: false })),
  } });
  const body = await openTab(fetch);
  await body.button("Configure").click();
  await settle();
  const mode = body.querySelector("#fx-set-Mode");
  mode.value = "Tag";
  await mode.fire("change");
  await body.button("Preview changes").click();
  await settle();
  await body.button("Apply").click();
  await settle();
  locked(body);
  assert.equal(body.button("Preview changes").disabled, true);
  assert.equal(mode.disabled, true);

  fetch.state.blocked = false;
  const again = await openTab(fetch);
  await again.button("Remove").click();
  await settle();
  await again.querySelector("#fx-remove-id").type_("example.tag-run");
  await again.querySelector(".fx-danger").click();
  await settle();
  locked(again);
  assert.equal(again.querySelector(".fx-danger").disabled, true);
});
