// The arena controls on an arena's page on My arenas (static/arena-controls.js, website#148; spec zone-link 0.16.0,
// "Arena controls"): who may enter, restarts and messages, for an owner and a co-mod, against a
// stub zone that keeps an arena's controls as the spec says. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import { ownerEditors } from "./editors.mjs";
import { eventWords } from "../../static/zone-arenas.js";
import {
  controlKinds, controlLimits, everyWords, messageProblem, localToUnix, unixToLocal, controlRefusal,
  privacyBadge, CONTROLS_OFF_NOTE, CONTROL_KINDS, zoneOffersDiscard, mayDiscard, mayReopen, discardLines,
  discardRefusal, showDiscard, showReopen,
} from "../../static/arena-controls.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.9.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const ALL = ["privacy", "restart", "messages"];
const KNOWN = new Set(["ash vane", "river wren", "kite"]);

/** The site and a zone where Nova owns duel-pit (or, `comod`, helps with sky-hall). `controls`:
    zone_info's owner_controls (undefined: a zone older than 0.16.0); `refuse`: an op's refusal. */
function fakeZone({ controls = ALL, old = false, writes = ["settings"], comod = false, live = true, limits = {}, refuse = {}, start = {} } = {}) {
  const calls = [];
  const arena = comod ? "sky-hall" : "duel-pit";
  const c = { arena, privacy: "open", invited: [], restart_at: null, greeting: null, timed: [], ...start };
  const lim = { invites_max: 3, messages_max: 2, message_min_secs: 300, restarts_per_hour: 2, ...limits };
  const events = [];
  let restarts = 0;
  const changed = (change) => events.push({ seq: events.length + 1, at: 1800000000 + events.length, arena, kind: "changed", owner: comod ? "rhea" : "nova", by: "nova", reason: null, change });
  const zerr = (zone_code, detail = {}) => [409, { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) return zerr(...refuse[op]);
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], arenas: {
        mode: "auto", per_player: 1, per_day: 5, templates: ["default"], owner_writes: writes,
        ...(old ? {} : { owner_controls: controls, ...lim }),
      } } }];
      case "list_my_arenas": return [200, { ok: comod
        ? { arenas: [], helping: [{ name: "sky-hall", owner: "rhea", state: "active", template: "default", pitch: "Sky.", reason: null }] }
        : { arenas: [{ name: "duel-pit", owner: "nova", state: "active", template: "default", pitch: "Duels.", reason: null }] } }];
      case "arena_log": return [200, { ok: { events: events.filter((e) => e.seq > (a.after || 0)) } }];
      case "arena_status": return [200, { ok: { arena: null } }];
      case "arena_content": return [200, { ok: { arena, settings: [], map: null, pending_map: null, files: [], pack: null } }];
      case "list_arenas": return [200, { ok: { arenas: [{ name: arena, live, players: live ? 2 : 0, may_edit: true, map: null }] } }];
      case "arena_controls": return [200, { ok: structuredClone(c) }];
      case "set_arena_privacy": {
        if (comod) return zerr("forbidden");
        const inv = a.invited ?? c.invited;
        const i = inv.findIndex((n) => !KNOWN.has(n.toLowerCase()));
        if (i >= 0) return zerr("unknown_player", { index: i });
        if (inv.length > lim.invites_max) return zerr("limit_reached", { limit: "invites" });
        c.privacy = a.privacy; c.invited = inv.map((n) => n.toLowerCase());
        changed({ what: "privacy", privacy: c.privacy, invited: c.invited.length });
        return [200, { ok: structuredClone(c) }];
      }
      case "restart_arena": {
        if (restarts >= lim.restarts_per_hour) return zerr("limit_reached", { limit: "restarts" });
        restarts++;
        const now = Math.floor(Date.now() / 1000);
        if (a.at !== undefined) {
          if (a.at <= now || a.at - now > 604800) return zerr("bad_time");
          c.restart_at = a.at;
          changed({ what: "restart", at: a.at });
        } else {
          if (!live) return zerr("not_running");
          c.restart_at = null;
          changed({ what: "restarted" });
        }
        return [200, { ok: structuredClone(c) }];
      }
      case "cancel_restart":
        if (c.restart_at === null) return zerr("no_restart");
        c.restart_at = null;
        changed({ what: "restart", at: null });
        return [200, { ok: structuredClone(c) }];
      case "set_arena_messages": {
        const timed = a.timed ?? c.timed;
        if (timed.length > lim.messages_max) return zerr("limit_reached", { limit: "messages" });
        const i = timed.findIndex((t) => t.every < lim.message_min_secs);
        if (i >= 0) return zerr("limit_reached", { limit: "message_secs", index: i });
        if ("greeting" in a) c.greeting = a.greeting;
        c.timed = timed;
        changed({ what: "messages", greeting: c.greeting !== null, timed: c.timed.length });
        return [200, { ok: structuredClone(c) }];
      }
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const isOps = path === `/api/me/zones/${ZID}/ops`;
    const body = isOps ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (isOps) res = answer(body.op, body.args || {});
    else if (path === "/api/me/uploads" && init.method === "GET") res = [200, { uploads: [], limits: {} }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.controls = c;
  return fetch;
}

