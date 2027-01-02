// The friends page (/friends/, static/friends.js) against a stand-in site service: the lists,
// asking, answering, removing and withdrawing, each as the line's own pilot name, and what the
// page says signed out, on errors, and about where friends are flying.
import test from "node:test";
import assert from "node:assert/strict";
import { mount, presenceWords, headWords, REFRESH_MS } from "../../static/friends.js";
import { routes, openFriends, settle } from "./friends-dom.mjs";

const ME = { names: [{ name: "Nova", created_at: 1 }] };
const ME2 = { names: [{ name: "Nova", created_at: 1 }, { name: "Star", created_at: 2 }] };
const MAX = { friends: 200, waiting: 25 };
const friend = (name, as = "Nova", extra = {}) => ({ name, as, since: 1800000000, online: null, zone: null, arena: null, ...extra });
const LIST = {
  friends: [friend("Vega")],
  incoming: [{ name: "Lyra", as: "Nova", since: 1800000100 }],
  outgoing: [{ name: "Rigel", as: "Nova", since: 1800000200 }],
  max: MAX,
};
const EMPTY = { friends: [], incoming: [], outgoing: [], max: MAX };

const texts = (ul) => ul.children.map((li) => li.textContent);
const buttonIn = (li, label) => li.querySelectorAll("button").find((b) => b.textContent === label);

test("presence in words: online where, a private arena, offline, and not known", () => {
  assert.deepEqual(presenceWords(friend("V", "N", { online: true, arena: "Duel", zone: { id: "z", name: "Wormhole" } })),
    { label: "Online", kind: "on", where: "in Duel on Wormhole", parts: [["in ", "Duel"], [" on ", "Wormhole"]] });
  assert.deepEqual(presenceWords(friend("V", "N", { online: true })), { label: "Online", kind: "on", where: "in a private arena", parts: [["in a private arena"]] });
  assert.deepEqual(presenceWords(friend("V", "N", { online: false })), { label: "Offline", kind: "off", where: "", parts: [] });
  assert.deepEqual(presenceWords(friend("V")), { label: "Offline or unknown", kind: "unknown", where: "", parts: [] });
});

test("the heading counts friends, and who is online once that is known", () => {
  assert.equal(headWords([]), "Friends");
  assert.equal(headWords([friend("A"), friend("B")]), "Friends (2)");
  assert.equal(headWords([friend("A", "N", { online: true }), friend("B", "N", { online: false })]), "Friends (1 of 2 online)");
});

test("signed out, the page asks to sign in and comes back here", async () => {
  const f = routes({ "GET /api/me/friends": [401, { error: { code: "not_signed_in", message: "" } }], "GET /api/me": [401, {}] });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-signin").hidden, false);
  assert.equal(p.$("#fr-page").hidden, true);
  assert.match(p.$("#fr-signin-link").getAttribute("href") ?? p.$("#fr-signin-link").href, /^\/sign-in\/\?return=https%3A%2F%2Fsubspacefoundation\.com%2Ffriends%2F$/);
  assert.equal(p.$("#fr-state").textContent, "");
});

test("the lists: requests, friends and waiting, each linked to the pilot's page", async () => {
  const f = routes({ "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-page").hidden, false);
  assert.equal(p.$("#fr-state").textContent, "");
  assert.deepEqual(texts(p.$("#fr-incoming")), ["Lyrawants to be friendsAcceptDecline"]);
  assert.equal(p.$("#fr-incoming-sec").hidden, false);
  assert.equal(p.$("#fr-friends-h").textContent, "Friends (1)");
  assert.deepEqual(texts(p.$("#fr-friends")), ["Offline or unknownVegaRemove"]);
  assert.equal(p.$("#fr-friends").children[0].querySelector(".fr-badge").dataset.kind, "unknown");
  assert.equal(p.$("#fr-presence").hidden, false, "says why everyone reads as unknown");
  assert.equal(p.$("#fr-none").hidden, true);
  assert.deepEqual(texts(p.$("#fr-outgoing")), ["RigelWithdraw"]);
  assert.equal(p.$("#fr-outgoing-sec").hidden, false);
  const links = p.root.querySelectorAll(".fr-name").map((a) => a.href);
  assert.deepEqual(links, ["/pilot/?name=Lyra", "/pilot/?name=Vega", "/pilot/?name=Rigel"]);
  assert.equal(p.$("#fr-limits").textContent, "Up to 200 friends, and 25 requests waiting for an answer, over all your names.");
  assert.equal(p.$("#fr-as-wrap").hidden, true, "one name: nothing to choose");
});

