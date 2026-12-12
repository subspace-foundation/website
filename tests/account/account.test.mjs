// Unit tests for the account pages' module. Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  api, messageFor, fieldFor, tokenFromHash, safeNext, checkName, checkPassword, waitWords, dateWords,
  rememberPilot, forgetPilot, rememberedPilot, labelKey, mount, armForm, HINT_KEY, RULES, PATHS,
} from "../../static/account.js";

/** A fetch that answers once with `status`, a JSON body (or raw text) and headers; records the call. */
function fakeFetch(status, body, headers = {}) {
  const calls = [];
  const f = async (path, init) => {
    calls.push({ path, init });
    const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (k) => headers[k] ?? headers[k.toLowerCase()] ?? null },
      json: async () => JSON.parse(text),
    };
  };
  f.calls = calls;
  return f;
}

function memoryStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const ACCOUNT = { id: 1, email: "nova@example.org", email_verified: true, names: [{ name: "Nova", created_at: 1800000000 }], created_at: 1800000000 };

test("api: a JSON POST, same-origin credentials, and the answer", async () => {
  const f = fakeFetch(200, { account: ACCOUNT, expires_at: 1 });
  const r = await api("/api/sessions", { method: "POST", body: { login: "Nova", password: "pw" } }, f);
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.account.names[0].name, "Nova");
  assert.equal(r.error, null);
  const { path, init } = f.calls[0];
  assert.equal(path, "/api/sessions");
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "same-origin");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(init.body), { login: "Nova", password: "pw" });
});

test("api: a GET sends no body; 204 has no data", async () => {
  const f = fakeFetch(204);
  const r = await api("/api/sessions/current", { method: "DELETE" }, f);
  assert.equal(r.ok, true);
  assert.equal(r.data, null);
  assert.equal(f.calls[0].init.body, undefined);
  assert.equal(f.calls[0].init.headers["Content-Type"], undefined);
});

test("api: the service's error shape, and Retry-After", async () => {
  const r = await api("/api/accounts", { method: "POST", body: {} },
    fakeFetch(429, { error: { code: "rate_limited", message: "Too many." } }, { "Retry-After": "120" }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.error, { code: "rate_limited", message: "Too many." });
  assert.equal(r.retryAfter, 120);
});

test("api: an answer that is not the service's (a proxy's HTML 502) is 'internal', not a crash", async () => {
  const r = await api("/api/me", {}, fakeFetch(502, "<html>Bad gateway</html>"));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "internal");
  const r2 = await api("/api/me", {}, fakeFetch(404, "Not found"));
  assert.equal(r2.error.code, "unknown");
});

test("api: a network failure is status 0, never a throw", async () => {
  const r = await api("/api/me", {}, async () => { throw new TypeError("Failed to fetch"); });
  assert.equal(r.status, 0);
  assert.equal(r.error.code, "network");
});

test("messages: the site's voice, and the service's own words for rule breaks", () => {
  const m = (code, message = "", retryAfter = null) => messageFor({ error: { code, message }, retryAfter });
  assert.match(m("network"), /did not answer/);
  assert.equal(m("rate_limited", "", 30), "Too many tries from here. Try again in a minute.");
  assert.equal(m("rate_limited", "", 900), "Too many tries from here. Try again in 15 minutes.");
  assert.match(m("wrong_credentials"), /do not match an account/);
  assert.equal(messageFor({ error: { code: "wrong_credentials", message: "" } }, "password"), "That is not the current password.");
  assert.equal(messageFor({ error: { code: "wrong_credentials", message: "" } }, "add-email"), "That is not the current password.");
  assert.match(m("invalid_token"), /expired or was already used/);
  assert.equal(m("invalid_name", "A pilot name is 3 to 19 characters."), "A pilot name is 3 to 19 characters.");
  assert.equal(m("name_taken", "That pilot name is taken."), "That pilot name is taken.");
  assert.match(m("whatever"), /did not work/);
  // website#330: the site service's bundle codes in the site's words, whatever the service sent.
  assert.equal(m("catalogue_off", "This site has no feature catalogue."), "This site has no bundle catalogue yet.");
  assert.equal(m("not_official", "That feature and version are not in the Foundation's catalogue."),
    "That bundle and version are not in the Foundation's catalogue, so the site does not send it.");
  assert.equal(m("bad_request", "A feature is named by id and version."), "A bundle is named by id and version.");
  for (const code of ["network", "rate_limited", "wrong_credentials", "email_not_verified", "invalid_token",
    "not_signed_in", "bad_origin", "internal", "whatever"]) {
    assert.doesNotMatch(m(code), /!/, code); // no exclamation marks
  }
});

test("wait words", () => {
  assert.equal(waitWords(null), "a minute");
  assert.equal(waitWords(61), "2 minutes");
  assert.equal(waitWords(3600), "an hour");
  assert.equal(waitWords(3 * 3600), "3 hours");
});