/** The arena's editors, as its page on My arenas shows them, and their Controls part. */
async function openControls(fetch, arena = "duel-pit") {
  const body = await ownerEditors(fetch, ZID, { arena, comod: arena === "sky-hall" });
  await settle();
  const part = body.all().find((e) => e.className === "ow-part" && e.children[0]._text === "Controls");
  return { body, part };
}
const ops = (fetch, op) => fetch.calls.filter((c) => c.key.endsWith("/ops") && c.body.op === op).map((c) => c.body.args);
const control = (part, kind) => part.querySelector(`[data-control=${kind}]`);
const radio = (box, value) => box.all().find((e) => e.tagName === "INPUT" && e.type === "radio" && e.value === value);
const field = (box, label) => {
  const l = box.all().find((e) => e.tagName === "LABEL" && (e._text === label || e.textContent.startsWith(label)));
  return l && box.all().find((e) => e.id === l.getAttribute("for"));
};
const note = (box) => box.all().filter((e) => e.className === "formmsg").at(-1);

/* ------------------------------------------------------------ pure parts */

test("the zone's control policy: the kinds, null for an older zone, and the spec's defaults", () => {
  assert.equal(controlKinds({}), null);
  assert.equal(controlKinds(null), null);
  assert.deepEqual([...controlKinds({ owner_controls: [] })], []);
  assert.deepEqual([...controlKinds({ owner_controls: ["messages", "bogus", "restart"] })], ["messages", "restart"]);
  assert.deepEqual(controlLimits({}), { invites: 50, messages: 5, minSecs: 300, restarts: 4 });
  assert.deepEqual(controlLimits({ invites_max: 0, messages_max: 16, message_min_secs: 60, restarts_per_hour: 1 }), { invites: 0, messages: 16, minSecs: 60, restarts: 1 });
  assert.equal(privacyBadge("invite"), "invite only");
  assert.equal(privacyBadge("hidden"), "hidden");
  assert.equal(privacyBadge("open"), "");
});

test("times and texts in words, checked as the zone checks them", () => {
  assert.equal(everyWords(300), "every 5 minutes");
  assert.equal(everyWords(3600), "every hour");
  assert.equal(everyWords(7200), "every 2 hours");
  assert.equal(everyWords(90), "every 90 seconds");
  assert.equal(messageProblem("Welcome."), "");
  assert.match(messageProblem("  "), /Write the message/);
  assert.match(messageProblem("x".repeat(201)), /At most 200 characters; this is 201/);
  assert.equal(messageProblem("é".repeat(200)), "");
  assert.match(messageProblem("a\tb"), /one line/);
  const t = localToUnix("2026-12-10T21:00");
  assert.equal(unixToLocal(t), "2026-12-10T21:00");
  assert.ok(Number.isNaN(localToUnix("tomorrow")));
});

