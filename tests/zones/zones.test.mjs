// Unit tests for My zones' module. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, router, tick, openArenaPage } from "./dom.mjs";
import { bundleTerms } from "../../static/account.js";
import {
  parseRoute, routeHash, sizeWords, codeSteps, zoneMessage, groupSettings, fromBase64, statusLine, mount,
  ZONES_PATH, findZoneByName, oldRoute,
} from "../../static/zones.js";
import { mount as mountArenas } from "../../static/my-arenas.js";

test("routes: a zone in the hash, checked against the spec's alphabets; an arena goes to My arenas", () => {
  assert.deepEqual(parseRoute("#zone=z1a2"), { zone: "z1a2", arena: "", tab: "", add: "", update: "", manage: "" });
  assert.deepEqual(parseRoute(""), { zone: "", arena: "", tab: "", add: "", update: "", manage: "" });
  assert.deepEqual(parseRoute("#zone=../x"), { zone: "", arena: "", tab: "", add: "", update: "", manage: "" }, "not an identifier");
  assert.equal(oldRoute("#zone=z1a2&arena=Pub"), "/my-arenas/#zone=z1a2&arena=pub");
  assert.equal(oldRoute("#zone=z1&arena=../maps"), "", "never a path");
  assert.equal(oldRoute("#arena=pub"), "", "an arena needs a zone");
  assert.equal(routeHash({ zone: "z1" }), "#zone=z1");
  assert.equal(routeHash({}), "");
  assert.deepEqual(parseRoute(routeHash({ zone: "b_-9" })), { zone: "b_-9", arena: "", tab: "", add: "", update: "", manage: "" });
});

test("routes: a zone's Bundles tab", () => {
  assert.deepEqual(parseRoute("#zone=z1&tab=features"), { zone: "z1", arena: "", tab: "features", add: "", update: "", manage: "" });
  assert.deepEqual(parseRoute("#zone=z1&tab=other"), { zone: "z1", arena: "", tab: "", add: "", update: "", manage: "" }, "only the known tab");
  assert.deepEqual(parseRoute("#tab=features"), { zone: "", arena: "", tab: "", add: "", update: "", manage: "" }, "a tab needs a zone");
  assert.equal(routeHash({ zone: "z1", tab: "features", add: "", update: "", manage: "" }), "#zone=z1&tab=features");
});

test("routes: the Bundles tab opened at a bundle's Add or Update, ids as feature.toml has them", () => {
  assert.deepEqual(parseRoute("#zone=z1&tab=features&add=example.tag-run"), { zone: "z1", arena: "", tab: "features", add: "example.tag-run", update: "", manage: "" });
  assert.deepEqual(parseRoute("#zone=z1&tab=features&update=example.teams"), { zone: "z1", arena: "", tab: "features", add: "", update: "example.teams", manage: "" });
  assert.equal(parseRoute("#zone=z1&add=example.tag-run").add, "", "only on the Bundles tab");
  assert.equal(parseRoute("#zone=z1&tab=features&add=../x").add, "", "never a path");
  assert.equal(parseRoute("#zone=z1&tab=features&add=Example.X").add, "", "lower case, as an id is");
  assert.equal(parseRoute("#zone=z1&tab=features&add=a.b&update=a.b").update, "", "one at a time: Add wins");
  assert.equal(routeHash({ zone: "z1", tab: "features", add: "example.tag-run" }), "#zone=z1&tab=features&add=example.tag-run");
  assert.equal(routeHash({ zone: "z1", tab: "features", update: "example.teams", manage: "" }), "#zone=z1&tab=features&update=example.teams");
  assert.equal(routeHash({ zone: "z1", add: "example.tag-run" }), "#zone=z1", "no Add without the tab");
  assert.deepEqual(parseRoute(routeHash({ zone: "z1", tab: "features", add: "a.b" })).add, "a.b");
});

