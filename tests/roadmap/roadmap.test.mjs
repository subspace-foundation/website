// The roadmap page (static/roadmap.js, website#341): the path, the board, voting, suggesting, a
// card's edit and staff dialog, and the path editor, against a stub of the site service's
// /api/board. Run: node --test 'tests/roadmap/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router, tick } from "../zones/dom.mjs";
import { mount, matches, sortCards, call, COLUMNS } from "../../static/roadmap.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };

/** El, with the few more things a page with dialogs uses. */
class Rm extends El {
  constructor(tag, doc) {
    super(tag, doc);
    const self = this;
    this.classList = {
      add: (c) => { if (!self.classList.contains(c)) self.className = `${self.className} ${c}`.trim(); },
      remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x !== c).join(" "); },
      contains: (c) => self.className.split(/\s+/).includes(c),
      toggle: (c) => { if (self.classList.contains(c)) { self.classList.remove(c); return false; } self.classList.add(c); return true; },
    };
    this.open = false;
  }
  setAttribute(k, v) { super.setAttribute(k, v); if (k === "disabled") this.disabled = true; }
  closest(tag) { let e = this; while (e && e.tagName !== tag.toUpperCase()) e = e.parent; return e || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  scrollIntoView() { this.doc.scrolled = this; }
}

/** The page's skeleton, as templates/roadmap.html has it (the ids roadmap.js uses). */
function skeleton() {
  const doc = { createElement: (t) => new Rm(t, doc) };
  const mk = (tag, id, kids = [], props = {}) => {
    const e = new Rm(tag, doc);
    if (id) e.id = id;
    Object.assign(e, props);
    e.append(...kids);
    return e;
  };
  const closer = () => { const b = mk("button", null, [], { textContent: "Cancel" }); b.dataset.close = ""; return b; };
  const root = mk("div", null, [
    mk("button", "editpath", [], { hidden: true }), mk("ol", "steps"),
    mk("input", "q"), mk("button", "suggest"), mk("p", "status"), mk("section", "board"),
  ]);
  root.dataset.roadmap = "";
  const suggest = mk("dialog", "suggestbox", [mk("form", "suggestform", [
    mk("input", "stitle"), mk("small", "tcount"), mk("textarea", "sbody"), mk("small", "bcount"),
    mk("div", "scolfield", [mk("select", "scol")], { hidden: true }), mk("p", "sstatus"), mk("button", "ssend"), closer(),
  ])]);
  const manage = mk("dialog", "managebox", [mk("form", "manageform", [
    mk("h2", "manage-title"), mk("input", "mtitle"), mk("textarea", "mbody"),
    mk("fieldset", "mstaff", [mk("select", "mcol"), mk("input", "mnote"), mk("input", "minto"), mk("button", "mmerge"), mk("button", "mremove")]),
    mk("p", "mstatus"), closer(),
  ])]);
  const path = mk("dialog", "pathbox", [mk("form", "pathform", [mk("ol", "pathrows"), mk("button", "addstep"), mk("p", "pstatus"), closer()])]);
  const top = mk("body", null, [root, suggest, manage, path]);
  doc.querySelector = (s) => top.querySelector(s);
  doc.querySelectorAll = (s) => top.querySelectorAll(s);
  return { doc, root, top };
}

const CARD = (id, over = {}) => ({
  id, title: `Idea ${id}`, body: "", author: "Nova", status: "suggested", note: "", created: 1800000000, updated: 1800000000,
  up: 1, down: 0, net: 1, myVote: 0, merged: [], canEdit: false, canVote: true, ...over,
});
const MILESTONES = [
  { title: "Client extensions spec", state: "now", note: "Agreed" },
  { title: "Zone-managed HUD and menus", state: "next", note: "" },
];
const BOARD = (over = {}) => ({
  me: "Nova", staff: false, columns: Object.keys(COLUMNS),
  cards: [CARD(1), CARD(2, { up: 3, net: 3 }), CARD(3, { status: "shipped", canVote: false, note: "Shipped in client 0.9" })],
  milestones: MILESTONES, max: { title: 100, body: 1000, note: 140, milestones: 12 }, ...over,
});

