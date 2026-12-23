// What a player may do in a zone and its arenas, as the zone says (website#501): zone-rights.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { El } from "./dom.mjs";
import { myRights, arenaRights, may, decidesArenas, botsZoneWide, rightKinds, rightControls, groupWords, ARENA_CAPS } from "../../static/zone-rights.js";

const MOD = ["arena_settings", "arena_bots", "arena_controls"];
const SMOD = [...MOD, "arena_upload", "arena_features", "arena_privacy", "arena_comods", "arena_scripts"];
const RIGHTS = {
  zone: { group: "default", level: "default", capabilities: [] },
  arenas: [
    { arena: "(public)", group: "pubstaff", level: "mod", from: "staff", record: null, capabilities: MOD },
    { arena: "duel", group: "duelstaff", level: "smod", from: "staff", record: null, capabilities: SMOD },
    { arena: "skyhall", group: "arenaowner", level: "smod", from: "owner", record: "active", capabilities: SMOD },
  ],
};
const el = (tag, cls, text) => { const e = new El(tag, null); if (cls) e.className = cls; if (text !== undefined) e._text = text; return e; };

test("an arena's own entry gives its group, level, source and capabilities", () => {
  const ar = arenaRights(RIGHTS, "skyhall");
  assert.equal(ar.group, "arenaowner");
  assert.equal(ar.level, "smod");
  assert.equal(ar.from, "owner");
  assert.deepEqual([...ar.caps].sort(), [...SMOD].sort());
});

test("a public arena takes the (public) entry; a numbered copy its staff list base name's", () => {
  assert.equal(arenaRights(RIGHTS, "0").group, "pubstaff");
  assert.equal(arenaRights(RIGHTS, "12").group, "pubstaff");
  assert.equal(arenaRights(RIGHTS, "duel2").group, "duelstaff", "the staff list's duel covers duel2");
  assert.equal(arenaRights(RIGHTS, "duel").group, "duelstaff");
  // an owner's entry names exactly its record's arena: skyhall2 is not skyhall
  const copy = arenaRights(RIGHTS, "skyhall2");
  assert.equal(copy.group, "default");
  assert.equal(copy.from, "zone");
  assert.equal(copy.caps.size, 0);
  // a name that is all a base and a number with no base entry: the zone-wide group's
  assert.equal(arenaRights(RIGHTS, "race3").from, "zone");
});

test("an arena with no entry has the zone-wide group's; zone-wide zonelink_arenas allows every owner op", () => {
  const none = arenaRights(RIGHTS, "elsewhere");
  assert.deepEqual([...none.caps], []);
  assert.equal(may(none, "arena_settings"), false);
  const sysop = { zone: { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] }, arenas: [] };
  const all = arenaRights(sysop, "anything");
  for (const c of ARENA_CAPS) assert.ok(all.caps.has(c), c);
  assert.equal(all.group, "sysop");
});

test("rights not known (an older zone): null, and every helper answers as before", () => {
  assert.equal(arenaRights(null, "duel"), null);
  assert.equal(may(null, "arena_upload"), true);
  assert.equal(decidesArenas(null), true);
  const kinds = new Set(["settings", "map"]);
  assert.equal(rightKinds(kinds, null), kinds);
  const ctl = new Set(["privacy"]);
  assert.equal(rightControls(ctl, null), ctl);
});

test("the owner write kinds and controls a level allows, of those the operator allows", () => {
  const mod = arenaRights(RIGHTS, "0");
  assert.deepEqual([...rightKinds(new Set(["settings", "map", "files", "pack"]), mod)], ["settings"]);
  assert.deepEqual([...rightControls(new Set(["privacy", "restart", "messages"]), mod)], ["restart", "messages"]);
  assert.equal(rightControls(null, mod), null, "no controls from the zone stays none");
  const smod = arenaRights(RIGHTS, "duel");
  assert.deepEqual([...rightKinds(new Set(["settings", "map", "files", "pack"]), smod)], ["settings", "map", "files", "pack"]);
  assert.deepEqual([...rightKinds(new Set(["settings"]), smod)], ["settings"], "never more than the operator allows");
});

test("deciding on arenas, and bots whatever OwnerWrites says, need the zone-wide group", () => {
  assert.equal(decidesArenas(RIGHTS), false, "a staff list line for one arena decides nothing");
  assert.equal(decidesArenas({ zone: { group: "smod", level: "smod", capabilities: ["zonelink_arenas"] }, arenas: [] }), true);
  assert.equal(botsZoneWide(RIGHTS), false);
  assert.equal(botsZoneWide({ zone: { group: "mod", level: "mod", capabilities: ["arena_bots"] }, arenas: [] }), true);
});

