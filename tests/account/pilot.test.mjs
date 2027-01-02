// Unit tests for a pilot's profile and wall page: static/profile.js on templates/account/pilot.html,
// against a stubbed site service (site-service docs/api.md, "Pilot profiles"). Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, nameFrom, sinceWords, postOf, kindWords, failWords, foundryBy, drawerOf } from "../../static/profile.js";
import { openPilot, pilotPage, routes, settle } from "./pilot-dom.mjs";

const SINCE = Date.UTC(2026, 4, 9) / 1000;
const profile = (extra = {}) => ({
  name: "Nova", since: SINCE, bio: "Flies fast.", avatar: false,
  show: { contribs: true, arenas: true }, hidden: false, mine: false, staff: false, max: { bio: 280 },
  ...extra,
});
const post = (id, author, text, extra = {}) => ({
  id, author, author_linked: true, text, created_at: SINCE + id * 60, parent_id: null,
  mentions: [], replies: [], can_remove: false, ...extra,
});
const wall = (posts, extra = {}) => ({ posts, more: false, can_post: true, max: 300, ...extra });
const me = (...names) => [200, { names: names.map((name) => ({ name })) }];
const signedOut = [401, { error: { code: "not_signed_in", message: "" } }];

/** The routes of a page for `p`, signed in as `names` (none: signed out). */
function site(p, { names = ["Vega"], posts = [], wallExtra = {}, more = {} } = {}) {
  const base = `/api/profiles/${encodeURIComponent(p.name)}`;
  return routes({
    [`GET /api/profiles/${encodeURIComponent(p.name)}`]: [200, p],
    "GET /api/me": names.length ? me(...names) : signedOut,
    [`GET ${base}/wall`]: [200, wall(posts, { can_post: names.length > 0, ...wallExtra })],
    [`GET /api/foundry?made_by=${encodeURIComponent(p.name)}&page=1`]: [200, { items: [], page: 1, next: null }],
    [`GET /api/arenas?owner=${encodeURIComponent(p.name)}&limit=100`]: [200, { arenas: [], next: null }],
    ...more,
  });
}
const texts = (nodes) => nodes.map((n) => n.textContent);

test("reads the name from the address", () => {
  assert.equal(nameFrom("?name=Nova"), "Nova");
  assert.equal(nameFrom("?name=%20Vega%20Prime%20"), "Vega Prime");
  assert.equal(nameFrom(""), "");
  assert.equal(nameFrom("?name="), "");
  assert.equal(nameFrom("?name=a%0Ab"), "", "one line");
  assert.equal(nameFrom(`?name=${"x".repeat(65)}`), "");
});

test("words for dates, links and kinds", () => {
  assert.equal(sinceWords(SINCE), "Pilot since May 2026");
  assert.equal(postOf("#post-12"), 12);
  assert.equal(postOf("#post-x"), 0);
  assert.equal(postOf("#item=1"), 0);
  assert.equal(kindWords({ kind: "graphic", sheet: "ship2" }), "Graphic · ship2");
  assert.equal(kindWords({ kind: "mode" }), "Game mode");
  assert.equal(failWords({ error: { code: "no_such_pilot", message: "" } }), "No pilot by that name.");
});

test("shows who the pilot is, as text, with the bio's direction isolated", async () => {
  const f = site(profile({ bio: "<b>Hi</b> \u202Eevil" }));
  const { $, doc } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-page").hidden, false);
  assert.equal($("#pp-name").textContent, "Nova");
  assert.equal($("#pp-since").textContent, "Pilot since May 2026");
  assert.equal($("#pp-bio").textContent, "<b>Hi</b> \u202Eevil", "kept as text");
  assert.equal($("#pp-bio").children.length, 0, "no markup made from it");
  assert.equal($("#pp-bio").getAttribute("dir"), "auto");
  assert.equal($("#pp-edit-open").hidden, true, "not the owner");
  assert.equal($("#pp-mod").hidden, true, "not staff");
  assert.equal($("#pp-hidden").hidden, true);
  assert.equal(doc.title, "Nova · Foundation");
});

test("keeps the name's stored casing in the address", async () => {
  const f = site(profile({ name: "NoVa" }), { more: { "GET /api/profiles/nova": [200, profile({ name: "NoVa" })] } });
  const { hist } = await openPilot(mount, f, "?name=nova", { hash: "#post-3" });
  assert.equal(hist.url, "/pilot/?name=NoVa#post-3");
});

test("says so when no pilot has the name, or none is asked for", async () => {
  const f = routes({ "GET /api/profiles/Ghost": [404, { error: { code: "no_such_pilot", message: "" } }], "GET /api/me": signedOut });
  const { $ } = await openPilot(mount, f, "?name=Ghost");
  assert.equal($("#pp-missing").hidden, false);
  assert.equal($("#pp-page").hidden, true);
  const g = routes({});
  const none = await openPilot(mount, g, "");
  assert.equal(none.$("#pp-missing").hidden, false);
  assert.match(none.$("#pp-missing-why").textContent, /No pilot name in the address/);
  assert.equal(g.calls.length, 0, "asks the service nothing");
});

test("the wall: authors, text as text, mentions, replies and who may remove", async () => {
  const posts = [
    post(12, "Vega", "Hi @nova, <img src=x>", {
      mentions: ["Nova"], can_remove: true,
      replies: [post(13, "Nova", "Thanks.", { parent_id: 12 })],
    }),
    post(10, "Orion", "An old name.", { author_linked: false }),
  ];
  const { $ } = await openPilot(mount, site(profile(), { posts }), "?name=Nova");
  const items = $("#pp-posts").children;
  assert.equal(items.length, 2);
  const [first, second] = items;
  assert.equal(first.id, "post-12");
  const author = first.querySelector(".pp-author");
  assert.equal(author.tagName, "A");
  assert.equal(author.href, "/pilot/?name=Vega");
  assert.equal(author.children[0].tagName, "BDI", "the name's direction is isolated");
  const text = first.querySelector(".pp-text");
  assert.equal(text.getAttribute("dir"), "auto");
  assert.equal(text.textContent, "Hi @nova, <img src=x>");
  const mention = text.querySelector(".mention");
  assert.equal(mention.textContent, "@nova");
  assert.equal(mention.href, "/pilot/?name=Nova");
  assert.equal(text.querySelectorAll("img").length, 0);
  assert.ok(first.button("Remove"), "can_remove");
  assert.deepEqual(texts(first.querySelector(".pp-replies").children.map((r) => r.querySelector(".pp-text"))), ["Thanks."]);
  // a name that changed hands: no link to whoever holds it now
  const gone = second.querySelector(".pp-author");
  assert.equal(gone.tagName, "SPAN");
  assert.equal(gone.href, undefined);
  assert.equal(second.button("Remove"), null);
  assert.equal($("#pp-wall-none").hidden, true);
});

