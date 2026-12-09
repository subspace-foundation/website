// The game pass page (/sign-in/pass/) and the header's Sign in. Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { passReturn, passTarget, signInHref, mount, PASS_HOSTS } from "../../static/account.js";

const q = (url) => `?return=${encodeURIComponent(url)}`;
const ZONE = "https://wormhole.subspacefoundation.com/play/?arena=duel";
const PASS = { name: "Nova Two", pass: "Ab3_-Ab3_-Ab3_-Ab3_-Ab", expires_at: 1800000060 };

test("a pass goes only to the listed zone hosts, never to any other subdomain", () => {
  assert.deepEqual(PASS_HOSTS, ["wormhole.subspacefoundation.com"]);
  assert.equal(passReturn(q("https://WORMHOLE.subspacefoundation.com/play/")), "https://wormhole.subspacefoundation.com/play/");
  for (const other of [
    "https://zone.subspacefoundation.com/play/", "https://old.subspacefoundation.com/", "https://wormhole2.subspacefoundation.com/",
    "https://x.wormhole.subspacefoundation.com/", "https://wormhole.subspacefoundation.com.evil.com/",
  ]) assert.equal(passReturn(q(other)), "", other);
});

test("a pass only ever goes back to a zone's page: https, a listed host, no fragment", () => {
  assert.equal(passReturn(q(ZONE)), ZONE);
  assert.equal(passReturn(q(`${ZONE}#name=x&pass=y`)), ZONE, "an old fragment is dropped");
  for (const bad of [
    "https://subspacefoundation.com/", "https://subspacefoundation.com/settings/", // the site itself
    "https://evil.com/", "https://subspacefoundation.com.evil.com/", "http://wormhole.subspacefoundation.com/",
    "https://wormhole.subspacefoundation.com:8443/", "https://u:p@wormhole.subspacefoundation.com/",
    "//wormhole.subspacefoundation.com/", "javascript:alert(1)", "",
  ]) assert.equal(passReturn(q(bad)), "", bad);
  assert.equal(passReturn(""), "");
});

test("the pass rides in the fragment, encoded, and nowhere else", () => {
  const to = new URL(passTarget(ZONE, PASS));
  assert.equal(to.origin + to.pathname + to.search, ZONE, "the zone page as it was");
  const f = new URLSearchParams(to.hash.slice(1));
  assert.deepEqual([f.get("name"), f.get("pass"), f.get("exp")], ["Nova Two", PASS.pass, "1800000060"]);
  assert.ok(!to.search.includes(PASS.pass), "never in the query, which a server would see");
});

test("the header's Sign in comes back to the page it was clicked on", () => {
  assert.equal(signInHref("https://subspacefoundation.com/packs/?q=hud#top"),
    `/sign-in/${q("https://subspacefoundation.com/packs/?q=hud")}`);
  assert.equal(signInHref("https://subspacefoundation.com/"), `/sign-in/${q("https://subspacefoundation.com/")}`);
  for (const own of ["/sign-in/", "/sign-in/forgot/", "/sign-up/", "/settings/", "/zones/"]) {
    assert.equal(signInHref(`https://subspacefoundation.com${own}`), "/sign-in/", own);
  }
  assert.equal(signInHref("http://localhost:8000/packs/"), "/sign-in/", "only where a return is allowed");
  assert.equal(signInHref(""), "/sign-in/");
});