test("no friends: the empty note, no presence note, and the empty sections hidden", async () => {
  const f = routes({ "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-none").hidden, false);
  assert.equal(p.$("#fr-presence").hidden, true);
  assert.equal(p.$("#fr-incoming-sec").hidden, true);
  assert.equal(p.$("#fr-outgoing-sec").hidden, true);
  assert.equal(p.$("#fr-friends-h").textContent, "Friends");
});

test("once the service says where friends are, the page shows it", async () => {
  const list = { ...EMPTY, friends: [friend("Vega", "Nova", { online: true, arena: "Duel", zone: { id: "w", name: "Wormhole" } }), friend("Lyra", "Nova", { online: false })] };
  const f = routes({ "GET /api/me/friends": [200, list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-friends-h").textContent, "Friends (1 of 2 online)");
  assert.deepEqual(texts(p.$("#fr-friends")), ["OnlineVegain Duel on WormholeRemove", "OfflineLyraRemove"]);
  assert.equal(p.$("#fr-presence").hidden, true);
});

test("with two names, each line says which, and asking sends the name chosen", async () => {
  const list = { ...LIST, friends: [friend("Vega", "Star")] };
  const f = routes({
    "GET /api/me/friends": [200, list], "GET /api/me": [200, ME2],
    "POST /api/me/friends": [200, (b) => ({ message: `Asked ${b.name} to be friends.`, state: "asked", name: b.name, as: b.as, list })],
  });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-as-wrap").hidden, false);
  assert.deepEqual(p.$("#fr-as").children.map((o) => o.value), ["", "Nova", "Star"]);
  assert.equal(p.$("#fr-as").value, "", "no name chosen for you");
  assert.deepEqual(texts(p.$("#fr-friends")), ["Offline or unknownVegaas StarRemove"]);
  assert.deepEqual(texts(p.$("#fr-incoming")), ["Lyrawants to be friendsas NovaAcceptDecline"]);
  p.$("#fr-as").value = "Star";
  p.$("#fr-name").value = " Comet ";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(f.calls.at(-1), { key: "POST /api/me/friends", body: { name: "Comet", as: "Star" } });
  assert.equal(p.$("#fr-msg").textContent, "Asked Comet to be friends.");
  assert.equal(p.$("#fr-msg").dataset.kind, "ok");
  assert.equal(p.$("#fr-name").value, "");
});

test("asking with one name sends that name; a refusal keeps the name and says why", async () => {
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME],
    "POST /api/me/friends": [404, { error: { code: "no_such_pilot", message: "No pilot by that name." } }],
  });
  const p = await openFriends(mount, f);
  p.$("#fr-name").value = "Nobody";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(f.calls.at(-1).body, { name: "Nobody", as: "Nova" });
  assert.equal(p.$("#fr-msg").textContent, "No pilot by that name.");
  assert.equal(p.$("#fr-msg").dataset.kind, "err");
  assert.equal(p.$("#fr-name").value, "Nobody");
});

test("an empty name asks nothing", async () => {
  const f = routes({ "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  const before = f.calls.length;
  p.$("#fr-name").value = "   ";
  await p.$("#fr-add").fire("submit");
  assert.equal(f.calls.length, before);
  assert.equal(p.$("#fr-msg").textContent, "Type a pilot name first.");
});

test("accepting and declining answer as the name that was asked", async () => {
  const after = { ...EMPTY, friends: [friend("Lyra", "Star")] };
  const f = routes({
    "GET /api/me/friends": [200, { ...EMPTY, incoming: [{ name: "Lyra", as: "Star", since: 1 }] }], "GET /api/me": [200, ME2],
    "POST /api/me/friends": [200, { message: "You and Lyra are now friends.", state: "friends", list: after }],
    "DELETE /api/me/friends/Lyra?as=Star": [200, { message: "You turned down Lyra's request.", list: EMPTY }],
  });
  const p = await openFriends(mount, f);
  await buttonIn(p.$("#fr-incoming").children[0], "Accept").click();
  await settle();
  assert.deepEqual(f.calls.at(-1), { key: "POST /api/me/friends", body: { name: "Lyra", as: "Star" } });
  assert.equal(p.$("#fr-msg").textContent, "You and Lyra are now friends.");
  assert.deepEqual(texts(p.$("#fr-friends")), ["Offline or unknownLyraas StarRemove"]);

  const q = await openFriends(mount, f);
  await buttonIn(q.$("#fr-incoming").children[0], "Decline").click();
  await settle();
  assert.equal(f.calls.at(-1).key, "DELETE /api/me/friends/Lyra?as=Star");
  assert.equal(q.$("#fr-msg").textContent, "You turned down Lyra's request.");
  assert.equal(q.$("#fr-incoming-sec").hidden, true);
});

test("removing a friend asks first, and sends nothing when the answer is no", async () => {
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Vega?as=Nova": [200, { message: "You and Vega are no longer friends.", list: { ...LIST, friends: [] } }],
  });
  const no = await openFriends(mount, f, { confirm: () => false });
  const before = f.calls.length;
  await buttonIn(no.$("#fr-friends").children[0], "Remove").click();
  await settle();
  assert.deepEqual(no.asked, ["Remove Vega from your friends?"]);
  assert.equal(f.calls.length, before);

  const yes = await openFriends(mount, f);
  await buttonIn(yes.$("#fr-friends").children[0], "Remove").click();
  await settle();
  assert.equal(f.calls.at(-1).key, "DELETE /api/me/friends/Vega?as=Nova");
  assert.equal(yes.$("#fr-msg").textContent, "You and Vega are no longer friends.");
  assert.equal(yes.$("#fr-none").hidden, false);
});