test("sizes in words", () => {
  assert.equal(sizeWords(1), "1 byte");
  assert.equal(sizeWords(512), "512 bytes");
  assert.equal(sizeWords(820 * 1024), "820 KB");
  assert.equal(sizeWords(1.4 * 1024 * 1024), "1.4 MB");
  assert.equal(sizeWords(null), "");
});

test("code steps say where to type the code, once, and for how long", () => {
  const claim = codeSteps("claim", "7KQ2-M9XD").join(" ");
  assert.match(claim, /\?link 7KQ2-M9XD/);
  assert.match(claim, /\[ZoneLink\], as Claim = 7KQ2-M9XD/);
  assert.match(claim, /once, within 10 minutes/);
  const bind = codeSteps("bind", "ABCD-1234").join(" ");
  assert.match(bind, /logged in with your password, type \?link ABCD-1234/);
  assert.doesNotMatch(bind, /Claim =/);
});

test("zone errors in the site's words, and the zone's own reason when it gave one", () => {
  const r = (code, data, message = "") => ({ ok: false, error: { code, message }, data });
  assert.match(zoneMessage(r("zone_offline")), /not connected/);
  assert.match(zoneMessage(r("no_binding")), /bind code/);
  assert.match(zoneMessage(r("zone_timeout")), /did not answer/);
  assert.match(zoneMessage(r("link_off")), /not available/);
  const forbidden = r("zone_error", { error: { code: "zone_error", zone_code: "forbidden" } }, "x");
  assert.match(zoneMessage(forbidden), /staff list decides/);
  const odd = r("zone_error", { error: { code: "zone_error", zone_code: "internal" } }, "disk full");
  assert.equal(zoneMessage(odd), "The zone said: disk full");
  assert.match(zoneMessage({ ok: false, error: { code: "network", message: "" } }), /did not answer/);
});

test("the zone's bundle codes in the site's own words, and its other messages say bundle (website#330)", () => {
  const z = (zone_code, message, detail) => ({ ok: false, error: { code: "zone_error", message },
    data: { error: { code: "zone_error", zone_code, ...(detail ? { detail } : {}) } } });
  // oss-server's own messages for these say feature; the site says its own sentence instead.
  for (const [code, msg, want] of [
    ["already_installed", "example.flag-run is already installed; use update_feature.", "The zone has this bundle installed already."],
    ["not_installed", "example.flag-run is not installed.", "The zone does not have this bundle installed."],
    ["in_use", "Other installed features require example.flag-run.", "Another bundle the zone runs needs this one, so it can't be removed."],
    ["wrong_version", "The feature was removed while the op ran; try again.", "The zone runs another version of this bundle. Its staff update it; try again once they have."],
    ["busy", "Another feature op is still applying.", "The zone is still finishing another change. Try again in a moment."],
  ]) assert.equal(zoneMessage(z(code, msg)), want, code);
  assert.equal(zoneMessage(z("limit_reached", "The arena has as many owner features as it may.", { limit: "features" })),
    "The arena has as many bundles as the zone allows. Remove one first.");
  assert.equal(zoneMessage(z("limit_reached", "The feature runs in as many arenas as it may.", { limit: "arenas" })),
    "This bundle runs in as many arenas as the zone allows.");
  // Any other message is the zone's, in bundle terms; commands, config sections and op names stay.
  assert.equal(zoneMessage(z("bad_request", 'id "x" is not a feature id.')), 'The zone said: id "x" is not a bundle id.');
  assert.equal(zoneMessage(z("blocked", "An earlier op was not rolled back in full; its operator must resolve it (?features unblock).")),
    "The zone said: An earlier op was not rolled back in full; its operator must resolve it (?features unblock).");
  assert.equal(zoneMessage(z("limit_reached", "Too many bots.", { limit: "bots" })), "The zone said: Too many bots.");
});

test("bundleTerms: feature becomes bundle, as a word only", () => {
  assert.equal(bundleTerms("Features are bundles; a feature is one."), "Bundles are bundles; a bundle is one.");
  for (const keep of ["?features unblock", "[Features] Keys", "install_feature", "features.json", "feature-bundle 0.5.0", "featured"]) {
    assert.equal(bundleTerms(keep), keep, keep);
  }
});

