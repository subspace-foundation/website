// Unit tests for the inbox page (static/inbox.js). Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, stampWords, threadPath, noteHref, SAID } from "../../static/inbox.js";
import { openInbox, routes, settle } from "./inbox-dom.mjs";

const NOW = 1_800_000_600; // the tests' clock, in seconds
/** When the tests' messages were written, as a message says it. */
const AT = stampWords(NOW - 7300, NOW * 1000);

const me = (...names) => [200, { names: names.map((name) => ({ name, created_at: 1 })) }];
const note = (o) => ({ id: 12, kind: "mention", to: "Nova", actor: "Vega", actor_linked: true, wall: "Lyra",
  thread: 9, text: "hi @Nova", created_at: NOW - 30, read: false, ...o });
const conv = (o) => ({ id: 31, with: "Rigel", as: "Nova", linked: true, last: "See you", at: NOW - 7200,
  from_me: false, unread: 1, ...o });
const inbox = (o = {}) => [200, { counts: { notes: 1, messages: 1, latest: 12 }, notes: [note()], conversations: [conv()], ...o }];
const msg = (o) => ({ id: 30, from: "Nova", to: "Rigel", text: "Around tonight?", created_at: NOW - 7300, mine: true, ...o });
const thread = (o = {}) => [200, { with: "Rigel", as: "Nova", linked: true, more: false,
  messages: [msg(), msg({ id: 31, from: "Rigel", to: "Nova", text: "See you", mine: false })], ...o }];

const base = (o = {}) => ({
  "GET /api/me": me("Nova"),
  "GET /api/me/inbox": inbox(),
  "GET /api/me/messages?message=31": thread(),
  ...o,
});
const texts = (list) => Array.from(list.children).map((li) => li.textContent);
const keys = (f) => f.calls.map((c) => c.key);

test("words and paths", () => {
  assert.equal(threadPath({ message: 31 }), "/api/me/messages?message=31");
  assert.equal(threadPath({ with: "Iron Kite", as: "Nova" }, 30), "/api/me/messages?with=Iron+Kite&as=Nova&before=30");
  assert.equal(noteHref(note()), "/pilot/?name=Lyra#post-12");
  assert.equal(noteHref(note({ wall: "Iron Kite", id: 7 })), "/pilot/?name=Iron%20Kite#post-7");
  assert.deepEqual(Object.keys(SAID), ["reply", "mention", "wall"]);
  // a message: how long ago within the hour, then its date and time of day, with the year when older
  assert.equal(stampWords(NOW - 10, NOW * 1000), "just now");
  assert.equal(stampWords(NOW - 300, NOW * 1000), "5 min ago");
  const day = Date.UTC(2027, 0, 5, 15, 4) / 1000, now = Date.UTC(2027, 0, 9) ;
  const local = (o) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...o }).format(new Date(day * 1000));
  assert.equal(stampWords(day, now, "en-US"), local({}));
  assert.match(stampWords(day, now, "en-US"), /^Jan \d+, \d+:\d\d\s[AP]M$/, "the date and the time of day");
  // the year goes by the pilot's own calendar: late on 31 Dec to just after midnight
  const eve = new Date(2026, 11, 31, 22, 0).getTime() / 1000, after = new Date(2027, 0, 1, 0, 30).getTime();
  assert.match(stampWords(eve, after, "en-US"), /^Dec 31, 2026, 10:00\s?PM$/);
  assert.equal(stampWords(day, Date.UTC(2028, 1, 1), "en-US"), local({ year: "numeric" }));
  assert.match(stampWords(day, Date.UTC(2028, 1, 1), "en-US"), /2027/);
  assert.match(stampWords(NOW - 7300, NOW * 1000, "en-US"), /:\d\d\s[AP]M$/, "two hours ago has its time too");
});

test("signed out, it asks to sign in and comes back here", async () => {
  const f = routes({ "GET /api/me": [401, { error: { code: "not_signed_in", message: "" } }], "GET /api/me/inbox": [401, {}] });
  const { $ } = await openInbox(mount, f);
  assert.equal($("#ib-page").hidden, true);
  assert.equal($("#ib-signin").hidden, false);
  assert.equal($("#ib-signin-link").href, "/sign-in/?return=" + encodeURIComponent("https://subspacefoundation.com/inbox/"));
});

test("a service that can't answer says so and shows nothing", async () => {
  const f = routes(base({ "GET /api/me/inbox": [503, { error: { code: "internal", message: "" } }] }));
  const { $ } = await openInbox(mount, f);
  assert.equal($("#ib-page").hidden, true);
  assert.notEqual($("#ib-state").textContent, "");
  assert.notEqual($("#ib-state").textContent, "Loading…");
});

test("lists conversations and notes, with counts, and names as text", async () => {
  const f = routes(base({ "GET /api/me/inbox": inbox({
    notes: [note(), note({ id: 11, kind: "reply", actor: "<b>x</b>", wall: "Nova", read: true, text: "<i>yo</i>" }),
      note({ id: 10, kind: "wall", actor: "Lyra", wall: "Nova" })],
  }) }));
  const { $ } = await openInbox(mount, f);
  assert.equal($("#ib-page").hidden, false);
  assert.equal($("#ib-msgcount").textContent, "1");
  assert.equal($("#ib-notecount").textContent, "1");
  // a conversation two hours old: its date and time of day, as its messages have them
  const at = $("#ib-convlist").children[0].querySelector(".ib-time").textContent;
  assert.equal(at, stampWords(NOW - 7200, NOW * 1000));
  assert.doesNotMatch(at, /ago/);
  assert.deepEqual(texts($("#ib-convlist")), [`Rigel${at}See you1`]);
  assert.deepEqual(texts($("#ib-notelist")), [
    "Vega mentioned you on Lyra's wallhi @Nova".replace("wallhi", "walljust nowhi"),
    "<b>x</b> replied in your thread on your walljust now<i>yo</i>",
    "Lyra wrote on your walljust nowhi @Nova",
  ]);
  const links = Array.from($("#ib-notelist").children).map((li) => li.children[0]);
  assert.deepEqual(links.map((a) => a.href), ["/pilot/?name=Lyra#post-12", "/pilot/?name=Nova#post-11", "/pilot/?name=Nova#post-10"]);
  assert.deepEqual(Array.from($("#ib-notelist").children).map((li) => li.className), ["ib-note unread", "ib-note", "ib-note unread"]);
  // names keep their own direction, and message text its own
  const head = links[1].children[0];
  assert.equal(head.children[0].children[0].tagName, "BDI");
  assert.equal(links[1].children[2].getAttribute("dir"), "auto");
  // one name: no "to" or "as" anywhere
  assert.doesNotMatch(texts($("#ib-notelist")).join(), /· to/);
  assert.equal($("#ib-convnone").hidden, true);
  assert.equal($("#ib-notenone").hidden, true);
});

test("with two names or more, notes and conversations say which name", async () => {
  const f = routes(base({ "GET /api/me": me("Nova", "Star"),
    "GET /api/me/inbox": inbox({ notes: [note({ to: "Star" })], conversations: [conv({ as: "Star", linked: false, from_me: true, unread: 0 })] }) }));
  const { $ } = await openInbox(mount, f);
  assert.match(texts($("#ib-notelist"))[0], /· to Star/);
  const at = stampWords(NOW - 7200, NOW * 1000);
  assert.deepEqual(texts($("#ib-convlist")), [`Rigel (takes no messages) as Star${at}You: See you`]);
});

test("an empty inbox says how to start", async () => {
  const f = routes(base({ "GET /api/me/inbox": inbox({ counts: { notes: 0, messages: 0, latest: 0 }, notes: [], conversations: [] }) }));
  const { $ } = await openInbox(mount, f);
  assert.equal($("#ib-convnone").hidden, false);
  assert.equal($("#ib-notenone").hidden, false);
  assert.equal($("#ib-msgcount").hidden, true);
});