test("withdrawing a request, with a name that needs escaping in the path", async () => {
  const list = { ...EMPTY, outgoing: [{ name: "Ri gel", as: "Nova", since: 1 }] };
  const f = routes({
    "GET /api/me/friends": [200, list], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Ri%20gel?as=Nova": [200, { message: "Your request to Ri gel is withdrawn.", list: EMPTY }],
  });
  const p = await openFriends(mount, f);
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.equal(f.calls.at(-1).key, "DELETE /api/me/friends/Ri%20gel?as=Nova");
  assert.equal(p.$("#fr-outgoing-sec").hidden, true);
});

test("a refused change says why and reads the list again", async () => {
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME],
    "POST /api/me/friends": [409, { error: { code: "friend_limit", message: "You have 200 friends, the most there can be; remove some first." } }],
  });
  const p = await openFriends(mount, f);
  const reads = f.calls.filter((c) => c.key === "GET /api/me/friends").length;
  await buttonIn(p.$("#fr-incoming").children[0], "Accept").click();
  await settle();
  assert.equal(p.$("#fr-msg").textContent, "You have 200 friends, the most there can be; remove some first.");
  assert.equal(f.calls.filter((c) => c.key === "GET /api/me/friends").length, reads + 1);
});

test("signed out during a change: the sign-in panel", async () => {
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Rigel?as=Nova": [401, { error: { code: "not_signed_in", message: "" } }],
  });
  const p = await openFriends(mount, f);
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.equal(p.$("#fr-signin").hidden, false);
  assert.equal(p.$("#fr-page").hidden, true);
});

