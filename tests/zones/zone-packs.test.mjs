// Unit tests for the staff's Zone packs in My zones' Bundles tab (static/zone-features.js,
// website#360): the zone's own packs from list_zone_packs, each with a Look for the zone or one
// arena, previewed and written with configure_zone_pack. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, tick } from "./dom.mjs";
import { mount } from "../../static/zones.js";
import { zonePacksOf, zonePacksUnknown, packOverlap } from "../../static/zone-features.js";

const ZONE = { zone_id: "z0011223344556677", owner: true, online: true, software: "oss-server 0.6.0", ops: [], scopes: ["read", "features"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };

// The shop's HUD look, as an example pack declares it: where its credits line sits, whether trade
// messages show, and (only while they do) how long they stay.
const SHOP_LOOK = {
  variants: [],
  settings: [
    { key: "credits", type: "choice", name: "Credits line", group: "HUD", help: null, player: false, per_team: null, choices: [{ id: "radar", name: "Above the radar" }, { id: "top-right", name: "Top right" }, { id: "energy", name: "Under the energy bar" }, { id: "hidden", name: "Hidden" }], default: "radar", show_if: null },
    { key: "notices", type: "bool", name: "Trade messages", group: "HUD", help: null, player: false, per_team: null, default: true, show_if: null },
    { key: "notice_secs", type: "int", name: "Message time", group: "HUD", help: null, player: false, per_team: null, min: 1, max: 30, step: 1, default: 5, show_if: { key: "notices", equals: true } },
  ],
};
const SHOP = {
  pack_id: "example.shop", version: "0.2.3", sha256: "b".repeat(64), required: true,
  settings: { zone: { "look.credits": "energy" }, duel: { "look.notices": "0" } }, look: SHOP_LOOK,
};
const PLAIN = { pack_id: "example.sounds", version: "1.0.0", sha256: "c".repeat(64), required: false, settings: {} };
const TEAMS = {
  id: "example.teams", version: "0.2.0", name: "Teams", module: "teams", pack: null, scope: "arena", arenas: ["duel"],
  status: [{ arena: "duel", state: "running", error: null }],
};

/** A site whose zone answers each op from `ops` (`[status, body]`, or a function of the op's args);
    an op it doesn't list is the site's unknown_op. `catalogue`: the bundles the Add part offers. */
function site(over = {}, catalogue = []) {
  const ops = {
    list_features: [200, { ok: { features: [TEAMS], blocked: false } }],
    list_arenas: [200, { ok: { arenas: [{ name: "0", live: true, players: 1, map: null }, { name: "duel", live: true, players: 0, map: null }] } }],
    list_zone_packs: [200, { ok: { packs: [PLAIN, SHOP] } }],
    ...over,
  };
  const calls = [];
  const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method, body });
    if (path === "/api/me/zones") return answer(200, { zones: [ZONE] });
    if (path === `/api/me/zones/${ZONE.zone_id}/catalogue`) return answer(200, { features: catalogue, blocked: false, installed_known: true });
    if (path.startsWith("/api/arenas?")) return answer(200, { arenas: [], next: null });
    if (path === `/api/me/zones/${ZONE.zone_id}/ops` && body) {
      if (body.op === "zone_info") return answer(200, { ok: { zone: { name: "Z" } } });
      let r = ops[body.op];
      if (typeof r === "function") r = r(body.args || {});
      return r ? answer(...r) : answer(400, { error: { code: "unknown_op", message: "" } });
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  fetch.calls = calls;
  fetch.args = (op) => calls.filter((c) => c.body && c.body.op === op).map((c) => c.body.args);
  return fetch;
}

async function settle(n = 25) { for (let i = 0; i < n; i++) await tick(); }

async function openTab(fetch) {
  const { doc, root } = page();
  const location = { hash: `#zone=${ZONE.zone_id}&tab=features` };
  const view = mount(doc, { fetch, location, window: {} });
  await settle();
  /** Follows a link to `hash`, as the browser's hashchange would. */
  const go = async (hash) => { location.hash = hash; view.route(); await settle(); };
  return { doc, root, body: root.querySelector("#zone-body"), go };
}