test("the notes tab marks them read up to the newest shown, and only when some are unread", async () => {
  const f = routes(base({ "POST /api/me/inbox/read": [200, { notes: 0, messages: 1, latest: 12 }] }));
  const { $, root, win, loc } = await openInbox(mount, f, { hash: "#notes" });
  assert.equal($("#ib-notes").hidden, false);
  assert.equal($("#ib-messages").hidden, true);
  const read = f.calls.filter((c) => c.key === "POST /api/me/inbox/read");
  assert.deepEqual(read.map((c) => c.body), [{ upto: 12 }]);
  assert.equal($("#ib-notecount").hidden, true);
  assert.ok(win.checks >= 1, "the header hears of it");
  assert.equal(loc.replaced, "/inbox/#notes");
  // back and forth: nothing more to mark
  const tabs = Array.from(root.querySelectorAll(".ib-tab"));
  await tabs[0].click();
  await tabs[1].click();
  await settle();
  assert.equal(f.calls.filter((c) => c.key === "POST /api/me/inbox/read").length, 1);
});

test("arrow keys move between the tabs", async () => {
  const f = routes(base({ "POST /api/me/inbox/read": [200, { notes: 0, messages: 1, latest: 12 }] }));
  const { root, doc, $ } = await openInbox(mount, f);
  const [msgs, notes] = Array.from(root.querySelectorAll(".ib-tab"));
  await msgs.fire("keydown", { key: "ArrowRight" });
  assert.equal(notes.getAttribute("aria-selected"), "true");
  assert.equal(notes.getAttribute("tabindex"), "0");
  assert.equal(msgs.getAttribute("tabindex"), "-1");
  assert.ok(doc.activeElement === notes);
  assert.equal($("#ib-notes").hidden, false);
});

test("opening a conversation shows it, says who it's with and reads the inbox again", async () => {
  const f = routes(base());
  const { $, doc, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  assert.ok(keys(f).includes("GET /api/me/messages?message=31"));
  assert.equal($("#ib-with").textContent, "Rigel");
  assert.equal($("#ib-profile").hidden, false);
  assert.equal($("#ib-profile").href, "/pilot/?name=Rigel");
  assert.equal($("#ib-compose").hidden, false);
  assert.equal($("#ib-as-note").hidden, true, "one name: nothing to say");
  assert.deepEqual(texts($("#ib-msglist")), ["Around tonight?" + AT, "See you" + AT]);
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.className), ["ib-dm mine", "ib-dm"]);
  assert.ok(doc.activeElement === $("#ib-text"));
  assert.equal(keys(f).filter((k) => k === "GET /api/me/inbox").length, 2, "read again: it is read now");
  assert.ok(win.checks >= 1);
  const open = Array.from($("#ib-convlist").children)[0].children[0];
  assert.match(open.className, /current/);
});

