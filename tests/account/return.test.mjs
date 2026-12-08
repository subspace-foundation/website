// "?return=": where a player goes back to after signing up or in. Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeReturn, keepReturn, takeReturn, RETURN_KEEP_MS, mount } from "../../static/account.js";

const q = (url) => `?return=${encodeURIComponent(url)}`;

test("only https on the Foundation's site or its subdomains", () => {
  for (const ok of [
    "https://subspacefoundation.com/play/",
    "https://subspacefoundation.com/fly.html?zone=a#b",
    "https://zone.subspacefoundation.com/",
    "https://A.B.SubSpaceFoundation.com/x",
  ]) assert.equal(safeReturn(q(ok)), new URL(ok).href, ok);
  for (const bad of [
    "http://subspacefoundation.com/",
    "https://evil.com/",
    "https://subspacefoundation.com.evil.com/",
    "https://evilsubspacefoundation.com/",
    "https://user:pw@subspacefoundation.com/",
    "https://subspacefoundation.com:8443/",
    "//subspacefoundation.com/",
    "/settings/",
    "javascript:alert(1)",
    "data:text/html,x",
    "",
  ]) assert.equal(safeReturn(q(bad)), "", bad);
  // A backslash is a path separator to the URL parser: the host stays ours.
  assert.equal(safeReturn(q("https://subspacefoundation.com\\@evil.com/")), "https://subspacefoundation.com/@evil.com/");
  assert.equal(safeReturn(""), "");
  assert.equal(safeReturn("?next=/settings/"), "");
  assert.equal(safeReturn(q(`https://subspacefoundation.com/${"a".repeat(2100)}`)), "", "too long");
});

function memoryStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test("a kept return address waits out the email link, once, and is checked again", () => {
  const s = memoryStore();
  keepReturn("https://subspacefoundation.com/play/", s, 1000);
  assert.equal(takeReturn(s, 1000 + RETURN_KEEP_MS - 1), "https://subspacefoundation.com/play/");
  assert.equal(takeReturn(s, 1001), "", "used up");
  keepReturn("https://subspacefoundation.com/play/", s, 0);
  assert.equal(takeReturn(s, RETURN_KEEP_MS), "", "too old");
  keepReturn("https://evil.com/", s, 0);
  assert.equal(s.m.size, 0, "a bad one is not kept");
  s.setItem("foundation.return", JSON.stringify({ url: "https://evil.com/", at: 0 }));
  assert.equal(takeReturn(s, 1), "", "checked again when used");
  s.setItem("foundation.return", "not json");
  assert.equal(takeReturn(s, 1), "");
  assert.equal(takeReturn(null), "");
});