// ---- the page, against a fake document and service
function el(found = {}, extra = {}) {
  const attrs = {};
  const e = {
    hidden: false, textContent: "", dataset: {}, disabled: false, listeners: {}, children: [],
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    addEventListener: (type, fn) => { e.listeners[type] = fn; },
    querySelector: (s) => { const v = found[s]; return Array.isArray(v) ? v[0] ?? null : v ?? null; },
    querySelectorAll: (s) => (s === "button" ? e.children.flatMap((c) => c.children) : [].concat(found[s] ?? [])),
    append: (...c) => { e.children.push(...c); },
    focus() {},
    attrs, found,
    ...extra,
  };
  return e;
}
function passPage() {
  const state = el(), names = el(), pick = el(), noname = el(), noreturn = el(), backP = el(), back = el();
  pick.hidden = noname.hidden = noreturn.hidden = backP.hidden = true;
  const root = el({
    "#pass-state": state, "#pass-names": names, "#pass-pick": pick, "#pass-noname": noname,
    "#pass-noreturn": noreturn, "#pass-back": backP, "[data-back]": back, "form[data-form=resend]": [],
    'a[href="/sign-in/"], a[href="/sign-up/"]': [],
  });
  root.dataset.acct = "pass";
  const doc = { querySelector: (s) => (s === "[data-acct]" ? root : null), createElement: () => el() };
  return { doc, state, names, pick, noname, noreturn, back };
}
function service(answers) {
  const calls = [];
  const f = async (path, init) => {
    calls.push({ path, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = answers[`${init.method} ${path}`] ?? [500, null];
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const at = (search) => {
  const went = [];
  return { went, loc: { search, hash: "", pathname: "/sign-in/pass/", href: `https://subspacefoundation.com/sign-in/pass/${search}`,
    assign: (u) => went.push(["assign", u]), replace: (u) => went.push(["replace", u]) } };
};
const ACCOUNT = (...names) => ({ id: 1, email: null, names: names.map((name) => ({ name, created_at: 1 })), created_at: 1 });

test("signed in with one name: a pass at once, and back to the zone, replacing this page in history", async () => {
  const p = passPage(), { went, loc } = at(q(ZONE));
  const fetch = service({ "GET /api/me": [200, ACCOUNT("Nova Two")], "POST /api/me/game-pass": [200, PASS] });
  mount(p.doc, { fetch, store: memory(), location: loc });
  await tick(); await tick();
  assert.deepEqual(fetch.calls.map((c) => `${c.method} ${c.path}`), ["GET /api/me", "POST /api/me/game-pass"]);
  assert.deepEqual(fetch.calls[1].body, { name: "Nova Two" });
  assert.deepEqual(went, [["replace", passTarget(ZONE, PASS)]]);
  assert.equal(p.back.getAttribute("href"), ZONE, "the way back without signing in");
  assert.ok(!p.state.textContent.includes(PASS.pass), "the pass is never shown");
});

test("signed out: to sign in, which comes back here, then on to the zone", async () => {
  const p = passPage(), { went, loc } = at(q(ZONE));
  mount(p.doc, { fetch: service({ "GET /api/me": [401, { error: { code: "not_signed_in", message: "" } }] }), store: memory(), location: loc });
  await tick();
  assert.equal(went.length, 1);
  const [how, url] = went[0];
  assert.equal(how, "replace");
  const back = new URL(url, "https://subspacefoundation.com").searchParams.get("return");
  assert.equal(back, `https://subspacefoundation.com/sign-in/pass/${q(ZONE)}`);
});

test("several names: the player picks, and only then is a pass made", async () => {
  const p = passPage(), { went, loc } = at(q(ZONE));
  const fetch = service({ "GET /api/me": [200, ACCOUNT("Nova", "Vega")], "POST /api/me/game-pass": [200, { ...PASS, name: "Vega" }] });
  mount(p.doc, { fetch, store: memory(), location: loc });
  await tick(); await tick();
  assert.equal(p.pick.hidden, false);
  const buttons = p.names.children.map((li) => li.children[0]);
  assert.deepEqual(buttons.map((b) => b.textContent), ["Nova", "Vega"]);
  assert.equal(fetch.calls.length, 1, "no pass before a pick");
  buttons[1].listeners.click();
  await tick(); await tick();
  assert.deepEqual(fetch.calls[1].body, { name: "Vega" });
  assert.equal(went[0][1], passTarget(ZONE, { ...PASS, name: "Vega" }));
});

test("no return, or one that is not a zone: nothing is asked and nothing is made", async () => {
  for (const search of ["", q("https://evil.com/"), q("https://subspacefoundation.com/settings/")]) {
    const p = passPage(), { went, loc } = at(search);
    const fetch = service({});
    mount(p.doc, { fetch, store: memory(), location: loc });
    await tick();
    assert.equal(fetch.calls.length, 0, search);
    assert.deepEqual(went, [], search);
    assert.equal(p.noreturn.hidden, false, search);
  }
});

test("a refused pass says why and stays here", async () => {
  for (const [code, says] of [["email_not_verified", /Confirm your email/], ["rate_limited", /Too many tries/]]) {
    const p = passPage(), { went, loc } = at(q(ZONE));
    mount(p.doc, { fetch: service({ "GET /api/me": [200, ACCOUNT("Nova")], "POST /api/me/game-pass": [code === "rate_limited" ? 429 : 403, { error: { code, message: "" } }] }), store: memory(), location: loc });
    await tick(); await tick();
    assert.deepEqual(went, [], code);
    assert.match(p.state.textContent, says, code);
  }
});

test("an account with no pilot name is sent to add one", async () => {
  const p = passPage(), { went, loc } = at(q(ZONE));
  mount(p.doc, { fetch: service({ "GET /api/me": [200, ACCOUNT()] }), store: memory(), location: loc });
  await tick();
  assert.equal(p.noname.hidden, false);
  assert.deepEqual(went, []);
});