test("with two names the open conversation says which one writes", async () => {
  const f = routes(base({ "GET /api/me": me("Nova", "Star") }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  assert.equal($("#ib-as-note").hidden, false);
  assert.equal($("#ib-as-note").textContent, "You write as Nova.");
});

test("a pilot who let the name go: readable, unlinked, and nothing to write in", async () => {
  const f = routes(base({ "GET /api/me/messages?message=31": thread({ linked: false }) }));
  const { $, doc } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-profile").hidden, true);
  assert.equal($("#ib-gone").hidden, false);
  assert.match($("#ib-gone").textContent, /^Rigel takes no new messages/);
  assert.ok(doc.activeElement === $("#ib-with"));
});

test("sending: the conversation's own names, the message added, the box emptied", async () => {
  const sent = msg({ id: 40, text: "On my way" });
  const f = routes(base({ "POST /api/me/messages": [200, { message: "Sent to Rigel.", sent }] }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "  On my way ";
  await $("#ib-compose").fire("submit");
  await settle();
  const post = f.calls.find((c) => c.key === "POST /api/me/messages");
  assert.deepEqual(post.body, { to: "Rigel", as: "Nova", text: "On my way" });
  assert.equal($("#ib-text").value, "");
  assert.equal(texts($("#ib-msglist")).at(-1), "On my way" + AT);
  assert.equal($("#ib-msg").textContent, "");
});

test("what is typed while a message goes stays in the box, and waits its turn", async () => {
  let answer;
  const f = routes(base({ "POST /api/me/messages": () => new Promise((r) => { answer = r; }) }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "first";
  const going = $("#ib-compose").fire("submit");
  await settle();
  $("#ib-text").value = "second";
  await $("#ib-text").fire("keydown", { key: "Enter" });
  assert.equal(f.calls.filter((c) => c.key === "POST /api/me/messages").length, 1, "one at a time");
  answer([200, { sent: msg({ id: 43, text: "first" }) }]);
  await going;
  await settle();
  assert.equal($("#ib-text").value, "second");
});

test("Enter sends and Shift+Enter doesn't; an empty box sends nothing", async () => {
  const f = routes(base({ "POST /api/me/messages": [200, { sent: msg({ id: 41, text: "x" }) }] }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  let stopped = false;
  $("#ib-text").value = "x";
  await $("#ib-text").fire("keydown", { key: "Enter", shiftKey: true, preventDefault() { stopped = true; } });
  assert.equal(stopped, false);
  assert.equal(f.calls.filter((c) => c.key === "POST /api/me/messages").length, 0);
  $("#ib-text").value = "   ";
  await $("#ib-text").fire("keydown", { key: "Enter" });
  await settle();
  assert.equal(f.calls.filter((c) => c.key === "POST /api/me/messages").length, 0);
  assert.equal($("#ib-msg").textContent, "Write something first.");
  $("#ib-text").value = "x";
  await $("#ib-text").fire("keydown", { key: "Enter" });
  await settle();
  assert.equal(f.calls.filter((c) => c.key === "POST /api/me/messages").length, 1);
});

test("Enter in an open list of names picks the name and sends nothing; Ctrl+Enter sends", async () => {
  const f = routes(base({ "GET /api/names?q=Ve": [200, { names: ["Vega"] }],
    "POST /api/me/messages": [200, { sent: msg({ id: 42, text: "hi @Ve" }) }] }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const posts = () => f.calls.filter((c) => c.key === "POST /api/me/messages").length;
  await $("#ib-text").type_("hi @Ve");
  await settle();
  // the browser runs every keydown listener with one event: preventDefault marks it
  const enter = (o = {}) => { const e = { key: "Enter", ...o, defaultPrevented: false, preventDefault() { e.defaultPrevented = true; }, stopPropagation() {} }; return e; };
  await $("#ib-text").fire("keydown", enter());
  await settle();
  assert.equal(posts(), 0);
  assert.equal($("#ib-text").value, "hi @Vega ");
  await $("#ib-text").type_("hi @Ve");
  await settle();
  await $("#ib-text").fire("keydown", enter({ ctrlKey: true }));
  await settle();
  assert.equal(posts(), 1);
});

test("a refused message says why in the service's words and keeps the text", async () => {
  const f = routes(base({ "POST /api/me/messages": [429, { error: { code: "message_limit", message: "Slow down a little: one message every 2 seconds." } }] }));
  const { $, doc } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "again";
  await $("#ib-compose").fire("submit");
  await settle();
  assert.equal($("#ib-msg").textContent, "Not sent to Rigel. Slow down a little: one message every 2 seconds.");
  assert.equal($("#ib-text").value, "again");
  assert.ok(doc.activeElement === $("#ib-msg"));
  assert.equal($("#ib-send").disabled, false);
});

test("signed out while sending: the sign-in shows", async () => {
  const f = routes(base({ "POST /api/me/messages": [401, { error: { code: "not_signed_in", message: "" } }] }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "hi";
  await $("#ib-compose").fire("submit");
  assert.equal($("#ib-signin").hidden, false);
});

test("a new message with two names: no name is picked for you", async () => {
  const f = routes(base({ "GET /api/me": me("Nova", "Star"),
    "GET /api/me/messages?with=Vega&as=Star": thread({ with: "Vega", as: "Star", messages: [] }) }));
  const { $, doc } = await openInbox(mount, f);
  await $("#ib-new").click();
  assert.equal($("#ib-to").hidden, false);
  assert.equal($("#ib-as-wrap").hidden, false);
  assert.deepEqual(Array.from($("#ib-as").children).map((o) => [o.value, o.textContent]), [["", "Choose a name"], ["Nova", "Nova"], ["Star", "Star"]]);
  assert.equal($("#ib-as").value, "");
  assert.ok(doc.activeElement === $("#ib-to-name"));
  await $("#ib-to").fire("submit");
  assert.equal($("#ib-msg").textContent, "Type the pilot name to write to.");
  $("#ib-to-name").value = " Vega ";
  const before = f.calls.length;
  await $("#ib-to").fire("submit");
  assert.equal(f.calls.length, before, "nothing sent without a name chosen");
  assert.equal($("#ib-msg").textContent, "Choose which of your names to write as.");
  assert.ok(doc.activeElement === $("#ib-as"));
  $("#ib-as").value = "Star";
  await $("#ib-to").fire("submit");
  await settle();
  assert.ok(keys(f).includes("GET /api/me/messages?with=Vega&as=Star"));
  assert.equal($("#ib-to").hidden, true);
  assert.equal($("#ib-empty").hidden, false);
  assert.equal($("#ib-empty").textContent, "No messages with Vega yet. Say hello.");
  // the choice is kept for the next new message
  await $("#ib-new").click();
  assert.equal($("#ib-as").value, "Star");
});

test("?to= with one name opens the conversation at once", async () => {
  const f = routes(base({ "GET /api/me/messages?with=Vega&as=Nova": thread({ with: "Vega", messages: [] }) }));
  const { $ } = await openInbox(mount, f, { search: "?to=Vega" });
  assert.equal($("#ib-as-wrap").hidden, true, "one name: nothing to choose");
  assert.ok(keys(f).includes("GET /api/me/messages?with=Vega&as=Nova"));
  assert.equal($("#ib-with").textContent, "Vega");
  assert.equal($("#ib-compose").hidden, false);
});

test("?to= that can't open keeps the form, with the name and the reason", async () => {
  const f = routes(base({ "GET /api/me/messages?with=Nobody&as=Nova": [404, { error: { code: "no_such_pilot", message: "No pilot by that name." } }] }));
  const { $ } = await openInbox(mount, f, { search: "?to=Nobody" });
  assert.equal($("#ib-to").hidden, false);
  assert.equal($("#ib-to-name").value, "Nobody");
  assert.equal($("#ib-msg").textContent, "No pilot by that name.");
});

test("?to= with two names waits for the name to write as", async () => {
  const f = routes(base({ "GET /api/me": me("Nova", "Star") }));
  const { $, doc } = await openInbox(mount, f, { search: "?to=Vega" });
  assert.equal($("#ib-to").hidden, false);
  assert.equal($("#ib-to-name").value, "Vega");
  assert.ok(doc.activeElement === $("#ib-as"));
  assert.ok(!keys(f).some((k) => k.startsWith("GET /api/me/messages")));
});

test("older messages come before the ones shown", async () => {
  const f = routes(base({
    "GET /api/me/messages?message=31": thread({ more: true }),
    "GET /api/me/messages?with=Rigel&as=Nova&before=30": thread({ more: false, messages: [msg({ id: 20, text: "one" }), msg({ id: 21, text: "two" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  assert.equal($("#ib-older").hidden, false);
  await $("#ib-older").click();
  await settle();
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["20", "21", "30", "31"]);
  assert.equal($("#ib-older").hidden, true);
});

test("older messages of an unlinked conversation are asked for by its message", async () => {
  const f = routes(base({
    "GET /api/me/messages?message=31": thread({ more: true, linked: false }),
    "GET /api/me/messages?message=30&before=30": thread({ linked: false, messages: [msg({ id: 20 })] }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  await $("#ib-older").click();
  await settle();
  assert.ok(keys(f).includes("GET /api/me/messages?message=30&before=30"));
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["20", "30", "31"]);
});

test("a conversation answered late gives way to the one opened after it", async () => {
  let late;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=31": () => new Promise((r) => { late = r; }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, text: "from Vega" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  const [a, b] = Array.from($("#ib-convlist").children).map((li) => li.children[0]);
  const first = a.click();
  await b.click();
  await settle();
  late(thread());
  await first;
  await settle();
  assert.equal($("#ib-with").textContent, "Vega");
  assert.deepEqual(texts($("#ib-msglist")), ["from Vega" + AT]);
});

test("when the header hears of a new message, the open conversation is read again", async () => {
  const f = routes(base({ "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [
    msg({ id: 31, from: "Rigel", to: "Nova", text: "See you", mine: false }),
    msg({ id: 60, from: "Rigel", to: "Nova", text: "new", mine: false })] }) }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const reads = keys(f).filter((k) => k === "GET /api/me/inbox").length;
  await win.send("foundation:inbox", { messages: 0, latest: 12 });
  await win.send("foundation:inbox", { messages: 0, latest: 12 });
  await settle();
  assert.ok(!keys(f).includes("GET /api/me/messages?with=Rigel&as=Nova"), "nothing new: nothing read");
  assert.equal(keys(f).filter((k) => k === "GET /api/me/inbox").length, reads);
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await settle();
  assert.ok(keys(f).includes("GET /api/me/messages?with=Rigel&as=Nova"));
  // what is new is added; what was shown stays, and a screen reader hears of it
  assert.deepEqual(texts($("#ib-msglist")), ["Around tonight?" + AT, "See you" + AT, "new" + AT]);
  assert.equal($("#ib-live").textContent, "New message from Rigel.");
});

test("news of messages elsewhere leaves the open conversation alone", async () => {
  const f = routes(base({ "GET /api/me/inbox": inbox({ conversations: [conv({ unread: 0 }), conv({ id: 50, with: "Vega", unread: 1 })] }) }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  await win.send("foundation:inbox", { messages: 0, latest: 12 });
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await settle();
  assert.ok(!keys(f).includes("GET /api/me/messages?with=Rigel&as=Nova"));
});

test("the header's news never overrides a conversation the pilot just opened", async () => {
  let late;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": () => new Promise((r) => { late = r; }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [msg({ id: 61, text: "quiet" })] }),
  }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const vega = Array.from($("#ib-convlist").children)[1].children[0];
  const opening = vega.click();
  await settle();
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await settle();
  assert.ok(keys(f).includes("GET /api/me/messages?with=Rigel&as=Nova"), "read at once, cancelling nothing");
  late(thread({ with: "Vega", messages: [msg({ id: 50, text: "from Vega" })] }));
  await opening;
  await settle();
  assert.equal($("#ib-with").textContent, "Vega");
  assert.deepEqual(texts($("#ib-msglist")), ["from Vega" + AT]);
});

test("a message that goes after the pilot opened another conversation shows only in its own", async () => {
  let answer;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, text: "from Vega" })] }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await Array.from($("#ib-convlist").children)[1].children[0].click();
  await settle();
  answer([200, { sent: msg({ id: 70, text: "to Rigel" }) }]);
  await going;
  await settle();
  assert.equal(f.calls.find((c) => c.key === "POST /api/me/messages").body.to, "Rigel");
  assert.deepEqual(texts($("#ib-msglist")), ["from Vega" + AT]);
  assert.equal($("#ib-text").value, "", "sent: not left to go again to Vega");
});

test("a read of the inbox overtaken by a later one is dropped", async () => {
  const answers = [];
  let n = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ === 0 ? inbox() : new Promise((r) => answers.push(r))),
  }));
  const { $, page } = await openInbox(mount, f);
  const first = page.refresh(), second = page.refresh();
  answers[1](inbox({ conversations: [conv({ with: "Newer" })] }));
  await second;
  answers[0](inbox({ conversations: [conv({ with: "Older" })] }));
  await first;
  assert.match(texts($("#ib-convlist"))[0], /^Newer/);
});

test("the focus stays on the same line when the lists are drawn again", async () => {
  const f = routes(base({ "GET /api/me/inbox": inbox({ conversations: [conv({ id: 50, with: "Vega" }), conv()] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  Array.from($("#ib-convlist").children)[1].children[0].focus();
  await page.refresh();
  const now = Array.from($("#ib-convlist").children)[1].children[0];
  assert.ok(doc.activeElement === now, "the new Rigel line");
  $("#ib-notelist").children[0].children[0].focus();
  await page.refresh();
  assert.ok(doc.activeElement === $("#ib-notelist").children[0].children[0]);
});

test("when the header hears of a new note, the lists are read again", async () => {
  const f = routes(base());
  const { win } = await openInbox(mount, f);
  const reads = () => keys(f).filter((k) => k === "GET /api/me/inbox").length;
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  const was = reads();
  await win.send("foundation:inbox", { messages: 1, latest: 13 });
  await settle();
  assert.equal(reads(), was + 1);
});

test("the message box and the To box suggest names", async () => {
  const f = routes(base({ "GET /api/names?q=Ve": [200, { names: ["Vega"] }] }));
  const { $ } = await openInbox(mount, f);
  await $("#ib-new").click();
  await $("#ib-to-name").type_("Ve");
  await settle();
  assert.ok(keys(f).includes("GET /api/names?q=Ve"));
});

const RIGEL = "GET /api/me/messages?with=Rigel&as=Nova";
const theirs = (o) => msg({ from: "Rigel", to: "Nova", mine: false, ...o });

test("a message that came just before the pilot's own goes above it, after the send", async () => {
  const f = routes(base({
    "POST /api/me/messages": [200, { message: 70, sent: msg({ id: 70, text: "yes" }) }],
    [RIGEL]: thread({ messages: [msg(), theirs({ id: 31, text: "See you" }), theirs({ id: 69, text: "tonight?" }), msg({ id: 70, text: "yes" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "yes";
  await $("#ib-compose").fire("submit");
  await settle();
  assert.ok(keys(f).includes(RIGEL), "the conversation is read again after a send");
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["30", "31", "69", "70"]);
  assert.equal($("#ib-live").textContent, "New message from Rigel.");
});

test("messages merged in go in id order, whatever order they come in", async () => {
  let n = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 })] }) : inbox()),
    [RIGEL]: thread({ messages: [theirs({ id: 40, text: "c" }), theirs({ id: 35, text: "b" }), msg({ id: 29, text: "a" })] }),
  }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await settle();
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["29", "30", "31", "35", "40"]);
});

test("reopening the conversation while a message goes shows it once", async () => {
  let answer;
  const f = routes(base({
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
    [RIGEL]: thread({ messages: [msg(), theirs({ id: 31, text: "See you" }), msg({ id: 70, text: "yes" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  const line = () => Array.from($("#ib-convlist").children)[0].children[0];
  await line().click();
  await settle();
  $("#ib-text").value = "yes";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line().click();
  await settle();
  answer([200, { message: 70, sent: msg({ id: 70, text: "yes" }) }]);
  await going;
  await settle();
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["30", "31", "70"]);
});

test("news that comes while older messages load is added, and the older page above", async () => {
  let older;
  let n = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 })] }) : inbox()),
    "GET /api/me/messages?message=31": thread({ more: true }),
    "GET /api/me/messages?with=Rigel&as=Nova&before=30": () => new Promise((r) => { older = r; }),
    [RIGEL]: thread({ messages: [msg(), theirs({ id: 31, text: "See you" }), theirs({ id: 80, text: "new" })] }),
  }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const loading = $("#ib-older").click();
  await settle();
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await settle();
  older(thread({ messages: [msg({ id: 20, text: "old" })], more: false }));
  await loading;
  await settle();
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["20", "30", "31", "80"]);
});

for (const quietFirst of [true, false]) {
  test(`news read while older messages load is kept (${quietFirst ? "news" : "older"} answers first)`, async () => {
    let quiet, older;
    let n = 0;
    const f = routes(base({
      "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 })] }) : inbox()),
      "GET /api/me/messages?message=31": thread({ more: true }),
      "GET /api/me/messages?with=Rigel&as=Nova&before=30": () => new Promise((r) => { older = r; }),
      [RIGEL]: () => new Promise((r) => { quiet = r; }),
    }));
    const { $, win } = await openInbox(mount, f);
    await Array.from($("#ib-convlist").children)[0].children[0].click();
    await settle();
    await win.send("foundation:inbox", { messages: 1, latest: 12 });
    await win.send("foundation:inbox", { messages: 2, latest: 12 });
    await settle();
    const loading = $("#ib-older").click();
    await settle();
    const news = () => quiet(thread({ messages: [theirs({ id: 80, text: "new" })] }));
    const page = () => older(thread({ messages: [msg({ id: 20, text: "old" })], more: false }));
    if (quietFirst) { news(); await settle(); page(); } else { page(); await settle(); news(); }
    await loading;
    await settle();
    assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["20", "30", "31", "80"]);
  });
}

test("a pilot reading further up keeps their place when news comes", async () => {
  let n = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 })] }) : inbox()),
    [RIGEL]: thread({ messages: [theirs({ id: 80, text: "new" })] }),
  }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const list = $("#ib-msglist");
  Object.assign(list, { scrollHeight: 2000, clientHeight: 300, scrollTop: 100 });
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await settle();
  assert.equal(list.children.length, 3);
  assert.equal(list.scrollTop, 100);
  list.scrollTop = 1700;
  await win.send("foundation:inbox", { messages: 3, latest: 12 });
  await settle();
  assert.equal(list.scrollTop, 1700, "nothing new");
});

test("a focused line that goes leaves the focus in its place", async () => {
  let n = 0;
  const lists = [
    [conv({ id: 50, with: "Vega" }), conv(), conv({ id: 51, with: "Lyra" })],
    [conv({ id: 50, with: "Vega" }), conv({ id: 51, with: "Lyra" })],
    [conv({ id: 51, with: "Lyra" }), conv({ id: 50, with: "Vega", linked: false })],
    [],
  ];
  const f = routes(base({ "GET /api/me/inbox": () => inbox({ conversations: lists[Math.min(n++, 3)] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  line(1).focus();
  await page.refresh();
  assert.ok(doc.activeElement === line(1), "Lyra, now where Rigel was");
  line(0).focus();
  await page.refresh();
  assert.ok(doc.activeElement === line(1), "Vega, though no longer linked and moved down");
  await page.refresh();
  assert.ok(doc.activeElement === $("#ib-tab-messages"), "an empty list: the tab");
});

test("a reopen read before the pilot's message was stored doesn't lose it", async () => {
  let answer, reopen;
  let q = 0;
  const f = routes(base({
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
    "GET /api/me/messages?message=31": () => (q++ ? new Promise((r) => { reopen = r; }) : thread()),
    [RIGEL]: thread({ messages: [msg(), theirs({ id: 31, text: "See you" }), msg({ id: 70, text: "yes" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  const line = () => Array.from($("#ib-convlist").children)[0].children[0];
  await line().click();
  await settle();
  $("#ib-text").value = "yes";
  const going = $("#ib-compose").fire("submit");
  await settle();
  const reopening = line().click();
  await settle();
  answer([200, { message: 70, sent: msg({ id: 70, text: "yes" }) }]);
  await going;
  await settle();
  reopen(thread());
  await reopening;
  await settle();
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["30", "31", "70"]);
});

test("news for the open conversation comes though a click on another fails", async () => {
  let n = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 }), conv({ id: 50, with: "Vega" })] })
      : inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] })),
    "GET /api/me/messages?message=50": [503, { error: { code: "internal", message: "" } }],
    [RIGEL]: thread({ messages: [theirs({ id: 80, text: "new" })] }),
  }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const failing = Array.from($("#ib-convlist").children)[1].children[0].click();
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await failing;
  await settle();
  assert.equal($("#ib-with").textContent, "Rigel");
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["30", "31", "80"]);
});

test("of two conversations with the same pilot, the focused one keeps the focus", async () => {
  const f = routes(base({ "GET /api/me/inbox": inbox({ conversations: [conv({ id: 60 }), conv({ id: 20, linked: false })] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  Array.from($("#ib-convlist").children)[1].children[0].focus();
  await page.refresh();
  assert.ok(doc.activeElement === Array.from($("#ib-convlist").children)[1].children[0]);
});

test("a focused note that goes leaves the focus in its place, or on the tab", async () => {
  let n = 0;
  const lists = [[note({ id: 12 }), note({ id: 11 }), note({ id: 10 })], [note({ id: 12 }), note({ id: 10 })], []];
  const f = routes(base({ "GET /api/me/inbox": () => inbox({ notes: lists[Math.min(n++, 2)] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  const link = (i) => Array.from($("#ib-notelist").children)[i].children[0];
  link(1).focus();
  await page.refresh();
  assert.ok(doc.activeElement === link(1), "note 10, now where 11 was");
  await page.refresh();
  assert.ok(doc.activeElement === $("#ib-tab-notes"));
});

test("news for a conversation the pilot has left is not shown in the one they opened", async () => {
  let quiet;
  let n = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 }), conv({ id: 50, with: "Vega" })] })
      : inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] })),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, text: "from Vega" })] }),
    [RIGEL]: () => new Promise((r) => { quiet = r; }),
  }));
  const { $, win } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await settle();
  await Array.from($("#ib-convlist").children)[1].children[0].click();
  await settle();
  quiet(thread({ messages: [theirs({ id: 80, text: "new" })] }));
  await settle();
  assert.equal($("#ib-with").textContent, "Vega");
  assert.deepEqual(texts($("#ib-msglist")), ["from Vega" + AT]);
});

test("an older page leaves out messages a late merge already shows", async () => {
  let quiet, reopen;
  let n = 0, q = 0;
  const f = routes(base({
    "GET /api/me/inbox": () => (n++ ? inbox({ conversations: [conv({ unread: 2 })] }) : inbox()),
    "GET /api/me/messages?message=31": () => (q++ ? new Promise((r) => { reopen = r; }) : thread({ more: true })),
    [RIGEL]: () => new Promise((r) => { quiet = r; }),
    "GET /api/me/messages?with=Rigel&as=Nova&before=40": thread({ messages: [msg({ id: 20 }), theirs({ id: 31 }), msg({ id: 35 })], more: false }),
  }));
  const { $, win } = await openInbox(mount, f);
  const line = () => Array.from($("#ib-convlist").children)[0].children[0];
  await line().click();
  await settle();
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await win.send("foundation:inbox", { messages: 2, latest: 12 });
  await settle();
  // the reopen was served later than the news read, with newer messages, but answers first
  const reopening = line().click();
  await settle();
  reopen(thread({ messages: [theirs({ id: 40 }), theirs({ id: 41 })], more: true }));
  await reopening;
  await settle();
  quiet(thread({ messages: [msg({ id: 30 }), theirs({ id: 31 }), msg({ id: 35 })] }));
  await settle();
  await $("#ib-older").click();
  await settle();
  assert.deepEqual(Array.from($("#ib-msglist").children).map((li) => li.dataset.id), ["20", "30", "31", "35", "40", "41"]);
});

test("a news read that is dropped or fails still brings the lists up to date", async () => {
  let quiet;
  const f = routes(base({
    "POST /api/me/messages": [200, { message: 70, sent: msg({ id: 70, text: "yes" }) }],
    [RIGEL]: () => new Promise((r) => { quiet = r; }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  const reads = () => keys(f).filter((k) => k === "GET /api/me/inbox").length;
  $("#ib-text").value = "yes";
  await $("#ib-compose").fire("submit");
  await settle();
  const was = reads();
  await $("#ib-new").click();
  quiet([503, { error: { code: "internal", message: "" } }]);
  await settle();
  assert.equal(reads(), was + 1);
});

const two = () => base({
  "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
  "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
});

test("each conversation keeps what was typed in it, so Enter sends to the pilot it was written for", async () => {
  const f = routes({ ...two(), "POST /api/me/messages": [200, { message: 70, sent: msg({ id: 70, to: "Vega", text: "for Vega" }) }] });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "for Rigel";
  await line(1).click();
  await settle();
  assert.equal($("#ib-text").value, "", "Vega's box starts empty");
  $("#ib-text").value = "for Vega";
  await $("#ib-text").fire("keydown", { key: "Enter", preventDefault() {} });
  await settle();
  assert.deepEqual(f.calls.filter((c) => c.key === "POST /api/me/messages").map((c) => [c.body.to, c.body.text]), [["Vega", "for Vega"]]);
  assert.equal($("#ib-text").value, "");
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "for Rigel", "back to Rigel's draft");
  await $("#ib-new").click();
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "for Rigel", "kept across New message");
});

test("a send that fails after the pilot went elsewhere says so under its own conversation, with its text", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  answer([429, { error: { code: "message_limit", message: "" } }]);
  await going;
  await settle();
  assert.equal($("#ib-with").textContent, "Vega");
  assert.equal($("#ib-msg").textContent, "", "nothing under Vega");
  assert.equal($("#ib-text").value, "");
  assert.match($("#ib-live").textContent, /^Not sent to Rigel\. /);
  await line(0).click();
  await settle();
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\. ./);
  assert.equal($("#ib-text").value, "to Rigel");
  await line(1).click();
  await line(0).click();
  await settle();
  assert.equal($("#ib-msg").textContent, "", "said once");
});

test("a send that goes after the pilot went elsewhere takes its text out of that conversation's draft", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  answer([200, { message: 70, sent: msg({ id: 70, text: "to Rigel" }) }]);
  await going;
  await settle();
  assert.equal($("#ib-text").value, "to Rigel", "Vega's own box is not touched");
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "", "sent, so not left to go again");
});

test("a send that fails while another conversation is on its way is said there too when it's opened again", async () => {
  let answer, vega;
  const f = routes({ ...two(),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
    "GET /api/me/messages?message=50": () => new Promise((r) => { vega = r; }),
  });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  const opening = line(1).click();
  await settle();
  answer([429, { error: { code: "message_limit", message: "" } }]);
  await going;
  await settle();
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./, "under Rigel while it shows");
  vega(thread({ with: "Vega", messages: [msg({ id: 50, text: "from Vega" })] }));
  await opening;
  await settle();
  assert.equal($("#ib-msg").textContent, "");
  await line(0).click();
  await settle();
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
  assert.equal($("#ib-text").value, "to Rigel");
});

