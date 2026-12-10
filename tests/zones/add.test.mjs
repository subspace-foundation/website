// Unit tests for Add to my zone (static/add-to-zone.js). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router, tick } from "./dom.mjs";
import { mount, zoneChoice, needsCatalogue, sortChoices, arenaChoice, showsZoneInstall } from "../../static/add-to-zone.js";

const ID = "example.tag-run";
const BIND = [{ binding: "b1", name: "Nova", bound_at: 1800000000 }];
const zone = (over = {}) => ({
  zone_id: "zready", owner: true, online: true, software: "oss-server 0.6.0",
  ops: ["zone_info", "list_features", "install_feature"], scopes: ["read", "features"],
  linked_at: 1800000000, seen_at: 1800000100, bindings: BIND, ...over,
});
const entry = (over = {}) => ({ id: ID, version: "0.3.0", name: "Tag run", installed: null, runnable: true, unmet: [], reason: null, ...over });
const cat = (features = [entry()], over = {}) => ({ ok: true, status: 200, data: { features, blocked: false, installed_known: true, ...over }, error: null });

/* ------------------------------------------------------------ each state */

test("a zone that can take it: Add, to the zone's Features tab opened at the feature", () => {
  const c = zoneChoice(zone(), cat(), ID);
  assert.equal(c.kind, "ready");
  assert.equal(c.text, "Ready. It can run here.");
  assert.equal(c.action, "Add");
  assert.equal(c.href, `/zones/#zone=zready&tab=features&add=${ID}`);
  const unsure = zoneChoice(zone(), cat([entry({ runnable: null })]), ID);
  assert.equal(unsure.kind, "ready");
  assert.match(unsure.text, /checks when you add it/);
});

test("already installed: its version with Edit, and Update when the catalogue has a newer one", () => {
  const same = zoneChoice(zone(), cat([entry({ installed: "0.3.0" })]), ID);
  assert.deepEqual([same.kind, same.text, same.action, same.href],
    ["installed", "Installed in the zone: version 0.3.0.", "Edit", `/zones/#zone=zready&tab=features&manage=${ID}`]);
  const older = zoneChoice(zone(), cat([entry({ installed: "0.2.9" })]), ID);
  assert.equal(older.kind, "update");
  assert.equal(older.text, "Version 0.2.9 is installed. 0.3.0 is newer.");
  assert.equal(older.action, "Update to 0.3.0");
  assert.equal(older.href, `/zones/#zone=zready&tab=features&update=${ID}`);
  const newer = zoneChoice(zone(), cat([entry({ installed: "1.0.0" })]), ID);
  assert.equal(newer.kind, "installed", "a newer version than the catalogue's is left alone");
});

test("offline, a server too old for features, a link without the features scope, no player bound", () => {
  const off = zoneChoice(zone({ online: false }), null, ID);
  assert.equal(off.kind, "offline");
  assert.match(off.text, /^Offline\./);
  const old = zoneChoice(zone({ ops: ["zone_info", "list_arenas"] }), null, ID);
  assert.equal(old.kind, "old");
  assert.match(old.text, /too old for features/);
  const scope = zoneChoice(zone({ scopes: ["read"] }), null, ID);
  assert.equal(scope.kind, "scope");
  assert.equal(scope.text, "The zone's operator needs to allow features on its link first.");
  const unbound = zoneChoice(zone({ bindings: [] }), null, ID);
  assert.equal(unbound.kind, "unbound");
  assert.equal(unbound.href, "/zones/");
  for (const z of [zone({ online: false }), zone({ ops: [] }), zone({ scopes: [] }), zone({ bindings: [] })]) {
    assert.equal(needsCatalogue(z), false, "the answer is known without asking the zone");
  }
  assert.equal(needsCatalogue(zone()), true);
  assert.equal(needsCatalogue(zone({ ops: undefined, scopes: undefined })), true, "a zone that does not say is asked");
});

