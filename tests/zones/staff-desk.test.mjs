// Unit tests for the arena builder's Staff desk (static/arena-builder/staff-desk.js, website#480):
// who may use it, which sections a zone gets, and its address on My arenas. The desk drawn on the
// page is tested with My arenas (tests/zones/my-arenas.test.mjs). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { deskFor, deskSections } from "../../static/arena-builder/staff-desk.js";
import { parseArenaRoute, arenaHash } from "../../static/my-arenas.js";

const ZID = "z0011223344556677";
const rights = (zone) => ({ zone: { group: "g", level: "l", capabilities: zone }, arenas: [] });

test("website#480: deskFor: the zone's word on rights first, then list_my_arenas' limit, then the staff rows", () => {
  assert.equal(deskFor(rights(["zonelink_arenas"]), { per_player: 2 }), true, "zonelink_arenas zone-wide, whatever the limit says");
  assert.equal(deskFor(rights(["zonelink_features", "arena_settings"]), { per_player: null }, true), false, "rights without zonelink_arenas");
  assert.equal(deskFor(null, { per_player: null }), true, "rights not known: no limit is the zone's staff");
  assert.equal(deskFor(null, { per_player: 3 }, true), false, "a limit of their own: not staff, staff rows or not");
  assert.equal(deskFor(null, { arenas: [] }, true), true, "a zone that says neither: the staff rows");
  assert.equal(deskFor(null, { arenas: [] }), false);
  assert.equal(deskFor(null, null), false);
});

test("website#480: deskSections: Dare's order, each where the zone has its ops", () => {
  const info = (ops) => ({ ops });
  assert.deepEqual(deskSections(info(["zone_info"])), ["requests", "owned"]);
  assert.deepEqual(deskSections(info(["create_arena", "list_arena_limits", "set_arena_limit", "list_arenas", "arena_status"])),
    ["requests", "make", "limits", "owned", "zone"]);
  assert.deepEqual(deskSections(info(["list_arena_limits", "list_arenas"])), ["requests", "owned"], "limits need both ops; zone arenas need arena_status");
  assert.deepEqual(deskSections(null), ["requests", "owned"]);
});

test("website#480: the route: tab=staff with no arena is the Staff desk, and arenaHash writes it", () => {
  assert.deepEqual(parseArenaRoute(`#zone=${ZID}&tab=staff`), { zone: ZID, zoneName: "", arena: "", tab: "staff", add: "", mode: "" });
  assert.equal(parseArenaRoute("#zone-name=Wormhole&tab=staff").tab, "staff", "by the zone's name too");
  assert.equal(parseArenaRoute("#tab=staff").tab, "", "no zone: the list");
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=pub&tab=staff`).tab, "overview", "with an arena it isn't one of the arena's parts");
  assert.equal(parseArenaRoute(`#zone=${ZID}&tab=staff&add=example.flag-run`).tab, "", "a saved mode to add isn't the desk");
  assert.equal(arenaHash({ zone: ZID, tab: "staff" }), `#zone=${ZID}&tab=staff`);
  assert.equal(arenaHash({ zoneName: "Wormhole", tab: "staff" }), "#zone-name=Wormhole&tab=staff");
  assert.deepEqual(parseArenaRoute(arenaHash({ zone: ZID, tab: "staff" })).tab, "staff", "the two are inverses");
  assert.equal(arenaHash({ zone: ZID, arena: "pub", tab: "staff" }), `#zone=${ZID}&arena=pub&tab=staff`, "an arena's hash keeps what it's given, as before");
});