test("what was typed after a message went stays, without the message", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "hello";
  const going = $("#ib-compose").fire("submit");
  await settle();
  $("#ib-text").value = "hello there";
  answer([200, { message: 70, sent: msg({ id: 70, text: "hello" }) }]);
  await going;
  await settle();
  assert.equal($("#ib-text").value, "there");
});

test("the same failure twice in a row is announced twice", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  const said = [];
  for (let i = 0; i < 2; i++) {
    await line(0).click();
    await settle();
    $("#ib-text").value = "to Rigel";
    const going = $("#ib-compose").fire("submit");
    await settle();
    await line(1).click();
    await settle();
    answer([429, { error: { code: "message_limit", message: "" } }]);
    await going;
    await settle();
    said.push($("#ib-live").textContent);
  }
  assert.notEqual(said[0], said[1]);
  assert.equal(said[0].trim(), said[1].trim());
});

test("a failure said under its own conversation isn't said again after leaving and coming back", async () => {
  const f = routes({ ...two(), "POST /api/me/messages": [429, { error: { code: "message_limit", message: "" } }] });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  await $("#ib-compose").fire("submit");
  await settle();
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
  await line(1).click();
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-msg").textContent, "");
  assert.equal($("#ib-text").value, "to Rigel", "its text kept");
});