test("a failed first read says so, and the page stays hidden", async () => {
  const f = routes({ "GET /api/me/friends": [500, { error: { code: "internal", message: "" } }], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-page").hidden, true);
  assert.equal(p.$("#fr-state").textContent, "Your friends could not be read. Something went wrong on our side. Try again in a minute.");
});

test("the list is read again every 30 seconds while the page is in view, and not while busy or hidden", async () => {
  const f = routes({ "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  assert.equal(p.timers.length, 1);
  assert.equal(p.timers[0].ms, REFRESH_MS);
  assert.equal(REFRESH_MS, 30000);
  const reads = () => f.calls.filter((c) => c.key === "GET /api/me/friends").length;
  const n = reads();
  p.timers[0].fn();
  await settle();
  assert.equal(reads(), n + 1);
  p.doc.hidden = true;
  p.timers[0].fn();
  await settle();
  assert.equal(reads(), n + 1, "not while the tab is hidden");
});

test("buttons wait while a change is on its way, and a second click sends nothing", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const base = routes({ "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME] });
  const f = async (path, init = {}) => {
    if ((init.method || "GET") === "DELETE") {
      base.calls.push({ key: `DELETE ${path}` });
      await gate;
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ message: "Done.", list: EMPTY }) };
    }
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  const w = buttonIn(p.$("#fr-outgoing").children[0], "Withdraw");
  w.click();
  await settle(5);
  assert.equal(w.disabled, true);
  assert.equal(p.$("#fr-ask").disabled, true);
  w.click(); // not awaited: a second change would wait on the first
  await settle(5);
  assert.equal(base.calls.filter((c) => c.key.startsWith("DELETE")).length, 1);
  release();
  await settle();
  assert.equal(p.$("#fr-ask").disabled, false);
});

test("names are text, never markup", async () => {
  const list = { ...EMPTY, friends: [friend("<b>x</b>")] };
  const f = routes({ "GET /api/me/friends": [200, list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  const a = p.$("#fr-friends").children[0].querySelector(".fr-name");
  assert.equal(a.textContent, "<b>x</b>");
  assert.equal(a.children[0].tagName, "BDI");
  assert.equal(a.href, "/pilot/?name=%3Cb%3Ex%3C%2Fb%3E");
});

test("a refresh that cannot read the account keeps its names, and asking still says which", async () => {
  let meOk = true;
  const f = routes({
    "GET /api/me/friends": [200, EMPTY],
    "GET /api/me": [200, ME2],
    "POST /api/me/friends": [200, { message: "Asked.", state: "asked", list: EMPTY }],
  });
  const flaky = async (path, init) => {
    if (path === "/api/me" && !meOk) return { ok: false, status: 429, headers: { get: () => null }, json: async () => ({ error: { code: "rate_limited", message: "" } }) };
    return f(path, init);
  };
  const p = await openFriends(mount, flaky);
  p.$("#fr-as").value = "Star";
  meOk = false;
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-as-wrap").hidden, false);
  assert.equal(p.$("#fr-as").value, "Star");
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(f.calls.at(-1).body, { name: "Comet", as: "Star" });
});

test("the as note keeps its own direction", async () => {
  const list = { ...EMPTY, friends: [friend("Vega", "Star")] };
  const f = routes({ "GET /api/me/friends": [200, list], "GET /api/me": [200, ME2] });
  const p = await openFriends(mount, f);
  const note = p.$("#fr-friends").children[0].querySelector(".fr-as");
  assert.equal(note.textContent, "as Star");
  assert.equal(note.children.find((c) => c.tagName === "BDI").textContent, "Star");
});

test("where a friend is flying keeps each name's own direction", async () => {
  const list = { ...EMPTY, friends: [friend("Vega", "Nova", { online: true, arena: "Duel", zone: { id: "w", name: "Wormhole" } })] };
  const f = routes({ "GET /api/me/friends": [200, list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  const where = p.$("#fr-friends").children[0].querySelector(".fr-dim");
  assert.equal(where.textContent, "in Duel on Wormhole");
  assert.deepEqual(where.children.filter((c) => c.tagName === "BDI").map((c) => c.textContent), ["Duel", "Wormhole"]);
});

test("no refresh while a change is on its way", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const base = routes({ "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME] });
  const f = async (path, init = {}) => {
    if ((init.method || "GET") === "DELETE") { await gate; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ message: "Done.", list: EMPTY }) }; }
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  const reads = () => base.calls.filter((c) => c.key === "GET /api/me/friends").length;
  buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle(5);
  const n = reads();
  p.timers[0].fn();
  await settle(5);
  assert.equal(reads(), n, "not while busy");
  release();
  await settle();
});

test("a slow read that a change overtook does not put the old list back", async () => {
  let slow = false, release;
  const gate = new Promise((r) => { release = r; });
  const base = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Rigel?as=Nova": [200, { message: "Your request to Rigel is withdrawn.", list: { ...LIST, outgoing: [] } }],
  });
  const f = async (path, init = {}) => {
    if (slow && path === "/api/me/friends" && (init.method || "GET") === "GET") await gate;
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  slow = true;
  p.timers[0].fn(); // a refresh starts and waits
  await settle(5);
  slow = false;
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.equal(p.$("#fr-outgoing-sec").hidden, true);
  release(); // the old read answers now, with Rigel still waiting
  await settle();
  assert.equal(p.$("#fr-outgoing-sec").hidden, true, "the stale read is dropped");
});

test("an ask whose answer has no list reads the list again", async () => {
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME],
    "POST /api/me/friends": [200, { message: "Asked Comet to be friends.", state: "asked" }],
  });
  const p = await openFriends(mount, f);
  const reads = () => f.calls.filter((c) => c.key === "GET /api/me/friends").length;
  const n = reads();
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.equal(reads(), n + 1);
});

test("a failed first read is tried again on the timer; signed out is not", async () => {
  let fail = true;
  const f = routes({ "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME] });
  const flaky = async (path, init) => (fail && path === "/api/me/friends"
    ? { ok: false, status: 500, headers: { get: () => null }, json: async () => ({ error: { code: "internal", message: "" } }) }
    : f(path, init));
  const p = await openFriends(mount, flaky);
  assert.equal(p.$("#fr-page").hidden, true);
  fail = false;
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-page").hidden, false);
  assert.equal(p.$("#fr-state").textContent, "");

  const out = routes({ "GET /api/me/friends": [401, {}], "GET /api/me": [401, {}] });
  const q = await openFriends(mount, out);
  const n = out.calls.length;
  q.timers[0].fn();
  await settle();
  assert.equal(out.calls.length, n, "nothing read while signed out");
});

test("after a change, keyboard focus moves to the answer", async () => {
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Rigel?as=Nova": [200, { message: "Your request to Rigel is withdrawn.", list: EMPTY }],
  });
  const p = await openFriends(mount, f);
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.ok(p.doc.activeElement === p.$("#fr-msg"));
});

// A fetch whose /api/me fails until `state.me` is set; everything else from `table`.
function meFails(table, state) {
  const f = routes(table);
  const g = async (path, init) => (path === "/api/me" && !state.me
    ? { ok: false, status: 500, headers: { get: () => null }, json: async () => ({ error: { code: "internal", message: "" } }) }
    : f(path, init));
  g.calls = f.calls;
  return g;
}

test("before the account's names are known, asking reads them first; with two it sends nothing", async () => {
  const state = { me: false };
  const f = meFails({
    "GET /api/me/friends": [200, { ...EMPTY, friends: [friend("Vega", "Star")] }], "GET /api/me": [200, ME2],
    "POST /api/me/friends": [200, { message: "Asked.", state: "asked", list: EMPTY }],
  }, state);
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-as-wrap").hidden, true, "names not known yet");
  state.me = true;
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.ok(!f.calls.some((c) => c.key === "POST /api/me/friends"), "nothing sent");
  assert.equal(p.$("#fr-msg").textContent, "Choose which of your names asks, then ask again.");
  assert.equal(p.$("#fr-msg").dataset.kind, "info");
  assert.equal(p.$("#fr-as-wrap").hidden, false);
  assert.ok(p.doc.activeElement === p.$("#fr-as"));
  assert.deepEqual(texts(p.$("#fr-friends")), ["Offline or unknownVegaas StarRemove"], "lines gain their as notes");
  p.$("#fr-as").value = "Star";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(f.calls.at(-1), { key: "POST /api/me/friends", body: { name: "Comet", as: "Star" } });
});

test("before the account's names are known, one name asks once they are read", async () => {
  const state = { me: false };
  const f = meFails({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME],
    "POST /api/me/friends": [200, { message: "Asked Comet to be friends.", state: "asked", list: EMPTY }],
  }, state);
  const p = await openFriends(mount, f);
  state.me = true;
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(f.calls.at(-1), { key: "POST /api/me/friends", body: { name: "Comet", as: "Nova" } });
  assert.equal(p.$("#fr-msg").textContent, "Asked Comet to be friends.");
  assert.ok(p.doc.activeElement === p.$("#fr-msg"), "focus moves to the answer");
});

test("if the account's names still cannot be read, asking sends nothing and says why", async () => {
  const f = meFails({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME2],
    "POST /api/me/friends": [200, { message: "Asked.", state: "asked", list: EMPTY }],
  }, { me: false });
  const p = await openFriends(mount, f);
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.ok(!f.calls.some((c) => c.key === "POST /api/me/friends"));
  assert.match(p.$("#fr-msg").textContent, /^Your pilot names could not be read, so nothing was sent\./);
  assert.ok(p.doc.activeElement === p.$("#fr-name"));
  assert.equal(p.$("#fr-ask").disabled, false);
});

test("a change whose answer has no words still moves focus to the answer", async () => {
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Rigel?as=Nova": [200, { list: EMPTY }],
  });
  const p = await openFriends(mount, f);
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.equal(p.$("#fr-msg").textContent, "Done.");
  assert.ok(p.doc.activeElement === p.$("#fr-msg"));
});