/** A sessionStorage stand-in: the few methods the page uses, over a plain object. */
function storage(items = {}) {
  return {
    items: { ...items },
    getItem(k) { return k in this.items ? this.items[k] : null; },
    setItem(k, v) { this.items[k] = String(v); },
    removeItem(k) { delete this.items[k]; },
  };
}

async function open(routes = {}, { board = BOARD(), hash = "", confirm = () => true, sessionStorage } = {}) {
  const page = skeleton();
  const fetch = router({ "GET /api/board": [200, board], ...routes });
  const location = { hash, href: "/roadmap/" };
  await mount(page.doc, { fetch, location, window: { confirm }, sessionStorage });
  await settle();
  const $ = (id) => page.doc.querySelector("#" + id);
  const col = (k) => page.top.querySelector("." + k);
  const card = (id) => $("f" + id);
  return { ...page, fetch, location, $, col, card };
}

test("the path and the board load, columns in order and best first", async () => {
  const { $, col, card, top } = await open();
  const steps = $("steps").children;
  assert.equal(steps.length, 2);
  assert.ok(steps[0].className.includes("now"));
  assert.match(steps[0].textContent, /Client extensions spec.*Now.*Agreed/);
  assert.equal($("editpath").hidden, true, "not staff");
  const cols = $("board").children.map((c) => c.getAttribute("aria-label"));
  assert.deepEqual(cols, ["Suggested", "Planned", "In progress", "Shipped", "Declined"]);
  const ids = col("suggested").querySelector(".cards").children.map((c) => c.id);
  assert.deepEqual(ids, ["f2", "f1"], "higher score first");
  assert.equal(col("planned").querySelector(".cards").textContent, "Nothing here yet.");
  assert.match(card(3).textContent, /Shipped in client 0\.9/);
  assert.equal(card(3).querySelector(".up").disabled, true, "voting closed once shipped");
  assert.equal(card(1).querySelector(".up").disabled, false);
  assert.equal($("suggest").textContent, "Suggest an idea");
  assert.equal(top.querySelectorAll(".btn").length, 0, "no Edit on cards that aren't the viewer's");
});

test("text from the service is only ever text", async () => {
  const board = BOARD({ cards: [CARD(1, { title: "<script>alert(1)</script>", body: "<img src=x onerror=alert(1)>" })] });
  const { card } = await open({}, { board });
  assert.ok(card(1).textContent.includes("<script>alert(1)</script>"));
  assert.ok(card(1).textContent.includes("<img src=x onerror=alert(1)>"));
  assert.equal(card(1).querySelector("script"), null);
  assert.equal(card(1).querySelector("img"), null);
});

test("voting sends the vote and redraws the card; pressing it again takes it back", async () => {
  let n = 0;
  const { fetch, card } = await open({
    "POST /api/board/vote": [200, (b) => { n++; return { message: "Voted.", card: CARD(1, { up: b.vote === 1 ? 2 : 1, net: b.vote === 1 ? 2 : 1, myVote: b.vote }) }; }],
  });
  await card(1).querySelector(".up").click();
  await settle();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/board/vote", body: { id: 1, vote: 1 } });
  assert.equal(card(1).querySelector(".up").getAttribute("aria-pressed"), "true");
  assert.match(card(1).querySelector(".up").textContent, /2/);
  await card(1).querySelector(".up").click();
  await settle();
  assert.deepEqual(fetch.calls.at(-1).body, { id: 1, vote: 0 }, "pressed again: taken back");
  await card(1).querySelector(".down").click();
  await settle();
  assert.deepEqual(fetch.calls.at(-1).body, { id: 1, vote: -1 });
  assert.equal(n, 3);
});

test("a refused vote says why", async () => {
  const { card, $ } = await open({
    "POST /api/board/vote": [409, { error: { code: "voting_closed", message: "Voting is closed: it shipped." } }],
  });
  await card(1).querySelector(".up").click();
  await settle();
  assert.equal($("status").textContent, "Voting is closed: it shipped.");
  assert.equal($("status").dataset.kind, "err");
});

