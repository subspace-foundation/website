// The header's account key on every page: refreshKey asks /api/me. Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshKey, rememberPilot, HINT_KEY } from "../../static/account.js";

function header() {
  const attrs = { href: "/sign-in/" };
  const key = {
    textContent: "Sign in",
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; },
  };
  return { key, attrs, doc: { querySelector: (s) => (s === ".acct-key" ? key : null) } };
}
function memoryStore(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function fakeFetch(status, body, fail = false) {
  const calls = [];
  const f = async (path, init) => {
    calls.push({ path, init });
    if (fail) throw new TypeError("network");
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}
const ACCOUNT = { id: 1, email: "nova@example.org", email_verified: true, names: [{ name: "Nova", created_at: 1 }], created_at: 1 };

test("signed in: the key shows the pilot name and leads to the account page", async () => {
  const h = header(), store = memoryStore(), fetch = fakeFetch(200, ACCOUNT);
  assert.equal(await refreshKey(h.doc, { fetch, store }), "in");
  assert.equal(fetch.calls[0].path, "/api/me");
  assert.equal(fetch.calls[0].init.method, "GET");
  assert.equal(fetch.calls[0].init.credentials, "same-origin");
  assert.equal(h.key.textContent, "Nova");
  assert.equal(h.attrs.href, "/settings/");
  assert.equal(h.attrs["aria-label"], "Your account: Nova");
  assert.equal(store.getItem(HINT_KEY), "Nova");
});

test("signed in with no pilot name: the key says Account", async () => {
  const h = header();
  assert.equal(await refreshKey(h.doc, { fetch: fakeFetch(200, { ...ACCOUNT, names: [] }), store: memoryStore() }), "in");
  assert.equal(h.key.textContent, "Account");
  assert.equal(h.attrs.href, "/settings/");
  assert.equal(h.attrs["aria-label"], "Your account");
});

test("a 401 means signed out: Sign in, and a stale hint is dropped", async () => {
  const h = header(), store = memoryStore({ [HINT_KEY]: "Nova" });
  rememberPilot(ACCOUNT, store, h.doc); // as site.js shows the hint before the answer comes
  assert.equal(h.key.textContent, "Nova");
  const fetch = fakeFetch(401, { error: { code: "not_signed_in", message: "" } });
  assert.equal(await refreshKey(h.doc, { fetch, store }), "out");
  assert.equal(h.key.textContent, "Sign in");
  assert.equal(h.attrs.href, "/sign-in/");
  assert.equal(h.attrs["aria-label"], undefined);
  assert.equal(store.getItem(HINT_KEY), null);
});

test("the service down or a network error leaves the key as the hint set it", async () => {
  for (const fetch of [fakeFetch(502, "<html>"), fakeFetch(0, null, true)]) {
    const h = header(), store = memoryStore({ [HINT_KEY]: "Nova" });
    rememberPilot(ACCOUNT, store, h.doc);
    assert.equal(await refreshKey(h.doc, { fetch, store }), null);
    assert.equal(h.key.textContent, "Nova");
    assert.equal(store.getItem(HINT_KEY), "Nova");
  }
});

test("a page without the key asks nothing", async () => {
  const fetch = fakeFetch(200, ACCOUNT);
  assert.equal(await refreshKey({ querySelector: () => null }, { fetch, store: null }), null);
  assert.equal(fetch.calls.length, 0);
});