test("settings are grouped by section in the zone's order", () => {
  const g = groupSettings([
    { section: "Bullet", key: "BulletDamageLevel", value: "200" },
    { section: "Bullet", key: "BulletSpeed", value: "2000" },
    { section: "Misc", key: "TimerWarning", value: "60" },
    { section: 3, key: "x", value: "y" },
  ]);
  assert.deepEqual(g.map(([s, rows]) => [s, rows.length]), [["Bullet", 2], ["Misc", 1]]);
  assert.deepEqual(groupSettings(null), []);
});

test("base64 to bytes", () => {
  assert.deepEqual(Array.from(fromBase64("AAEC/w==")), [0, 1, 2, 255]);
  assert.equal(fromBase64("not base64!"), null);
});

test("a zone's status line", () => {
  assert.equal(statusLine({ online: true, software: "oss-server 0.1.0" }), "Online · oss-server 0.1.0");
  assert.equal(statusLine({ online: false, seen_at: 1800000000, software: "" }), "Offline · last seen 15 January 2027");
  assert.match(statusLine({ online: false, seen_at: null, software: "" }), /not connected since/);
});

// --- mount, with a small DOM stand-in (dom.mjs) ------------------------------------------

const ZONE = { zone_id: "z0011223344556677", owner: true, online: true, software: "oss-server 0.1.0", ops: [], scopes: ["read"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };

test("mount lists the account's zones and hands out codes", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    "POST /api/me/link-codes": [200, (b) => ({ kind: b.kind, code: "7KQ2-M9XD", expires_at: 1 })],
  });
  const loc = { hash: "", assign() { throw new Error("no navigation"); } };
  mount(doc, { fetch, location: loc, window: {} });
  await tick(); await tick();
  assert.equal(root.querySelector("#zones-home").hidden, false);
  const list = root.querySelector("#zones-list");
  assert.equal(list.children.length, 1);
  assert.match(list.textContent, /z0011223344556677/);
  assert.match(list.textContent, /Nova/);
  assert.match(list.textContent, /Unlink this zone/, "the owner may unlink");

  const btn = root.querySelector("button[data-code=claim]");
  assert.equal(btn.disabled, false, "enabled once the module runs");
  await btn.click();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/me/link-codes", body: { kind: "claim" } });
  const box = root.querySelector("#code-claim");
  assert.equal(box.hidden, false);
  assert.equal(box.querySelector(".mz-code").textContent, "7KQ2-M9XD");
  assert.match(box.querySelector(".mz-steps").textContent, /\?link 7KQ2-M9XD/);
});

test("mount opens a zone from the hash and shows its arenas, with zone text as text", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({
      ok: b.op === "zone_info"
        ? { name: "<b>Test</b> Zone", software: { name: "oss-server", version: "0.1.0" }, players: 3, scopes: ["read"] }
        : { arenas: [{ name: "pub", live: true, players: 2, may_edit: true, map: { name: "pub.lvl", size: 2048, sha256: "ab" } }] },
    })],
  });
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}` }, window: {} });
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(root.querySelector("#zone-view").hidden, false);
  assert.equal(root.querySelector("#zones-home").hidden, true);
  const body = root.querySelector("#zone-body");
  assert.match(body.textContent, /<b>Test<\/b> Zone/, "a zone's name is shown as text, never as markup");
  assert.match(body.textContent, /pub\.lvl · 2 KB/);
  const ops = fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => c.body.op);
  assert.deepEqual(ops, ["zone_info", "list_arenas"]);
});

test("mount: a zone's refusal is said in words; signed out goes to sign in and back", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [503, { error: { code: "zone_offline", message: "" } }],
  });
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}` }, window: {} });
  for (let i = 0; i < 6; i++) await tick();
  assert.match(root.querySelector("#zone-state").textContent, /not connected/);

  const out = page();
  let went = "";
  mount(out.doc, {
    fetch: router({ "GET /api/me/zones": [401, { error: { code: "not_signed_in", message: "" } }] }),
    location: { hash: "", assign: (p) => { went = p; } },
    window: {},
    store: null,
  });
  for (let i = 0; i < 3; i++) await tick();
  assert.equal(went, `/sign-in/?next=${encodeURIComponent(ZONES_PATH)}`);
});

