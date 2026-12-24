// Unit tests for owned arenas: My zones' Arena requests tab (static/zone-arenas.js) and the public
// arena page (static/arenas.js). Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, page, tick } from "./dom.mjs";
import { mount, parseRoute, routeHash } from "../../static/zones.js";
import {
  nameProblem, textProblem, policyLines, takesRequests, stateWords, eventWords, arenasFromLog,
  staffActions, refusalWords, doneWords, whenWords, TEXT_MAX,
} from "../../static/zone-arenas.js";
import { mount as mountPublic, zoneFrom, readMessage } from "../../static/arenas.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };

/* ------------------------------------------------------------ pure parts */

test("names: the zone's requestable-name rules, said plainly", () => {
  for (const ok of ["duel", "duel-pit", "a", "ctf-x", "Duel"]) assert.equal(nameProblem(ok), "", ok);
  assert.match(nameProblem(""), /Give the arena a name/);
  assert.match(nameProblem("abcdefghijklmnop"), /At most 15 characters; this is 16/);
  assert.match(nameProblem("duel pit"), /Only letters a to z, digits and -/);
  assert.match(nameProblem("9lives"), /Start with a letter/);
  assert.match(nameProblem("duel7"), /end with a digit/);
  assert.match(nameProblem("duel-"), /end with -/);
  assert.match(nameProblem("du--el"), /two - in a row/);
});