test("not allowed, blocked, cannot run (with why), not listed, and the zone's errors", () => {
  const denied = zoneChoice(zone(), cat([entry({ installed: null, runnable: null })], { installed_known: false, blocked: null }), ID);
  assert.equal(denied.kind, "denied");
  assert.equal(denied.text, "The zone's staff haven't given you the right to add features.");
  for (const c of [zoneChoice(zone({ scopes: ["read"] }), null, ID), denied]) assert.doesNotMatch(c.text, /ZoneLink|zonelink_|\[|\(/, "plain words, no operator jargon");
  assert.equal(zoneChoice(zone(), cat([entry()], { blocked: true }), ID).kind, "blocked");
  const cannot = zoneChoice(zone(), cat([entry({ runnable: false, reason: "The zone does not have what it needs.", unmet: [{ kind: "capability", name: "ledger", need: ">=1", have: null }] })]), ID);
  assert.equal(cannot.kind, "cannot");
  assert.equal(cannot.text, "The zone does not have what it needs.");
  assert.equal(cannot.reasons.length, 1);
  assert.match(cannot.reasons[0], /money and items/);
  assert.equal(cannot.href, "");
  assert.equal(zoneChoice(zone(), cat([entry({ id: "example.other" })]), ID).kind, "missing");
  const busy = zoneChoice(zone(), { ok: false, status: 503, data: null, error: { code: "zone_busy", message: "" } }, ID);
  assert.deepEqual([busy.kind, busy.text], ["error", "The zone is busy with other requests. Try again in a moment."]);
});

test("zones that can take it come first, then by id", () => {
  const rows = [
    { zone: { zone_id: "b" }, choice: { kind: "offline" } },
    { zone: { zone_id: "c" }, choice: { kind: "ready" } },
    { zone: { zone_id: "a" }, choice: { kind: "offline" } },
    { zone: { zone_id: "d" }, choice: { kind: "update" } },
  ];
  assert.deepEqual(sortChoices(rows).map((r) => r.zone.zone_id), ["c", "d", "a", "b"]);
});

/* ------------------------------------------------------------ the page */

/** A feature page's box, as build.py writes it, in the DOM stand-in. */
function featurePage({ intro = false } = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const box = new El("div", doc);
  box.className = "add-zone";
  Object.assign(box.dataset, { addFeature: ID, name: "Tag run" });
  if (intro) { const p = new El("p", doc); p.className = "add-zone-intro"; p.textContent = "It comes with the feature Tag run."; box.append(p); }
  const nojs = new El("p", doc);
  nojs.className = "add-zone-nojs hint";
  nojs.textContent = "To add it to a zone you run, open the zone on My zones.";
  box.append(nojs);
  const top = new El("body", doc);
  top.append(box);
  doc.querySelectorAll = (s) => top.querySelectorAll(s);
  return { doc, box };
}

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await tick(); };
const HERE = { href: `https://subspacefoundation.com/features/${ID}/` };

async function opened(routes, opts) {
  const { doc, box } = featurePage(opts);
  const fetch = router(routes);
  assert.equal(mount(doc, { fetch, location: HERE }), 1);
  await box.button("Add to my zone").click();
  await settle();
  return { box, fetch, panel: box.querySelector(".add-zone-panel") };
}

test("the button replaces the no-script line and keeps the intro; the page asks nothing until it is pressed", async () => {
  const { doc, box } = featurePage({ intro: true });
  const fetch = router({});
  mount(doc, { fetch, location: HERE });
  assert.equal(box.querySelector(".add-zone-nojs"), null);
  assert.ok(box.querySelector(".add-zone-intro"));
  assert.ok(box.button("Add to my zone"));
  assert.equal(fetch.calls.length, 0);
});

test("signed out: sign in, then back to this page", async () => {
  const { panel } = await opened({ "GET /api/me/zones": [401, { error: { code: "not_signed_in", message: "" } }] });
  assert.match(panel.textContent, /Sign in to add Tag run to one of your zones\./);
  const a = panel.querySelector("a");
  assert.equal(a.href, `/sign-in/?return=${encodeURIComponent(HERE.href)}`);
});

test("signed in with no zones: where to link one", async () => {
  const { panel } = await opened({ "GET /api/me/zones": [200, { zones: [] }] });
  assert.match(panel.textContent, /You have no linked zones yet\./);
  assert.equal(panel.querySelector("a").href, "/zones/");
});

test("the zones list failing says why", async () => {
  const { panel } = await opened({ "GET /api/me/zones": [503, { error: { code: "link_off", message: "" } }] });
  assert.match(panel.textContent, /Zone links are not available on this site yet\./);
});

test("the picker: every zone with its state, the catalogue asked only where it can help, Add and Update as links", async () => {
  const zones = [
    zone({ zone_id: "zoff", online: false }),
    zone({ zone_id: "zold", ops: ["zone_info"] }),
    zone({ zone_id: "zready" }),
    zone({ zone_id: "zinst" }),
    zone({ zone_id: "zno", bindings: [] }),
    zone({ zone_id: "zdeny" }),
    zone({ zone_id: "z<b>" }),
  ];
  const { panel, fetch } = await opened({
    "GET /api/me/zones": [200, { zones }],
    "GET /api/me/zones/zready/catalogue": [200, { features: [entry()], blocked: false, installed_known: true }],
    "GET /api/me/zones/zinst/catalogue": [200, { features: [entry({ installed: "0.2.0" })], blocked: false, installed_known: true }],
    "GET /api/me/zones/zdeny/catalogue": [200, { features: [entry({ installed: null, runnable: null })], blocked: null, installed_known: false }],
    "GET /api/me/zones/z%3Cb%3E/catalogue": [504, { error: { code: "zone_timeout", message: "" } }],
    "POST /api/me/zones/zready/ops": [200, { ok: { name: "  Ready <i>Zone</i>  " } }],
    "POST /api/me/zones/zinst/ops": [200, { ok: { name: 42 } }],
  });
  const infos = fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => [c.key, c.body.op]).sort();
  assert.deepEqual(infos.map(([k]) => k), ["POST /api/me/zones/z%3Cb%3E/ops", "POST /api/me/zones/zdeny/ops", "POST /api/me/zones/zinst/ops", "POST /api/me/zones/zold/ops", "POST /api/me/zones/zready/ops"],
    "zone_info only from zones that can answer: online, with a player bound");
  assert.ok(infos.every(([, op]) => op === "zone_info"));
  const asked = fetch.calls.map((c) => c.key).filter((k) => k.endsWith("/catalogue")).sort();
  assert.deepEqual(asked, ["GET /api/me/zones/z%3Cb%3E/catalogue", "GET /api/me/zones/zdeny/catalogue", "GET /api/me/zones/zinst/catalogue", "GET /api/me/zones/zready/catalogue"]);
  const rows = panel.querySelectorAll(".add-zone-row");
  assert.deepEqual(rows.map((r) => [r.dataset.zone, r.dataset.kind]), [
    ["zready", "ready"], ["zinst", "update"], ["z<b>", "error"], ["zdeny", "denied"], ["zno", "unbound"], ["zoff", "offline"], ["zold", "old"],
  ]);
  assert.match(panel.textContent, /Add Tag run to:/);
  assert.match(panel.textContent, /z<b>/, "a zone id is text, never markup");
  assert.match(panel.textContent, /did not answer in time/);
  const add = rows[0].querySelector("a");
  assert.deepEqual([add.textContent, add.href], ["Add to every arena in Ready <i>Zone</i> (staff)", `/zones/#zone=zready&tab=features&add=${ID}`]);
  assert.equal(rows[0].querySelector(".add-zone-name").textContent, "Ready <i>Zone</i>zready", "the zone's own name, as text, with its id under it");
  assert.equal(add.getAttribute("aria-label"), "Add to every arena in Ready <i>Zone</i> (staff)");
  assert.equal(rows[1].querySelector(".add-zone-name").textContent, "zinst", "no name: the id");
  const bindLink = rows.find((r) => r.dataset.zone === "zno").querySelector("a");
  assert.equal(bindLink.getAttribute("aria-label"), "Bind a player in zno on My zones");
  const up = rows[1].querySelector("a");
  assert.deepEqual([up.textContent, up.href], ["Update to 0.3.0 (staff)", `/zones/#zone=zinst&tab=features&update=${ID}`]);
  for (const r of rows.slice(2)) {
    const a = r.querySelector("a");
    assert.ok(!a || a.href === "/zones/", `${r.dataset.zone} offers no Add`);
  }
  assert.match(panel.textContent, /My zones explains how to link a zone and bind a player/, "a zone that needs linking work points to the how");
});

