// The Foundry's staff tools (static/foundry-staff.js, website#144): the Reports tab, Dismiss and
// Take down, and that only an admin's page loads them, against a stub of the site service.
// Run: node --test 'tests/foundry/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "../zones/dom.mjs";
import { mount as mountFoundry } from "../../static/foundry.js";
import * as staffModule from "../../static/foundry-staff.js";
import { staffMessage, reasonWords, reportCount } from "../../static/foundry-staff.js";

const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };
const duel = { id: "foundation.duel", version: "0.1.0" };
const ITEM = (fid, name, extra = {}) => ({ fid, kind: "mode", name, made_by: "Lyra", feature: duel, size: 100, shared_at: 1796000000, updated_at: 1796000000, ...extra });
const REPORTS = () => [
  { item: ITEM("F1", "Spammy duel"), owner_id: 7, reports: [
    { rid: "R1", fid: "F1", account_id: 21, reason: "spam", note: "Links to <a>a shop</a>.", created_at: 1796100000 },
    { rid: "R2", fid: "F1", account_id: 22, reason: "offensive", note: "", created_at: 1796200000 },
  ] },
  { item: ITEM("F2", "Borrowed mode", { feature: { id: "classic.custom", version: "1.0.0" } }), owner_id: 8, reports: [
    { rid: "R3", fid: "F2", account_id: 23, reason: "not_theirs", note: "It's my zone's.", created_at: 1796300000 },
  ] },
];

/** The page's skeleton as templates/foundry.html has it. */
function page() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) {
      if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v;
    }
    e.append(...kids);
    return e;
  };
  const root = mk("div", { data: { foundry: "" } }, [
    mk("p", { id: "foundry-state" }),
    mk("div", { id: "foundry-home", hidden: true }, [
      mk("p", { id: "fd-msg" }),
      mk("div", { id: "fd-staff", hidden: true }),
      mk("section", { id: "fd-one", hidden: true }, [mk("ul", { id: "fd-item" })]),
      mk("section", { id: "fd-modes" }, [
        mk("span", { id: "fd-page-words" }),
        mk("select", { id: "fd-feature" }),
        mk("p", { id: "fd-empty", hidden: true }), mk("ul", { id: "fd-list" }),
        mk("button", { id: "fd-newer", hidden: true }), mk("button", { id: "fd-older", hidden: true }),
      ]),
    ]),
  ]);
  const body = mk("body", {}, [root]);
  doc.querySelector = (s) => body.querySelector(s);
  return { doc, root };
}

/** A stub site service: the account (admin or not), the Foundry, and the staff routes. */
function site({ admin = true, refuse = {} } = {}) {
  const calls = [];
  const open = REPORTS();
  const shared = [ITEM("F1", "Spammy duel"), ITEM("F2", "Borrowed mode"), ITEM("F3", "Fine mode")];
  const f = async (path, init = {}) => {
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const answer = (status, data) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => data });
    const nf = () => answer(404, { error: { code: "not_found", message: "" } });
    if (path === "/features/features.json") return answer(200, { format: 1, features: [] });
    if (path === "/api/me") return answer(200, { id: 1, names: [{ name: "Nova" }], ...(admin ? { admin: true } : {}) });
    if (path === "/api/me/zones") return answer(200, { zones: [] });
    if (path.startsWith("/api/foundry?")) return answer(200, { items: shared, page: 1, next: null, per_page: 24 });
    const one = /^\/api\/foundry\/([^/]+)$/.exec(path);
    if (one) { const it = shared.find((x) => x.fid === one[1]); return it ? answer(200, it) : answer(404, { error: { code: "not_shared", message: "" } }); }
    if (path.startsWith("/api/admin/")) {
      if (!admin) return nf();
      if (path === "/api/admin/foundry/reports") return answer(200, { items: open.filter((g) => g.reports.length), reasons: ["spam", "offensive", "not_theirs", "broken", "other"] });
      const d = /^\/api\/admin\/foundry\/reports\/([^/]+)\/dismiss$/.exec(path);
      if (d && method === "POST") {
        if (refuse.dismiss) return answer(...refuse.dismiss);
        const g = open.find((x) => x.reports.some((r) => r.rid === d[1]));
        if (!g) return answer(404, { error: { code: "no_such_report", message: "" } });
        g.reports = g.reports.filter((r) => r.rid !== d[1]);
        return { ok: true, status: 204, headers: { get: () => null }, json: async () => null };
      }
      const t = /^\/api\/admin\/foundry\/([^/]+)\/takedown$/.exec(path);
      if (t && method === "POST") {
        if (refuse.takedown) return answer(...refuse.takedown);
        return answer(200, { removed_copies: body.remove_copies ? 4 : 0 });
      }
    }
    return nf();
  };
  f.calls = calls;
  return f;
}