test("pitches and reasons: one line of at most 120 characters", () => {
  assert.equal(textProblem("x".repeat(TEXT_MAX)), "");
  assert.match(textProblem("x".repeat(TEXT_MAX + 1)), /At most 120 characters; this is 121/);
  assert.match(textProblem("  ", "The pitch"), /The pitch can't be empty/);
  assert.match(textProblem("two\nlines"), /one line/);
});

test("the zone's policy in sentences, and when it takes no requests", () => {
  const lines = policyLines({ mode: "approve", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"] });
  assert.deepEqual(lines, [
    "The zone's staff look at each request before the arena opens.",
    "Each player may own 1 arena here.",
    "The zone takes up to 5 requests a day, from all players together.",
    "An arena no one enters for 30 days is closed. Its owner can reopen it.",
  ]);
  assert.match(policyLines({ mode: "auto", per_player: 2, per_day: 9, archive_after_days: 0 })[0], /opens at once/);
  assert.equal(policyLines({ mode: "auto", per_player: 2, per_day: 9, archive_after_days: 0 }).length, 3, "no archiving: no line");
  assert.deepEqual(policyLines({ per_player: 0, per_day: 5 }), ["This zone is not taking arena requests now."]);
  assert.equal(takesRequests({ per_player: 1, per_day: 0 }), false);
  assert.equal(takesRequests({ per_player: 1, per_day: 1 }), true);
  assert.deepEqual(policyLines(null), []);
});

test("states, events and times in words, with no op or config names", () => {
  assert.equal(stateWords("requested"), "Waiting for staff");
  assert.equal(stateWords("archived"), "Closed — the owner can reopen it");
  const e = (kind, extra = {}) => eventWords({ arena: "duel-pit", owner: "nova", by: "rhea", reason: null, kind, ...extra });
  assert.equal(e("requested", { by: "nova" }), "nova asked for duel-pit");
  assert.equal(e("approved"), "rhea approved duel-pit");
  assert.equal(e("approved", { by: null }), "duel-pit was approved");
  assert.equal(e("declined", { reason: "Too vague." }), "rhea declined duel-pit: Too vague.");
  assert.equal(e("created", { by: null }), "duel-pit opened, owned by nova");
  assert.match(e("archived", { by: null }), /no one had entered it/);
  assert.equal(e("transferred", { owner: "orion" }), "rhea gave duel-pit to orion");
  assert.equal(whenWords(1800000000), "15 January 2027, 08:00 UTC");
  for (const k of ["requested", "approved", "declined", "created", "suspended", "archived", "revived", "transferred"]) {
    assert.doesNotMatch(e(k), /_arena|zonelink|scope/);
  }
});

test("the log gives each arena's state, owner and reason; staff actions follow the state", () => {
  const recs = arenasFromLog([
    { seq: 1, at: 1, arena: "duel", kind: "requested", owner: "nova", by: "nova", reason: null },
    { seq: 2, at: 2, arena: "race", kind: "requested", owner: "lyra", by: "lyra", reason: null },
    { seq: 3, at: 3, arena: "race", kind: "declined", owner: "lyra", by: "rhea", reason: "Too close to another." },
    { seq: 4, at: 4, arena: "ctf", kind: "transferred", owner: "orion", by: "rhea", reason: null },
    { seq: 5, at: 5, arena: "flag", kind: "suspended", owner: "vega", by: "rhea", reason: "Offensive map." },
  ]);
  assert.deepEqual(recs.map((r) => [r.name, r.owner, r.state, r.reason]), [
    ["ctf", "orion", "", null], ["duel", "nova", "requested", null],
    ["flag", "vega", "suspended", "Offensive map."], ["race", "lyra", "declined", "Too close to another."],
  ]);
  assert.deepEqual(staffActions("requested"), ["approve", "decline"]);
  assert.deepEqual(staffActions("active"), ["suspend", "archive", "transfer"]);
  assert.deepEqual(staffActions("archived"), ["revive", "suspend", "transfer"]);
  assert.deepEqual(staffActions("declined"), []);
  assert.equal(doneWords("transfer", { name: "duel", owner: "orion" }), "duel now belongs to orion.");
});

test("each arena refusal has its own plain sentence", () => {
  const zr = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error", message: "x" }, data: { error: { code: "zone_error", zone_code, detail } } });
  const fallback = () => "FALLBACK";
  assert.match(refusalWords(zr("name_taken"), fallback), /That name is taken/);
  assert.match(refusalWords(zr("name_refused"), fallback), /reserved/);
  assert.match(refusalWords(zr("limit_reached", { limit: "per_player" }), fallback), /as many arenas here as the zone allows/);
  assert.match(refusalWords(zr("limit_reached", { limit: "per_day" }), fallback), /today .* Try again tomorrow/);
  assert.equal(refusalWords(zr("forbidden"), fallback), "Only the zone's staff can do this.");
  assert.match(refusalWords(zr("occupied"), fallback), /Players are in the arena/);
  assert.match(refusalWords(zr("unknown_player"), fallback), /knows no player/);
  assert.equal(refusalWords({ ok: false, error: { code: "zone_offline" } }, fallback), "FALLBACK");
});

test("the route has the Arena requests tab", () => {
  assert.deepEqual(parseRoute("#zone=z1&tab=requests"), { zone: "z1", arena: "", tab: "requests", add: "", update: "", manage: "" });
  assert.equal(parseRoute("#zone=z1&tab=requests&add=x.y").add, "", "add is for the Bundles tab only");
  assert.equal(routeHash({ zone: "z1", tab: "requests" }), "#zone=z1&tab=requests");
});

/* ------------------------------------------------------------ a zone that keeps records */

const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.3.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const POLICY = { mode: "approve", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default", "duel"], owner_may: "none", owner_list: [] };

/** A zone that answers the arena ops from its own records and log; `staff` says whether the bound
    player has the zone's staff rights. Every call is kept in `calls`. */
function fakeZone({ rights, staff = false, records = [], refuse = {}, filler = 0, policy = POLICY, myLimit, holdMine = null, ops: zoneOps } = {}) {
  const recs = new Map(records.map((r) => [r.name, { template: "default", reason: null, ...r }]));
  const log = [];
  let at = 1800000000;
  const ev = (arena, kind, by, reason = null) => log.push({ seq: log.length + 1, at: ++at, arena, kind, owner: recs.get(arena).owner, by, reason });
  if (filler) {
    // A long history first: an old arena closed and reopened many times.
    recs.set("old", { name: "old", owner: "vega", state: "active", template: "default", pitch: "Old.", reason: null });
    for (let i = 0; i < filler; i++) ev("old", i % 2 ? "revived" : "archived", "rhea");
  }
  for (const r of recs.values()) if (r.name !== "old") ev(r.name, "requested", r.owner);
  const calls = [];
  const zoneError = (zone_code, message, detail = {}) => [zone_code === "forbidden" ? 403 : 409,
    { error: { code: "zone_error", message, zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) return zoneError(...refuse[op]);
    const rec = recs.get(a.name);
    const staffOnly = () => (staff ? null : zoneError("forbidden", "Your group may not decide arenas."));
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], players: 1, arenas: policy, ...(zoneOps ? { ops: zoneOps } : {}) } }];
      case "list_my_arenas": return [200, { ok: { arenas: [...recs.values()].filter((r) => r.owner === "nova"), ...(myLimit !== undefined ? { per_player: myLimit } : {}) } }];
      case "arena_log": return [200, { ok: { events: log.filter((e) => e.seq > (a.after || 0)).slice(0, 200) } }];
      case "arena_status": return rec ? [200, { ok: { arena: rec } }] : zoneError("not_found", "No such arena.");
      case "request_arena": {
        if (recs.has(a.name)) return zoneError("name_taken", "Taken.");
        recs.set(a.name, { name: a.name, owner: "nova", state: "requested", template: a.template || "default", pitch: a.pitch, reason: null });
        ev(a.name, "requested", "nova");
        return [200, { ok: { arena: recs.get(a.name) } }];
      }
      case "approve_arena": case "decline_arena": case "suspend_arena": case "archive_arena": case "transfer_arena": {
        const no = staffOnly();
        if (no) return no;
        const to = { approve_arena: "active", decline_arena: "declined", suspend_arena: "suspended", archive_arena: "archived" }[op];
        if (op === "transfer_arena") rec.owner = a.to.toLowerCase();
        else { rec.state = to; rec.reason = a.reason || null; }
        if (op === "approve_arena") { ev(a.name, "approved", "rhea"); ev(a.name, "created", null); }
        else ev(a.name, { decline_arena: "declined", suspend_arena: "suspended", archive_arena: "archived", transfer_arena: "transferred" }[op], "rhea", a.reason || null);
        return [200, { ok: { arena: rec } }];
      }
      case "revive_arena": {
        if (!staff && !(rec.owner === "nova" && rec.state === "archived")) return zoneError("forbidden", "No.");
        rec.state = "active"; rec.reason = null; ev(a.name, "revived", "nova");
        return [200, { ok: { arena: rec } }];
      }
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    if (holdMine && body && body.op === "list_my_arenas") await holdMine; // the zone answers when the test lets it
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (path === `/api/me/zones/${ZID}/ops`) res = answer(body.op, body.args || {});
    // what the zone says Nova may do (website#501); left out, the route isn't there: not known
    else if (rights !== undefined && path === `/api/me/zones/${ZID}/rights`) res = [200, typeof rights === "function" ? await rights() : { ok: rights }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.setLimit = (v) => { myLimit = v; };
  fetch.recs = recs;
  fetch.log = log;
  return fetch;
}

async function openTab(fetch) {
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: `#zone=${ZID}&tab=requests` }, window: {} });
  await settle();
  return { doc, root, body: root.querySelector("#zone-body") };
}
const ops = (fetch) => fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => c.body.op);
const section = (body, title) => body.all().find((e) => e.tagName === "SECTION" && e.children[0] && e.children[0]._text === title);
const inputs = (node) => node.all().filter((e) => e.tagName === "INPUT");
const label = (node, text) => node.all().find((e) => e.tagName === "LABEL" && e._text === text);