test("the button controls the picker, and only a short status is read out", async () => {
  const { box } = await opened({
    "GET /api/me/zones": [200, { zones: [zone(), zone({ zone_id: "zoff", online: false })] }],
    "GET /api/me/zones/zready/catalogue": [200, { features: [entry()], blocked: false, installed_known: true }],
  });
  const btn = box.button("Add to my zone");
  const panel = box.querySelector(".add-zone-panel");
  assert.ok(panel.id);
  assert.equal(btn.getAttribute("aria-controls"), panel.id);
  assert.equal(panel.getAttribute("aria-live"), null, "the list itself is not a live region");
  const status = box.querySelector(".add-zone-status");
  assert.equal(status.getAttribute("aria-live"), "polite");
  assert.equal(status.textContent, "2 zones, 1 ready.");
});

test("pressing the button again folds the picker away, and a third press asks again", async () => {
  const { box, fetch } = await opened({ "GET /api/me/zones": [200, { zones: [] }] });
  const btn = box.button("Add to my zone");
  const panel = box.querySelector(".add-zone-panel");
  assert.equal(btn.getAttribute("aria-expanded"), "true");
  await btn.click();
  assert.equal(panel.hidden, true);
  assert.equal(btn.getAttribute("aria-expanded"), "false");
  await btn.click();
  await settle();
  assert.equal(fetch.calls.filter((c) => c.key === "GET /api/me/zones").length, 2);
});