test("no ask ever leaves out which name asks", async () => {
  const bodies = [];
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME],
    "POST /api/me/friends": [200, (b) => { bodies.push(b); return { message: "Asked.", state: "asked", list: EMPTY }; }],
  });
  const p = await openFriends(mount, f);
  for (const n of ["Comet", "Rigel"]) {
    p.$("#fr-name").value = n;
    await p.$("#fr-add").fire("submit");
    await settle();
  }
  assert.equal(bodies.length, 2);
  for (const b of bodies) assert.equal(b.as, "Nova");
});

test("signed out while the account's names are read for an ask: the sign-in panel, nothing sent", async () => {
  const state = { me: false };
  const f = meFails({ "GET /api/me/friends": [200, EMPTY], "GET /api/me": [401, {}] }, state);
  const p = await openFriends(mount, f);
  state.me = true;
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.equal(p.$("#fr-signin").hidden, false);
  assert.ok(!f.calls.some((c) => c.key === "POST /api/me/friends"));
});

test("Ask waits while the account's names are read", async () => {
  let release, reading = false;
  const gate = new Promise((r) => { release = r; });
  const base = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME],
    "POST /api/me/friends": [200, { message: "Asked.", state: "asked", list: EMPTY }],
  });
  const f = async (path, init) => {
    if (path === "/api/me") {
      if (!reading) return { ok: false, status: 500, headers: { get: () => null }, json: async () => ({ error: { code: "internal", message: "" } }) };
      await gate;
    }
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  reading = true;
  p.$("#fr-name").value = "Comet";
  p.$("#fr-add").fire("submit");
  await settle(5);
  assert.equal(p.$("#fr-ask").disabled, true);
  p.$("#fr-add").fire("submit"); // a second press while reading sends nothing more
  await settle(5);
  release();
  await settle();
  assert.equal(base.calls.filter((c) => c.key === "POST /api/me/friends").length, 1);
  assert.equal(p.$("#fr-ask").disabled, false);
});