test("mount: an arena's address is replaced with its page on My arenas, and nothing is asked of it", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, { ok: { name: "Test Zone" } }],
  });
  const loc = { hash: `#zone=${ZONE.zone_id}&arena=pub`, replace(u) { this.replaced = u; } };
  mount(doc, { fetch, location: loc, window: {} });
  for (let i = 0; i < 12; i++) await tick();
  assert.equal(loc.replaced, `/my-arenas/#zone=${ZONE.zone_id}&arena=pub`);
  assert.equal(root.querySelector("#zone-body").children.length, 0);
  assert.ok(!fetch.calls.some((c) => c.body && ["get_settings", "get_map", "list_files"].includes(c.body.op)), "the arena isn't read here");
});

test("mount: a view that was left stops; its late answers add nothing", async () => {
  const { doc, root } = page();
  let release;
  const gate = new Promise((r) => { release = r; });
  const loc = { hash: `#zone=${ZONE.zone_id}` };
  const base = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({ ok: {
      zone_info: { name: "Slow Zone", scopes: ["read", "arenas"] },
      list_arenas: { arenas: [{ name: "leftover", live: true, players: 1 }] },
      list_my_arenas: { arenas: [] },
      arena_log: { events: [] },
    }[b.op] })],
  });
  let first = true; // only the zone view's request is slow; the Arena requests view's answers at once
  const fetch = async (path, init) => {
    if (init.method === "POST" && JSON.parse(init.body).op === "zone_info" && first) { first = false; await gate; }
    return base(path, init);
  };
  const ui = mount(doc, { fetch, location: loc, window: {} });
  for (let i = 0; i < 4; i++) await tick();
  loc.hash = `#zone=${ZONE.zone_id}&tab=requests`;
  await ui.route();
  release();
  for (let i = 0; i < 8; i++) await tick();
  const text = root.querySelector("#zone-body").textContent;
  assert.match(text, /Start an arena/, "the Arena requests tab is shown");
  assert.doesNotMatch(text, /leftover/, "the zone view that was left added nothing");
});

test("mount: when the list fails to load, a zone link says why, not that there is no such zone", async () => {
  const { doc, root } = page();
  const loc = { hash: "" };
  const ui = mount(doc, { fetch: router({ "GET /api/me/zones": [503, { error: { code: "link_off", message: "" } }] }), location: loc, window: {} });
  for (let i = 0; i < 3; i++) await tick();
  loc.hash = `#zone=${ZONE.zone_id}`;
  await ui.route();
  const said = root.querySelector("#zone-state").textContent;
  assert.match(said, /not available on this site yet/);
  assert.doesNotMatch(said, /no zone with that id/);
});

test("My arenas: the map downloads as <arena>.lvl, whatever the zone calls it, and its URL is revoked on leaving", async () => {
  const lvlBytes = Buffer.from([1, 0, 0, 1]).toString("base64");
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({ ok: {
      zone_info: { name: "Z", scopes: ["read", "arenas"] }, list_arenas: { arenas: [] }, list_my_arenas: { arenas: [] },
      get_map: { map: { name: "../../evil.exe", size: 4, sha256: "cd", data: lvlBytes } },
    }[b.op] })],
  });
  const made = [], revoked = [];
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = () => { const u = `blob:test/${made.length}`; made.push(u); return u; };
  URL.revokeObjectURL = (u) => { revoked.push(u); };
  try {
    const page_ = await openArenaPage(mountArenas, fetch, `#zone=${ZONE.zone_id}&arena=pub&tab=map`, { settle: 20 });
    const a = page_.arena.all().find((e) => e.tagName === "A" && e.download !== undefined);
    assert.ok(a, "a download link");
    assert.equal(a.download, "pub.lvl");
    await page_.go(`#zone=${ZONE.zone_id}`);
    assert.ok(made.length > 0);
    assert.deepEqual(revoked, made, "every object URL of the left view is revoked");
  } finally {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  }
});