async function open(opts = {}, hash = "") {
  const { doc, root } = page();
  const fetch = site(opts);
  let imported = 0;
  mountFoundry(doc, { fetch, location: { hash }, window: {}, importStaff: async () => { imported++; return staffModule; } });
  await settle();
  const tab = (name) => root.querySelectorAll(".fd-tab").find((t) => t._text.startsWith(name));
  const group = (name) => root.querySelector("#fd-reports").querySelectorAll(".fd-group").find((g) => g.querySelector("h3")._text === name);
  return { root, fetch, imported: () => imported, tab, group };
}

/* ---------------------------------------------------------------- pure parts */

test("reasons, counts and refusals in plain words", () => {
  assert.equal(reasonWords("not_theirs"), "Not the sharer's own work");
  assert.equal(reasonWords("new_one"), "new_one");
  assert.equal(reportCount(1), "1 open report");
  assert.equal(reportCount(3), "3 open reports");
  assert.match(staffMessage({ error: { code: "not_found" } }), /Only staff can do that/);
  assert.match(staffMessage({ error: { code: "taken_down" } }), /taken down already/);
  assert.match(staffMessage({ error: { code: "no_such_report" } }), /closed already/);
  assert.match(staffMessage({ error: { code: "invalid_report", message: "Say why." } }), /refused: Say why\./);
});

/* ---------------------------------------------------------------- who gets the tools */

test("a non-admin gets no tab, no buttons, and the module is never loaded", async () => {
  const { root, fetch, imported } = await open({ admin: false }, "#item=F1");
  assert.equal(imported(), 0);
  assert.equal(root.querySelector("#fd-staff").hidden, true);
  assert.equal(root.querySelectorAll(".fd-tab").length, 0);
  assert.equal(root.button("Take down"), null);
  assert.ok(!fetch.calls.some((c) => c.path.startsWith("/api/admin/")), "nothing asked of the staff routes");
});

test("signed out: no staff module either", async () => {
  const { doc } = page();
  let imported = 0;
  const f = site();
  const out = async (path, init) => (path === "/api/me"
    ? { ok: false, status: 401, headers: { get: () => null }, json: async () => ({ error: { code: "not_signed_in", message: "" } }) }
    : f(path, init));
  mountFoundry(doc, { fetch: out, location: { hash: "" }, window: {}, importStaff: async () => { imported++; return staffModule; } });
  await settle();
  assert.equal(imported, 0);
});

test("an admin: Game modes and Reports tabs; Reports says how many wait and groups them by item", async () => {
  const { root, imported, tab, group } = await open();
  assert.equal(imported(), 1);
  assert.equal(root.querySelector("#fd-staff").hidden, false);
  assert.equal(tab("Game modes").getAttribute("aria-selected"), "true");
  assert.equal(tab("Reports")._text, "Reports (2)");
  assert.equal(root.querySelector("#fd-reports").hidden, true);
  await tab("Reports").click();
  assert.equal(tab("Reports").getAttribute("aria-selected"), "true");
  assert.equal(root.querySelector("#fd-reports").hidden, false);
  assert.equal(root.querySelector("#fd-modes").hidden, true);
  const g = group("Spammy duel");
  assert.match(g.textContent, /Made by Lyra · for foundation\.duel 0\.1\.0 · owner account 7/);
  assert.match(g.textContent, /2 open reports/);
  // a game mode editor mode reads as one (website#576), not as a bundle id
  assert.match(group("Borrowed mode").textContent, /Made by Lyra · made in the game mode editor · owner account 8/);
  assert.doesNotMatch(group("Borrowed mode").textContent, /classic\.custom/);
  assert.match(g.textContent, /Spam or advertising · account 21 · \d+ \w+ 2026/);
  assert.ok(g.all().some((e) => e._text === "Links to <a>a shop</a>."), "the note is text");
  assert.equal(g.all().filter((e) => e.tagName === "A").length, 1, "only See it");
  assert.equal(g.link("See it").href, "/foundry/#item=F1");
  await tab("Game modes").click();
  assert.equal(root.querySelector("#fd-modes").hidden, false);
  assert.equal(root.querySelector("#fd-reports").hidden, true);
});