test("a quiet refresh keeps keyboard focus where it was", async () => {
  const f = routes({ "GET /api/me/friends": [200, LIST], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  const remove = buttonIn(p.$("#fr-friends").children[0], "Remove");
  remove.focus();
  p.timers[0].fn();
  await settle();
  assert.ok(p.doc.activeElement === remove, "the same button, not redrawn");
  assert.equal(buttonIn(p.$("#fr-friends").children[0], "Remove"), remove);
});

test("a refresh that changes the list puts focus back on the same line's button", async () => {
  let list = LIST;
  const f = routes({ "GET /api/me/friends": [200, () => list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").focus();
  list = { ...LIST, friends: [friend("Altair"), ...LIST.friends] };
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-friends").children.length, 2, "redrawn");
  const now = buttonIn(p.$("#fr-outgoing").children[0], "Withdraw");
  assert.ok(p.doc.activeElement === now);
});

test("a read that lands while a change runs is dropped, so no button comes back to life", async () => {
  let slowRead = false, releaseRead, releaseAct;
  const readGate = new Promise((r) => { releaseRead = r; });
  const actGate = new Promise((r) => { releaseAct = r; });
  const base = routes({ "GET /api/me/friends": [200, () => (slowRead ? { ...LIST, friends: [friend("Altair"), ...LIST.friends] } : LIST)], "GET /api/me": [200, ME] });
  const f = async (path, init = {}) => {
    if (slowRead && path === "/api/me/friends" && (init.method || "GET") === "GET") await readGate;
    if ((init.method || "GET") === "DELETE") {
      await actGate;
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ message: "Done.", list: EMPTY }) };
    }
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  slowRead = true;
  p.timers[0].fn(); // a refresh starts and waits
  await settle(5);
  buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle(5);
  releaseRead(); // the refresh answers while the withdraw is still on its way
  await settle();
  assert.equal(p.$("#fr-friends").children.length, 1, "the late read is not drawn");
  const all = p.root.querySelectorAll("button");
  assert.ok(all.length > 0);
  assert.ok(all.every((b) => b.disabled), "every button still waits");
  releaseAct();
  await settle();
  assert.equal(p.$("#fr-outgoing-sec").hidden, true);
  assert.equal(p.$("#fr-ask").disabled, false);
});

test("with two names nothing is chosen for you, and the choice is kept for the next ask", async () => {
  const bodies = [];
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME2],
    "POST /api/me/friends": [200, (b) => { bodies.push(b); return { message: "Asked.", state: "asked", list: EMPTY }; }],
  });
  const p = await openFriends(mount, f);
  assert.equal(p.$("#fr-as").value, "");
  assert.equal(p.$("#fr-as").children[0].textContent, "Choose a name");
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.equal(bodies.length, 0, "nothing sent before a name is chosen");
  assert.equal(p.$("#fr-msg").textContent, "Choose which of your names asks, then ask again.");
  assert.ok(p.doc.activeElement === p.$("#fr-as"));
  assert.equal(p.$("#fr-ask").disabled, false);
  p.$("#fr-as").value = "Star";
  await p.$("#fr-add").fire("submit");
  await settle();
  p.$("#fr-name").value = "Rigel";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(bodies, [{ name: "Comet", as: "Star" }, { name: "Rigel", as: "Star" }]);
});

test("when the chosen name leaves the account, the page says so and picks no other", async () => {
  let me = ME2;
  const bodies = [];
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, () => me],
    "POST /api/me/friends": [200, (b) => { bodies.push(b); return { message: "Asked.", state: "asked", list: EMPTY }; }],
  });
  const p = await openFriends(mount, f);
  p.$("#fr-as").value = "Star";
  me = { names: [{ name: "Nova", created_at: 1 }, { name: "Orbit", created_at: 3 }] };
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-msg").textContent, "Star is no longer one of your pilot names. Choose which name asks.");
  assert.equal(p.$("#fr-as").value, "");
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.equal(bodies.length, 0);

  p.$("#fr-as").value = "Orbit";
  me = ME;
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-msg").textContent, "Orbit is no longer one of your pilot names. Asks now come from Nova.");
  assert.equal(p.$("#fr-as-wrap").hidden, true);
});