test("the tab is offered only where the zone allows arenas, and shows the policy and the form", async () => {
  const fetch = fakeZone();
  const { root, body } = await openTab(fetch);
  const tabs = body.querySelector(".mz-tabs");
  assert.deepEqual(tabs.children.map((a) => a.textContent), ["Arenas", "Bundles", "Arena requests"]);
  assert.equal(tabs.children[2].getAttribute("aria-current"), "page");
  assert.match(body.textContent, /The zone's staff look at each request/);
  assert.match(body.textContent, /public: names, pitches and staff decisions/);
  const start = section(body, "Start an arena");
  const [name] = inputs(start);
  assert.equal(label(start, "Name").getAttribute("for"), name.id, "each field has its label");
  assert.ok(name.getAttribute("aria-describedby"), "and its hint");
  assert.ok(start.all().find((e) => e.tagName === "SELECT"), "two templates: a choice");
  assert.ok(start.button("Ask for this arena"));
  assert.deepEqual(ops(fetch), ["zone_info", "list_my_arenas", "arena_log"]);
  assert.equal(root.querySelector("#zone-state").textContent, "");
  assert.match(section(body, "Your arenas").textContent, /You own no arenas here yet/);

  const zone = { ...ZONE, scopes: ["read"] };
  const { doc, root: r2 } = page();
  const f2 = async (path, init) => {
    if (path === "/api/me/zones") return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ zones: [zone] }) };
    const b = JSON.parse(init.body);
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: b.op === "zone_info" ? { name: "Z", scopes: ["read"] } : { arenas: [] } }) };
  };
  mount(doc, { fetch: f2, location: { hash: `#zone=${ZID}&tab=requests` }, window: {} });
  await settle();
  assert.deepEqual(r2.querySelector(".mz-tabs").children.map((a) => a.textContent), ["Arenas", "Bundles"]);
  assert.match(r2.querySelector("#zone-state").textContent, /does not let players ask for arenas/);
});