test("signed out, voting and suggesting go to sign in and send nothing", async () => {
  const { card, $, location, fetch } = await open({}, { board: BOARD({ me: null }) });
  assert.equal($("suggest").textContent, "Sign in to suggest");
  await card(1).querySelector(".up").click();
  assert.equal(location.href, "/sign-in/?next=%2Froadmap%2F");
  location.href = "";
  await $("suggest").click();
  assert.equal(location.href, "/sign-in/?next=%2Froadmap%2F");
  assert.ok(!fetch.calls.some((c) => c.key.startsWith("POST")));
});

test("a session that ended sends the pilot to sign in", async () => {
  const { card, location } = await open({
    "POST /api/board/vote": [401, { error: { code: "not_signed_in", message: "Sign in first." } }],
  });
  await card(1).querySelector(".up").click();
  await settle();
  assert.equal(location.href, "/sign-in/?next=%2Froadmap%2F");
});

test("suggesting adds the card and marks it; a member is not offered a column", async () => {
  const { $, fetch, card } = await open({
    "POST /api/board": [200, (b) => ({ message: "Thanks: it's on the board.", card: CARD(9, { title: b.title, body: b.body, myVote: 1, canEdit: true }) })],
  });
  await $("suggest").click();
  assert.equal($("suggestbox").open, true);
  assert.equal($("scolfield").hidden, true);
  assert.equal($("tcount").textContent, "0/100");
  $("stitle").value = "Zone HUD";
  $("sbody").value = "Gauges from the zone";
  await $("suggestform").fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/board", body: { title: "Zone HUD", body: "Gauges from the zone" } });
  assert.equal($("suggestbox").open, false);
  assert.equal($("status").textContent, "Thanks: it's on the board.");
  assert.ok(card(9).className.includes("linked"));
  assert.ok(card(9).button("Edit"), "its author may edit it");
});

test("a refused suggestion keeps the dialog open and says why", async () => {
  const { $ } = await open({
    "POST /api/board": [422, { error: { code: "invalid_card", message: "Give it a short title (a few words)." } }],
  });
  await $("suggest").click();
  $("stitle").value = "hi";
  await $("suggestform").fire("submit");
  await settle();
  assert.equal($("suggestbox").open, true);
  assert.equal($("sstatus").textContent, "Give it a short title (a few words).");
  assert.equal($("ssend").disabled, false);
});

test("staff: a column for new cards, Manage on every card, move with a note", async () => {
  const board = BOARD({ staff: true, cards: [CARD(1, { canEdit: true })] });
  const { $, fetch, card, col } = await open({
    "POST /api/board": [200, (b) => ({ message: "Thanks: it's on the board.", card: CARD(5, { title: b.title, status: b.status, canEdit: true }) })],
    "POST /api/board/move": [200, (b) => ({ message: "Moved.", card: CARD(1, { status: b.status, note: b.note.trim(), canEdit: true }) })],
  }, { board });
  assert.equal($("editpath").hidden, false);
  await $("suggest").click();
  assert.equal($("scolfield").hidden, false);
  assert.equal($("scol").children.length, 5);
  $("stitle").value = "Roadmap item";
  $("scol").value = "planned";
  await $("suggestform").fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.at(-1).body, { title: "Roadmap item", body: "", status: "planned" });
  assert.equal(col("planned").querySelector(".cards").children[0].id, "f5");

  await card(1).button("Manage").click();
  assert.equal($("managebox").open, true);
  assert.equal($("mstaff").hidden, false);
  assert.equal($("manage-title").textContent, "Edit card #1");
  $("mcol").value = "progress";
  $("mnote").value = "Started";
  await $("manageform").fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/board/move", body: { id: 1, status: "progress", note: "Started" } });
  assert.ok(!fetch.calls.some((c) => c.key === "POST /api/board/edit"), "words unchanged: no edit sent");
  assert.equal(col("progress").querySelector(".cards").children[0].id, "f1");
  assert.equal($("status").textContent, "Saved.");
});