test("focus comes back to the right line when one pilot asked two of your names", async () => {
  let list = { ...EMPTY, incoming: [{ name: "Comet", as: "Nova", since: 1 }, { name: "Comet", as: "Star", since: 2 }] };
  const f = routes({ "GET /api/me/friends": [200, () => list], "GET /api/me": [200, ME2] });
  const p = await openFriends(mount, f);
  buttonIn(p.$("#fr-incoming").children[1], "Decline").focus();
  list = { ...list, friends: [friend("Vega")] };
  p.timers[0].fn();
  await settle();
  const li = p.$("#fr-incoming").children[1];
  assert.equal(li.dataset.as, "Star");
  assert.ok(p.doc.activeElement === buttonIn(li, "Decline"));
});

test("a refresh that changes the list keeps focus on a pilot link too", async () => {
  let list = LIST;
  const f = routes({ "GET /api/me/friends": [200, () => list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  p.$("#fr-friends").children[0].querySelector(".fr-name").focus();
  list = { ...LIST, incoming: [...LIST.incoming, { name: "Altair", as: "Nova", since: 9 }] };
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-incoming").children.length, 2, "redrawn");
  assert.ok(p.doc.activeElement === p.$("#fr-friends").children[0].querySelector(".fr-name"));
});

test("when the focused line leaves, focus goes to the line in its place, then the heading", async () => {
  let list = { ...EMPTY, outgoing: [{ name: "Rigel", as: "Nova", since: 1 }, { name: "Orion", as: "Nova", since: 2 }] };
  const f = routes({ "GET /api/me/friends": [200, () => list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").focus();
  list = { ...EMPTY, outgoing: [{ name: "Orion", as: "Nova", since: 2 }] }; // Rigel answered elsewhere
  p.timers[0].fn();
  await settle();
  assert.ok(p.doc.activeElement === buttonIn(p.$("#fr-outgoing").children[0], "Withdraw"), "Orion's Withdraw");
  list = { ...EMPTY, friends: [friend("Orion")] }; // and Orion said yes
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-outgoing-sec").hidden, true);
  assert.ok(p.doc.activeElement === p.$("#fr-friends-h"), "the friends heading");
});

test("the name-left notice is added to an error just shown, not put in its place", async () => {
  let me = ME2;
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, () => me],
    "DELETE /api/me/friends/Rigel?as=Nova": [404, { error: { code: "not_your_name", message: "This account does not hold that pilot name." } }],
  });
  const p = await openFriends(mount, f);
  p.$("#fr-as").value = "Star";
  me = { names: [{ name: "Nova", created_at: 1 }, { name: "Orbit", created_at: 3 }] };
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.equal(p.$("#fr-msg").textContent,
    "This account does not hold that pilot name. Star is no longer one of your pilot names. Choose which name asks.");
  assert.equal(p.$("#fr-msg").dataset.kind, "err");
});

test("on its own the name-left notice is guidance, not an error, even after an old error", async () => {
  let me = ME2;
  const f = routes({ "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, () => me] });
  const p = await openFriends(mount, f);
  p.$("#fr-as").value = "Star";
  await p.$("#fr-add").fire("submit"); // "Type a pilot name first."
  assert.equal(p.$("#fr-msg").dataset.kind, "err");
  me = { names: [{ name: "Nova", created_at: 1 }, { name: "Orbit", created_at: 3 }] };
  p.timers[0].fn();
  await settle();
  assert.equal(p.$("#fr-msg").dataset.kind, "info");
});

test("when the last line leaves, focus goes to the new last line", async () => {
  let list = { ...EMPTY, outgoing: [{ name: "Rigel", as: "Nova", since: 1 }, { name: "Orion", as: "Nova", since: 2 }] };
  const f = routes({ "GET /api/me/friends": [200, () => list], "GET /api/me": [200, ME] });
  const p = await openFriends(mount, f);
  buttonIn(p.$("#fr-outgoing").children[1], "Withdraw").focus();
  list = { ...EMPTY, outgoing: [{ name: "Rigel", as: "Nova", since: 1 }] };
  p.timers[0].fn();
  await settle();
  assert.ok(p.doc.activeElement === buttonIn(p.$("#fr-outgoing").children[0], "Withdraw"), "Rigel's Withdraw");
});

test("a change's own answer stays when its follow-up read finds the chosen name gone", async () => {
  let me = ME2;
  const f = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, () => me],
    "DELETE /api/me/friends/Rigel?as=Nova": [200, { message: "Your request to Rigel is withdrawn." }],
  });
  const p = await openFriends(mount, f);
  p.$("#fr-as").value = "Star";
  me = { names: [{ name: "Nova", created_at: 1 }, { name: "Orbit", created_at: 3 }] };
  await buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle();
  assert.equal(p.$("#fr-msg").textContent,
    "Your request to Rigel is withdrawn. Star is no longer one of your pilot names. Choose which name asks.");
  assert.equal(p.$("#fr-msg").dataset.kind, "ok");
});

test("an ask's own answer stays when its follow-up read finds the chosen name gone", async () => {
  let me = ME2;
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, () => me],
    "POST /api/me/friends": [200, () => { me = { names: [{ name: "Nova", created_at: 1 }, { name: "Orbit", created_at: 3 }] }; return { message: "Asked Comet to be friends.", state: "asked" }; }],
  });
  const p = await openFriends(mount, f);
  p.$("#fr-as").value = "Star";
  p.$("#fr-name").value = "Comet";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.equal(p.$("#fr-msg").textContent,
    "Asked Comet to be friends. Star is no longer one of your pilot names. Choose which name asks.");
  assert.equal(p.$("#fr-msg").dataset.kind, "ok");
});