const zoneError = (code, detail = {}) => [409, { error: { code: "zone_error", message: "", zone_code: code, detail } }];

/* ------------------------------------------------------------ reading the answers */

test("zonePacksOf: each pack with its values per target and its look; none for a refusal", () => {
  const packs = zonePacksOf({ ok: true, data: { ok: { packs: [PLAIN, SHOP, { pack_id: "" }, null] } } });
  assert.deepEqual(packs.map((p) => [p.pack_id, p.version, p.required, Boolean(p.look)]),
    [["example.sounds", "1.0.0", false, false], ["example.shop", "0.2.3", true, true]]);
  assert.deepEqual(packs[1].settings, { zone: { "look.credits": "energy" }, duel: { "look.notices": "0" } });
  assert.deepEqual(zonePacksOf({ ok: false, data: { error: { code: "unknown_op" } } }), []);
  assert.deepEqual(zonePacksOf({ ok: true, data: { ok: {} } }), []);
});

test("zonePacksUnknown: only the site's unknown_op and an older zone's hide the part", () => {
  assert.equal(zonePacksUnknown({ ok: false, error: { code: "unknown_op" } }), true);
  assert.equal(zonePacksUnknown({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "unknown_op" } } }), true);
  assert.equal(zonePacksUnknown({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "forbidden" } } }), false);
  assert.equal(zonePacksUnknown({ ok: false, error: { code: "zone_timeout" } }), false);
  assert.equal(zonePacksUnknown({ ok: true, data: { ok: { packs: [] } } }), false);
});