// ---- website#650: the notes carried from #636's review ---------------------------------------------
test("a send clears a failure said before it, so a later visit doesn't say it again", async () => {
  let answer, vega, sends = 0;
  let reads50 = 0;
  const f = routes({ ...two(),
    "POST /api/me/messages": () => (sends++ === 0
      ? new Promise((r) => { answer = r; })
      : [200, { message: 71, sent: msg({ id: 71, text: "again" }) }]),
    "GET /api/me/messages?message=50": () => (reads50++ === 0
      ? new Promise((r) => { vega = r; })
      : thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] })),
  });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  const opening = line(1).click(); // Vega's read is on its way
  await settle();
  answer([429, { error: { code: "message_limit", message: "" } }]);
  await going;
  await settle();
  vega([500, { error: { code: "internal", message: "" } }]); // and fails: Rigel stays
  await opening;
  await settle();
  $("#ib-text").value = "again";
  await $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-msg").textContent, "", "the old failure is not said again");
});

test("a box cleared and typed again while a send went is left as the pilot typed it", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "hello";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await $("#ib-text").type_("");
  await $("#ib-text").type_("hello again");
  answer([200, { message: 70, sent: msg({ id: 70, text: "hello" }) }]);
  await going;
  await settle();
  assert.equal($("#ib-text").value, "hello again");
});

