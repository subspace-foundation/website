// Unit tests for the arena's Looks part (static/zone-owner-features.js showArenaLooks, website#522):
// My arenas' Look part lists each running bundle whose pack has a look, with the Look editor the
// Bundles part's Look button opens, the same writes, refusals and reread. Run:
// node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import { api } from "../../static/account.js";
import { zoneMessage } from "../../static/zones.js";
import { showArenaLooks } from "../../static/zone-owner-features.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";

/** An invented HUD bundle without a module: a text look setting its [owner] names. */
const HUD_LOOK = { variants: [], settings: [{ key: "capture_text", type: "text", name: "Capture text", group: "Banners", help: null, player: false, per_team: null, max: 32, tokens: ["team"], default: "{team} CAPTURES!", show_if: null }] };
const HUD = { id: "example.ctf-hud", version: "2.0.0", name: "CTF HUD", summary: "A HUD.", settings: [], owner: { settings: { "look.capture_text": {} } }, pack_settings: {}, look: HUD_LOOK, versions: {} };
/** A bundle whose pack has no look. */
const ROUND = { id: "example.round-mode", version: "0.2.0", name: "Round mode", settings: [], owner: { settings: {} }, pack_settings: {}, versions: {} };
const running = (f, settings = {}) => ({ id: f.id, version: f.version, name: f.name, state: "running", settings });

/** The site: arena duel-pit runs `installed`; `refuse` maps an op to a zone_code it refuses with;
    `after` is what arena_content lists once a write was refused (the arena changed meanwhile). */
function fakeSite({ installed = [running(HUD), running(ROUND)], catalogue = [HUD, ROUND], refuse = {}, after = null, zonePacks = [] } = {}) {
  const calls = [];
  let features = structuredClone(installed);
  const answer = (op, a) => {
    if (refuse[op] && !(op === "set_arena_feature_settings" && a.dry_run)) {
      if (after) features = structuredClone(after);
      return [409, { error: { code: "zone_error", message: "The zone said no.", zone_code: refuse[op], detail: {} } }];
    }
    switch (op) {
      case "arena_zone_packs": return [200, { ok: { arena: a.name, packs: structuredClone(zonePacks) } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: [], map: null, pending_map: null, files: [], pack: null, features: structuredClone(features) } }];
      case "set_arena_feature_settings": {
        const f = features.find((x) => x.id === a.id);
        const changes = Object.entries(a.settings).map(([key, v]) => ({ key, old: f.settings[key] ?? null, new: v }));
        if (a.dry_run) return [200, { ok: { arena: a.name, id: a.id, dry_run: true, changes, refused: [] } }];
        for (const [k, v] of Object.entries(a.settings)) { if (v === null) delete f.settings[k]; else f.settings[k] = v; }
        return [200, { ok: { arena: a.name, changes, feature: structuredClone(f) } }];
      }
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, body });
    let res;
    if (path === `/api/me/zones/${ZID}/ops`) res = answer(body.op, body.args || {});
    else if (path === `/api/me/zones/${ZID}/catalogue`) res = [200, { features: catalogue, blocked: false, installed_known: false }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}
const sent = (fetch, op) => fetch.calls.filter((c) => c.body && c.body.op === op).map((c) => c.body.args);

/** The Looks part of duel-pit for a player, against `fetch`. `rights`: arenaRights' shape, or none. */
async function openLooks(fetch, { rights, packStaff, content, writes = ["settings"], ownerList = ["example.ctf-hud", "example.round-mode"], changed } = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { if (!node) return; node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const ask = (z, op, args = {}) => api(`/api/me/zones/${encodeURIComponent(z)}/ops`, { method: "POST", body: { op, args } }, fetch);
  const part = (title, key = "") => {
    const s = el("div", "ow-part");
    s.dataset.part = key || title.toLowerCase();
    s.append(el("h4", "h3", title));
    return s;
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; };
  const status = () => el("p", "formmsg");
  const box = el("div", "ma-part");
  const top = el("body");
  top.append(box);
  doc.querySelector = (s) => top.querySelector(s);
  const policy = { owner_writes: writes, owner_may: "listed", owner_list: ownerList };
  const sec = await showArenaLooks("duel-pit", box, {
    el, say, ask, zoneMessage, left: () => false, policy, fetchImpl: fetch, zid: ZID, rights, packStaff, content, part, button, status,
    onChanged: changed,
  });
  await settle();
  return sec;
}
const lookOf = (node, name) => node.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === `Look of ${name}`);
const editorOf = (node) => node.all().find((e) => e.className === "lk");
async function typeAndApply(sec, text) {
  const box = editorOf(sec);
  await box.all().find((e) => e.dataset.key === "capture_text").querySelector("input").type_(text);
  await box.button("Save…").click();
  await settle();
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  return box;
}