test("packOverlap: where a bundle carries the same pack, its look applies there", () => {
  const inDuel = { id: "example.shop-hud", name: "Shop HUD", pack: { id: "example.shop" }, scope: "arena", arenas: ["duel"] };
  const everywhere = { id: "example.all", name: "All", pack: { id: "example.shop" }, scope: "zone", arenas: [] };
  const other = { id: "example.x", pack: { id: "example.other" }, scope: "zone", arenas: [] };
  assert.equal(packOverlap("example.shop", [other], "zone"), "");
  assert.equal(packOverlap("example.shop", [inDuel], "0"), "", "not in this arena");
  assert.match(packOverlap("example.shop", [inDuel], "duel"), /^The bundle Shop HUD carries this pack in duel, so its look there comes from that bundle: the zone keeps these values but doesn't write them there\.$/);
  assert.match(packOverlap("example.shop", [inDuel], "zone"), /in duel, so its look there comes from that bundle\. These values apply in the zone's other arenas\./);
  assert.match(packOverlap("example.shop", [everywhere, inDuel], "0"), /^The bundle All carries this pack in every arena.*writes them nowhere\.$/);
});

/* ------------------------------------------------------------ the part */

test("staff see the zone's own packs under the installed bundles, with Look only where a pack has one", async () => {
  const fetch = site();
  const { body } = await openTab(fetch);
  const sec = body.querySelector(".fx-zonepacks");
  assert.ok(sec && !sec.hidden, "a Zone packs part");
  assert.match(sec.textContent, /Zone packs/);
  assert.match(sec.textContent, /example\.sounds1\.0\.0Optional/);
  assert.match(sec.textContent, /example\.shop.*0\.2\.3Required/);
  const looks = sec.all().filter((e) => e.tagName === "BUTTON" && e.textContent === "Look");
  assert.deepEqual(looks.map((b) => b.getAttribute("aria-label")), ["Look of example.shop"]);
  assert.equal(fetch.calls.filter((c) => c.body && c.body.op === "list_zone_packs").length, 1);
});

test("no Zone packs part when the zone has none, or the site or the zone doesn't know the op", async () => {
  for (const [why, over] of [
    ["no packs", { list_zone_packs: [200, { ok: { packs: [] } }] }],
    ["the site's unknown_op", { list_zone_packs: undefined }],
    ["an older zone's unknown_op", { list_zone_packs: zoneError("unknown_op") }],
  ]) {
    const { body } = await openTab(site(over));
    const sec = body.querySelector(".fx-zonepacks");
    assert.ok(!sec || sec.hidden, why);
    assert.doesNotMatch(body.textContent, /Zone packs/, why);
    assert.match(body.textContent, /Teams/, `${why}: the installed bundles still show`);
  }
});

test("any other refusal of list_zone_packs is said in the part", async () => {
  const { body } = await openTab(site({ list_zone_packs: [504, { error: { code: "zone_timeout", message: "" } }] }));
  const sec = body.querySelector(".fx-zonepacks");
  assert.ok(sec && !sec.hidden);
  assert.ok(sec.querySelector(".formmsg"), "the refusal in words");
  assert.ok(!sec.all().some((e) => e.tagName === "BUTTON"), "and no Look");
});

test("a zone pack's Look: the zone's and each arena's values, previewed and written with configure_zone_pack", async () => {
  const written = { ...SHOP, settings: { zone: { "look.credits": "energy" }, duel: { "look.notices": "0", "look.credits": "hidden" } } };
  const fetch = site({
    configure_zone_pack: (a) => [200, { ok: a.preview
      ? { changes: [{ key: "look.credits", old: null, new: "hidden" }] }
      : { changes: [{ key: "look.credits", old: null, new: "hidden" }], pack: written } }],
  });
  const { body } = await openTab(fetch);
  await body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look").click();
  await settle();
  assert.match(body.textContent, /Look of example\.shop/);
  const pick = body.querySelector("#fx-zonepack-target");
  assert.ok(pick, "a target picker");
  assert.deepEqual(pick.all().filter((e) => e.tagName === "OPTION").map((o) => o.value), ["zone", "0", "duel"], "the zone, then each arena");
  const box = () => body.querySelector(".lk");
  const row = (k) => box().all().find((e) => e.dataset.key === k);
  const value = () => { const c = row("credits").all().find((e) => e.type === "radio" && e.checked); return c ? c.value : ""; };
  assert.equal(value(), "energy", "the zone's own value");
  assert.ok(box().all().some((e) => /^H\d$/.test(e.tagName) && e.textContent === "HUD"), "the shop's settings under HUD");
  assert.equal(row("notice_secs").hidden, false, "the zone's trade messages are on (the default): notice_secs shows");
  pick.value = "duel";
  await pick.fire("change");
  await settle();
  assert.equal(value(), "energy", "duel falls back to the zone's value");
  assert.equal(row("notice_secs").hidden, true, "notice_secs hidden while duel's trade messages are off (show_if)");
  // set duel's credits line to hidden
  const hidden = row("credits").all().find((e) => e.type === "radio" && e.value === "hidden");
  hidden.checked = true;
  await hidden.fire("change");
  await settle();
  await box().button("Save…").click();
  await settle();
  assert.deepEqual(fetch.args("configure_zone_pack"), [{ pack_id: "example.shop", target: "duel", settings: { "look.credits": "hidden" }, preview: true }]);
  await box().querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(fetch.args("configure_zone_pack")[1], { pack_id: "example.shop", target: "duel", settings: { "look.credits": "hidden" } });
  assert.equal(fetch.calls.filter((c) => c.body && c.body.op === "list_zone_packs").length, 1, "the write's pack entry, not another read");
  // the panel took the written entry: the zone's own values are as it said
  pick.value = "zone";
  await pick.fire("change");
  await settle();
  assert.equal(value(), "energy");
  pick.value = "duel";
  await pick.fire("change");
  await settle();
  assert.equal(value(), "hidden", "duel's own value, from the write's entry");
  // closed and opened again, the Look starts from the written values, and a change back is sent
  await box().button("Close").click();
  await settle();
  await body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look").click();
  await settle();
  const pick2 = body.querySelector("#fx-zonepack-target");
  pick2.value = "duel";
  await pick2.fire("change");
  await settle();
  assert.equal(value(), "hidden", "reopened: duel's written value, not the first listing's");
  const energy = row("credits").all().find((e) => e.type === "radio" && e.value === "energy");
  energy.checked = true;
  await energy.fire("change");
  await settle();
  await box().button("Save…").click();
  await settle();
  assert.deepEqual(fetch.args("configure_zone_pack")[2], { pack_id: "example.shop", target: "duel", settings: { "look.credits": "energy" }, preview: true },
    "the change back to energy is sent");
});

test("the Bundles tab asks list_features, list_arenas and list_zone_packs together", async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const fetch = site({});
  const inner = fetch;
  const asked = [];
  const gated = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (body && body.op === "list_features") { asked.push("list_features"); await slow; }
    else if (body && body.op) asked.push(body.op);
    return inner(path, init);
  };
  gated.calls = inner.calls;
  const opened = openTab(gated);
  await settle();
  assert.ok(asked.includes("list_features") && asked.includes("list_arenas") && asked.includes("list_zone_packs"),
    `all three asked before list_features answers: ${asked}`);
  release();
  const { body } = await opened;
  await settle();
  assert.ok(body.querySelector(".fx-zonepack-table"));
});

