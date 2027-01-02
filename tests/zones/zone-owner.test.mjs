// The Settings part of an arena's owner editors (static/zone-owner.js) with OwnerSettings = all
// (zone-link 0.27.0, website#493): the zone's owner_settings_all reaches the editor, which then shows
// Add a setting, even for an arena with no settings yet. Against a stubbed site service and a zone.
// Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { tick, El } from "./dom.mjs";
import { openOwnerPart } from "../../static/zone-owner.js";
import { ownerEditors } from "./editors.mjs";

const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";

/** The site and a zone where Nova owns duel-pit. `all`: zone_info's owner_settings_all. */
function fakeSite({ all, settings = [] } = {}) {
  const calls = [];
  const content = { arena: "duel-pit", settings, map: null, pending_map: null, files: [], pack: null };
  const policy = { mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"], owner_writes: ["settings"] };
  if (all !== undefined) policy.owner_settings_all = all;
  const answer = (op, a) => {
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], arenas: policy } }];
      case "arena_content": return [200, { ok: structuredClone(content) }];
      case "set_arena_settings": return [200, { ok: { arena: a.name, dry_run: true, changes: a.changes.map((c) => ({ ...c, from: null, to: c.value })), refused: [] } }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const isOps = path === `/api/me/zones/${ZID}/ops`;
    const body = isOps ? JSON.parse(init.body) : init.body;
    calls.push({ key: `${init.method} ${path}`, body });
    const [status, data] = isOps ? answer(body.op, body.args || {}) : [404, { error: { code: "not_found", message: "" } }];
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}

const settingsPart = async (fetch) => {
  const box = await ownerEditors(fetch, ZID, { parts: ["settings"] });
  await settle();
  return box.all().find((e) => e.className === "ow-part" && e.children[0]._text === "Settings");
};

test("owner_settings_all: an arena with no settings yet still gets the editor, with Add a setting", async () => {
  const part = await settingsPart(fakeSite({ all: true }));
  assert.ok(part, "the Settings part");
  assert.doesNotMatch(part.textContent, /The zone lists no settings/);
  assert.match(part.textContent, /every setting of their arena except the locked ones/);
  const go = part.querySelector(".os-add-go");
  assert.ok(go, "Add a setting");
  part.querySelector(".os-add-section").value = "Misc";
  part.querySelector(".os-add-key").value = "GreetMessage";
  await go.click();
  assert.ok(part.all().find((e) => e.dataset.setting === "Misc:GreetMessage"), "the new row");
});

test("without owner_settings_all (false, or an older zone that sends none): the listed settings only", async () => {
  for (const all of [false, undefined]) {
    const empty = await settingsPart(fakeSite({ all }));
    assert.match(empty.textContent, /The zone lists no settings that owners may change\./);
    const listed = await settingsPart(fakeSite({ all, settings: [{ section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: "Hi." }] }));
    assert.equal(listed.querySelector(".os-add-go"), null, "no Add a setting");
    assert.match(listed.textContent, /The 1 setting this zone lets owners change/);
  }
});

test("website#576: an Armory link to a game mode editor mode, on an arena with no wizard, says the editor isn't offered, not a bundle's words", () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const box = new El("div", doc);
  const sec = new El("section", doc);
  sec.dataset.part = "features";
  sec.append(new El("h4", doc));
  box.append(sec);
  assert.equal(openOwnerPart(box, { edit: "features", add: "classic.custom", mode: "Ed1" }),
    "Your game mode from the game mode editor can't be opened here now: this arena's Game mode tab doesn't offer the editor.");
  assert.match(openOwnerPart(box, { edit: "features", add: "foundation.duel", mode: "Ab0" }), /^Your saved mode can't be added here now: the zone may not list its bundle/);
});