test("starting an arena: live checks, then the request, then it is listed as waiting", async () => {
  const fetch = fakeZone();
  const { body } = await openTab(fetch);
  const start = section(body, "Start an arena");
  const [name, pitch] = inputs(start);
  await name.type_("duel7");
  assert.match(start.textContent, /Don't end with a digit/);
  assert.equal(name.getAttribute("aria-invalid"), "true");
  const form = start.querySelector("form");
  await form.fire("submit");
  assert.ok(!ops(fetch).includes("request_arena"), "nothing is sent while the name is wrong");
  await name.type_("Duel-Pit");
  await pitch.type_("One on one, <b>warbirds</b> only.");
  assert.match(start.textContent, /characters left/);
  await form.fire("submit");
  await settle();
  const req = fetch.calls.find((c) => c.body && c.body.op === "request_arena");
  assert.deepEqual(req.body.args, { name: "duel-pit", pitch: "One on one, <b>warbirds</b> only." }, "lower case; the default template is left out");
  assert.match(start.textContent, /Asked for duel-pit\. The zone's staff will look at it/);
  const mine = section(body, "Your arenas");
  assert.match(mine.textContent, /duel-pit/);
  assert.match(mine.textContent, /Waiting for staff/);
  assert.match(mine.textContent, /<b>warbirds<\/b>/, "a pitch is text, never markup");
  assert.match(section(body, "Arena log").textContent, /nova asked for duel-pit/);
  assert.equal(name.value, "", "the form is cleared");
});

test("refusals of a request are said plainly, with which limit", async () => {
  for (const [refusal, says] of [
    [["name_taken", "x"], /That name is taken/],
    [["name_refused", "x"], /reserved/],
    [["limit_reached", "x", { limit: "per_player" }], /as many arenas here as the zone allows/],
    [["limit_reached", "x", { limit: "per_day" }], /Try again tomorrow/],
    [["forbidden", "x"], /Only the zone's staff can do this/],
  ]) {
    const fetch = fakeZone({ refuse: { request_arena: refusal } });
    const { body } = await openTab(fetch);
    const start = section(body, "Start an arena");
    const [name, pitch] = inputs(start);
    await name.type_("duel");
    await pitch.type_("Duels.");
    await start.querySelector("form").fire("submit");
    await settle();
    const msg = start.all().find((e) => e.getAttribute("role") === "alert");
    assert.match(msg.textContent, says, refusal[0]);
    assert.equal(msg.dataset.kind, "err");
  }
});

test("staff: the queue shows waiting requests with their pitch; approve and decline (with a reason)", async () => {
  const fetch = fakeZone({ staff: true, records: [
    { name: "duel", owner: "lyra", state: "requested", pitch: "Duels & <i>more</i>." },
    { name: "race", owner: "orion", state: "requested", pitch: "Racing." },
  ] });
  const { body } = await openTab(fetch);
  const staff = section(body, "For the zone's staff");
  assert.match(staff.textContent, /Duels & <i>more<\/i>\./);
  assert.deepEqual(fetch.calls.filter((c) => c.body && c.body.op === "arena_status").map((c) => c.body.args.name), ["race", "duel"], "newest requests first");
  const approve = staff.all().find((e) => e.getAttribute("aria-label") === "Approve: duel");
  await approve.click();
  await settle();
  assert.equal(fetch.recs.get("duel").state, "active");
  assert.match(section(body, "For the zone's staff").textContent, /duel is approved and open/);
  assert.match(section(body, "Arena log").textContent, /duel opened, owned by lyra/);

  const s2 = section(body, "For the zone's staff");
  const decline = s2.all().find((e) => e.getAttribute("aria-label") === "Decline: race");
  await decline.click();
  const confirm = s2.button("Decline race");
  assert.ok(confirm, "decline asks for a reason first");
  await confirm.click();
  assert.match(s2.textContent, /The reason can't be empty/);
  assert.equal(fetch.recs.get("race").state, "requested", "nothing is sent without a reason");
  const reason = inputs(s2).at(-1);
  await reason.type_("Too close to another arena.");
  await confirm.click();
  await settle();
  const sent = fetch.calls.find((c) => c.body && c.body.op === "decline_arena");
  assert.deepEqual(sent.body.args, { name: "race", reason: "Too close to another arena." });
  assert.match(section(body, "Arena log").textContent, /rhea declined race: Too close to another arena\./);
  assert.match(section(body, "For the zone's staff").textContent, /No requests are waiting/);
});

test("staff: suspend, close for now and give on each owned arena; a player who is not staff is told so", async () => {
  const fetch = fakeZone({ staff: true, records: [{ name: "duel", owner: "nova", state: "requested", pitch: "Duels." }] });
  const { body } = await openTab(fetch);
  const by = (label) => section(body, "For the zone's staff").all().find((e) => e.getAttribute("aria-label") === label);
  await by("Approve: duel").click(); await settle();
  for (const l of ["Suspend: duel", "Close for now: duel", "Give to another player: duel"]) assert.ok(by(l), l);
  await by("Give to another player: duel").click();
  const s = section(body, "For the zone's staff");
  await inputs(s).at(-1).type_("Orion");
  await s.button("Give to another player duel").click();
  await settle();
  assert.equal(fetch.recs.get("duel").owner, "orion");
  assert.match(section(body, "Arena log").textContent, /rhea gave duel to orion/);

  const player = fakeZone({ records: [{ name: "race", owner: "lyra", state: "requested", pitch: "Racing." }] });
  const t = await openTab(player);
  const staff = section(t.body, "For the zone's staff");
  await staff.all().find((e) => e.getAttribute("aria-label") === "Approve: race").click();
  await settle();
  assert.match(section(t.body, "For the zone's staff").textContent, /Only the zone's staff can do this\./);
  assert.equal(player.recs.get("race").state, "requested");
});

test("my arenas: the reason when declined or suspended, and Reopen for a closed arena", async () => {
  const fetch = fakeZone({ records: [
    { name: "duel", owner: "nova", state: "archived", pitch: "Duels." },
    { name: "flag", owner: "nova", state: "suspended", pitch: "Flags.", reason: "Offensive map." },
  ] });
  const { body } = await openTab(fetch);
  const mine = section(body, "Your arenas");
  assert.match(mine.textContent, /Closed — the owner can reopen it/);
  assert.match(mine.textContent, /Reason: Offensive map\./);
  assert.equal(mine.all().filter((e) => e.tagName === "BUTTON").length, 1, "only the closed one can be reopened");
  await mine.all().find((e) => e.getAttribute("aria-label") === "Reopen: duel").click();
  await settle();
  assert.equal(fetch.recs.get("duel").state, "active");
  assert.match(section(body, "Your arenas").textContent, /duel is open again/);
});

test("My zones links a zone that allows arenas to its public arena page", async () => {
  const fetch = fakeZone();
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle(6);
  const link = root.querySelector("#zones-list").all().find((e) => e._text === "Public arena page");
  assert.equal(link.href, `/arenas/?zone=${ZID}`);
});

test("a long log: the newest waiting request reaches the queue, and the log shows 50 at a time", async () => {
  const fetch = fakeZone({ staff: true, filler: 2100, records: [{ name: "duel", owner: "lyra", state: "requested", pitch: "Duels." }] });
  const { body } = await openTab(fetch);
  const logs = fetch.calls.filter((c) => c.body && c.body.op === "arena_log").map((c) => c.body.args.after);
  assert.deepEqual(logs, [0, 200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000], "read to its end");
  const staff = section(body, "For the zone's staff");
  assert.ok(staff.all().find((e) => e.getAttribute("aria-label") === "Approve: duel"), "the newest request is in the queue");
  const log = section(body, "Arena log");
  assert.equal(log.querySelector("ol").children.length, 50);
  assert.match(log.querySelector("ol").children[0].textContent, /lyra asked for duel/);
  assert.match(log.textContent, /Showing the newest 50 of 2101/);
  await log.button("Show older events").click();
  assert.equal(section(body, "Arena log").querySelector("ol").children.length, 100);
});

test("an action reads only the new events, asks no pitch twice, and moves focus to its outcome", async () => {
  const fetch = fakeZone({ staff: true, records: [
    { name: "duel", owner: "lyra", state: "requested", pitch: "Duels." },
    { name: "race", owner: "orion", state: "requested", pitch: "Racing." },
  ] });
  const { body } = await openTab(fetch);
  const before = fetch.calls.length;
  const staff = section(body, "For the zone's staff");
  await staff.all().find((e) => e.getAttribute("aria-label") === "Approve: duel").click();
  await settle();
  const after = fetch.calls.slice(before).map((c) => `${c.body.op}${c.body.args.after !== undefined ? ` ${c.body.args.after}` : ""}`);
  assert.deepEqual(after, ["approve_arena", "list_my_arenas", "arena_log 2"], "three relayed requests a decision");
  const msg = section(body, "For the zone's staff").all().find((e) => e.getAttribute("role") === "alert");
  assert.equal(msg.getAttribute("tabindex"), "-1");
  assert.equal(msg.doc.focused, msg, "focus is on the outcome, not lost with the redrawn button");
  assert.match(section(body, "For the zone's staff").textContent, /Racing\./, "the pitch already read is kept");
});

test("with no arena setups in the policy, the start button is off and says why", async () => {
  const fetch = fakeZone({ policy: { ...POLICY, templates: [] } });
  const { body } = await openTab(fetch);
  const start = section(body, "Start an arena");
  assert.equal(start.button("Ask for this arena").disabled, true);
  assert.match(start.textContent, /no arena setup to start one from/);
});

test("zone-link 0.21.0: the form follows the limit that applies to you (staff: none; your own)", async () => {
  // staff, on a zone that takes no requests from players: a form they can use, and why
  const staff = await openTab(fakeZone({ myLimit: null, policy: { ...POLICY, per_day: 0 } }));
  const s1 = section(staff.body, "Start an arena");
  assert.equal(s1.button("Ask for this arena").disabled, false);
  assert.match(s1.textContent, /You are the zone's staff: no limit applies to you\./);
  assert.doesNotMatch(s1.textContent, /not taking arena requests/);
  // a player whose own limit replaces PerPlayer; PerDay still applies to them
  const own = await openTab(fakeZone({ myLimit: 3 }));
  const s2 = section(own.body, "Start an arena");
  assert.match(s2.textContent, /You may own 3 arenas here: the zone's staff set your limit\./);
  assert.doesNotMatch(s2.textContent, /Each player may own/);
  const noDay = await openTab(fakeZone({ myLimit: 3, policy: { ...POLICY, per_day: 0 } }));
  assert.equal(section(noDay.body, "Start an arena").button("Ask for this arena").disabled, true);
  // a 0.21.0 zone whose limit for you is the policy's: the form is not drawn again
  const same = await openTab(fakeZone({ myLimit: 1 }));
  const s3 = section(same.body, "Start an arena");
  assert.doesNotMatch(s3.textContent, /set your limit/);
  // a limit that does change the form keeps what was typed: type, then the zone's answer redraws it
  let answer;
  const late = fakeZone({ myLimit: null, holdMine: new Promise((r) => { answer = r; }) });
  const { doc, root } = page();
  mount(doc, { fetch: late, location: { hash: `#zone=${ZID}&tab=requests` }, window: {} });
  let typedBefore = false;
  for (let i = 0; i < 400; i++) {
    await tick();
    const st = root.querySelector("#zone-body") && section(root.querySelector("#zone-body"), "Start an arena");
    if (st && inputs(st).length) {
      typedBefore = !/You are the zone's staff/.test(st.textContent);
      inputs(st)[0].value = "sky-hall";
      inputs(st)[1].value = "High up.";
      break;
    }
  }
  assert.ok(typedBefore, "typed into the first form, before the zone's answer");
  answer();
  await settle();
  const s4 = section(root.querySelector("#zone-body"), "Start an arena");
  assert.match(s4.textContent, /You are the zone's staff/, "drawn again for staff");
  assert.deepEqual(inputs(s4).map((e) => e.value), ["sky-hall", "High up."], "what was typed stays");
  // a zone before 0.21.0: the policy's, as before, with no extra request
  const old = fakeZone();
  const o = await openTab(old);
  assert.match(section(o.body, "Start an arena").textContent, /Each player may own 1 arena here\./);
  assert.deepEqual(ops(old), ["zone_info", "list_my_arenas", "arena_log"]);
});

test("zone-link 0.21.0: at your limit the tab says so, as My arenas does, and keeps the answer to your request", async () => {
  const full = await openTab(fakeZone({ myLimit: 1, policy: { ...POLICY, per_player: 2 }, records: [{ name: "duel", owner: "nova", state: "active", pitch: "Duels." }] }));
  const s1 = section(full.body, "Start an arena");
  assert.match(s1.textContent, /You own duel on Test Zone: the most it allows you is 1\./);
  assert.doesNotMatch(s1.textContent, /staff can raise/, "the zone doesn't offer set_arena_limit");
  assert.equal(s1.button("Ask for this arena"), null, "no form to fill in for nothing");
  const raisable = await openTab(fakeZone({ myLimit: 1, ops: ["zone_info", "set_arena_limit", "list_arena_limits"], records: [{ name: "duel", owner: "nova", state: "active", pitch: "Duels." }] }));
  assert.match(section(raisable.body, "Start an arena").textContent, /the most it allows you is 1\. The zone's staff can raise your limit\./);
  // declined requests don't count; archived arenas do
  const declined = await openTab(fakeZone({ myLimit: 1, records: [{ name: "nope", owner: "nova", state: "declined", pitch: "No." }] }));
  assert.ok(section(declined.body, "Start an arena").button("Ask for this arena"));
  // asking for the last arena you may own: the line replaces the form, and the answer stays
  const fetch = fakeZone({ myLimit: 1 });
  const { body } = await openTab(fetch);
  const start = section(body, "Start an arena");
  const [name, pitch] = inputs(start);
  await name.type_("sky-hall");
  await pitch.type_("High up.");
  await start.querySelector("form").fire("submit");
  await settle();
  assert.match(start.textContent, /You own sky-hall on Test Zone: the most it allows you is 1\./);
  assert.match(start.textContent, /Asked for sky-hall\./, "the answer to the request stays");
  // the line turns back into the form once staff raise the limit and the tab reads it again
  const back = fakeZone({ myLimit: 1, records: [{ name: "old-one", owner: "nova", state: "archived", pitch: "Old." }] });
  const b = await openTab(back);
  const sb = section(b.body, "Start an arena");
  assert.match(sb.textContent, /You own old-one on Test Zone/);
  back.setLimit(3);
  await section(b.body, "Your arenas").button("Reopen").fire("click"); // an action reads list_my_arenas again
  await settle();
  assert.ok(sb.button("Ask for this arena"), "the form is back");
  assert.match(sb.textContent, /You may own 3 arenas here/);
  // a zone that takes no requests says so, as My arenas does, not that you own none
  for (const ops of [undefined, ["zone_info", "set_arena_limit", "list_arena_limits"]]) {
    const off = await openTab(fakeZone({ myLimit: 0, policy: { ...POLICY, per_player: 0 }, ops }));
    const so = section(off.body, "Start an arena");
    assert.match(so.textContent, /Test Zone is not taking arena requests now\./);
    assert.doesNotMatch(so.textContent, /lets you own no arenas|staff can raise/);
  }
  // a zone before 0.21.0 is unchanged: the form, as before
  const old = await openTab(fakeZone({ records: [{ name: "duel", owner: "nova", state: "active", pitch: "Duels." }] }));
  assert.ok(section(old.body, "Start an arena").button("Ask for this arena"));
});

test("zone-link 0.21.0: a policy with no PerPlayer is the spec's 1, not a limit staff set", async () => {
  const noPer = { ...POLICY };
  delete noPer.per_player;
  const same = await openTab(fakeZone({ myLimit: 1, policy: noPer }));
  assert.doesNotMatch(section(same.body, "Start an arena").textContent, /set your limit/);
  const own = await openTab(fakeZone({ myLimit: 3, policy: noPer }));
  assert.match(section(own.body, "Start an arena").textContent, /You may own 3 arenas here: the zone's staff set your limit\./);
});

/* ------------------------------------------------------------ the public page */

function publicPage() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, id, kids = [], props = {}) => {
    const e = new El(tag, doc);
    if (id) e.id = id;
    Object.assign(e, props);
    e.append(...kids);
    return e;
  };
  const root = mk("div", "", [
    mk("p", "ar-zone"), mk("p", "ar-state"),
    mk("div", "ad-view", [mk("form", "ad-search"), mk("input", "ad-q"), mk("select", "ad-zone"), mk("p", "ad-msg"), mk("ul", "ad-list"), mk("button", "ad-more", [], { hidden: true })], { hidden: true }),
    mk("div", "ar-view", [mk("a", "ar-start"), mk("p", "ar-open-msg"), mk("div", "ar-open"), mk("p", "ar-log-msg"), mk("ol", "ar-log"), mk("button", "ar-more", [], { hidden: true })], { hidden: true }),
  ]);
  root.dataset.arenas = "";
  const top = mk("body", "", [root]);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

function publicFetch(routes) {
  const calls = [];
  const f = async (path, init) => {
    calls.push(path);
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    const [status, body] = routes[path] || [404, { error: { code: "not_found", message: "" } }];
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}

test("public page: a zone's open arenas and its whole log, newest first, 50 at a time, as text", async () => {
  const events = Array.from({ length: 200 }, (_, i) => ({ seq: i + 1, at: 1800000000 + i, arena: "duel", kind: i % 2 ? "suspended" : "revived", owner: "nova", by: "rhea", reason: i % 2 ? "Rule <one>." : null }));
  const fetch = publicFetch({
    [`/api/zones/${ZID}/arenas`]: [200, { arenas: [{ name: "duel", owner: "nova", pitch: "<script>x</script>", created: 1800000003 }] }],
    [`/api/zones/${ZID}/arena-log?after=0`]: [200, { events }],
    [`/api/zones/${ZID}/arena-log?after=200`]: [200, { events: [{ seq: 201, at: 1800000300, arena: "race", kind: "requested", owner: "lyra", by: "lyra", reason: null }] }],
  });
  const { doc, root } = publicPage();
  mountPublic(doc, { fetch, location: { search: `?zone=${ZID}` }, window: {} });
  await settle();
  assert.equal(root.querySelector("#ar-view").hidden, false);
  assert.match(root.querySelector("#ar-open").textContent, /<script>x<\/script>/, "a pitch is text");
  assert.match(root.querySelector("#ar-open").textContent, /15 January 2027/);
  assert.equal(root.querySelector("#ar-start").href, `/my-arenas/#zone=${ZID}`);
  assert.deepEqual(fetch.calls, [`/api/zones/${ZID}/arenas`, `/api/zones/${ZID}/arena-log?after=0`, `/api/zones/${ZID}/arena-log?after=200`],
    "the whole log is read, page by page, to its end");
  const log = root.querySelector("#ar-log");
  assert.equal(log.children.length, 50);
  assert.match(log.children[0].textContent, /lyra asked for race/, "the newest first");
  assert.match(log.children[1].textContent, /rhea suspended duel: Rule <one>\./);
  assert.match(root.querySelector("#ar-log-msg").textContent, /newest 50 of 201/);
  const more = root.querySelector("#ar-more");
  assert.equal(more.hidden, false);
  for (let i = 0; i < 4; i++) await more.click();
  assert.equal(log.children.length, 201);
  assert.match(log.children[200].textContent, /rhea reopened duel/, "the oldest last");
  assert.equal(more.hidden, true);
  assert.equal(fetch.calls.length, 3, "showing older events reads nothing more");
});

test("public page: no zone, an unknown zone, nothing open, and a rate limit are said plainly", async () => {
  assert.equal(zoneFrom("?zone=z1"), "z1");
  assert.equal(zoneFrom("?zone=<b>"), "");
  const none = publicPage();
  none.fetch = publicFetch({ "/api/arenas?limit=24": [200, { arenas: [], next: null }] });
  mountPublic(none.doc, { fetch: none.fetch, location: { search: "" }, window: {} });
  await settle(3);
  assert.equal(none.root.querySelector("#ad-view").hidden, false, "no zone: the directory of every zone");
  assert.equal(none.root.querySelector("#ar-view").hidden, true);
  assert.deepEqual(none.fetch.calls, ["/api/arenas?limit=24"], "and only the directory is read");

  const unknown = publicPage();
  mountPublic(unknown.doc, { fetch: publicFetch({}), location: { search: "?zone=zffff" }, window: {} });
  await settle(3);
  assert.equal(unknown.root.querySelector("#ad-view").hidden, true, "a zone's page is not the directory");
  assert.match(unknown.root.querySelector("#ar-state").textContent, /No zone with that id is linked/);
  assert.equal(unknown.root.querySelector("#ar-view").hidden, true);

  const empty = publicPage();
  mountPublic(empty.doc, { fetch: publicFetch({
    [`/api/zones/${ZID}/arenas`]: [200, { arenas: [] }],
    [`/api/zones/${ZID}/arena-log?after=0`]: [200, { events: [] }],
  }), location: { search: `?zone=${ZID}` }, window: {} });
  await settle();
  assert.match(empty.root.querySelector("#ar-open-msg").textContent, /No owned arenas are open now/);
  assert.match(empty.root.querySelector("#ar-log-msg").textContent, /Nothing has happened yet/);

  assert.match(readMessage({ ok: false, status: 429, error: { code: "rate_limited" }, retryAfter: 30 }), /Too many tries/);
});

test("rights: For the zone's staff shows only to zonelink_arenas holders, as the zone says (website#501)", async () => {
  const records = [{ name: "duel", owner: "lyra", state: "requested", pitch: "Duels." }];
  const player = { zone: { group: "default", level: "default", capabilities: [] }, arenas: [{ arena: "duel", group: "duelstaff", level: "smod", from: "staff", record: null, capabilities: ["arena_settings"] }] };
  const one = fakeZone({ staff: true, records, rights: player });
  const { body } = await openTab(one);
  assert.equal(section(body, "For the zone's staff").hidden, true, "a staff line for one arena decides nothing");
  assert.equal(ops(one).filter((o) => o === "arena_status").length, 0, "no pitches asked for the queue");
  assert.match(section(body, "Arena log").textContent, /duel/, "the log is everyone's");

  const staff = { zone: { group: "smod", level: "smod", capabilities: ["zonelink_arenas"] }, arenas: [] };
  const two = fakeZone({ staff: true, records, rights: staff });
  const { body: b2 } = await openTab(two);
  assert.equal(section(b2, "For the zone's staff").hidden, false);
  assert.ok(section(b2, "For the zone's staff").all().find((e) => e.getAttribute("aria-label") === "Approve: duel"));

  const older = fakeZone({ staff: true, records, rights: null });
  const { body: b3 } = await openTab(older);
  assert.equal(section(b3, "For the zone's staff").hidden, false, "a zone without my_rights: as before");
});

test("rights: the view draws while the zone answers; the staff section shows once it says (website#501)", async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const staff = { zone: { group: "smod", level: "smod", capabilities: ["zonelink_arenas"] }, arenas: [] };
  const fetch = fakeZone({ staff: true, records: [{ name: "duel", owner: "lyra", state: "requested", pitch: "Duels." }], rights: async () => { await held; return { ok: staff }; } });
  const { body } = await openTab(fetch);
  assert.ok(section(body, "Start an arena"), "the rest of the view is drawn");
  assert.ok(ops(fetch).includes("list_my_arenas"), "and read");
  assert.equal(section(body, "For the zone's staff").hidden, true, "the staff section waits");
  assert.ok(ops(fetch).includes("arena_log"), "the log is read meanwhile");
  assert.match(section(body, "Arena log").textContent, /duel/, "and drawn: it is everyone's");
  release();
  await settle();
  assert.equal(section(body, "For the zone's staff").hidden, false);
  assert.ok(section(body, "For the zone's staff").all().find((e) => e.getAttribute("aria-label") === "Approve: duel"));
});