test("a failed send's text comes back in front of what replaced it", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "hello";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await $("#ib-text").type_("");
  await $("#ib-text").type_("other words");
  answer([429, { error: { code: "message_limit", message: "" } }]);
  await going;
  await settle();
  assert.equal($("#ib-text").value, "hello\nother words");
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
});

test("a failed send's text comes back to its conversation's draft, though the pilot changed it", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  await line(0).click(); // back, and the box changed
  await settle();
  await $("#ib-text").type_("x");
  await line(1).click();
  await settle();
  answer([429, { error: { code: "message_limit", message: "" } }]);
  await going;
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "to Rigel\nx");
});

test("what was typed to a pilot who let the name go never passes to its next holder", async () => {
  let stage = 0; // set by the test: opening a conversation reads the list too
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
  }));
  const { $, doc, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "for the Rigel I knew";
  await line(1).click(); // to Vega: the draft is kept for Rigel
  await settle();
  stage = 1;
  await page.refresh(); // Rigel let the name go
  line(0).focus();
  stage = 2;
  await page.refresh(); // and someone else took it, and wrote
  assert.ok(doc.activeElement === line(1), "the focus stays on the old holder's conversation");
  assert.equal(line(1).dataset.id, "31");
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "", "the new holder's conversation starts empty");
});

test("a note's line gives its date and time of day, as messages do", async () => {
  const f = routes(base({ "GET /api/me/inbox": inbox({ notes: [note({ created_at: NOW - 7200 })] }) }));
  const { $ } = await openInbox(mount, f);
  const t = $("#ib-notelist").children[0].querySelector(".ib-time").textContent;
  assert.equal(t, stampWords(NOW - 7200, NOW * 1000));
  assert.doesNotMatch(t, /ago/);
});

test("a name let go and taken again in one read: the old draft goes, the new holder's stays", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "for the Rigel I knew";
  await line(1).click();
  await settle();
  stage = 1;
  await page.refresh();
  await line(0).click(); // the new holder
  await settle();
  assert.equal($("#ib-text").value, "", "nothing of the old holder's");
  $("#ib-text").value = "hello, new Rigel";
  await line(2).click();
  await settle();
  await page.refresh(); // the same list again: the name was let go before, nothing more goes
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "hello, new Rigel");
});

test("the focus on a new holder's conversation stays with it when a message comes", async () => {
  let stage = 0;
  const lists = [
    [conv({ linked: false }), conv({ id: 80, at: NOW - 60 })],
    [conv({ linked: false }), conv({ id: 81, at: NOW - 30 })],
  ];
  const f = routes(base({ "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  line(1).focus();
  stage = 1;
  await page.refresh();
  assert.ok(doc.activeElement === line(1), "the linked one, not the old holder's listed first");
});

test("a failure said to a pilot who let the name go is not said to its next holder", async () => {
  let stage = 0, answer;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  answer([404, { error: { code: "no_such_pilot", message: "No pilot by that name." } }]);
  await going;
  await settle();
  stage = 1;
  await page.refresh();
  await line(0).click(); // the new holder
  await settle();
  assert.equal($("#ib-msg").textContent, "");
  assert.equal($("#ib-text").value, "");
});

test("of two conversations whose pilots both let the name go, the focused one keeps the focus", async () => {
  let stage = 0;
  const lists = [
    [conv({ id: 40, linked: false }), conv({ id: 31, linked: false })],
    [conv({ id: 60, with: "Vega" }), conv({ id: 40, linked: false }), conv({ id: 31, linked: false })],
  ];
  const f = routes(base({ "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  line(1).focus();
  stage = 1;
  await page.refresh();
  assert.ok(doc.activeElement === line(2), "the one with message 31, not the other let go");
});

test("a name let go twice: the second holder's draft never reaches the third", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60, linked: false }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv({ id: 90, at: NOW - 30 }), conv({ id: 80, at: NOW - 60, linked: false }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "second", mine: false })] }),
    "GET /api/me/messages?message=90": thread({ messages: [msg({ id: 90, from: "Rigel", to: "Nova", text: "third", mine: false })] }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  const vega = () => Array.from($("#ib-convlist").children).at(-1).children[0];
  stage = 1;
  await page.refresh();
  stage = 2;
  await page.refresh();
  await line(0).click(); // the second holder
  await settle();
  $("#ib-text").value = "for the second Rigel";
  await vega().click();
  await settle();
  stage = 3;
  await page.refresh(); // the second holder lets it go too
  stage = 4;
  await page.refresh();
  await line(0).click(); // the third
  await settle();
  assert.equal($("#ib-text").value, "");
});

test("the open conversation whose pilot lets the name go shows so, its box emptied, and sends nothing", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
    "POST /api/me/messages": [200, { message: 70, sent: msg({ id: 70, text: "x" }) }],
  }));
  const { $, doc, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "for the Rigel I knew";
  $("#ib-text").focus();
  stage = 1;
  await page.refresh();
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-gone").hidden, false);
  assert.match($("#ib-gone").textContent, /^Rigel takes no new messages/);
  assert.equal($("#ib-text").value, "");
  assert.ok(doc.activeElement === $("#ib-with"), "focus out of the hidden form");
  $("#ib-text").value = "still typed somehow";
  await $("#ib-compose").fire("submit");
  await settle();
  assert.equal(f.calls.filter((c) => c.key === "POST /api/me/messages").length, 0);
  stage = 2;
  await page.refresh();
  await line(0).click(); // the next holder
  await settle();
  assert.equal($("#ib-text").value, "");
});

test("a send still on its way when its pilot lets the name go keeps nothing for the next holder", async () => {
  let stage = 0, answer;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  stage = 1;
  await page.refresh(); // the release shows while the send is on its way
  answer([404, { error: { code: "no_such_pilot", message: "No pilot by that name." } }]);
  await going;
  await settle();
  assert.match($("#ib-live").textContent, /^Not sent to Rigel\./, "said, once");
  await line(0).click(); // the next holder
  await settle();
  assert.equal($("#ib-msg").textContent, "");
  assert.equal($("#ib-text").value, "");
});

test("a new holder's failed send is said under its own conversation, never the old holder's", async () => {
  let answer;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
    "GET /api/me/messages?message=31": thread({ linked: false }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click(); // the new holder
  await settle();
  $("#ib-text").value = "to the new Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(2).click(); // Vega
  await settle();
  answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  await line(1).click(); // the old holder's conversation
  await settle();
  assert.equal($("#ib-msg").textContent, "", "not said under the old holder");
  assert.equal($("#ib-text").value, "");
  await line(0).click(); // the new holder's
  await settle();
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
  assert.equal($("#ib-text").value, "to the new Rigel");
});

for (const [label, messages] of [["empty", []], ["with a message", [msg({ id: 80, from: "Rigel", to: "Nova", text: "hi", mine: false })]]]) {
  test(`a new holder's conversation (${label}) stays open when the old holder's release first shows`, async () => {
    let stage = 0;
    const lists = [
      [conv(), conv({ id: 50, with: "Vega" })],
      [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    ];
    const f = routes(base({
      "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
      "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages }),
    }));
    const { $ } = await openInbox(mount, f);
    stage = 1; // the list isn't read again until the conversation opens
    await $("#ib-new").click();
    $("#ib-to-name").value = "Rigel";
    await $("#ib-to").fire("submit");
    await settle();
    assert.equal($("#ib-compose").hidden, false, "still open to write");
    assert.equal($("#ib-gone").hidden, true);
  });
}

test("a profile hidden, shown again, then let go: the release is seen", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  stage = 1;
  await page.refresh(); // hidden
  stage = 2;
  await page.refresh(); // shown again
  await line(0).click();
  await settle();
  $("#ib-text").value = "typed after it came back";
  stage = 3;
  await page.refresh(); // let go, with no message since
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-text").value, "");
});

test("an open answered before the release, that lands after the list shows it, opens let go", async () => {
  let stage = 0, rigel;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=31": () => new Promise((r) => { rigel = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  const opening = line(0).click();
  await settle();
  stage = 1;
  await page.refresh(); // the release shows first
  rigel(thread()); // the open's older answer: still linked
  await opening;
  await settle();
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-gone").hidden, false);
});

test("focus on the Profile link moves to the heading when the conversation is let go", async () => {
  let stage = 0;
  const lists = [[conv()], [conv({ linked: false })]];
  const f = routes(base({ "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }) }));
  const { $, doc, page } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-profile").focus();
  stage = 1;
  await page.refresh();
  assert.ok(doc.activeElement === $("#ib-with"));
});

test("a new holder's draft stays when the old holder's release first shows", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
    "GET /api/me/messages?message=80": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
  }));
  const { $, page } = await openInbox(mount, f);
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit"); // the new holder, before the list shows the change
  await settle();
  $("#ib-text").value = "for the new Rigel";
  await Array.from($("#ib-convlist").children)[1].children[0].click(); // Vega
  await settle();
  stage = 1;
  await page.refresh();
  await Array.from($("#ib-convlist").children)[0].children[0].click(); // the new holder's line
  await settle();
  assert.equal($("#ib-text").value, "for the new Rigel");
});