test("routes: #zone-name names a zone by its own name, with a tab, when no id is given", () => {
  assert.deepEqual(parseRoute("#zone-name=Wormhole&tab=requests"),
    { zone: "", arena: "", tab: "requests", add: "", update: "", manage: "", zoneName: "Wormhole" });
  assert.equal(parseRoute("#zone-name=%20Wormhole%20").zoneName, "Wormhole");
  assert.equal(parseRoute("#zone-name=Wormhole&tab=nope").tab, "");
  assert.equal(parseRoute(`#zone-name=${"x".repeat(65)}`).zoneName, undefined);
  assert.equal(parseRoute("#zone-name=a%0Ab").zoneName, undefined, "one line");
  assert.equal(parseRoute("#zone=z1&zone-name=Wormhole").zoneName, undefined, "an id wins");
  assert.equal(parseRoute("#zone=z1&zone-name=Wormhole").zone, "z1");
});

test("findZoneByName: the directory's names first, then zone_info of online zones, first match wins", async () => {
  const zones = [{ zone_id: "za", online: true }, { zone_id: "zb", online: false }, { zone_id: "zc", online: true }];
  const asked = [];
  const ask = async (id) => { asked.push(id); return { za: "Vega", zc: "wormhole" }[id] || ""; };
  assert.equal(await findZoneByName(zones, "Wormhole", { ask }), "zc");
  assert.deepEqual(asked, ["za", "zc"], "offline zones are not asked");
  asked.length = 0;
  const directory = [{ zone: { id: "zother", name: "Wormhole" } }, { zone: { id: "zb", name: "Wormhole" } }];
  assert.equal(await findZoneByName(zones, "Wormhole", { directory, ask }), "zb", "only a zone of yours");
  assert.deepEqual(asked, [], "the directory answered");
  assert.equal(await findZoneByName(zones, "Nowhere", { ask }), "");
  assert.equal(await findZoneByName([], "Wormhole", { ask }), "");
  assert.equal(await findZoneByName(zones, "", { ask }), "");
});

test("mount: #zone-name opens that zone's tab once it is found among your zones", async () => {
  const { doc, root } = page();
  const W = { ...ZONE, zone_id: "zworm" };
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE, W] }],
    "GET /api/arenas?limit=100": [200, { arenas: [], next: null }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, { ok: { name: "Vega", scopes: ["read"] } }],
    [`POST /api/me/zones/zworm/ops`]: [200, { ok: { name: "Wormhole", scopes: ["read"] } }],
  });
  const loc = { hash: "#zone-name=Wormhole&tab=features" };
  mount(doc, { fetch, location: loc, window: {} });
  for (let i = 0; i < 12; i++) await tick();
  assert.equal(loc.hash, "#zone=zworm&tab=features");
  assert.equal(root.querySelector("#zone-view").hidden, false);
  assert.match(root.querySelector("#zone-title").textContent, /Wormhole/);
});

test("mount: #zone-name that is none of your zones shows the list and says how to add it", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    "GET /api/arenas?limit=100": [503, { error: { code: "link_off", message: "" } }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, { ok: { name: "Vega", scopes: ["read"] } }],
  });
  const loc = { hash: "#zone-name=Wormhole&tab=requests" };
  mount(doc, { fetch, location: loc, window: {} });
  for (let i = 0; i < 12; i++) await tick();
  assert.equal(loc.hash, "#zone-name=Wormhole&tab=requests");
  assert.equal(root.querySelector("#zones-home").hidden, false);
  assert.equal(root.querySelector("#zone-view").hidden, true);
  assert.match(root.querySelector("#zones-state").textContent, /None of your zones is Wormhole yet\. Bind your player there/);
});