test("Dismiss closes one report; the last one takes the item off the list", async () => {
  const { root, fetch, tab, group } = await open();
  await tab("Reports").click();
  await settle();
  const g = group("Borrowed mode");
  await g.button("Dismiss").click();
  await settle();
  assert.ok(fetch.calls.some((c) => c.method === "POST" && c.path === "/api/admin/foundry/reports/R3/dismiss"));
  assert.equal(group("Borrowed mode"), undefined);
  assert.match(root.querySelector("#fd-reports").textContent, /Dismissed the last report on Borrowed mode: it's back in the Foundry\./);
  assert.equal(tab("Reports")._text, "Reports (1)");
  const s = group("Spammy duel");
  await s.button("Dismiss").click();
  await settle();
  assert.match(s.textContent, /1 open report/);
  assert.match(s.querySelector(".fd-note")._text, /Dismissed\./);
});

test("Dismiss refused: in plain words", async () => {
  const { tab, group } = await open({ refuse: { dismiss: [404, { error: { code: "not_found", message: "" } }] } });
  await tab("Reports").click();
  await group("Borrowed mode").button("Dismiss").click();
  await settle();
  assert.match(group("Borrowed mode").querySelector(".fd-note")._text, /Only staff can do that/);
});

test("Take down from Reports: a reason; copies kept stay unless the box is ticked", async () => {
  const { root, fetch, tab, group } = await open();
  await tab("Reports").click();
  const g = group("Spammy duel");
  await g.button("Take down").click();
  const form = g.querySelector("form");
  const box = form.all().find((e) => e.tagName === "INPUT" && e.type === "checkbox");
  assert.equal(box.checked, false, "off by default");
  assert.match(form.textContent, /Also remove the copies pilots kept/);
  assert.match(form.textContent, /can't be undone/);
  await form.fire("submit");
  assert.match(g.querySelector(".fd-note")._text, /Say why it's taken down/);
  assert.ok(!fetch.calls.some((c) => c.path.endsWith("/takedown")), "nothing sent without a reason");
  form.querySelector("textarea").value = "  Advertising.  ";
  await form.fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.find((c) => c.path === "/api/admin/foundry/F1/takedown").body, { reason: "Advertising.", remove_copies: false });
  assert.equal(group("Spammy duel"), undefined);
  assert.match(root.querySelector("#fd-reports").textContent, /Took Spammy duel down\./);
  assert.equal(root.querySelector("#fd-list").children.some((c) => c.dataset.fid === "F1"), false, "gone from the gallery too");
});

test("Take down with the copies removed says how many went", async () => {
  const { root, fetch, tab, group } = await open();
  await tab("Reports").click();
  const g = group("Borrowed mode");
  await g.button("Take down").click();
  const form = g.querySelector("form");
  form.querySelector("textarea").value = "Copied from another zone.";
  form.all().find((e) => e.type === "checkbox").checked = true;
  await form.fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.find((c) => c.path === "/api/admin/foundry/F2/takedown").body, { reason: "Copied from another zone.", remove_copies: true });
  assert.match(root.querySelector("#fd-reports").textContent, /Took Borrowed mode down\. Removed 4 kept copies\./);
});

test("Take down refused: in plain words, and the item stays", async () => {
  const { tab, group } = await open({ refuse: { takedown: [409, { error: { code: "taken_down", message: "" } }] } });
  await tab("Reports").click();
  const g = group("Spammy duel");
  await g.button("Take down").click();
  g.querySelector("textarea").value = "Spam.";
  await g.querySelector("form").fire("submit");
  await settle();
  assert.match(g.querySelector(".fd-note")._text, /taken down already/);
  assert.ok(group("Spammy duel"));
});

test("an item's own view: Take down for an admin", async () => {
  const { root, fetch } = await open({}, "#item=F3");
  const one = root.querySelector("#fd-item");
  const card = one.children[0];
  await card.button("Take down").click();
  card.querySelector("textarea").value = "Broken on purpose.";
  await card.querySelector("form").fire("submit");
  await settle();
  assert.ok(fetch.calls.some((c) => c.path === "/api/admin/foundry/F3/takedown"));
  assert.match(root.querySelector("#fd-msg")._text, /Took Fine mode down\./);
  assert.equal(one.children.length, 0);
  assert.equal(root.querySelector("#fd-one").hidden, true);
  assert.equal(root.querySelector("#fd-list").button("Take down"), null, "the gallery's cards have no Take down");
});