test("a draft to a new holder with no messages yet stays through later reads", async () => {
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv({ linked: false }), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [] }),
  }));
  const { $, page } = await openInbox(mount, f);
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  $("#ib-text").value = "hello, new Rigel";
  await Array.from($("#ib-convlist").children)[1].children[0].click(); // Vega
  await settle();
  await page.refresh();
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  assert.equal($("#ib-text").value, "hello, new Rigel");
});

test("another pilot letting a name go while a send goes leaves that send's failure alone", async () => {
  let stage = 0, answer;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv(), conv({ id: 50, with: "Vega", linked: false })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", linked: false, messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  stage = 1;
  await page.refresh(); // Vega, not Rigel, lets go
  answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  await line(0).click();
  await settle();
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
  assert.equal($("#ib-text").value, "to Rigel");
});

for (const [label, messages] of [["empty", []], ["with a message", [msg({ id: 80, from: "Rigel", to: "Nova", text: "hi", mine: false })]]]) {
  test(`an old holder's draft and failure don't open in a new holder's conversation (${label}) before the list shows the change`, async () => {
    let answer;
    const f = routes(base({
      "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
      "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
      "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages }),
      "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
    }));
    const { $ } = await openInbox(mount, f);
    const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
    await line(0).click(); // the Rigel the pilot knew
    await settle();
    $("#ib-text").value = "for the Rigel I knew";
    const going = $("#ib-compose").fire("submit");
    await settle();
    await line(1).click();
    await settle();
    answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
    await going;
    await settle();
    // the name changes hands; the list, not read again, still shows the old conversation
    await $("#ib-new").click();
    $("#ib-to-name").value = "Rigel";
    await $("#ib-to").fire("submit");
    await settle();
    assert.equal($("#ib-text").value, "");
    assert.equal($("#ib-msg").textContent, "");
  });
}

test("the same holder's conversation, opened again, still has its draft and failure", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  f.calls.length = 0;
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "to Rigel");
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
});

test("a profile shown again and written on: an older answer for it doesn't open as let go", async () => {
  let stage = 0, late;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ linked: false }), conv({ id: 50, with: "Vega" })],
    [conv({ id: 35, at: NOW - 60 }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=35": () => new Promise((r) => { late = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  stage = 1;
  await page.refresh(); // hidden at 31
  stage = 2;
  await page.refresh(); // shown again, and written on (35)
  const opening = Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  late(thread()); // an answer from before 35 (messages up to 31), linked
  await opening;
  await settle();
  assert.equal($("#ib-compose").hidden, false);
  assert.equal($("#ib-gone").hidden, true);
});

test("an open conversation holding the old holder's last message closes when the release shows", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [msg({ id: 80, text: "sent from a stale page" })] }),
    "POST /api/me/messages": [200, { message: 80, sent: msg({ id: 80, text: "sent from a stale page" }) }],
  }));
  const { $, page } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  $("#ib-text").value = "sent from a stale page"; // it reaches whoever holds the name now
  await $("#ib-compose").fire("submit");
  await settle();
  stage = 1;
  await page.refresh();
  assert.equal($("#ib-compose").hidden, true, "shows message 31, the old holder's last");
});

test("a draft written with nothing said yet stays when the first message comes in", async () => {
  let stage = 0;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": () => thread({ messages: stage ? [msg({ id: 60, from: "Rigel", to: "Nova", text: "hello first", mine: false })] : [] }),
  }));
  const { $ } = await openInbox(mount, f);
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  $("#ib-text").value = "half a thought";
  await Array.from($("#ib-convlist").children)[0].children[0].click(); // Vega
  await settle();
  stage = 1; // Rigel writes first
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  assert.equal($("#ib-text").value, "half a thought");
});

/** Rigel's conversation open, a send to them refused while Vega's is open: a draft and a failure kept for Rigel. */
async function failedForRigel(f) {
  const { $, page } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  f.answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  return { $, page, line };
}

test("a holder's own draft and failure don't open in their conversation once it is let go", async () => {
  let stage = 0;
  const lists = [[conv(), conv({ id: 50, with: "Vega" })], [conv({ linked: false }), conv({ id: 50, with: "Vega" })]];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=31": () => thread({ linked: stage === 0 }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "POST /api/me/messages": () => new Promise((r) => { f.answer = r; }),
  }));
  const { $, page, line } = await failedForRigel(f);
  stage = 1;
  await page.refresh();
  await line(0).click();
  await settle();
  assert.equal($("#ib-msg").textContent, "");
  assert.equal($("#ib-text").value, "");
});

test("an open that lands after the list shows the release says no kept failure", async () => {
  let stage = 0, opens = 0, late;
  const lists = [[conv(), conv({ id: 50, with: "Vega" })], [conv({ linked: false }), conv({ id: 50, with: "Vega" })]];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=31": () => (opens++ ? new Promise((r) => { late = r; }) : thread()),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "POST /api/me/messages": () => new Promise((r) => { f.answer = r; }),
  }));
  const { $, page, line } = await failedForRigel(f);
  const opening = line(0).click();
  await settle();
  stage = 1;
  await page.refresh();
  late(thread()); // answered before the release: still linked
  await opening;
  await settle();
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-msg").textContent, "");
  assert.equal($("#ib-text").value, "");
});

test("a release stays seen while the next holder's conversation shows too", async () => {
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv({ linked: false }), conv({ id: 80, at: NOW - 60 }), conv({ id: 50, with: "Vega" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click(); // the old holder's line
  await settle();
  // an answer older than the list, still linked: the list shows this holder let go
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-gone").hidden, false);
});

test("an open conversation showing any of the old holder's messages closes when the release shows", async () => {
  let stage = 0;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    // the old holder's 30 and, mixed in by a read after the name changed hands, the next holder's 80
    "GET /api/me/messages?message=31": thread({ messages: [msg(), msg({ id: 80, from: "Rigel", to: "Nova", text: "who?", mine: false })] }),
  }));
  const { $, page } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  stage = 1;
  await page.refresh();
  assert.equal($("#ib-compose").hidden, true);
});