/* ------------------------------------------------------------ your arenas (website#114) */

const OWNER_OPS = ["zone_info", "list_features", "install_feature", "list_my_arenas", "arena_content",
  "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"];
const POLICY = { owner_may: "listed", owner_list: [ID], features_max: 2 };
const ownerEntry = (over = {}) => entry({ owner: { settings: {} }, ...over });
const rec = (name, state = "active") => ({ name, state });

test("each arena's state: ready, added (Edit), not open, not on the owner list, staff only, full", () => {
  const c = (r, content, policy = POLICY, e = ownerEntry()) => arenaChoice("z1", r, content, policy, e, ID);
  const ready = c(rec("duel"), []);
  assert.deepEqual([ready.kind, ready.action, ready.href], ["ready", "Add", `/zones/#zone=z1&tab=owned&arena=duel&edit=features&add=${ID}`]);
  assert.match(c(rec("duel"), null).text, /checks when you add it/, "the zone didn't say what runs there");
  const added = c(rec("duel"), [{ id: ID }]);
  assert.deepEqual([added.kind, added.action, added.href], ["added", "Edit duel", "/zones/#zone=z1&tab=owned&arena=duel&edit=features"]);
  assert.equal(c(rec("duel", "requested"), null).kind, "closed");
  assert.equal(c(rec("duel"), [], { ...POLICY, owner_list: ["x.other"] }).kind, "unlisted");
  assert.equal(c(rec("duel"), [], { owner_may: "none" }).kind, "unlisted");
  assert.equal(c(rec("duel"), [], POLICY, entry()).kind, "staff", "no [owner] in the bundle: staff only");
  const full = c(rec("duel"), [{ id: "a" }, { id: "b" }]);
  assert.equal(full.kind, "full");
  assert.match(full.text, /2 of the 2 features/);
  for (const k of [c(rec("duel", "requested"), null), full]) assert.equal(k.href, "", "nothing to follow");
});