test("errors go to the field they are about", () => {
  assert.equal(fieldFor("invalid_name", "sign-up"), "name");
  assert.equal(fieldFor("name_taken", "add-name"), "name");
  assert.equal(fieldFor("name_limit", "add-name"), "name");
  assert.equal(fieldFor("invalid_email", "sign-up"), "email");
  assert.equal(fieldFor("invalid_password", "sign-up"), "password");
  assert.equal(fieldFor("wrong_credentials", "add-email"), "current");
  assert.equal(fieldFor("invalid_password", "password"), "new");
  assert.equal(fieldFor("wrong_credentials", "password"), "current");
  assert.equal(fieldFor("wrong_credentials", "sign-in"), null);
  assert.equal(fieldFor("rate_limited", "sign-in"), null);
  assert.equal(fieldFor("invalid_name", "forgot"), "login");
  assert.equal(fieldFor("invalid_email", "forgot"), "login");
  assert.equal(fieldFor("rate_limited", "forgot"), null);
});

test("the token comes from the fragment only, and only in the service's alphabet", () => {
  assert.equal(tokenFromHash("#t=abcDEF0123_-xyz"), "abcDEF0123_-xyz");
  assert.equal(tokenFromHash("#x=1&t=abcdefgh12"), "abcdefgh12");
  assert.equal(tokenFromHash(""), "");
  assert.equal(tokenFromHash("#t="), "");
  assert.equal(tokenFromHash("#t=short"), "");
  assert.equal(tokenFromHash("#t=<script>alert(1)</script>"), "");
});

test("after signing in, only a local path is followed", () => {
  assert.equal(safeNext("?next=/settings/"), "/settings/");
  assert.equal(safeNext(""), PATHS.settings);
  assert.equal(safeNext("?next=https://evil.example/"), PATHS.settings);
  assert.equal(safeNext("?next=//evil.example/"), PATHS.settings);
  assert.equal(safeNext("?next=/\\evil.example"), PATHS.settings);
  assert.equal(safeNext("?next=javascript:alert(1)"), PATHS.settings);
});

test("the browser's own checks follow the service's rules", () => {
  assert.equal(RULES.nameMax, 19);
  assert.equal(checkName("Nova"), "");
  assert.match(checkName("No"), /3 to 19/);
  assert.match(checkName("x".repeat(20)), /3 to 19/);
  assert.match(checkName("-Nova"), /starts with a letter or a digit/);
  assert.equal(checkPassword("12345678"), "");
  assert.match(checkPassword("1234567"), /8 to 31/);
  assert.match(checkPassword("x".repeat(32)), /8 to 31/);
});

test("dates are UTC and in words", () => {
  assert.equal(dateWords(1800000000), "15 January 2027");
});

test("the signed-in hint: first pilot name, cleared on sign-out", () => {
  const s = memoryStore();
  rememberPilot(ACCOUNT, s);
  assert.equal(s.getItem(HINT_KEY), "Nova");
  assert.equal(rememberedPilot(s), "Nova");
  forgetPilot(s);
  assert.equal(rememberedPilot(s), "");
  rememberPilot({ names: [] }, s);
  assert.equal(rememberedPilot(s), "");
  // a store that throws (private browsing) is not an error
  const bad = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); }, removeItem() { throw new Error("no"); } };
  rememberPilot(ACCOUNT, bad);
  forgetPilot(bad);
  assert.equal(rememberedPilot(bad), "");
});

test("mount does nothing on a page without an account form", () => {
  const doc = { querySelector: () => null };
  assert.equal(mount(doc, { fetch: fakeFetch(200, {}) }), null);
});

test("the header key follows the hint: the pilot name, or Sign in", () => {
  const attrs = {};
  const key = { textContent: "Sign in", setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
  const doc = { querySelector: (s) => (s === ".acct-key" ? key : null) };
  const s = memoryStore();
  rememberPilot(ACCOUNT, s, doc);
  assert.equal(key.textContent, "Nova");
  assert.equal(attrs.href, "/settings/");
  assert.equal(attrs["aria-label"], "Your account: Nova");
  forgetPilot(s, doc);
  assert.equal(key.textContent, "Sign in");
  assert.equal(attrs.href, "/sign-in/");
  assert.equal(attrs["aria-label"], undefined);
  labelKey(null, "x"); // no document (node): nothing to do
});

test("a form's button is enabled only once its submit is handled here, never posted", () => {
  const btn = { disabled: true };
  let listener = null;
  const form = {
    addEventListener: (type, fn) => { if (type === "submit") listener = fn; },
    querySelector: (s) => (s === "button[type=submit]" ? btn : null),
  };
  let handled = 0;
  assert.equal(armForm(form, () => { handled += 1; }), true);
  assert.equal(btn.disabled, false);
  let prevented = false;
  listener({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, "the browser's own POST is cancelled");
  assert.equal(handled, 1);
  assert.equal(armForm(null, () => {}), false);
});