test("a zone pack's Look: a zone that refuses the change as forbidden says the player may not change it", async () => {
  const fetch = site({ configure_zone_pack: () => zoneError("forbidden") });
  const { body } = await openTab(fetch);
  await body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look").click();
  await settle();
  const box = body.querySelector(".lk");
  const r = box.all().find((e) => e.type === "radio" && e.value === "hidden");
  r.checked = true;
  await r.fire("change");
  await settle();
  await box.button("Save…").click();
  await settle();
  assert.match(body.textContent, /does not let your player change this pack's look/);
  assert.doesNotMatch(body.textContent, /does not let your player see this/);
});

test("the zone packs' Look buttons go off when a later list_features says the zone is blocked", async () => {
  const st = { blocked: false };
  const fetch = site({
    list_features: () => [200, { ok: { features: [TEAMS], blocked: st.blocked } }],
    remove_feature: () => { st.blocked = true; return zoneError("blocked", { stage: null, rolled_back: false }); },
  });
  const { body } = await openTab(fetch);
  const look = () => body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look");
  assert.equal(look().disabled, false);
  await body.button("Remove").click();
  await settle();
  await body.querySelector("#fx-remove-id").type_("example.teams");
  await body.querySelector(".fx-danger").click();
  await settle();
  assert.match(body.textContent, /This zone is blocked/);
  assert.equal(look().disabled, true, "Look is off once the zone is blocked");
});

test("a zone pack's Look: a refused value lands on its control, and a pack the zone dropped is said so", async () => {
  const fetch = site({
    configure_zone_pack: (a) => (a.pack_id === "example.shop" && a.settings["look.credits"] === "hidden"
      ? zoneError("no_such_pack")
      : zoneError("bad_settings", { settings: [{ key: "look.credits", problem: "invalid", arena: null }] })),
  });
  const { body } = await openTab(fetch);
  await body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look").click();
  await settle();
  const box = () => body.querySelector(".lk");
  const row = (k) => box().all().find((e) => e.dataset.key === k);
  const setCredits = async (v) => {
    const r = row("credits").all().find((e) => e.type === "radio" && e.value === v);
    r.checked = true;
    await r.fire("change");
    await settle();
  };
  await setCredits("top-right");
  await box().button("Save…").click();
  await settle();
  assert.match(row("credits").textContent, /zone/i, "the zone's refusal on the control it names");
  await setCredits("hidden");
  await box().button("Save…").click();
  await settle();
  assert.match(body.textContent, /The zone no longer lists this pack\./);
});

test("a zone pack's Look says where an installed bundle carrying the same pack gives the look instead", async () => {
  const shopHud = { id: "example.shop-hud", version: "1.0.0", name: "Shop HUD", module: null, pack: { id: "example.shop", version: "0.2.3", sha256: "b".repeat(64), required: true },
    scope: "arena", arenas: ["duel"], status: [{ arena: "duel", state: "running", error: null }] };
  const { body } = await openTab(site({ list_features: [200, { ok: { features: [TEAMS, shopHud], blocked: false } }] }));
  await body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look").click();
  await settle();
  const note = () => body.querySelector(".fx-zonepack-note");
  assert.ok(note() && !note().hidden);
  assert.match(note().textContent, /Shop HUD carries this pack in duel.*These values apply in the zone's other arenas\./);
  const pick = body.querySelector("#fx-zonepack-target");
  pick.value = "0";
  await pick.fire("change");
  await settle();
  assert.ok(note().hidden, "no note for an arena the bundle doesn't run in");
  pick.value = "duel";
  await pick.fire("change");
  await settle();
  assert.match(note().textContent, /doesn't write them there\./);
});

test("a slow list_zone_packs doesn't hold up the installed bundles: the Zone packs part joins when it answers", async () => {
  let letGo;
  const slow = new Promise((r) => { letGo = r; });
  const inner = site();
  const gated = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (body && body.op === "list_zone_packs") await slow;
    return inner(path, init);
  };
  const { body } = await openTab(gated);
  assert.match(body.textContent, /Teams/, "the installed bundles show before list_zone_packs answers");
  const sec = () => body.querySelector(".fx-zonepacks");
  assert.ok(!sec() || sec().hidden, "no Zone packs part yet");
  letGo();
  await settle();
  assert.ok(sec() && !sec().hidden, "the part joins once the answer comes");
  assert.ok(body.querySelector(".fx-zonepack-table"));
  assert.match(body.textContent, /Teams/, "and the bundles are still there");
});

// A bundle in the Add part with nothing to set, carrying the shop's pack; and that bundle installed.
const HUD_ENTRY = {
  id: "example.shop-hud", version: "1.0.0", name: "Shop HUD", summary: "", uses: { ledger: null, store: null, scope: ["zone", "arena"] },
  pack: { id: "example.shop", version: "0.2.3", sha256: "b".repeat(64), cosmetic: true, size: 100 },
  settings: [], installed: null, runnable: true, unmet: [], reason: null,
};
const HUD_INSTALLED = {
  id: "example.shop-hud", version: "1.0.0", name: "Shop HUD", module: null,
  pack: { id: "example.shop", version: "0.2.3", sha256: "b".repeat(64), required: false },
  scope: "zone", arenas: [], status: [{ arena: "0", state: "running", error: null }],
};

/** Opens the shop's Look (then `await seen(body)`), walks the Add part to Install and presses it,
    so the installed list is read again while the Look stays open (unless `seen` closed it). */
async function lookThenInstall(fetch, seen = async () => {}) {
  const t = await openTab(fetch);
  const { body } = t;
  await body.querySelector(".fx-zonepacks").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Look").click();
  await settle();
  assert.match(body.textContent, /Look of example\.shop/);
  await seen(body);
  const adding = () => body.querySelector(".fx-catalogue");
  await adding().all().find((e) => e.tagName === "BUTTON" && e.textContent === "Add").click();
  await settle();
  for (let i = 0; i < 3; i++) { await adding().button("Next").click(); await settle(); }
  await adding().button("Install").click();
  await settle();
  return t;
}

test("a zone pack's Look keeps Close when the zone turns blocked under it", async () => {
  const st = { blocked: false };
  const fetch = site({
    list_features: () => [200, { ok: { features: [TEAMS], blocked: st.blocked } }],
    check_feature: [200, { ok: { installable: true, problem: null } }],
    install_feature: () => { st.blocked = true; return zoneError("blocked", { stage: "installing", rolled_back: false }); },
  }, [HUD_ENTRY]);
  const { body } = await lookThenInstall(fetch);
  assert.match(body.textContent, /This zone is blocked/);
  const look = body.querySelector(".fx-manage");
  assert.ok(look.querySelector(".fx-locked"), "the Look says the zone is now blocked");
  assert.equal(look.querySelector(".lk").button("Save…").disabled, true, "its Save… goes off");
  const close = look.querySelector(".lk").button("Close");
  assert.equal(close.disabled, false, "Close stays on");
  await close.click();
  await settle();
  assert.equal(body.querySelector(".fx-manage").hidden, true, "and closes the Look");
});

test("a zone pack's Look says the bundle overlap again when the installed list is read again", async () => {
  const st = { features: [TEAMS] };
  const fetch = site({
    list_features: () => [200, { ok: { features: st.features, blocked: false } }],
    check_feature: [200, { ok: { installable: true, problem: null } }],
    install_feature: () => { st.features = [TEAMS, HUD_INSTALLED]; return [200, { ok: { feature: HUD_INSTALLED } }]; },
  }, [HUD_ENTRY]);
  const { body } = await lookThenInstall(fetch, (b) => {
    assert.ok(b.querySelector(".fx-zonepack-note").hidden, "no bundle carries the shop's pack yet");
  });
  assert.match(body.textContent, /Shop HUD is installed\./);
  const note = body.querySelector(".fx-zonepack-note");
  assert.ok(note && !note.hidden, "the note shows once list_features lists the bundle");
  assert.match(note.textContent, /^The bundle Shop HUD carries this pack in every arena/);
});

// website#613: after the player leaves, or the Look closes, nothing is written to what they left. These
// views are off the page by then, so each test keeps hold of the old element and checks it is untouched.

test("leaving the Bundles tab before list_zone_packs answers: the answer draws nothing into the tab left", async () => {
  let answer;
  const slow = new Promise((r) => { answer = r; });
  const inner = site();
  const gated = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (body && body.op === "list_zone_packs") await slow;
    return inner(path, init);
  };
  const { body, go } = await openTab(gated);
  const old = body.querySelector(".fx-zonepacks");
  assert.ok(old && old.hidden, "the Zone packs part waits, hidden");
  await go(`#zone=${ZONE.zone_id}`); // the zone's Arenas tab
  assert.doesNotMatch(body.textContent, /Installed/, "the Bundles tab is gone");
  answer();
  await settle();
  assert.ok(old.hidden, "the old part stays hidden");
  assert.equal(old.children.length, 0, "and nothing was drawn into it");
  assert.equal(body.querySelector(".fx-zonepacks"), null, "the tab now shown has no Zone packs part");
  assert.doesNotMatch(body.textContent, /Zone packs/);
});

for (const [how, leave] of [
  ["closed", async (b) => { await b.querySelector(".lk").button("Close").click(); await settle(); }],
  ["replaced by a bundle's Configure", async (b) => { await b.button("Configure").click(); await settle(); }],
]) {
  test(`a zone pack's Look ${how}: a later read of the installed list writes no note into it`, async () => {
    const st = { features: [TEAMS] };
    const fetch = site({
      list_features: () => [200, { ok: { features: st.features, blocked: false } }],
      check_feature: [200, { ok: { installable: true, problem: null } }],
      install_feature: () => { st.features = [TEAMS, HUD_INSTALLED]; return [200, { ok: { feature: HUD_INSTALLED } }]; },
    }, [HUD_ENTRY]);
    let old = null;
    const { body } = await lookThenInstall(fetch, async (b) => {
      old = b.querySelector(".fx-zonepack-note");
      assert.ok(old.hidden, "no bundle carries the shop's pack yet");
      await leave(b);
      assert.doesNotMatch(b.textContent, /Look of example\.shop/, "the Look is gone");
    });
    assert.match(body.textContent, /Shop HUD is installed\./, "list_features was read again, with the bundle");
    assert.ok(old.hidden, "the old Look's note stays hidden");
    assert.equal(old.textContent, "", "and gets no words");
    assert.equal(body.querySelector(".fx-zonepack-note"), null, "no zone pack note is on the page");
  });
}