test("the whole-zone install hides where the player can't use it and their arenas can take features", () => {
  assert.equal(showsZoneInstall({ kind: "denied" }, true), false);
  assert.equal(showsZoneInstall({ kind: "old" }, true), false);
  assert.equal(showsZoneInstall({ kind: "denied" }, false), true, "with no owner features it says why");
  assert.equal(showsZoneInstall({ kind: "ready" }, true), true);
});

test("the picker lists your arenas first, Add opens the arena's editors at the feature, staff see the whole zone", async () => {
  const ops = (answers) => [200, (b) => answers(b)];
  const zones = [zone({ zone_id: "wh", ops: OWNER_OPS }), zone({ zone_id: "zstaff", ops: OWNER_OPS })];
  const content = { duel: [], race: [{ id: ID }], full: [{ id: "a" }, { id: "b" }] };
  const { panel, box, fetch } = await opened({
    "GET /api/me/zones": [200, { zones }],
    "GET /api/me/zones/wh/catalogue": [200, { features: [ownerEntry()], blocked: false, installed_known: false }],
    "GET /api/me/zones/zstaff/catalogue": [200, { features: [ownerEntry()], blocked: false, installed_known: true }],
    "POST /api/me/zones/wh/ops": ops((b) => ({
      zone_info: { ok: { name: "Wormhole", ops: OWNER_OPS, arenas: POLICY } },
      list_my_arenas: { ok: { arenas: [rec("duel"), rec("race"), rec("full"), rec("wait", "requested"), rec("old", "archived")] } },
      arena_content: { ok: { features: content[b.args && b.args.name] } },
    })[b.op]),
    "POST /api/me/zones/zstaff/ops": ops((b) => ({
      zone_info: { ok: { name: "Staffed", ops: OWNER_OPS, arenas: POLICY } },
      list_my_arenas: { ok: { arenas: [] } },
    })[b.op]),
  });
  const rows = panel.querySelectorAll(".add-zone-row");
  assert.deepEqual(rows.map((r) => r.dataset.zone), ["wh", "zstaff"], "a zone with an arena ready comes first");
  const wh = rows[0];
  const arenas = wh.querySelectorAll(".add-zone-arena");
  assert.deepEqual(arenas.map((a) => [a.dataset.arena, a.dataset.kind]),
    [["duel", "ready"], ["race", "added"], ["full", "full"], ["wait", "closed"]], "archived arenas are left out");
  const add = arenas[0].querySelector("a");
  assert.deepEqual([add.textContent, add.href], ["Add", `/zones/#zone=wh&tab=owned&arena=duel&edit=features&add=${ID}`]);
  assert.equal(add.getAttribute("aria-label"), "Add to duel in Wormhole");
  assert.equal(arenas[1].querySelector("a").textContent, "Edit race");
  assert.doesNotMatch(wh.textContent, /staff haven't given you the right|every arena/, "not staff here: no whole-zone line");
  const st = rows[1];
  assert.match(st.textContent, /You own no arenas here\./);
  assert.equal(st.querySelector(".add-zone-none").querySelector("a").href, "/zones/#zone=zstaff&tab=owned");
  assert.equal(st.querySelector(".add-zone-whole").querySelector("a").textContent, "Add to every arena in Staffed (staff)");
  const contentAsked = fetch.calls.filter((c) => c.body && c.body.op === "arena_content").map((c) => c.body.args.name);
  assert.deepEqual(contentAsked.sort(), ["duel", "full", "race"], "only open arenas are read");
  assert.equal(box.querySelector(".add-zone-status").textContent, "2 zones, 2 ready.");
});