test("an author edits the words; members see no staff fields", async () => {
  const board = BOARD({ cards: [CARD(1, { canEdit: true })] });
  const { $, fetch, card } = await open({
    "POST /api/board/edit": [200, (b) => ({ message: "Saved.", card: CARD(1, { title: b.title, canEdit: true }) })],
  }, { board });
  await card(1).button("Edit").click();
  assert.equal($("mstaff").hidden, true);
  $("mtitle").value = "Better title";
  await $("manageform").fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/board/edit", body: { id: 1, title: "Better title", body: "" } });
  assert.ok(!fetch.calls.some((c) => c.key === "POST /api/board/move"));
  assert.match(card(1).textContent, /Better title/);
});

test("staff merge a duplicate into another card and remove spam", async () => {
  const board = BOARD({ staff: true, cards: [CARD(1, { canEdit: true }), CARD(2, { canEdit: true, title: "Same idea" })] });
  const { $, fetch, card } = await open({
    "POST /api/board/merge": [200, { message: "Merged into #1.", card: CARD(1, { up: 2, net: 2, canEdit: true, merged: [{ id: 2, title: "Same idea" }] }) }],
    "POST /api/board/remove": [200, { message: "Removed." }],
  }, { board });
  await card(2).button("Manage").click();
  await $("mmerge").click();
  assert.match($("mstatus").textContent, /number of the card to keep/, "no number yet");
  $("minto").value = "#1";
  await $("mmerge").click();
  await settle();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/board/merge", body: { id: 2, into: 1 } });
  assert.equal(card(2), null);
  assert.match(card(1).textContent, /Also asked as: #2 Same idea/);
  assert.equal($("status").textContent, "Merged into #1.");

  await card(1).button("Manage").click();
  await $("mremove").click();
  await settle();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/board/remove", body: { id: 1 } });
  assert.equal(card(1), null);
  assert.equal($("status").textContent, "Removed.");
});

test("removing asks first; no means nothing is sent", async () => {
  const board = BOARD({ staff: true, cards: [CARD(1, { canEdit: true })] });
  const { $, fetch, card } = await open({}, { board, confirm: () => false });
  await card(1).button("Manage").click();
  await $("mremove").click();
  await settle();
  assert.ok(!fetch.calls.some((c) => c.key === "POST /api/board/remove"));
  assert.ok(card(1));
});

test("staff edit the path: rows in order, add a step, save replaces it", async () => {
  const board = BOARD({ staff: true });
  const { $, fetch } = await open({
    "POST /api/board/milestones": [200, (b) => ({ message: "Saved.", milestones: b.milestones.filter((m) => m.title.trim()) })],
  }, { board });
  await $("editpath").click();
  assert.equal($("pathbox").open, true);
  const rows = $("pathrows").children;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].querySelector(".ptitle").value, "Client extensions spec");
  assert.equal(rows[0].querySelector(".pstate").value, "now");
  await $("addstep").click();
  const added = $("pathrows").children[2];
  added.querySelector(".ptitle").value = "Skins";
  rows[1].querySelector(".ptitle").value = "";
  await $("pathform").fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.at(-1).body, { milestones: [
    { title: "Client extensions spec", state: "now", note: "Agreed" },
    { title: "", state: "next", note: "" },
    { title: "Skins", state: "next", note: "" },
  ] });
  assert.equal($("pathbox").open, false);
  assert.deepEqual($("steps").children.map((s) => s.querySelector("b").textContent), ["Client extensions spec", "Skins"]);
});

test("the path holds at most the service's limit of steps", async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ title: `Step ${i}`, state: "next", note: "" }));
  const { $ } = await open({}, { board: BOARD({ staff: true, milestones: many }) });
  await $("editpath").click();
  await $("addstep").click();
  assert.equal($("pathrows").children.length, 12);
  assert.equal($("pstatus").textContent, "At most 12 steps.");
});

test("finding filters every column by every word", async () => {
  const board = BOARD({ cards: [CARD(1, { title: "Zone HUD" }), CARD(2, { title: "Voice phrases", body: "From the zone" })] });
  const { $, col } = await open({}, { board });
  await $("q").type_("zone voice");
  const ids = col("suggested").querySelector(".cards").children.map((c) => c.id);
  assert.deepEqual(ids, ["f2"]);
  await $("q").type_("nothing like it");
  assert.equal(col("suggested").querySelector(".cards").textContent, "Nothing matches.");
});