test("another pilot's release leaves the open conversation as it is", async () => {
  let stage = 0;
  const lists = [[conv(), conv({ id: 50, with: "Vega" })], [conv(), conv({ id: 50, with: "Vega", linked: false })]];
  const f = routes(base({ "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }) }));
  const { $, page } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click(); // Rigel: messages 30 and 31, below Vega's 50
  await settle();
  stage = 1;
  await page.refresh();
  assert.equal($("#ib-compose").hidden, false);
  assert.equal($("#ib-gone").hidden, true);
});

test("an open that lands after the release, showing the old holder's messages among the next's, opens let go", async () => {
  let stage = 0, late;
  const lists = [
    [conv(), conv({ id: 50, with: "Vega" })],
    [conv({ id: 80, at: NOW - 60 }), conv({ linked: false }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=31": () => new Promise((r) => { late = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  const opening = Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  stage = 1;
  await page.refresh();
  late(thread({ messages: [msg(), msg({ id: 80, from: "Rigel", to: "Nova", text: "who?", mine: false })] }));
  await opening;
  await settle();
  assert.equal($("#ib-compose").hidden, true);
});

test("an open that lands after the list shows the release opens let go, even if the next list read fails", async () => {
  let stage = 0, late;
  const lists = [
    () => inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    () => inbox({ conversations: [conv({ linked: false }), conv({ id: 50, with: "Vega" })] }),
    () => [500, { error: { code: "internal", message: "Try again." } }],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => lists[stage](),
    "GET /api/me/messages?message=31": () => new Promise((r) => { late = r; }),
  }));
  const { $, page } = await openInbox(mount, f);
  const opening = Array.from($("#ib-convlist").children)[0].children[0].click();
  await settle();
  stage = 1;
  await page.refresh();
  stage = 2;
  late(thread());
  await opening;
  await settle();
  assert.equal($("#ib-compose").hidden, true);
  assert.equal($("#ib-gone").hidden, false);
});

test("a draft the reopened conversation can't place is kept, not wiped, when the pilot leaves", async () => {
  let stage = 0;
  const newPage = [msg({ id: 90, from: "Rigel", to: "Nova", text: "lots later", mine: false })];
  const f = routes(base({
    "GET /api/me/messages?message=31": () => (stage === 1 ? thread({ more: true, messages: newPage }) : thread()),
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
  }));
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "a long thought";
  await line(1).click();
  await settle();
  stage = 1; // a page of new messages: 31 is further back than the page read
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "");
  await line(1).click(); // left with the box untouched
  await settle();
  stage = 0;
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "a long thought");
});

test("a draft written with nothing said doesn't open for a next holder once the list shows a release", async () => {
  let stage = 0;
  const lists = [
    [conv({ id: 50, with: "Vega" })],
    [conv({ id: 60, linked: false, at: NOW - 60 }), conv({ id: 50, with: "Vega" })],
  ];
  const f = routes(base({
    "GET /api/me/inbox": () => inbox({ conversations: lists[stage] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [] }),
  }));
  const { $, page } = await openInbox(mount, f);
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  $("#ib-text").value = "hello, Rigel";
  await Array.from($("#ib-convlist").children)[0].children[0].click(); // Vega
  await settle();
  stage = 1; // Rigel wrote (60), then let the name go; the next holder has said nothing
  await page.refresh();
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  assert.equal($("#ib-text").value, "");
});

test("a send refused after a next holder's conversation was opened leaves that holder's draft alone", async () => {
  let answer;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [msg({ id: 80, from: "Rigel", to: "Nova", text: "new here", mine: false })] }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click(); // the Rigel the pilot knew
  await settle();
  $("#ib-text").value = "to the old Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await $("#ib-new").click(); // the name changed hands: the next holder's conversation
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  $("#ib-text").value = "for the new Rigel";
  await line(1).click();
  await settle();
  answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  await $("#ib-new").click();
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  assert.equal($("#ib-text").value, "for the new Rigel");
});

test("a send refused after the pilot cleared the box and left puts its text back for that conversation", async () => {
  let answer;
  const f = routes({ ...two(), "POST /api/me/messages": () => new Promise((r) => { answer = r; }) });
  const { $ } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "to Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  $("#ib-text").type_("");
  await line(1).click();
  await settle();
  answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "to Rigel");
});

test("a send that goes while news comes in and the pilot leaves doesn't come back as a draft", async () => {
  let answer, sent = false;
  const upTo35 = [msg(), theirs({ id: 31, text: "See you" }), theirs({ id: 35, text: "news" })];
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: upTo35 }),
    // opened first with 30 and 31; after the send, with the news and the message sent
    "GET /api/me/messages?message=31": () => thread({ messages: sent ? [...upTo35, msg({ id: 36, text: "hello" })] : upTo35.slice(0, 2) }),
    "POST /api/me/messages": () => new Promise((r) => { answer = (v) => { sent = true; r(v); }; }),
  }));
  const { $, win } = await openInbox(mount, f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "hello";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await win.send("foundation:inbox", { messages: 0, latest: 12 });
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await settle(); // Rigel's 35 merged in
  await line(1).click();
  await settle();
  answer([200, { message: 36, sent: msg({ id: 36, text: "hello" }) }]);
  await going;
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "");
});

/** Rigel's conversation with a send of "hello" on its way; `shown` the messages a whole open shows. */
function sendingToRigel() {
  const s = { answer: null, sent: false, news: false };
  const upTo35 = [msg(), theirs({ id: 31, text: "See you" }), theirs({ id: 35, text: "news" })];
  s.f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?message=50": thread({ with: "Vega", messages: [msg({ id: 50, to: "Vega", text: "from Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: upTo35 }),
    "GET /api/me/messages?message=31": () => thread({
      messages: s.sent ? [...upTo35, msg({ id: 36, text: "hello" })] : s.news ? upTo35 : upTo35.slice(0, 2) }),
    "POST /api/me/messages": () => new Promise((r) => { s.answer = (v) => { s.sent = true; r(v); }; }),
  }));
  return s;
}

test("a send that goes while the pilot leaves, comes back after news, and leaves again doesn't come back as a draft", async () => {
  const s = sendingToRigel();
  const { $ } = await openInbox(mount, s.f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "hello";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await line(1).click();
  await settle();
  s.news = true; // Rigel writes 35
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "hello", "its draft, while it goes");
  await line(1).click();
  await settle();
  s.answer([200, { message: 36, sent: msg({ id: 36, text: "hello" }) }]);
  await going;
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "");
});

test("a send refused while news comes in and the pilot is elsewhere puts its text back in front", async () => {
  const s = sendingToRigel();
  const { $, win } = await openInbox(mount, s.f);
  const line = (i) => Array.from($("#ib-convlist").children)[i].children[0];
  await line(0).click();
  await settle();
  $("#ib-text").value = "hello";
  const going = $("#ib-compose").fire("submit");
  await settle();
  $("#ib-text").type_("something else");
  await win.send("foundation:inbox", { messages: 0, latest: 12 });
  await win.send("foundation:inbox", { messages: 1, latest: 12 });
  await settle(); // Rigel's 35 merged in
  s.news = true;
  await line(1).click();
  await settle();
  s.answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  s.sent = false;
  await going;
  await settle();
  await line(0).click();
  await settle();
  assert.equal($("#ib-text").value, "hello\nsomething else");
  assert.match($("#ib-msg").textContent, /^Not sent to Rigel\./);
});

test("a send refused while the pilot stays in a next holder's conversation is said only to the live region", async () => {
  let answer;
  const f = routes(base({
    "GET /api/me/inbox": inbox({ conversations: [conv(), conv({ id: 50, with: "Vega" })] }),
    "GET /api/me/messages?with=Rigel&as=Nova": thread({ messages: [theirs({ id: 80, text: "new here" })] }),
    "POST /api/me/messages": () => new Promise((r) => { answer = r; }),
  }));
  const { $ } = await openInbox(mount, f);
  await Array.from($("#ib-convlist").children)[0].children[0].click(); // the Rigel the pilot knew
  await settle();
  $("#ib-text").value = "to the old Rigel";
  const going = $("#ib-compose").fire("submit");
  await settle();
  await $("#ib-new").click(); // the name changed hands: the next holder's conversation, and stays
  $("#ib-to-name").value = "Rigel";
  await $("#ib-to").fire("submit");
  await settle();
  $("#ib-text").value = "for the new Rigel";
  answer([429, { error: { code: "message_limit", message: "Slow down." } }]);
  await going;
  await settle();
  assert.equal($("#ib-text").value, "for the new Rigel", "nothing put in the next holder's box");
  assert.equal($("#ib-msg").textContent, "", "not said under the next holder");
  assert.match($("#ib-live").textContent, /^Not sent to Rigel\./);
});

test("a first message, sent from a conversation with nothing in it yet, shows there", async () => {
  const f = routes(base({
    "GET /api/me/messages?with=Vega&as=Nova": thread({ with: "Vega", messages: [] }),
    "POST /api/me/messages": [200, { message: 90, sent: msg({ id: 90, to: "Vega", text: "hello Vega" }) }],
  }));
  const { $ } = await openInbox(mount, f);
  await $("#ib-new").click();
  $("#ib-to-name").value = "Vega";
  await $("#ib-to").fire("submit");
  await settle();
  $("#ib-text").value = "hello Vega";
  await $("#ib-compose").fire("submit");
  await settle();
  assert.equal($("#ib-text").value, "");
  assert.ok(texts($("#ib-msglist")).some((t) => t.includes("hello Vega")));
});