test("a group name is shown isolated in its own <bdi>, with its level in words", () => {
  const evil = { group: "\u202Eruled", level: "mod", from: "staff", caps: new Set() };
  const g = groupWords(el, evil);
  const bdi = g.children.find((c) => c.tagName === "BDI");
  assert.ok(bdi, "the name in a <bdi>");
  assert.equal(bdi._text, "\u202Eruled", "kept as text");
  assert.match(g.textContent, /\(moderator\)$/);
  assert.doesNotMatch(groupWords(el, { group: "x", level: "odd", caps: new Set() }).textContent, /\(/, "a level not known: no words");
});

test("myRights asks the rights route, and is null for an older zone or a failure", async () => {
  const seen = [];
  const answer = (status, body) => async (path, init) => { seen.push(`${init.method} ${path}`); return { ok: status < 300, status, headers: { get: () => null }, json: async () => body }; };
  assert.deepEqual(await myRights("z1", answer(200, { ok: RIGHTS })), RIGHTS);
  assert.deepEqual(seen, ["GET /api/me/zones/z1/rights"]);
  assert.equal(await myRights("z1", answer(200, { ok: null })), null, "a zone without my_rights");
  assert.equal(await myRights("z1", answer(502, { error: { code: "zone_bad_answer", message: "" } })), null);
  assert.equal(await myRights("z1", answer(409, { error: { code: "zone_error", message: "" } })), null);
  assert.equal(await myRights("z1", async () => { throw new Error("offline"); }), null);
});

test("myRights: an answer without the zone-wide group isn't a rights answer: not known", async () => {
  const answer = (body) => async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
  assert.equal(await myRights("z1", answer({ ok: { arenas: [] } })), null);
  assert.equal(await myRights("z1", answer({ ok: { zone: "sysop", arenas: [] } })), null);
  assert.equal(await myRights("z1", answer({ ok: "yes" })), null);
});

test("the caps are the entry's with the zone-wide group's; a copy of a record's arena never gets the record's", () => {
  const rights = {
    zone: { group: "botmod", level: "mod", capabilities: ["arena_bots"] },
    arenas: [
      { arena: "pub", group: "pubset", level: "mod", from: "staff", record: null, capabilities: ["arena_settings"] },
      // owner of duel who also has a staff line there: one entry, the zone's answer merges them
      { arena: "duel", group: "duelstaff", level: "smod", from: "staff", record: "active", capabilities: ["arena_settings", "arena_upload", "arena_comods"] },
    ],
  };
  assert.deepEqual([...arenaRights(rights, "pub").caps].sort(), ["arena_bots", "arena_settings"], "the union");
  assert.deepEqual([...arenaRights(rights, "pub2").caps].sort(), ["arena_bots", "arena_settings"], "a staff line's copy");
  const copy = arenaRights(rights, "duel2");
  assert.deepEqual([...copy.caps], ["arena_bots"], "the zone-wide group's alone: the entry's caps may be the record's grants");
  assert.equal(copy.from, "zone");
  assert.equal(copy.record, null);
  assert.equal(arenaRights(rights, "duel").record, "active");
});

test("bundles: arena_features and arena_settings held for the arena or zone-wide, or zonelink_features; never from zonelink_arenas", () => {
  const z = (caps) => ({ zone: { group: "g", level: "smod", capabilities: caps }, arenas: [{ arena: "pub", group: "p", level: "mod", from: "staff", record: null, capabilities: ["arena_settings"] }] });
  assert.deepEqual([...arenaRights(z(["zonelink_arenas"]), "duel").bundles], [], "the blanket grant leaves bundles out");
  assert.ok(arenaRights(z(["zonelink_arenas"]), "duel").caps.has("arena_features"), "while its own caps are all there");
  assert.deepEqual([...arenaRights(z(["zonelink_arenas"]), "pub").bundles], ["arena_settings"], "the arena's own arena_settings");
  assert.deepEqual([...arenaRights(z(["zonelink_features"]), "duel").bundles].sort(), ["arena_features", "arena_settings"]);
  assert.deepEqual([...arenaRights(z(["arena_features"]), "duel").bundles], ["arena_features"], "zone-wide arena_features");
});