test("a link to a card marks it", async () => {
  const { card } = await open({}, { hash: "#f2" });
  assert.ok(card(2).className.includes("linked"));
  assert.ok(!card(1).className.includes("linked"));
});

test("a card link survives sign-in: it is kept, and coming back marks and scrolls to the card", async () => {
  const store = storage();
  const board = BOARD({ me: null, cards: [CARD(12), CARD(1)] });
  const away = await open({}, { board, hash: "#f12", sessionStorage: store });
  await away.card(12).querySelector(".up").click();
  await settle();
  assert.equal(away.location.href, "/sign-in/?next=%2Froadmap%2F");
  assert.equal(store.items["roadmap.card"], "#f12", "the card is kept for the way back");

  const back = await open({}, { board, sessionStorage: store });
  assert.equal(back.location.hash, "#f12");
  assert.ok(back.card(12).className.includes("linked"));
  assert.equal(back.doc.scrolled?.id, "f12");
  assert.equal("roadmap.card" in store.items, false, "the key is used up");
});

test("a stored value that is not a card link is ignored and cleared", async () => {
  const store = storage({ "roadmap.card": "not-a-card" });
  const back = await open({}, { sessionStorage: store });
  assert.equal(back.location.hash, "");
  assert.equal(back.doc.scrolled, undefined);
  assert.ok(!back.card(1).className.includes("linked"));
  assert.equal("roadmap.card" in store.items, false, "the key is cleared");
});

test("when the service can't be reached the page says so", async () => {
  const page = skeleton();
  const fetch = async () => { throw new Error("offline"); };
  await mount(page.doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  assert.equal(page.doc.querySelector("#status").textContent, "Couldn't reach the site. Check your connection and try again.");
});

test("matches, sortCards and call, on their own", async () => {
  const c = CARD(4, { title: "Zone HUD", note: "Soon", author: "Lyra" });
  assert.ok(matches(c, ""));
  assert.ok(matches(c, "hud lyra"));
  assert.ok(matches(c, "#4"));
  assert.ok(!matches(c, "hud voice"));
  const sorted = sortCards([CARD(1, { status: "planned" }), CARD(2, { net: 0, up: 0 }), CARD(3, { net: 2, up: 2 }), CARD(4, { net: 0, up: 1 }), CARD(5, { net: 0, up: 1 })]);
  assert.deepEqual(sorted.map((x) => x.id), [3, 5, 4, 2, 1]);
  const missing = await call("", undefined, router({}));
  assert.deepEqual(missing, { ok: false, message: "The roadmap isn't on this site yet." });
  const gone = await call("", undefined, router({ "GET /api/board": [401, { error: { code: "not_signed_in", message: "Sign in first." } }] }));
  assert.deepEqual(gone, { ok: false, message: "Sign in first.", signin: true });
  const ok = await call("/remove", { id: 1 }, router({ "POST /api/board/remove": [200, { message: "Removed." }] }));
  assert.deepEqual(ok, { ok: true, message: "Removed." });
});

test("a card's author links to their profile; a name that changed hands stays plain text (website#639)", async () => {
  const board = BOARD({ cards: [CARD(1, { author: "Nova" }), CARD(2, { author: "Vega", author_linked: false })] });
  const { card } = await open({}, { board });
  const by = card(1).querySelector(".author");
  assert.equal(by.tagName, "A");
  assert.equal(by.href, "/pilot/?name=Nova");
  assert.equal(by.children[0].tagName, "BDI");
  assert.equal(by.children[0]._text, "Nova");
  const plain = card(2).querySelector(".author");
  assert.equal(plain.tagName, "SPAN", "not pointed at whoever holds the name now");
  assert.equal(plain.href, undefined);
  assert.equal(plain.textContent, "Vega");
  assert.match(card(2).querySelector(".by").textContent, /^by Vega · /);
});