test("each refusal in words: limits, times, players", () => {
  const z = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code, detail } } });
  const p = { invites_max: 3, messages_max: 2, message_min_secs: 600, restarts_per_hour: 4 };
  const fb = () => "fallback";
  assert.match(controlRefusal(z("limit_reached", { limit: "invites" }), p, fb), /at most 3 players/);
  assert.match(controlRefusal(z("limit_reached", { limit: "messages" }), p, fb), /at most 2 timed messages/);
  assert.match(controlRefusal(z("limit_reached", { limit: "message_secs", index: 1 }), p, fb), /at most every 10 minutes/);
  assert.match(controlRefusal(z("limit_reached", { limit: "restarts" }), p, fb), /restarted 4 times in the last hour/);
  assert.match(controlRefusal(z("limit_reached", { limit: "per_minute" }), p, fb), /^fallback$/);
  assert.match(controlRefusal(z("bad_time"), p, fb), /later than now and at most seven days ahead/);
  assert.match(controlRefusal(z("not_running"), p, fb), /isn't running now/);
  assert.match(controlRefusal(z("no_restart"), p, fb), /No restart is set/);
  assert.match(controlRefusal(z("unknown_player", { index: 0 }), p, fb), /doesn't know that player/);
  assert.match(controlRefusal(z("forbidden"), p, fb), /owner's to decide/);
});

test("the log says each control change in words, never the invited names", () => {
  const ev = (change, by = "nova") => eventWords({ kind: "changed", arena: "duel-pit", by, change });
  assert.equal(ev({ what: "privacy", privacy: "invite", invited: 3 }), "nova made duel-pit invite only (3 invited)");
  assert.equal(ev({ what: "privacy", privacy: "hidden", invited: 3 }), "nova hid duel-pit from the arena lists");
  assert.equal(ev({ what: "privacy", privacy: "open", invited: 0 }), "nova opened duel-pit to everyone");
  assert.equal(ev({ what: "restart", at: Date.UTC(2026, 11, 10, 21, 0) / 1000 }), "nova set a restart of duel-pit for 10 December 2026, 21:00 UTC");
  assert.equal(ev({ what: "restart", at: null }), "nova cancelled the restart of duel-pit");
  assert.equal(ev({ what: "restarted" }), "nova restarted duel-pit");
  assert.equal(ev({ what: "restarted" }, null), "duel-pit restarted, as set");
  assert.equal(ev({ what: "messages", greeting: true, timed: 2 }), "nova set the greeting and 2 timed messages of duel-pit");
  assert.equal(ev({ what: "messages", greeting: true, timed: 0 }), "nova set the greeting of duel-pit, with no timed messages");
  assert.equal(ev({ what: "messages", greeting: false, timed: 1 }), "nova set 1 timed message for duel-pit, with no greeting");
  assert.equal(ev({ what: "messages", greeting: false, timed: 0 }), "nova cleared the greeting and timed messages of duel-pit");
});

/* ------------------------------------------------------------ which zones */

test("a zone older than 0.16.0: the Controls part says the zone doesn't let owners use them, and nothing is asked", async () => {
  const fetch = fakeZone({ old: true });
  const { part } = await openControls(fetch);
  assert.ok(part);
  assert.match(part.textContent, new RegExp(CONTROLS_OFF_NOTE.slice(0, 40)));
  assert.equal(ops(fetch, "arena_controls").length, 0);
});

test("a zone that allows none: the same note, and no badge read needs a change op", async () => {
  const fetch = fakeZone({ controls: [] });
  const { part } = await openControls(fetch);
  assert.match(part.textContent, /doesn't let arena owners use these controls/);
  assert.equal(control(part, "privacy"), null);
});

test("controls on and owner writes off: the arena still has Edit, with just the Controls", async () => {
  const fetch = fakeZone({ writes: [] });
  const { body, part } = await openControls(fetch);
  assert.ok(part);
  assert.equal(body.all().some((e) => e.className === "ow-part" && e.children[0]._text === "Settings"), false);
  assert.ok(control(part, "privacy") && control(part, "restart") && control(part, "messages"));
});

test("only the kinds the zone lists", async () => {
  const fetch = fakeZone({ controls: ["messages"] });
  const { part } = await openControls(fetch);
  assert.equal(control(part, "privacy"), null);
  assert.equal(control(part, "restart"), null);
  assert.ok(control(part, "messages"));
  assert.equal(ops(fetch, "list_arenas").length, 0, "no need to ask whether it runs");
});

/* ------------------------------------------------------------ who may enter */

test("invite only: each choice says what it means; names added; the count", async () => {
  const fetch = fakeZone();
  const { body, part } = await openControls(fetch);
  const box = control(part, "privacy");
  assert.match(box.textContent, /Hidden.*Only kept off the arena lists/s);
  assert.match(box.textContent, /Invite only.*Anyone else in the arena is moved out/s);
  assert.equal(radio(box, "open").checked, true);
  assert.match(box.textContent, /0 of the 3 players the list can hold/);
  radio(box, "open").checked = false;
  radio(box, "invite").checked = true;
  await radio(box, "invite").fire("change");
  field(box, "Invite players").value = "Ash Vane, river wren, ash vane";
  await box.button("Add").click();
  assert.match(box.textContent, /2 of the 3 players the list can hold\./);
  await box.button("Save who may enter").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_privacy").at(-1), { name: "duel-pit", privacy: "invite", invited: ["Ash Vane", "river wren"] });
  assert.match(note(box)._text, /duel-pit is invite only, with 2 invited\./);
  assert.ok(box.textContent.includes("ash vane"), "the list as the zone keeps it");
});

test("a name the zone doesn't know is marked where it is", async () => {
  const fetch = fakeZone();
  const { part } = await openControls(fetch);
  const box = control(part, "privacy");
  field(box, "Invite players").value = "kite, Nobody Here";
  await box.button("Add").click();
  await box.button("Save who may enter").click();
  await settle();
  const bad = box.querySelector(".ac-bad");
  assert.ok(bad && bad.textContent.startsWith("Nobody Here"));
  assert.match(note(box)._text, /doesn't know Nobody Here/);
  await bad.button("Remove").click();
  assert.equal(box.querySelector(".ac-bad"), null);
});

test("the invite list's limit: here first, and the zone's", async () => {
  const fetch = fakeZone();
  const { part } = await openControls(fetch);
  const box = control(part, "privacy");
  field(box, "Invite players").value = "a, b, c, d";
  await box.button("Add").click();
  assert.match(note(box)._text, /at most 3 players/);
  assert.equal(ops(fetch, "set_arena_privacy").length, 0);
  const f2 = fakeZone({ refuse: { set_arena_privacy: ["limit_reached", { limit: "invites" }] } });
  const { part: p2 } = await openControls(f2);
  const b2 = control(p2, "privacy");
  await b2.button("Save who may enter").click();
  await settle();
  assert.match(note(b2)._text, /at most 3 players/);
});

test("Clear the list empties it; hidden keeps the list but says it doesn't count", async () => {
  const fetch = fakeZone({ start: { privacy: "invite", invited: ["kite"] } });
  const { body, part } = await openControls(fetch);
  const box = control(part, "privacy");
  radio(box, "invite").checked = false;
  radio(box, "hidden").checked = true;
  await radio(box, "hidden").fire("change");
  assert.match(box.textContent, /counts only while the arena is invite only/);
  await box.button("Clear the list").click();
  await box.button("Save who may enter").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_privacy").at(-1), { name: "duel-pit", privacy: "hidden", invited: [] });
});

test("a co-mod sees who may enter but can't change it; restart and messages work", async () => {
  const fetch = fakeZone({ comod: true, start: { privacy: "invite", invited: ["kite"] } });
  const { body, part } = await openControls(fetch, "sky-hall");
  const box = control(part, "privacy");
  assert.match(box.textContent, /Only the arena's owner can change who may enter/);
  assert.equal(radio(box, "invite").checked, true);
  assert.ok(["open", "hidden", "invite"].every((v) => radio(box, v).disabled));
  assert.equal(box.button("Save who may enter"), null);
  assert.equal(box.button("Add"), null);
  assert.ok(control(part, "restart").button("Restart now"));
  assert.ok(control(part, "messages").button("Save the messages"));
});

/* ------------------------------------------------------------ restart */

test("Restart now asks first, then restarts and says what happened", async () => {
  const fetch = fakeZone();
  const { body, part } = await openControls(fetch);
  const box = control(part, "restart");
  await box.button("Restart now").click();
  assert.match(box.textContent, /Restart duel-pit now\? Everyone in it re-enters and the scores start over\./);
  assert.equal(ops(fetch, "restart_arena").length, 0, "nothing until confirmed");
  await box.button("Restart duel-pit").click();
  await settle();
  assert.deepEqual(ops(fetch, "restart_arena"), [{ name: "duel-pit" }]);
  assert.match(note(box)._text, /duel-pit restarted\. Players in it re-entered and the scores started over\./);
});

test("an arena that isn't running: Restart now is off, with a note; later still works", async () => {
  const fetch = fakeZone({ live: false });
  const { part } = await openControls(fetch);
  const box = control(part, "restart");
  assert.equal(box.button("Restart now").disabled, true);
  assert.match(box.textContent, /isn't running now, so it can't be restarted now/);
  assert.ok(box.button("Set the restart"));
});

test("Restart at: a local time within seven days; the pending restart shows with Cancel", async () => {
  const fetch = fakeZone();
  const { body, part } = await openControls(fetch);
  const box = control(part, "restart");
  const at = field(box, "Restart at");
  assert.equal(at.type, "datetime-local");
  const when = Math.floor(Date.now() / 1000) + 7200;
  at.value = unixToLocal(when);
  await box.button("Set the restart").click();
  await settle();
  const t = ops(fetch, "restart_arena").at(-1).at;
  assert.ok(Math.abs(t - when) < 60, "the minute asked for");
  assert.match(box.textContent, /A restart is set for \w+ \d+ \w+, \d\d:\d\d \(your time\)\./);
  await box.button("Cancel the restart").click();
  await settle();
  assert.deepEqual(ops(fetch, "cancel_restart"), [{ name: "duel-pit" }]);
  assert.equal(box.button("Cancel the restart"), null);
  assert.match(note(box)._text, /The restart is cancelled\./);
});

test("Restart at refuses a time in the past or too far ahead before asking", async () => {
  const fetch = fakeZone();
  const { part } = await openControls(fetch);
  const box = control(part, "restart");
  const at = field(box, "Restart at");
  for (const t of [Math.floor(Date.now() / 1000) - 3600, Math.floor(Date.now() / 1000) + 8 * 86400]) {
    at.value = unixToLocal(t);
    await box.button("Set the restart").click();
    assert.match(note(box)._text, /later than now and at most seven days ahead/);
  }
  at.value = "";
  await box.button("Set the restart").click();
  assert.match(note(box)._text, /Pick a date and a time/);
  assert.equal(ops(fetch, "restart_arena").length, 0);
});

test("the zone's refusals: bad_time, not_running, restarts with the hour's limit, no_restart", async () => {
  for (const [code, detail, re] of [
    ["bad_time", {}, /later than now/], ["not_running", {}, /isn't running now/],
    ["limit_reached", { limit: "restarts" }, /restarted 2 times in the last hour/],
  ]) {
    const fetch = fakeZone({ refuse: { restart_arena: [code, detail] } });
    const { part } = await openControls(fetch);
    const box = control(part, "restart");
    await box.button("Restart now").click();
    await box.button("Restart duel-pit").click();
    await settle();
    assert.match(note(box)._text, re, code);
  }
  const fetch = fakeZone({ start: { restart_at: Math.floor(Date.now() / 1000) + 600 }, refuse: { cancel_restart: ["no_restart"] } });
  const { part } = await openControls(fetch);
  const box = control(part, "restart");
  await box.button("Cancel the restart").click();
  await settle();
  assert.match(note(box)._text, /No restart is set/);
  assert.equal(box.button("Cancel the restart"), null);
});

/* ------------------------------------------------------------ messages */

test("a greeting and timed messages: counters, the most allowed, and what's sent", async () => {
  const fetch = fakeZone();
  const { body, part } = await openControls(fetch);
  const box = control(part, "messages");
  const g = field(box, "Greeting");
  assert.equal(g.getAttribute("maxlength"), "200");
  g.value = "Welcome to the pit.";
  await g.fire("input");
  assert.match(box.textContent, /19 of 200 characters\./);
  assert.match(box.textContent, /0 of the 2 timed messages the zone allows, each at most once every 5 minutes\./);
  await box.button("Add a timed message").click();
  await box.button("Add a timed message").click();
  assert.equal(box.button("Add a timed message").disabled, true, "at messages_max");
  const t1 = field(box, "Message 1"), t2 = field(box, "Message 2");
  t1.value = "Duels at the top of the hour."; await t1.fire("input");
  t2.value = "Be kind."; await t2.fire("input");
  const mins = box.all().filter((e) => e.type === "number");
  assert.equal(mins[0].getAttribute("min"), "5");
  mins[0].value = "60"; await mins[0].fire("input");
  mins[1].value = "10"; await mins[1].fire("input");
  await box.button("Save the messages").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_messages").at(-1), { name: "duel-pit", greeting: "Welcome to the pit.", timed: [{ text: "Duels at the top of the hour.", every: 3600 }, { text: "Be kind.", every: 600 }] });
  assert.match(note(box)._text, /Saved: a greeting and 2 timed messages\./);
});

test("No greeting sends null; a message too often is caught here and marked", async () => {
  const fetch = fakeZone({ start: { greeting: "Hi.", timed: [{ text: "Hello", every: 900 }] } });
  const { part } = await openControls(fetch);
  const box = control(part, "messages");
  assert.equal(field(box, "Greeting").value, "Hi.");
  assert.equal(box.all().find((e) => e.type === "number").value, "15");
  await box.button("No greeting").click();
  const m = box.all().find((e) => e.type === "number");
  m.value = "2"; await m.fire("input");
  await box.button("Save the messages").click();
  assert.match(note(box)._text, /Message 1: from 5 to 1440 minutes/);
  assert.ok(box.querySelector(".ac-bad"));
  assert.equal(ops(fetch, "set_arena_messages").length, 0);
  box.all().find((e) => e.type === "number").value = "15";
  await box.all().find((e) => e.type === "number").fire("input");
  await box.button("Save the messages").click();
  await settle();
  assert.equal(ops(fetch, "set_arena_messages").at(-1).greeting, null);
  assert.match(note(box)._text, /Saved: no greeting and 1 timed message\./);
});

test("the zone's limits on messages: message_secs marks its row; messages says the most", async () => {
  const fetch = fakeZone({ refuse: { set_arena_messages: ["limit_reached", { limit: "message_secs", index: 1 }] } });
  const { part } = await openControls(fetch);
  const box = control(part, "messages");
  await box.button("Add a timed message").click();
  await box.button("Add a timed message").click();
  for (const [i, t] of ["One", "Two"].entries()) { const f = field(box, `Message ${i + 1}`); f.value = t; await f.fire("input"); }
  await box.button("Save the messages").click();
  await settle();
  const rows = box.querySelectorAll(".ac-row");
  assert.equal(rows[1].className, "ac-row ac-bad");
  assert.match(note(box)._text, /^Message 2: A timed message can be sent at most every 5 minutes\./);
  const f2 = fakeZone({ refuse: { set_arena_messages: ["limit_reached", { limit: "messages" }] } });
  const { part: p2 } = await openControls(f2);
  const b2 = control(p2, "messages");
  await b2.button("Save the messages").click();
  await settle();
  assert.match(note(b2)._text, /at most 2 timed messages/);
});

test("an empty message is caught before asking", async () => {
  const fetch = fakeZone();
  const { part } = await openControls(fetch);
  const box = control(part, "messages");
  await box.button("Add a timed message").click();
  await box.button("Save the messages").click();
  assert.match(note(box)._text, /Message 1: Write the message, or remove it\./);
  assert.equal(ops(fetch, "set_arena_messages").length, 0);
});

/* ------------------------------------------------------------ the owner's discard and reopen */

// spec zone-link 0.40.0, archive_arena "Discard", as its vectors (arena-discard.json) have it: the
// owner of an active record, where OwnerControls has discard (any case); never a co-moderator, nor
// the player of a suspended, requested, archived or declined record; staff close arenas on the
// Staff desk, so the owner's part isn't theirs.

test("who may discard: the owner of an active record, where the zone lists discard and archive_arena", () => {
  const on = { owner_controls: ["privacy", "discard"] };
  const info = { ops: ["zone_info", "archive_arena", "revive_arena"] };
  const mine = (state) => ({ owner: true, state });
  const rights = (from, record) => ({ from, record, caps: new Set() });
  assert.equal(zoneOffersDiscard(on), true);
  assert.equal(zoneOffersDiscard({ owner_controls: ["DISCARD"] }), true, "compared without regard to case");
  assert.equal(zoneOffersDiscard({ owner_controls: ["privacy", "restart", "messages"] }), false);
  assert.equal(zoneOffersDiscard({ owner_controls: [] }), false);
  assert.equal(zoneOffersDiscard({}), false, "a zone before 0.16.0");
  assert.equal(zoneOffersDiscard(null), false);
  // by the row, where the zone gave no rights answer
  assert.equal(mayDiscard(on, info, null, mine("active")), true);
  assert.equal(mayDiscard({ owner_controls: [] }, info, null, mine("active")), false, "without discard");
  assert.equal(mayDiscard(on, { ops: ["zone_info"] }, null, mine("active")), false, "a zone that doesn't list archive_arena");
  assert.equal(mayDiscard(on, info, null, { owner: false, state: "active" }), false, "a co-moderator or another player");
  for (const state of ["suspended", "requested", "archived", "declined", ""]) {
    assert.equal(mayDiscard(on, info, null, mine(state)), false, state);
  }
  // ownership is the row's (list_my_arenas); the rights answer gives the record's state
  assert.equal(mayDiscard(on, info, rights("owner", "active"), mine("active")), true);
  assert.equal(mayDiscard(on, info, rights("comod", "active"), mine("active")), false, "a co-moderator never");
  assert.equal(mayDiscard(on, info, rights("owner", "suspended"), mine("active")), false, "the zone's record, not the row");
  // an owner whose zone-wide group outranks the record's: from "zone" or "staff", still the owner
  assert.equal(mayDiscard(on, info, rights("zone", "active"), mine("active")), true, "a zone-wide smod who owns it");
  assert.equal(mayDiscard(on, info, rights("staff", "active"), mine("active")), true, "a staff-list group that outranks it");
  assert.equal(mayDiscard(on, info, rights("zone", "suspended"), mine("active")), false);
  assert.equal(mayDiscard(on, info, rights("zone", null), mine("active")), true, "no record in the answer: the row's state");
  assert.equal(mayDiscard(on, info, rights("zone", "active"), { owner: false, state: "active" }), false, "staff who don't own it");
  // discard stays out of the controls a co-moderator's rights may allow
  assert.equal(CONTROL_KINDS.includes("discard"), false);
  assert.deepEqual([...controlKinds(on)], ["privacy"]);
});

test("who may reopen: the owner of an archived record, where the zone lists revive_arena, discard or not", () => {
  const info = { ops: ["archive_arena", "revive_arena"] };
  const rights = (from, record) => ({ from, record, caps: new Set() });
  assert.equal(mayReopen(info, null, { owner: true, state: "archived" }), true);
  assert.equal(mayReopen(info, rights("owner", "archived"), { owner: true, state: "archived" }), true);
  // a zone that offers discard but doesn't list revive_arena: no Reopen
  assert.equal(mayReopen({ ops: ["archive_arena"] }, rights("owner", "archived"), { owner: true, state: "archived" }), false);
  assert.equal(mayReopen({}, null, { owner: true, state: "archived" }), false, "a zone that lists no ops");
  assert.equal(mayReopen(info, rights("comod", "archived"), { owner: true, state: "archived" }), false);
  assert.equal(mayReopen(info, rights("zone", "archived"), { owner: true, state: "archived" }), true, "a zone-wide sysop who owns it");
  assert.equal(mayReopen(info, rights("staff", "archived"), { owner: true, state: "archived" }), true);
  assert.equal(mayReopen(info, rights("zone", "archived"), { owner: false, state: "archived" }), false, "staff who don't own it reopen on the Staff desk");
  assert.equal(mayReopen(info, rights("owner", "suspended"), { owner: true, state: "archived" }), false, "staff suspended it: not the owner's to reopen");
  assert.equal(mayReopen(info, null, { owner: false, state: "archived" }), false);
  for (const state of ["active", "suspended", "requested", "declined"]) assert.equal(mayReopen(info, null, { owner: true, state }), false, state);
});

test("the confirm names the arena and says what happens, with how many players are in it", () => {
  const three = discardLines("skyhall", 3);
  assert.equal(three[0], "Discard skyhall?");
  assert.match(three[1], /^skyhall closes now, and no one can enter it until you reopen it\.$/);
  assert.equal(three[2], "3 players are in it now: they are moved to the zone's main arena.");
  assert.match(three[3], /Nothing is deleted: its map, files and settings are kept, and you can reopen it here\./);
  assert.match(three[4], /keeps its name, and it still counts towards the arenas you may have/);
  assert.equal(discardLines("skyhall", 1)[2], "1 player is in it now: they are moved to the zone's main arena.");
  assert.match(discardLines("skyhall", 0)[2], /^No one is in it now\./);
  assert.equal(discardLines("skyhall", null)[2], "Anyone in it is moved to the zone's main arena.");
});

test("each refusal of a discard or a reopen in words", () => {
  const zerr = (zone_code, extra = {}) => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code, ...extra } } });
  const fb = () => "FALLBACK";
  assert.match(discardRefusal(zerr("forbidden"), "skyhall", false, fb), /doesn't let you discard skyhall: only its owner may/);
  assert.match(discardRefusal(zerr("forbidden"), "skyhall", true, fb), /doesn't let you reopen skyhall/);
  assert.match(discardRefusal(zerr("wrong_state"), "skyhall", false, fb), /skyhall isn't open now, so it can't be discarded/);
  assert.match(discardRefusal(zerr("wrong_state"), "skyhall", true, fb), /skyhall isn't closed now/);
  assert.match(discardRefusal(zerr("limit_reached", { limit: "per_minute" }), "skyhall", false, fb), /in the last minute.*Try again in a minute/);
  assert.match(discardRefusal(zerr("occupied"), "skyhall", false, fb), /Players are in skyhall/);
  assert.match(discardRefusal(zerr("limit_reached", { limit: "per_minute" }), "skyhall", true, fb), /Try again in a minute/);
  assert.match(discardRefusal(zerr("not_found"), "skyhall", true, fb), /no arena called skyhall/);
  assert.equal(discardRefusal({ ok: false, error: { code: "offline" } }, "skyhall", false, fb), "FALLBACK");
});

/** The parts' kit on the DOM stand-in, with a zone that answers `answers[op]` (a site answer). */
function discardKit(answers) {
  const doc = { createElement: (tag) => new El(tag, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const calls = [];
  const done = [];
  const kit = {
    el,
    say: (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; },
    button: (words, cls = "btn") => { const b = el("button", cls, words); b.type = "button"; return b; },
    status: () => el("p", "formmsg"),
    refused: () => "FALLBACK",
    ask: async (op, args) => { calls.push({ op, args }); return answers[op]; },
    onDone: async (record) => { done.push(record); },
  };
  return { sec: el("div"), kit, calls, done };
}
const archived = { ok: true, data: { ok: { arena: { name: "skyhall", owner: "nova pilot", state: "archived" } } } };
const revived = { ok: true, data: { ok: { arena: { name: "skyhall", owner: "nova pilot", state: "active" } } } };

test("Discard asks first, names the arena and its players, and sends nothing until confirmed", async () => {
  const { sec, kit, calls, done } = discardKit({ archive_arena: archived });
  const box = showDiscard(sec, "skyhall", { ...kit, players: 2 });
  assert.equal(box.dataset.control, "discard");
  await box.button("Discard skyhall…").click();
  const text = box.textContent;
  assert.match(text, /Discard skyhall\?/);
  assert.match(text, /skyhall closes now, and no one can enter it until you reopen it\./);
  assert.match(text, /2 players are in it now: they are moved to the zone's main arena\./);
  assert.match(text, /Nothing is deleted/);
  assert.equal(calls.length, 0, "nothing until confirmed");
  // Keep it: the confirm goes, nothing is sent
  await box.button("Keep it").click();
  assert.equal(box.button("Discard skyhall"), null);
  assert.equal(calls.length, 0);
  // asked again and confirmed: archive_arena, moving the players as the confirm said
  await box.button("Discard skyhall…").click();
  await box.button("Discard skyhall").click();
  assert.deepEqual(calls, [{ op: "archive_arena", args: { name: "skyhall", move_players: true } }]);
  assert.match(box.textContent, /skyhall is closed\. Nothing was deleted: you can reopen it here\./);
  assert.deepEqual(done, [archived.data.ok.arena]);
  assert.equal(box.button("Discard skyhall…").disabled, true, "not offered twice");
});

test("a refused discard says why, and the arena stays as it was", async () => {
  const limit = { ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "limit_reached", limit: "per_minute" } } };
  const { sec, kit, done } = discardKit({ archive_arena: limit });
  const box = showDiscard(sec, "skyhall", { ...kit, players: null });
  await box.button("Discard skyhall…").click();
  assert.match(box.textContent, /Anyone in it is moved to the zone's main arena\./);
  await box.button("Discard skyhall").click();
  assert.match(box.textContent, /Try again in a minute/);
  assert.deepEqual(done, []);
  assert.equal(box.button("Discard skyhall…").disabled, false, "it can be tried again");
});

test("Reopen sends revive_arena and says so; a refusal says why", async () => {
  const { sec, kit, calls, done } = discardKit({ revive_arena: revived });
  const box = showReopen(sec, "skyhall", kit);
  assert.equal(box.dataset.control, "reopen");
  assert.match(box.textContent, /skyhall is closed/);
  await box.button("Reopen skyhall").click();
  assert.deepEqual(calls, [{ op: "revive_arena", args: { name: "skyhall" } }]);
  assert.match(box.textContent, /skyhall is open again\./);
  assert.deepEqual(done, [revived.data.ok.arena]);
  const no = { ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "wrong_state" } } };
  const k2 = discardKit({ revive_arena: no });
  const b2 = showReopen(k2.sec, "skyhall", k2.kit);
  await b2.button("Reopen skyhall").click();
  assert.match(b2.textContent, /skyhall isn't closed now/);
  assert.deepEqual(k2.done, []);
  assert.equal(b2.button("Reopen skyhall").disabled, false);
});