test("the notice joins a change's answer only while that answer still shows", async () => {
  let me = ME2, release;
  const gate = new Promise((r) => { release = r; });
  const base = routes({
    "GET /api/me/friends": [200, LIST], "GET /api/me": [200, () => me],
    "DELETE /api/me/friends/Rigel?as=Nova": [200, { message: "Your request to Rigel is withdrawn." }],
  });
  let hold = false;
  const f = async (path, init = {}) => {
    if (hold && path === "/api/me/friends" && (init.method || "GET") === "GET") await gate;
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  p.$("#fr-as").value = "Star";
  me = { names: [{ name: "Nova", created_at: 1 }, { name: "Orbit", created_at: 3 }] };
  hold = true;
  buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click();
  await settle(5); // the withdraw has answered; its follow-up read waits
  p.$("#fr-name").value = "";
  await p.$("#fr-add").fire("submit"); // "Type a pilot name first." meanwhile
  release();
  await settle();
  assert.equal(p.$("#fr-msg").textContent, "Star is no longer one of your pilot names. Choose which name asks.");
  assert.equal(p.$("#fr-msg").dataset.kind, "info");
});

test("a read dropped while an ask ran is read again once that ask is refused", async () => {
  let gated = false, releaseRead, releasePost;
  const readGate = new Promise((r) => { releaseRead = r; });
  const postGate = new Promise((r) => { releasePost = r; });
  const NEWER = { ...LIST, friends: [friend("Altair"), ...LIST.friends] };
  const base = routes({
    "GET /api/me/friends": [200, () => (gated ? NEWER : LIST)], "GET /api/me": [200, ME],
    "DELETE /api/me/friends/Rigel?as=Nova": [409, { error: { code: "not_friends", message: "Nothing between you and Rigel." } }],
    "POST /api/me/friends": [409, { error: { code: "request_limit", message: "Too many requests waiting." } }],
  });
  let slow = 0;
  const f = async (path, init = {}) => {
    const m = init.method || "GET";
    if (gated && path === "/api/me/friends" && m === "GET" && slow++ === 0) await readGate;
    if (m === "POST") await postGate;
    return base(path, init);
  };
  const p = await openFriends(mount, f);
  gated = true;
  buttonIn(p.$("#fr-outgoing").children[0], "Withdraw").click(); // refused: its read waits
  await settle(10);
  p.$("#fr-name").value = "Deneb";
  p.$("#fr-add").fire("submit"); // an ask on its way
  await settle(10);
  releaseRead(); // the withdraw's read lands while the ask runs: dropped
  await settle(10);
  assert.equal(p.$("#fr-friends").children.length, 1, "not drawn while the ask runs");
  releasePost(); // the ask is refused, with no list
  await settle();
  assert.equal(p.$("#fr-msg").textContent, "Too many requests waiting.");
  assert.deepEqual(texts(p.$("#fr-friends")).map((t) => t.includes("Altair")), [true, false], "the list is read again");
  assert.equal(p.$("#fr-name").value, "Deneb");
});

test("a refused ask with no read dropped reads nothing more", async () => {
  const f = routes({
    "GET /api/me/friends": [200, EMPTY], "GET /api/me": [200, ME],
    "POST /api/me/friends": [409, { error: { code: "request_limit", message: "Too many." } }],
  });
  const p = await openFriends(mount, f);
  const before = f.calls.length;
  p.$("#fr-name").value = "Deneb";
  await p.$("#fr-add").fire("submit");
  await settle();
  assert.deepEqual(f.calls.slice(before).map((c) => c.key), ["POST /api/me/friends"]);
});