/* The sign-up page, mounted on a small stand-in for its DOM. */
function el(found = {}, extra = {}) {
  const attrs = {};
  const e = {
    hidden: false, textContent: "", dataset: {}, disabled: false, listeners: {},
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    addEventListener: (type, fn) => { e.listeners[type] = fn; },
    querySelector: (s) => { const v = found[s]; return Array.isArray(v) ? v[0] ?? null : v ?? null; },
    querySelectorAll: (s) => { const v = found[s]; return Array.isArray(v) ? v : v ? [v] : []; },
    focus() {},
    attrs, found,
    ...extra,
  };
  return e;
}
function signUpPage() {
  const field = (value = "") => el({}, { value });
  const name = field(), email = field(), password = field();
  const withEmail = el({}, { value: "email", checked: true });
  const none = el({}, { value: "none", checked: false });
  const mode = { get value() { return none.checked ? "none" : "email"; } };
  const msgs = { "#m-sign-up-name": el(), "#m-sign-up-email": el(), "#m-sign-up-password": el() };
  const form = el({
    ...msgs, ".fieldmsg": Object.values(msgs), ".formmsg": el(), "[aria-invalid]": [],
    "button[type=submit]": el({}, { disabled: true }), "input[name=mode]": [withEmail, none],
  }, { elements: { name, email, password, mode } });
  form.dataset.form = "sign-up";
  const signInLink = el();
  signInLink.setAttribute("href", "/sign-in/");
  const shown = el();
  const sent = el({ "[data-email]": [shown], "form[data-form=resend]": [] });
  sent.hidden = true;
  const emailField = el(), warn = el();
  const root = el({
    "form[data-form=sign-up]": form, "#sent": sent, "#email-field": emailField, "#no-email-warn": warn,
    "form[data-form=resend]": [], 'a[href="/sign-in/"], a[href="/sign-up/"]': [signInLink],
  });
  root.dataset.acct = "sign-up";
  const doc = { querySelector: (s) => (s === "[data-acct]" ? root : null) };
  return { doc, form, name, email, password, withEmail, none, sent, shown, emailField, warn, signInLink };
}
function fakeFetch(status, body) {
  const calls = [];
  const f = async (path, init) => {
    calls.push({ path, body: init.body ? JSON.parse(init.body) : undefined });
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}
const submit = async (form) => { form.listeners.submit({ preventDefault() {} }); await new Promise((r) => setTimeout(r, 0)); };
const ACCOUNT = { id: 1, email: null, email_verified: false, names: [{ name: "Nova", created_at: 1 }], created_at: 1 };
const BACK = "https://subspacefoundation.com/play/";

test("no email: the warning shows, the email field hides, and sign-up goes straight back to the zone", async () => {
  const p = signUpPage(), went = [], store = memoryStore();
  const fetch = fakeFetch(200, { account: ACCOUNT, expires_at: 9 });
  mount(p.doc, { fetch, store, location: { search: q(BACK), hash: "", pathname: "/sign-up/", assign: (u) => went.push(u) } });
  assert.equal(p.warn.hidden, true, "with email is the default");
  assert.equal(p.signInLink.getAttribute("href"), `/sign-in/${q(BACK)}`, "the return travels to sign in");
  p.none.checked = true; p.withEmail.checked = false;
  p.none.listeners.change();
  assert.equal(p.warn.hidden, false);
  assert.equal(p.emailField.hidden, true);
  assert.equal(p.email.disabled, true);
  p.name.value = "Nova"; p.password.value = "correct horse";
  await submit(p.form);
  assert.deepEqual(fetch.calls, [{ path: "/api/accounts", body: { name: "Nova", password: "correct horse" } }]);
  assert.deepEqual(went, [BACK]);
  assert.equal(store.getItem("foundation.pilot"), "Nova");
});

test("no email and no return: the account page", async () => {
  const p = signUpPage(), went = [];
  mount(p.doc, { fetch: fakeFetch(200, { account: ACCOUNT, expires_at: 9 }), store: memoryStore(), location: { search: "", hash: "", pathname: "/sign-up/", assign: (u) => went.push(u) } });
  p.none.checked = true; p.withEmail.checked = false;
  p.name.value = "Nova"; p.password.value = "correct horse";
  await submit(p.form);
  assert.deepEqual(went, ["/settings/"]);
});

test("with email: the address is sent and the return waits for the link", async () => {
  const p = signUpPage(), store = memoryStore();
  const fetch = fakeFetch(202, { status: "check_email" });
  mount(p.doc, { fetch, store, location: { search: q(BACK), hash: "", pathname: "/sign-up/", assign() {} } });
  p.name.value = "Nova"; p.email.value = "nova@example.org"; p.password.value = "correct horse";
  await submit(p.form);
  assert.deepEqual(fetch.calls[0].body, { name: "Nova", email: "nova@example.org", password: "correct horse" });
  assert.equal(p.sent.hidden, false);
  assert.equal(takeReturn(store), BACK);
});

test("a return to somewhere else is ignored", async () => {
  const p = signUpPage(), went = [];
  mount(p.doc, { fetch: fakeFetch(200, { account: ACCOUNT, expires_at: 9 }), store: memoryStore(), location: { search: q("https://evil.com/"), hash: "", pathname: "/sign-up/", assign: (u) => went.push(u) } });
  assert.equal(p.signInLink.getAttribute("href"), "/sign-in/");
  p.none.checked = true; p.withEmail.checked = false;
  p.name.value = "Nova"; p.password.value = "correct horse";
  await submit(p.form);
  assert.deepEqual(went, ["/settings/"]);
});
