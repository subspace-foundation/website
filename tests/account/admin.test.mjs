// The admin page and its link: static/admin.js shows the guide only when the site service sends it
// (200, for an admin), and account.js's adminLink makes the account page's link only for an admin.
// Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount } from "../../static/admin.js";
import { adminLink, ADMIN_GUIDE } from "../../static/account.js";

// A small DOM: enough elements for admin.js and adminLink.
function el(tag) {
  const attrs = {};
  const e = {
    tagName: tag.toUpperCase(),
    children: [],
    className: "",
    textContent: "",
    innerHTML: "",
    id: "",
    href: "",
    parent: null,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    append: (...kids) => { for (const k of kids) { k.parent = e; e.children.push(k); } },
    replaceChildren: (...kids) => { e.children = []; e.append(...kids); },
    remove: () => { if (e.parent) e.parent.children = e.parent.children.filter((c) => c !== e); },
    querySelector: (s) => find(e, s),
  };
  return e;
}
function find(root, s) {
  for (const c of root.children) {
    if ((s.startsWith("#") && c.id === s.slice(1))) return c;
    const deeper = find(c, s);
    if (deeper) return deeper;
  }
  return null;
}
function page(name = "running-the-site") {
  const root = el("div");
  root.setAttribute("data-admin-page", name);
  root.setAttribute("data-admin-title", "Running the site");
  const notFound = el("div");
  notFound.textContent = "No page here.";
  root.append(notFound);
  const doc = {
    title: "Not found · Foundation",
    createElement: el,
    querySelector: (s) => (s === "[data-admin-page]" ? root : null),
  };
  return { doc, root };
}
function fakeFetch(status, text = "", fail = false) {
  const calls = [];
  const f = async (path, init) => {
    calls.push({ path, init });
    if (fail) throw new TypeError("network");
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  };
  f.calls = calls;
  return f;
}
const GUIDE = '<p class="lede">How to look after the site.</p>';

test("an admin: the service's text replaces the 404 page", async () => {
  const { doc, root } = page(), fetch = fakeFetch(200, GUIDE);
  assert.equal(await mount(doc, { fetch }), "shown");
  assert.equal(fetch.calls[0].path, "/api/admin/pages/running-the-site");
  assert.equal(fetch.calls[0].init.credentials, "same-origin");
  const wrap = root.children[0];
  assert.equal(wrap.className, "wrap guide");
  assert.equal(wrap.children[0].textContent, "Running the site");
  assert.equal(wrap.children[1].innerHTML, GUIDE);
  assert.equal(doc.title, "Running the site · Foundation");
});

for (const [who, fetch] of [
  ["signed out or not an admin (404)", fakeFetch(404, '{"error":{"code":"not_found"}}')],
  ["the service is down", fakeFetch(502)],
  ["no network", fakeFetch(0, "", true)],
]) {
  test(`${who}: the page stays the 404 page, with no guide text`, async () => {
    const { doc, root } = page();
    assert.equal(await mount(doc, { fetch }), "hidden");
    assert.equal(root.children.length, 1);
    assert.equal(root.children[0].textContent, "No page here.");
    assert.equal(doc.title, "Not found · Foundation");
  });
}

test("a page name that is not one is never asked for", async () => {
  const { doc } = page("../me"), fetch = fakeFetch(200, GUIDE);
  assert.equal(await mount(doc, { fetch }), "hidden");
  assert.equal(fetch.calls.length, 0);
});

test("the account page links the guide for an admin only", () => {
  const doc = { createElement: el };
  const body = el("div");
  adminLink(doc, body, false);
  assert.equal(body.children.length, 0, "no link for a normal account");
  adminLink(doc, body, undefined);
  assert.equal(body.children.length, 0, "an answer without `admin` adds nothing");
  adminLink(doc, body, true);
  const sec = body.querySelector("#admin-sec");
  assert.ok(sec, "an admin gets the section");
  assert.equal(sec.children[1].children[0].href, ADMIN_GUIDE);
  assert.equal(sec.children[1].children[0].textContent, "Running the site");
  adminLink(doc, body, true);
  assert.equal(body.children.length, 1, "made once");
  adminLink(doc, body, undefined);
  assert.equal(body.children.length, 1, "kept by an answer without `admin`");
  adminLink(doc, body, false);
  assert.equal(body.children.length, 0, "taken away from a removed admin");
});