test("signed out: the wall is read-only, with a way to sign in", async () => {
  const { $ } = await openPilot(mount, site(profile(), { names: [], posts: [post(1, "Vega", "Hi.")] }), "?name=Nova");
  assert.equal($("#pp-wall-form").hidden, true);
  const note = $("#pp-wall-note");
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /Sign in to leave Nova a message/);
  assert.match(note.link("Sign in").href, /^\/sign-in\/\?return=/);
  assert.equal($("#pp-posts").children[0].button("Reply"), null);
});

test("posting puts the new message first; a second name can be picked", async () => {
  const f = site(profile(), {
    names: ["Vega", "Rigel"],
    posts: [post(1, "Orion", "Old.")],
    more: { "POST /api/profiles/Nova/wall": [200, (b) => ({ message: "Posted.", post: post(2, b.as || "Vega", b.text) })] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-as-wrap").hidden, false);
  $("#pp-as").value = "Rigel";
  $("#pp-wall-text").value = "  Good flying.  ";
  await $("#pp-wall-form").fire("submit");
  await settle();
  const sent = f.calls.find((c) => c.key === "POST /api/profiles/Nova/wall");
  assert.deepEqual(sent.body, { text: "Good flying.", as: "Rigel" });
  assert.equal($("#pp-posts").children[0].querySelector(".pp-text").textContent, "Good flying.");
  assert.equal($("#pp-wall-text").value, "");
});

test("a refused post says why and keeps the text", async () => {
  const f = site(profile(), {
    more: { "POST /api/profiles/Nova/wall": [429, { error: { code: "wall_limit", message: "Wait a little before writing again." } }] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  $("#pp-wall-text").value = "Hello";
  await $("#pp-wall-form").fire("submit");
  await settle();
  assert.equal($("#pp-wall-msg").textContent, "Wait a little before writing again.");
  assert.equal($("#pp-wall-msg").dataset.kind, "err");
  assert.equal($("#pp-wall-text").value, "Hello");
});

test("a reply starts with the author's name, goes under the thread, and is sent with reply_to", async () => {
  const f = site(profile(), {
    posts: [post(12, "Orion", "Hi.", { replies: [post(13, "Vega", "Mine.", { parent_id: 12 })] })],
    more: { "POST /api/profiles/Nova/wall": [200, (b) => ({ message: "Posted.", post: post(14, "Vega", b.text, { parent_id: 12 }) })] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  const thread = $("#pp-posts").children[0];
  await thread.button("Reply").click();
  const form = thread.querySelector(".pp-reply-form");
  const box = form.querySelector("textarea");
  assert.equal(box.value, "@Orion ");
  assert.equal(box.getAttribute("dir"), "auto");
  // replying to one's own reply starts empty, in the same thread
  await thread.querySelector(".pp-replies").children[0].button("Reply").click();
  assert.equal(thread.querySelectorAll(".pp-reply-form").length, 1);
  const box2 = thread.querySelector(".pp-reply-form").querySelector("textarea");
  assert.equal(box2.value, "");
  box2.value = "Later.";
  await thread.querySelector(".pp-reply-form").fire("submit");
  await settle();
  const sent = f.calls.find((c) => c.key === "POST /api/profiles/Nova/wall");
  assert.deepEqual(sent.body, { text: "Later.", reply_to: 13 });
  assert.deepEqual(texts(thread.querySelector(".pp-replies").children.map((r) => r.querySelector(".pp-text"))), ["Mine.", "Later."]);
});

test("removing a message deletes it and takes it off the page", async () => {
  const f = site(profile({ mine: true }), {
    names: ["Nova"], posts: [post(5, "Vega", "Bye.", { can_remove: true })],
    more: { "DELETE /api/profiles/Nova/wall/5": [204, null] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-posts").children[0].button("Remove").click();
  await settle();
  assert.ok(f.calls.some((c) => c.key === "DELETE /api/profiles/Nova/wall/5"));
  assert.equal($("#pp-posts").children.length, 0);
  assert.equal($("#pp-wall-none").hidden, false);
});

test("older messages are read with before= the last thread's id", async () => {
  const f = site(profile(), {
    posts: [post(30, "Vega", "New.")], wallExtra: { more: true },
    more: { "GET /api/profiles/Nova/wall?before=30": [200, wall([post(20, "Orion", "Old.")])] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-wall-more").hidden, false);
  await $("#pp-wall-more").click();
  await settle();
  assert.deepEqual($("#pp-posts").children.map((c) => c.id), ["post-30", "post-20"]);
  assert.equal($("#pp-wall-more").hidden, true);
});

test("a linked message is marked", async () => {
  const { $ } = await openPilot(mount, site(profile(), { posts: [post(7, "Vega", "Here.")] }), "?name=Nova", { hash: "#post-7" });
  assert.match($("#post-7").className, /pp-linked/);
});

test("the owner edits bio, avatar and what shows", async () => {
  const mine = profile({ mine: true, avatar_id: null, show: { contribs: false, arenas: true },
    choices: [{ id: "k3v9q2", name: "Red", sheet: "ship2" }] });
  const f = site(mine, {
    names: ["Nova"],
    more: { "POST /api/me/profile": [200, (b) => ({ ...mine, bio: b.bio, avatar: true, avatar_id: b.avatar,
      show: { contribs: b.show_contribs, arenas: b.show_arenas } })] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-contribs-h").textContent, "Foundry contributions (hidden from others)");
  assert.equal($("#pp-edit-open").hidden, false);
  await $("#pp-edit-open").click();
  assert.equal($("#pp-edit").hidden, false);
  assert.deepEqual($("#pp-avatar-field").children.map((o) => o.value), ["", "k3v9q2"]);
  $("#pp-bio-field").value = "Nose up.";
  $("#pp-avatar-field").value = "k3v9q2";
  $("#pp-show-contribs").checked = true;
  await $("#pp-edit").fire("submit");
  await settle();
  const sent = f.calls.find((c) => c.key === "POST /api/me/profile");
  assert.deepEqual(sent.body, { name: "Nova", bio: "Nose up.", avatar: "k3v9q2", show_contribs: true, show_arenas: true });
  assert.equal($("#pp-edit").hidden, true);
  assert.equal($("#pp-bio").textContent, "Nose up.");
  assert.equal($("#pp-contribs-h").textContent, "Foundry contributions");
});

test("staff clear a bio and hide a profile", async () => {
  const p = profile({ staff: true });
  const f = site(p, {
    more: { "POST /api/admin/profiles/Nova": [200, (b) => ({ ...p, bio: b.clear_bio ? "" : p.bio, hidden: Boolean(b.hidden) })] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-mod").hidden, false);
  await $("#pp-mod-hide").click();
  await settle();
  assert.deepEqual(f.calls.at(-1).body, { hidden: true });
  assert.equal($("#pp-hidden").hidden, false);
  assert.equal($("#pp-mod-hide").textContent, "Show profile");
  await $("#pp-mod-clear").click();
  await settle();
  assert.equal($("#pp-bio").hidden, true);
  assert.equal($("#pp-mod-msg").textContent, "Bio cleared.");
});

test("Foundry work and arenas, from the public listings, as the pilot chose", async () => {
  const f = site(profile(), {
    more: {
      "GET /api/foundry?made_by=Nova&page=1": [200, { items: [{ fid: "f1", kind: "map", name: "Pit" }], page: 1, next: 2 }],
      "GET /api/foundry?made_by=Nova&page=2": [200, { items: [{ fid: "f2", kind: "mode", name: "Duel" }], page: 2, next: null }],
      "GET /api/arenas?owner=Nova&limit=100": [200, { arenas: [{ zone: { id: "z1", name: "Vega Station" }, arena: "duel-pit", owner: "nova" }], next: null }],
    },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  const tiles = $("#pp-contrib-list").children;
  assert.equal(tiles[0].querySelector("a").href, "/foundry/#item=f1");
  // all of it on the Foundry, by this pilot (website#641)
  const all = $("#pp-contrib-all");
  assert.equal(all.hidden, false);
  assert.equal(all.href, "/foundry/?by=Nova");
  assert.equal(all.textContent, "See all in the Foundry");
  await $("#pp-contrib-more").click();
  await settle();
  assert.equal($("#pp-contrib-list").children.length, 2);
  assert.equal($("#pp-contrib-more").hidden, true);
  const chip = $("#pp-arena-list").children[0].querySelector("a");
  assert.equal(chip.href, "/arenas/?zone=z1");
  assert.equal(chip.textContent, "duel-pit · Vega Station");
});

test("sections the pilot turned off are neither shown nor read", async () => {
  const f = site(profile({ show: { contribs: false, arenas: false } }));
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-contribs").hidden, true);
  assert.equal($("#pp-arenas").hidden, true);
  assert.ok(!f.calls.some((c) => c.key.includes("/api/foundry") || c.key.includes("/api/arenas")));
});

test("a failed wall read says so, signed out too", async () => {
  const f = site(profile(), { names: [], more: { "GET /api/profiles/Nova/wall": [500, null] } });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-wall").hidden, false);
  assert.equal($("#pp-wall-form").hidden, true);
  assert.match($("#pp-wall-msg").textContent, /went wrong on our side/);
  let up = $("#pp-wall-msg");
  while (up && up !== $("#pp-wall-form")) up = up.parent || null;
  assert.equal(up, null, "the message is not inside the hidden form");
});

test("staff keep their box after moderating, whatever the answer says of the viewer", async () => {
  const p = profile({ staff: true });
  const f = site(p, {
    more: { "POST /api/admin/profiles/Nova": [200, (b) => {
      const { mine, staff, ...rest } = { ...p, hidden: Boolean(b.hidden) };
      return rest;
    }] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-mod-hide").click();
  await settle();
  assert.equal($("#pp-mod").hidden, false);
  assert.equal($("#pp-mod-msg").textContent, "Profile hidden.");
  assert.equal($("#pp-mod-hide").textContent, "Show profile");
});

test("a failed profile read says what went wrong, not that there is no such pilot", async () => {
  const f = routes({ "GET /api/profiles/Nova": [503, null], "GET /api/me": signedOut });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-missing").hidden, true);
  assert.equal($("#pp-page").hidden, true);
  assert.match($("#pp-state").textContent, /went wrong on our side/);
});

test("a message with a broken date still shows, with the rest of the page", async () => {
  const posts = [post(3, "Vega", "Hi.", { created_at: null }), post(2, "Orion", "Yo.", { created_at: "x" })];
  const { $ } = await openPilot(mount, site(profile(), { posts }), "?name=Nova");
  assert.equal($("#pp-posts").children.length, 2);
  assert.equal($("#pp-page").hidden, false);
  assert.equal($("#pp-state").textContent, "");
});

test("a refused removal keeps the message and says why", async () => {
  const f = site(profile(), {
    posts: [post(5, "Vega", "Bye.", { can_remove: true })],
    more: { "DELETE /api/profiles/Nova/wall/5": [404, { error: { code: "no_such_post", message: "That message is gone." } }] },
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-posts").children[0].button("Remove").click();
  await settle();
  assert.equal($("#pp-posts").children.length, 1);
  assert.equal($("#pp-wall-msg").textContent, "That message is gone.");
  assert.equal($("#pp-posts").children[0].button("Remove").disabled, false);
});

test("the owner of a hidden profile is told so", async () => {
  const { $ } = await openPilot(mount, site(profile({ mine: true, hidden: true }), { names: ["Nova"] }), "?name=Nova");
  assert.equal($("#pp-hidden").hidden, false);
  assert.equal($("#pp-mod").hidden, true, "not staff");
});

test("saving without touching the avatar leaves it as it is", async () => {
  const mine = profile({ mine: true, avatar: true, avatar_id: "gone1", max: { bio: 500 },
    choices: [{ id: "k3v9q2", name: "Red", sheet: "ship2" }] });
  const f = site(mine, { names: ["Nova"], more: { "POST /api/me/profile": [200, (b) => ({ ...mine, bio: b.bio })] } });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-edit-open").click();
  assert.equal($("#pp-bio-field").maxLength, 500, "the service's limit");
  assert.equal($("#pp-avatar-field").children[1].textContent, "\u2068Red\u2069 (ship2)", "the name is isolated");
  $("#pp-bio-field").value = "New bio.";
  await $("#pp-edit").fire("submit");
  await settle();
  const sent = f.calls.find((c) => c.key === "POST /api/me/profile");
  assert.equal("avatar" in sent.body, false);
});

test("arenas without a zone id are left out", async () => {
  const f = site(profile(), { more: { "GET /api/arenas?owner=Nova&limit=100": [200, { arenas: [
    { zone: { id: "z1", name: "W" }, arena: "a" }, { zone: null, arena: "b" }, { zone: { id: "bad id" }, arena: "c" }] }] } });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-arena-list").children.length, 1);
});

test("a second linked message replaces the first one's mark", async () => {
  const win = { on: {}, addEventListener(ev, f) { this.on[ev] = f; } };
  const p = (await import("./pilot-dom.mjs")).pilotPage();
  const loc = { search: "?name=Nova", hash: "#post-7", pathname: "/pilot/", href: "https://subspacefoundation.com/pilot/?name=Nova#post-7" };
  await mount(p.doc, { fetch: site(profile(), { posts: [post(7, "Vega", "A."), post(6, "Orion", "B.")] }), location: loc, window: win, history: { replaceState() {} } });
  await settle();
  loc.hash = "#post-6";
  win.on.hashchange();
  assert.doesNotMatch(p.$("#post-7").className, /pp-linked/);
  assert.match(p.$("#post-6").className, /pp-linked/);
});

test("a reply to a name that has changed hands starts empty", async () => {
  const { $ } = await openPilot(mount, site(profile(), { posts: [post(9, "Orion", "Old.", { author_linked: false })] }), "?name=Nova");
  const thread = $("#pp-posts").children[0];
  await thread.button("Reply").click();
  assert.equal(thread.querySelector(".pp-reply-form").querySelector("textarea").value, "");
});

test("the owner keeps Edit profile whatever the save answer says of the viewer", async () => {
  const mine = profile({ mine: true, avatar_id: null, choices: [] });
  const f = site(mine, { names: ["Nova"], more: { "POST /api/me/profile": [200, (b) => {
    const { mine: _m, staff: _s, show: _w, ...rest } = { ...mine, bio: b.bio };
    return rest;
  }] } });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-edit-open").click();
  $("#pp-bio-field").value = "Saved.";
  await $("#pp-edit").fire("submit");
  await settle();
  assert.equal($("#pp-edit-open").hidden, false);
  assert.equal($("#pp-bio").textContent, "Saved.");
});

test("a Show more answer that comes after a reload is dropped", async () => {
  const mine = profile({ mine: true, avatar_id: null, choices: [], show: { contribs: false, arenas: true } });
  let release;
  const slow = new Promise((r) => { release = r; });
  const base = site(mine, {
    names: ["Nova"],
    more: {
      "GET /api/foundry?made_by=Nova&page=1": [200, { items: [{ fid: "f1", kind: "map", name: "One" }], page: 1, next: 2 }],
      "POST /api/me/profile": [200, (b) => ({ ...mine, show: { contribs: b.show_contribs, arenas: b.show_arenas } })],
    },
  });
  const f = async (path, init) => {
    if (path === "/api/foundry?made_by=Nova&page=2") {
      await slow;
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ items: [{ fid: "f2", kind: "map", name: "Two" }], next: null }) };
    }
    return base(path, init);
  };
  const { $ } = await openPilot(mount, f, "?name=Nova");
  void $("#pp-contrib-more").click(); // page 2, answered late
  await settle(5);
  await $("#pp-edit-open").click();
  $("#pp-show-contribs").checked = true;
  await $("#pp-edit").fire("submit");
  await settle();
  release();
  await settle();
  assert.deepEqual($("#pp-contrib-list").children.map((li) => li.querySelector(".pp-tile-name").textContent), ["One"]);
  assert.equal($("#pp-contrib-more").disabled, false, "Show more still works");
  assert.equal($("#pp-contrib-more").hidden, false);
});

test("names in labels and the placeholder have their direction isolated", async () => {
  const f = site(profile({ avatar: true }), { posts: [post(4, "Vega", "Hi.", { can_remove: true })] });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  const li = $("#pp-posts").children[0];
  assert.equal(li.button("Reply").getAttribute("aria-label"), "Reply to \u2068Vega\u2069");
  assert.equal(li.button("Remove").getAttribute("aria-label"), "Remove \u2068Vega\u2069's message");
  assert.equal($("#pp-wall-text").getAttribute("placeholder"), "Leave \u2068Nova\u2069 a message (type @ to mention a pilot)");
  assert.equal($("#pp-avatar").getAttribute("aria-label"), "\u2068Nova\u2069's ship");
});

test("only the service's no_such_pilot means no such pilot; another 404 says the profile couldn't be read", async () => {
  const f = routes({ "GET /api/profiles/Nova": [404, { error: { code: "not_found", message: "" } }], "GET /api/me": signedOut });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-missing").hidden, true);
  assert.equal($("#pp-page").hidden, true);
  assert.match($("#pp-state").textContent, /^The profile could not be read\. /);
});

test("a failed arena read says so, not that there are none", async () => {
  const f = site(profile(), { more: { "GET /api/arenas?owner=Nova&limit=100": [500, null] } });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-arenas").hidden, false);
  assert.equal($("#pp-arena-none").hidden, true);
  assert.equal($("#pp-arena-fail").hidden, false);
  assert.match($("#pp-arena-fail").textContent, /could not be read/);
});

test("arenas are read without the viewer's session, so only public ones are listed, to the owner too", async () => {
  const seen = [];
  const base = site(profile({ mine: true, avatar_id: null, choices: [] }), { names: ["Nova"] });
  const f = async (path, init) => { seen.push([path.split("?")[0], init.credentials]); return base(path, init); };
  await openPilot(mount, f, "?name=Nova");
  assert.deepEqual(seen.filter(([p]) => p === "/api/arenas"), [["/api/arenas", "omit"]]);
  assert.ok(seen.some(([p, c]) => p === "/api/profiles/Nova" && c === "same-origin"), "the profile is read with the session");
});

test("Ctrl/Cmd+Enter doesn't send while a message is being sent", async () => {
  const f = site(profile(), { posts: [post(12, "Orion", "Hi.")] });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  const form = $("#pp-wall-form");
  let sent = 0;
  form.requestSubmit = () => { sent++; };
  $("#pp-wall-post").disabled = true;
  await $("#pp-wall-text").fire("keydown", { key: "Enter", metaKey: true });
  assert.equal(sent, 0);
  $("#pp-wall-post").disabled = false;
  await $("#pp-wall-text").fire("keydown", { key: "Enter", ctrlKey: true });
  assert.equal(sent, 1);
  // a reply box, the same
  const thread = $("#pp-posts").children[0];
  await thread.button("Reply").click();
  const rf = thread.querySelector(".pp-reply-form");
  let replies = 0;
  rf.requestSubmit = () => { replies++; };
  rf.button("Reply").disabled = true;
  await rf.querySelector("textarea").fire("keydown", { key: "Enter", metaKey: true });
  assert.equal(replies, 0);
  rf.button("Reply").disabled = false;
  await rf.querySelector("textarea").fire("keydown", { key: "Enter", metaKey: true });
  assert.equal(replies, 1);
});

test("See all in the Foundry: the name encoded, and no link while nothing is shared (website#641)", async () => {
  const name = "Ace & Co";
  const f = site(profile({ name }), {
    more: { [`GET /api/foundry?made_by=${encodeURIComponent(name)}&page=1`]: [200, { items: [{ fid: "f1", kind: "map", name: "Pit" }], page: 1, next: null }] },
  });
  const { $ } = await openPilot(mount, f, `?name=${encodeURIComponent(name)}`);
  assert.equal($("#pp-contrib-all").href, "/foundry/?by=Ace%20%26%20Co");
  assert.equal(foundryBy("Nova"), "/foundry/?by=Nova");
  const none = site(profile());
  const p = await openPilot(mount, none, "?name=Nova");
  assert.equal(p.$("#pp-contrib-none").hidden, false);
  assert.equal(p.$("#pp-contrib-all").hidden, true, "no link to an empty list");
});

/* ---------------------------------------------------------------- contribution pictures (website#640) */

const le32 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >>> 8) & 255; b[p + 2] = (v >>> 16) & 255; b[p + 3] = (v >>> 24) & 255; };
const le16 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >>> 8) & 255; };
/** An 8-bit BMP of w×h, every pixel palette entry 1. */
function bmp(w, h) {
  const stride = Math.ceil((w * 8) / 32) * 4;
  const off = 54 + 256 * 4;
  const b = new Uint8Array(off + stride * h);
  b[0] = 0x42; b[1] = 0x4d; le32(b, 2, b.length); le32(b, 10, off); le32(b, 14, 40);
  le32(b, 18, w); le32(b, 22, h); le16(b, 26, 1); le16(b, 28, 8);
  for (let i = 0; i < 256; i++) { b[54 + i * 4] = i; b[54 + i * 4 + 1] = 255 - i; b[54 + i * 4 + 2] = i; }
  b.fill(1, off);
  return b;
}
/** A map file: its tiles as (x, y, tile). */
const lvl = (list) => { const b = new Uint8Array(list.length * 4); list.forEach(([x, y, t], i) => le32(b, i * 4, (x | (y << 12) | (t << 24)) >>> 0)); return b; };

test("which picture each kind of contribution gets", () => {
  assert.equal(drawerOf({ kind: "graphic", sheet: "ship1" }), "sprite");
  assert.equal(drawerOf({ kind: "graphic" }), null, "a graphic without a sheet has no frame to draw");
  assert.equal(drawerOf({ kind: "map" }), "map");
  assert.equal(drawerOf({ kind: "tileset" }), "tileset");
  assert.equal(drawerOf({ kind: "banner" }), "banner");
  assert.equal(drawerOf({ kind: "mode" }), "mode");
  assert.equal(drawerOf({ kind: "mapobject" }), null);
  assert.equal(drawerOf({ kind: "lvz" }), null);
  assert.equal(drawerOf(null), null);
});

test("each kind draws its picture in its tile, and a file that can't be read leaves the tile as it is", async () => {
  const items = [
    { fid: "b1", kind: "banner", name: "Flag" },
    { fid: "t1", kind: "tileset", name: "Rocks" },
    { fid: "m1", kind: "map", name: "Pit" },
    { fid: "d1", kind: "mode", name: "Duel night", feature: { id: "foundation.duel", version: "0.1.0" } },
    { fid: "d2", kind: "mode", name: "Own rules", feature: { id: "zone.own", version: "1.0.0" } },
    { fid: "o1", kind: "mapobject", name: "Rock" },
    { fid: "gone", kind: "banner", name: "Lost" },
  ];
  const files = { b1: bmp(12, 8), t1: bmp(304, 160), m1: lvl([[500, 500, 1], [501, 500, 2]]) };
  const base = site(profile(), { more: { "GET /api/foundry?made_by=Nova&page=1": [200, { items, page: 1, next: null }] } });
  const asked = [];
  const fetch = async (path, init = {}) => {
    const m = /^\/api\/foundry\/([^/]+)\/file$/.exec(path) || (path === "/create/map/tiles.bm2" && [path, "standard"]);
    if (!m) return base(path, init);
    asked.push(m[1]);
    // the standard tileset: every pixel palette entry 1, so tile 1's colour is (1, 254, 1)
    const bytes = m[1] === "standard" ? bmp(304, 160) : files[m[1]];
    return bytes ? { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes.slice().buffer } : { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  // canvases that record what is drawn into them, and how
  const p = pilotPage();
  const make = p.doc.createElement;
  const draws = new Map();
  p.doc.createElement = (t) => {
    const e = make(t);
    if (t === "canvas") {
      e.getContext = () => ({
        imageSmoothingEnabled: true, clearRect() {}, putImageData(d) { e.put = d; }, fillRect() {}, fillText() {}, strokeRect() {}, setTransform() {}, scale() {}, measureText: () => ({ width: 0 }),
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        drawImage(...a) { draws.set(e, { smooth: this.imageSmoothingEnabled, a }); },
      });
    }
    return e;
  };
  await mount(p.doc, { fetch, location: { search: "?name=Nova", hash: "", pathname: "/pilot/" }, window: {}, history: { replaceState() {} } });
  await settle(80);
  const tile = (name) => p.$("#pp-contrib-list").children.find((li) => li.querySelector(".pp-tile-name").textContent === name);
  const pic = (name) => tile(name).querySelector("a").children[0];
  // a banner grows with its pixels square; a tileset and a map are scaled whole into the tile
  assert.equal(draws.get(pic("Flag")).smooth, false);
  assert.equal(draws.get(pic("Rocks")).smooth, true);
  assert.ok(draws.has(pic("Pit")), "the map's overview, as the Foundry's preview reads it");
  // the map has no tileset of its own, so its tiles take the standard tileset's colours
  assert.ok(asked.includes("standard"), "the standard tileset is read");
  const overview = draws.get(pic("Pit")).a[0];
  const at = (8 * overview.width + 8) * 4; // tile (500, 500), 8 tiles in from the margin
  assert.deepEqual([...overview.put.data.slice(at, at + 3)], [1, 254, 1], "tile 1 in the standard tileset's colour");
  const [, , , , , dx, dy, w, h] = draws.get(pic("Rocks")).a;
  assert.ok(w === pic("Rocks").width && h < pic("Rocks").height && dx === 0 && dy > 0, "whole, centred");
  // a game mode shows its mode's picture, the plain one for a mode of its own
  assert.equal(pic("Duel night").tagName, "IMG");
  assert.equal(pic("Duel night").getAttribute("src"), "/static/modes/duel.svg");
  assert.equal(pic("Own rules").getAttribute("src"), "/static/modes/mode.svg");
  // no picture to read for a map object; a file that can't be read leaves the tile as it is
  assert.ok(!asked.includes("o1") && !asked.includes("d1"));
  assert.ok(asked.includes("gone"));
  assert.equal(draws.has(pic("Lost")), false);
  assert.equal(pic("Lost").getAttribute("aria-label"), "Lost");
  assert.equal(tile("Lost").querySelector(".pp-tile-kind").textContent, "Banner");
});

test("See all in the Foundry isn't offered for work the Foundry can't show (map objects, level files)", async () => {
  const only = [{ fid: "o1", kind: "mapobject", name: "Rock" }, { fid: "l1", kind: "lvz", name: "Lights" }];
  const f = site(profile(), { more: { "GET /api/foundry?made_by=Nova&page=1": [200, { items: only, page: 1, next: 2 }], "GET /api/foundry?made_by=Nova&page=2": [200, { items: [{ fid: "m1", kind: "map", name: "Pit" }], page: 2, next: null }] } });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-contrib-list").children.length, 2, "the tiles are still listed");
  assert.equal($("#pp-contrib-all").hidden, true);
  await $("#pp-contrib-more").click();
  await settle();
  assert.equal($("#pp-contrib-all").hidden, false, "a map on the next page is on the Foundry");
});

test("tile files are read a few at a time, as the Foundry reads its previews", async () => {
  const items = Array.from({ length: 7 }, (_, i) => ({ fid: `b${i}`, kind: "banner", name: `Banner ${i}` }));
  const base = site(profile(), { more: { "GET /api/foundry?made_by=Nova&page=1": [200, { items, page: 1, next: null }] } });
  let open = 0, most = 0, reads = 0;
  const fetch = async (path, init = {}) => {
    if (!/^\/api\/foundry\/[^/]+\/file$/.test(path)) return base(path, init);
    reads++;
    open++;
    most = Math.max(most, open);
    await settle(5);
    open--;
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  await openPilot(mount, fetch, "?name=Nova");
  await settle(120);
  assert.equal(reads, 7, "every tile's file is read");
  assert.equal(most, 3, "never more than three at once");
});

// ---- Message and Add friend (website#650) --------------------------------------------------------
const flist = ({ friends = [], incoming = [], outgoing = [] } = {}) => ({
  friends: friends.map(([name, as]) => ({ name, as, since: SINCE, online: null, zone: null, arena: null })),
  incoming: incoming.map(([name, as]) => ({ name, as, since: SINCE })),
  outgoing: outgoing.map(([name, as]) => ({ name, as, since: SINCE })),
  max: { friends: 200, waiting: 25 },
});
const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
const posts = (f) => f.calls.filter((c) => c.key === "POST /api/me/friends").map((c) => c.body);
const reads = (f) => f.calls.filter((c) => c.key === "GET /api/me/friends").length;

const counts = { notes: 0, messages: 0, latest: 0, latest_message: 0, fresh: [] };
const inboxReads = (f) => f.calls.filter((c) => c.key === "GET /api/me/inbox/count").length;

/** Nova's page seen by `names`. `lists` answer GET /api/me/friends in turn (the last repeats; a
    list, or [status, body]); `post` answers POST /api/me/friends from its body; `inbox` answers
    GET /api/me/inbox/count ([status, body]; the service has an inbox by default). */
function fsite(names, lists, { post, p = profile(), inbox = [200, counts] } = {}) {
  let n = 0;
  const base = site(p, { names });
  const f = async (path, init = {}) => {
    const key = `${init.method || "GET"} ${path}`;
    if (key === "GET /api/me/inbox/count") {
      base.calls.push({ key, body: undefined });
      return answer(...(typeof inbox === "function" ? inbox() : inbox));
    }
    if (key === "GET /api/me/friends") {
      base.calls.push({ key, body: undefined });
      const out = lists[Math.min(n++, lists.length - 1)];
      return Array.isArray(out) ? answer(...out) : answer(200, out);
    }
    if (key === "POST /api/me/friends" && post) {
      const body = JSON.parse(init.body);
      base.calls.push({ key, body });
      return answer(...post(body));
    }
    return base(path, init);
  };
  f.calls = base.calls;
  return f;
}

test("no Message or Add friend signed out, on your own page, or on a hidden profile; nothing read", async () => {
  for (const [names, p] of [[[], profile()], [["Nova"], profile({ mine: true })], [["Vega", "nova"], profile()],
    [["Vega"], profile({ hidden: true, staff: true })]]) {
    const f = fsite(names, [flist()], { p });
    const { $ } = await openPilot(mount, f, "?name=Nova");
    assert.equal($("#pp-message").hidden, true, JSON.stringify(names));
    assert.equal($("#pp-friend").hidden, true);
    assert.equal($("#pp-friend-as-wrap").hidden, true);
    assert.equal(reads(f), 0, "the friends list isn't read");
    assert.equal(inboxReads(f), 0, "nor the inbox");
  }
});

test("Message opens the inbox's new-message form with the pilot's name in", async () => {
  const f = fsite(["Vega"], [flist()], { p: profile({ name: "Nova Prime" }) });
  const { $ } = await openPilot(mount, f, "?name=Nova%20Prime");
  assert.equal($("#pp-message").hidden, false);
  assert.equal($("#pp-message").tagName, "A");
  assert.equal($("#pp-message").href, "/inbox/?to=Nova%20Prime");
});

test("Add friend says where things stand, for one name", async () => {
  const cases = [
    [flist(), "Add friend", false],
    [flist({ outgoing: [["Nova", "Vega"]] }), "Asked", true],
    [flist({ friends: [["nova", "Vega"]] }), "Friends \u2713", true],
    [flist({ incoming: [["Nova", "Vega"]] }), "Accept friend", false],
    [flist({ friends: [["Lyra", "Vega"]], outgoing: [["Rigel", "Vega"]] }), "Add friend", false],
  ];
  for (const [list, words, disabled] of cases) {
    const { $ } = await openPilot(mount, fsite(["Vega"], [list]), "?name=Nova");
    assert.equal($("#pp-friend").hidden, false);
    assert.equal($("#pp-friend").textContent, words);
    assert.equal($("#pp-friend").disabled, disabled, words);
    assert.equal($("#pp-friend-as-wrap").hidden, true, "one name: nothing to choose");
  }
});

test("asking sends the one name as `as` and shows the service's answer and list", async () => {
  const f = fsite(["Vega"], [flist()], {
    post: (b) => [200, { message: "Asked Nova to be friends.", state: "asked", name: "Nova", as: b.as, list: flist({ outgoing: [["Nova", "Vega"]] }) }],
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-friend").click();
  await settle();
  assert.deepEqual(posts(f), [{ name: "Nova", as: "Vega" }]);
  assert.equal($("#pp-friend-msg").textContent, "Asked Nova to be friends.");
  assert.equal($("#pp-friend-msg").dataset.kind, "ok");
  assert.equal($("#pp-friend").textContent, "Asked");
  assert.equal($("#pp-friend").disabled, true);
  assert.equal(reads(f), 1, "the answer's list is used, not read again");
});

test("accepting answers as the name they asked, and an answer with no list is read again", async () => {
  const f = fsite(["Vega", "Star"], [flist({ incoming: [["Nova", "Star"]] }), flist({ friends: [["Nova", "Star"]] })], {
    post: () => [200, { message: "You and Nova are friends now.", state: "friends" }],
  });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-friend-as-wrap").hidden, false);
  assert.equal($("#pp-friend-as").value, "Star", "starts on the name they asked");
  assert.equal($("#pp-friend").textContent, "Accept friend");
  await $("#pp-friend").click();
  await settle();
  assert.deepEqual(posts(f), [{ name: "Nova", as: "Star" }]);
  assert.equal($("#pp-friend").textContent, "Friends \u2713");
  assert.equal(reads(f), 2);
});

test("with two names the viewer chooses which asks; the service never picks", async () => {
  const f = fsite(["Vega", "Star"], [flist({ friends: [["Nova", "Vega"]] })], {
    post: (b) => [200, { message: "Asked.", state: "asked", list: flist({ friends: [["Nova", "Vega"]], outgoing: [["Nova", b.as]] }) }],
  });
  const { $, doc } = await openPilot(mount, f, "?name=Nova");
  const options = $("#pp-friend-as").children.map((o) => [o.value, o.textContent]);
  assert.deepEqual(options, [["", "Choose a name"], ["Vega", "Vega"], ["Star", "Star"]]);
  assert.equal($("#pp-friend-as").value, "Vega", "starts on the name already a friend");
  assert.equal($("#pp-friend").textContent, "Friends \u2713");
  $("#pp-friend-as").value = "";
  await $("#pp-friend-as").fire("change");
  assert.equal($("#pp-friend").textContent, "Add friend");
  await $("#pp-friend").click();
  await settle();
  assert.deepEqual(posts(f), [], "nothing sent without a name");
  assert.equal($("#pp-friend-msg").textContent, "Choose which of your names asks, then ask again.");
  assert.equal(doc.activeElement, $("#pp-friend-as"));
  $("#pp-friend-as").value = "Star";
  await $("#pp-friend-as").fire("change");
  assert.equal($("#pp-friend-msg").textContent, "", "choosing clears the prompt");
  await $("#pp-friend").click();
  await settle();
  assert.deepEqual(posts(f), [{ name: "Nova", as: "Star" }]);
  assert.equal($("#pp-friend").textContent, "Asked");
  assert.equal($("#pp-friend-as").value, "Star", "the viewer's choice stays");
});

test("asked by two of the viewer's names: the viewer chooses which answers", async () => {
  const f = fsite(["Vega", "Star"], [flist({ incoming: [["Nova", "Star"], ["Nova", "Vega"]] })]);
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-friend-as").value, "");
  assert.equal($("#pp-friend").textContent, "Add friend");
  $("#pp-friend-as").value = "Vega";
  await $("#pp-friend-as").fire("change");
  assert.equal($("#pp-friend").textContent, "Accept friend");
});

test("a refusal shows the service's words and reads the list again; signed out shows sign-in", async () => {
  const limit = { error: { code: "request_limit", message: "You have 25 requests waiting for an answer." } };
  const f = fsite(["Vega"], [flist(), flist()], { post: () => [409, limit] });
  const { $ } = await openPilot(mount, f, "?name=Nova");
  await $("#pp-friend").click();
  await settle();
  assert.equal($("#pp-friend-msg").textContent, "You have 25 requests waiting for an answer.");
  assert.equal($("#pp-friend-msg").dataset.kind, "err");
  assert.equal($("#pp-friend").disabled, false);
  assert.equal(reads(f), 2);
  // a read after it that fails keeps the button as it was
  const h = fsite(["Vega"], [flist(), [500, { error: { code: "internal", message: "" } }]], { post: () => [409, limit] });
  const kept = await openPilot(mount, h, "?name=Nova");
  await kept.$("#pp-friend").click();
  await settle();
  assert.equal(kept.$("#pp-friend").hidden, false);
  assert.equal(kept.$("#pp-friend").textContent, "Add friend");

  const g = fsite(["Vega"], [flist()], { post: () => [401, { error: { code: "not_signed_in", message: "" } }] });
  const out = await openPilot(mount, g, "?name=Nova");
  await out.$("#pp-friend").click();
  await settle();
  assert.equal(out.$("#pp-friend").hidden, true);
  assert.equal(out.$("#pp-message").hidden, true);
  assert.equal(out.$("#pp-friend-msg").textContent, "You are signed out. Sign in to go on.");
  assert.match(out.$("#pp-friend-msg").querySelector("a").href, /sign-in/);
});

test("a friends list that can't be read hides Add friend and keeps Message", async () => {
  const f = fsite(["Vega"], [[500, { error: { code: "internal", message: "" } }]]);
  const { $ } = await openPilot(mount, f, "?name=Nova");
  assert.equal($("#pp-friend").hidden, true);
  assert.equal($("#pp-message").hidden, false);
  const g = fsite(["Vega"], [[401, { error: { code: "not_signed_in", message: "" } }]]);
  const out = await openPilot(mount, g, "?name=Nova");
  assert.equal(out.$("#pp-message").hidden, true, "a session that ended: signed out");
  assert.match(out.$("#pp-friend-msg").textContent, /signed out/);
});

test("hiding the profile takes the buttons away", async () => {
  const base = fsite(["Vega"], [flist()], { p: profile({ staff: true }) });
  const g = async (path, init = {}) => (path === "/api/admin/profiles/Nova"
    ? answer(200, profile({ hidden: true }))
    : base(path, init));
  g.calls = base.calls;
  const { $ } = await openPilot(mount, g, "?name=Nova");
  assert.equal($("#pp-friend").hidden, false);
  await $("#pp-mod-hide").click();
  await settle();
  assert.equal($("#pp-friend").hidden, true);
  assert.equal($("#pp-message").hidden, true);
});

/** As fsite, but each friends read and ask waits until the test lets it answer: `gate.reads` and
    `gate.posts` hold the waiting ones' answer functions. */
function gatedSite(names, first, p = profile()) {
  const gate = { reads: [], posts: [] };
  let n = 0;
  const base = site(p, { names });
  const f = async (path, init = {}) => {
    const key = `${init.method || "GET"} ${path}`;
    if (key === "GET /api/me/inbox/count") return answer(200, counts);
    if (key === "GET /api/me/friends") {
      base.calls.push({ key, body: undefined });
      if (n++ === 0) return answer(200, first);
      return new Promise((r) => gate.reads.push((list) => r(answer(200, list))));
    }
    if (key === "POST /api/me/friends") {
      const body = JSON.parse(init.body);
      base.calls.push({ key, body });
      return new Promise((r) => gate.posts.push((status, out) => r(answer(status, out))));
    }
    return base(path, init);
  };
  f.calls = base.calls;
  return { f, gate };
}
const limitErr = { error: { code: "request_limit", message: "Too many waiting." } };

test("while an ask is on its way the button waits, and a read that lands then is not drawn", async () => {
  const { f, gate } = gatedSite(["Vega"], flist());
  const { $ } = await openPilot(mount, f, "?name=Nova");
  $("#pp-friend").click();
  await settle();
  gate.posts.shift()(409, limitErr); // refused: the list is read again, slowly
  await settle();
  $("#pp-friend").click(); // asked again while that read is on its way
  await settle();
  assert.equal($("#pp-friend").disabled, true, "waits");
  assert.equal($("#pp-friend-msg").textContent, "Asking \u2068Nova\u2069\u2026");
  gate.reads.shift()(flist({ friends: [["Nova", "Vega"]] })); // lands while the ask runs
  await settle();
  assert.equal($("#pp-friend").textContent, "Add friend", "not drawn");
  gate.posts.shift()(200, { message: "Asked.", state: "asked", list: flist({ outgoing: [["Nova", "Vega"]] }) });
  await settle();
  assert.equal($("#pp-friend").textContent, "Asked");
});

test("a read that an ask's answer overtook doesn't put the old state back", async () => {
  const { f, gate } = gatedSite(["Vega"], flist());
  const { $ } = await openPilot(mount, f, "?name=Nova");
  $("#pp-friend").click();
  await settle();
  gate.posts.shift()(409, limitErr);
  await settle();
  $("#pp-friend").click();
  await settle();
  gate.posts.shift()(200, { message: "Asked.", state: "asked", list: flist({ outgoing: [["Nova", "Vega"]] }) });
  await settle();
  gate.reads.shift()(flist()); // the read from before the ask answers last
  await settle();
  assert.equal($("#pp-friend").textContent, "Asked");
});

test("after an ask, keyboard focus moves to the answer", async () => {
  const f = fsite(["Vega"], [flist()], {
    post: () => [200, { message: "Asked.", state: "asked", list: flist({ outgoing: [["Nova", "Vega"]] }) }],
  });
  const { $, doc } = await openPilot(mount, f, "?name=Nova");
  $("#pp-friend").focus();
  await $("#pp-friend").click();
  await settle();
  assert.ok(doc.activeElement === $("#pp-friend-msg"));
  assert.equal($("#pp-friend-msg").getAttribute("tabindex"), "-1");
});

test("staff who show a hidden profile get its Add friend and Message at once", async () => {
  const base = fsite(["Vega"], [flist()], { p: profile({ staff: true, hidden: true }) });
  const g = async (path, init = {}) => (path === "/api/admin/profiles/Nova"
    ? answer(200, profile({ hidden: false }))
    : base(path, init));
  g.calls = base.calls;
  const { $ } = await openPilot(mount, g, "?name=Nova");
  assert.equal($("#pp-friend").hidden, true);
  assert.equal($("#pp-message").hidden, true);
  assert.equal(inboxReads(base), 0, "not read while hidden");
  await $("#pp-mod-hide").click();
  await settle();
  assert.equal($("#pp-friend").hidden, false);
  assert.equal($("#pp-friend").textContent, "Add friend");
  assert.equal($("#pp-message").hidden, false);
});

test("Message shows only once the service answers for the inbox, as the header's Inbox link", async () => {
  for (const inbox of [[404, { error: { code: "not_found", message: "" } }], [500, { error: { code: "internal", message: "" } }]]) {
    const f = fsite(["Vega"], [flist()], { inbox });
    const { $ } = await openPilot(mount, f, "?name=Nova");
    assert.equal(inboxReads(f), 1);
    assert.equal($("#pp-message").hidden, true, `no inbox to lead to (${inbox[0]})`);
    assert.equal($("#pp-friend").hidden, false, "Add friend goes by the friends list");
  }
  const g = fsite(["Vega"], [flist()], { inbox: [401, { error: { code: "not_signed_in", message: "" } }] });
  const out = await openPilot(mount, g, "?name=Nova");
  assert.equal(out.$("#pp-message").hidden, true);
  assert.equal(out.$("#pp-friend").hidden, true, "a session that ended: signed out");
  assert.match(out.$("#pp-friend-msg").textContent, /signed out/);
});

test("once the inbox answered, Message isn't read for again when staff show the profile", async () => {
  const base = fsite(["Vega"], [flist()], { p: profile({ staff: true }) });
  const g = async (path, init = {}) => (path === "/api/admin/profiles/Nova"
    ? answer(200, profile({ hidden: false }))
    : base(path, init));
  g.calls = base.calls;
  const { $ } = await openPilot(mount, g, "?name=Nova");
  await $("#pp-mod-clear").click();
  await settle();
  assert.equal(inboxReads(base), 1);
  assert.equal($("#pp-message").hidden, false);
});