test("the Looks part lists only running bundles whose pack has a look, while the operator lists them", async () => {
  const sec = await openLooks(fakeSite());
  assert.equal(sec.dataset.part, "looks");
  assert.ok(lookOf(sec, "CTF HUD"), "a Look for the HUD");
  assert.equal(lookOf(sec, "Round mode"), undefined, "none for a bundle without a look");
  const unlisted = await openLooks(fakeSite(), { ownerList: ["example.round-mode"] });
  assert.equal(lookOf(unlisted, "CTF HUD"), undefined, "none once the operator no longer lists it");
  assert.match(unlisted.textContent, /None of the bundles running here has a look owners can change\./);
});

test("a Look saves with look.<key> values after the zone's check, and tells the page", async () => {
  const fetch = fakeSite();
  let changed = 0;
  const sec = await openLooks(fetch, { changed: () => { changed++; } });
  await lookOf(sec, "CTF HUD").click();
  await settle();
  assert.ok(editorOf(sec), "the Look editor opens in the part");
  const box = await typeAndApply(sec, "{team} SCORES");
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [
    { name: "duel-pit", id: HUD.id, settings: { "look.capture_text": "{team} SCORES" }, dry_run: true },
    { name: "duel-pit", id: HUD.id, settings: { "look.capture_text": "{team} SCORES" } },
  ]);
  assert.match(box.textContent, /Applied\./);
  assert.equal(changed, 1, "onChanged after the save");
});

test("a refusal is said in the editor; one that says the bundle is gone reads the arena again and redraws", async () => {
  const fetch = fakeSite({ refuse: { set_arena_feature_settings: "not_installed" }, after: [running(ROUND)] });
  const sec = await openLooks(fetch);
  await lookOf(sec, "CTF HUD").click();
  await settle();
  const reads = sent(fetch, "arena_content").length;
  const box = await typeAndApply(sec, "{team} SCORES");
  assert.match(box.textContent, /The arena does not have this bundle\. The list has been brought up to date\./, "the refusal in words");
  assert.equal(sent(fetch, "arena_content").length, reads + 1, "read again");
  assert.equal(lookOf(sec, "CTF HUD"), undefined, "the list redrawn without it");
});

test("without arena_settings in the player's rights here, the part says why and reads nothing", async () => {
  const fetch = fakeSite();
  const sec = await openLooks(fetch, { rights: { bundles: new Set(["arena_features"]) } });
  assert.match(sec.textContent, /Your rights in this arena don't include its bundles' settings/);
  assert.equal(lookOf(sec, "CTF HUD"), undefined);
  assert.deepEqual(fetch.calls, [], "nothing asked");
});

/** A zone pack of the zone's own with a look, as arena_zone_packs lists it; `feature`: a bundle here carries it. */
const zonePack = (feature = false) => ({ pack_id: "example.zone-hud", version: "1.0.0", sha256: "b".repeat(64), required: true, feature, zone: {}, arena: {}, look: HUD_LOOK });
const STAFF_LINE = /As the zone's staff you can change this arena's zone packs' looks on Map and modes \(Zone packs\), not its bundles' looks\./;

test("zone-wide staff here only for the zone packs are pointed to Zone packs when the arena has one with a look owners may change", async () => {
  const fetch = fakeSite({ zonePacks: [zonePack()] });
  const sec = await openLooks(fetch, { rights: { bundles: new Set() }, packStaff: true, writes: ["settings", "look"] });
  assert.match(sec.textContent, STAFF_LINE);
  assert.doesNotMatch(sec.textContent, /The zone's staff list decides that/);
  assert.equal(lookOf(sec, "CTF HUD"), undefined);
  assert.deepEqual(fetch.calls.map((c) => c.body && c.body.op), ["arena_zone_packs"], "only the zone packs asked, no catalogue");
});

test("zone pack staff get the plain line when there's no such zone pack, or owners may not change looks", async () => {
  for (const [why, packs, writes] of [
    ["no zone pack", [], ["settings", "look"]],
    ["only one a bundle carries", [zonePack(true)], ["settings", "look"]],
    ["looks not written by owners", [zonePack()], ["settings"]],
  ]) {
    const fetch = fakeSite({ zonePacks: packs });
    const sec = await openLooks(fetch, { rights: { bundles: new Set() }, packStaff: true, writes });
    assert.doesNotMatch(sec.textContent, STAFF_LINE, why);
    assert.match(sec.textContent, /Your rights in this arena don't include its bundles' settings/, why);
  }
});

test("the page's arena_content, when given, is used and not asked again", async () => {
  const fetch = fakeSite();
  const content = Promise.resolve({ ok: true, status: 200, data: { ok: { arena: "duel-pit", features: [running(HUD)] } } });
  const sec = await openLooks(fetch, { content });
  assert.ok(lookOf(sec, "CTF HUD"));
  assert.deepEqual(sent(fetch, "arena_content"), [], "not asked");
});
