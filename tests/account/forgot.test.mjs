// The forgot-password page, mounted on a small stand-in for its DOM. Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount } from "../../static/account.js";

/** An element: attributes, dataset, hidden, text, and the elements found under it by selector. */
function el(found = {}, extra = {}) {
  const attrs = {};
  const e = {
    hidden: false, textContent: "", dataset: {}, disabled: false, listeners: {},
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    addEventListener: (type, fn) => { e.listeners[type] = fn; },
    querySelector: (s) => {
      const v = found[s];
      return Array.isArray(v) ? v[0] ?? null : v ?? null;
    },
    querySelectorAll: (s) => {
      const v = found[s];
      return Array.isArray(v) ? v : v ? [v] : [];
    },
    focus: () => { e.focused = true; },
    attrs,
    ...extra,
  };
  return e;
}

/** The forgot page as built: one form with a `login` field, and the "Check your email" panel. */
function forgotPage() {
  const input = el({}, { value: "" });
  const fieldmsg = el();
  const formmsg = el();
  const button = el({}, { disabled: true });
  const form = el({
    ".fieldmsg": [fieldmsg], ".formmsg": formmsg, "#m-forgot-login": fieldmsg,
    "button[type=submit]": button,
    "[aria-invalid]": [],
  }, { elements: { login: input } });
  form.dataset.form = "forgot";
  form.querySelectorAll = ((orig) => (s) => (s === "[aria-invalid]"
    ? (input.getAttribute("aria-invalid") ? [input] : []) : orig(s)))(form.querySelectorAll);
  const shown = el();
  const heading = el();
  const sent = el({ "[data-email]": [shown], h2: heading });
  sent.hidden = true;
  const root = el({ "form[data-form=forgot]": form, "#sent": sent, "form[data-form=resend]": [] });
  root.dataset.acct = "forgot";
  const doc = { querySelector: (s) => (s === "[data-acct]" ? root : null) };
  return { doc, form, input, fieldmsg, formmsg, button, sent, shown };
}

function fakeFetch(status, body) {
  const calls = [];
  const f = async (path, init) => {
    calls.push({ path, init });
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}

const env = (fetch) => ({ fetch, store: null, location: { search: "", hash: "", pathname: "/sign-in/forgot/", assign() {} } });
const submit = async (form) => {
  form.listeners.submit({ preventDefault() {} });
  await new Promise((r) => setTimeout(r, 0));
};

test("forgot posts the pilot name as {login} and shows the check-your-email panel", async () => {
  const p = forgotPage();
  const fetch = fakeFetch(202, { status: "check_email" });
  mount(p.doc, env(fetch));
  assert.equal(p.button.disabled, false, "armed");
  p.input.value = "  Nova ";
  await submit(p.form);
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].path, "/api/password/forgot");
  assert.equal(fetch.calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(fetch.calls[0].init.body), { login: "Nova" });
  assert.equal(p.form.hidden, true);
  assert.equal(p.sent.hidden, false);
  assert.equal(p.shown.textContent, "Nova");
});

test("forgot sends an email address the same way, as {login}", async () => {
  const p = forgotPage();
  const fetch = fakeFetch(202, { status: "check_email" });
  mount(p.doc, env(fetch));
  p.input.value = "nova@example.org";
  await submit(p.form);
  assert.deepEqual(JSON.parse(fetch.calls[0].init.body), { login: "nova@example.org" });
});

test("an empty field is answered here, without asking the service", async () => {
  const p = forgotPage();
  const fetch = fakeFetch(202, { status: "check_email" });
  mount(p.doc, env(fetch));
  p.input.value = "   ";
  await submit(p.form);
  assert.equal(fetch.calls.length, 0);
  assert.equal(p.fieldmsg.textContent, "Enter a pilot name or an email address.");
  assert.equal(p.input.getAttribute("aria-invalid"), "true");
  assert.equal(p.sent.hidden, true);
});

test("the service's name error shows under the field, and the form stays", async () => {
  const p = forgotPage();
  const fetch = fakeFetch(422, { error: { code: "invalid_name", message: "A pilot name is 3 to 19 characters." } });
  mount(p.doc, env(fetch));
  p.input.value = "No";
  await submit(p.form);
  assert.equal(p.fieldmsg.textContent, "A pilot name is 3 to 19 characters.");
  assert.equal(p.form.hidden, false);
  assert.equal(p.sent.hidden, true);
});
