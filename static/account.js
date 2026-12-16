/* Foundation accounts: the sign-up, confirm, sign-in, forgot, reset and settings pages.
   site.js imports this module on pages that have [data-acct]; nothing else loads it.

   The pages talk to the site service's JSON API under /api/ on the same origin (its docs/api.md).
   The session is an HttpOnly cookie this script never sees. So the header can say who is signed in
   without asking the service on every page, a successful sign-in keeps the account's first pilot
   name in localStorage (HINT_KEY); signing out, or any answer that says "not signed in", clears it.
   The hint only labels the header key: every page that shows account data asks the service. */

export const RULES = Object.freeze({
  nameMin: 3, nameMax: 19, passwordMin: 8, passwordMax: 31, names: 5, holdDays: 30,
  verifyHours: 48, resetMinutes: 60,
});
export const HINT_KEY = "foundation.pilot";
export const PATHS = Object.freeze({
  signUp: "/sign-up/", confirm: "/sign-up/confirm/", signIn: "/sign-in/",
  forgot: "/sign-in/forgot/", reset: "/sign-in/reset/", settings: "/settings/", pass: "/sign-in/pass/",
});

/* ------------------------------------------------------------------ the API */

/** One request to the site service. Never throws: a network failure is { status: 0 }.
    Answers: { ok, status, data, error: { code, message } | null, retryAfter (seconds) | null }. */
export async function api(path, { method = "GET", body } = {}, fetchImpl = globalThis.fetch) {
  const init = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetchImpl(path, init);
  } catch {
    return { ok: false, status: 0, data: null, error: { code: "network", message: "" }, retryAfter: null };
  }
  let data = null;
  if (res.status !== 204) {
    try { data = await res.json(); } catch { data = null; }
  }
  const ra = Number.parseInt(res.headers?.get?.("Retry-After") ?? "", 10);
  const retryAfter = Number.isFinite(ra) && ra >= 0 ? ra : null;
  if (res.ok) return { ok: true, status: res.status, data, error: null, retryAfter };
  const e = data && typeof data === "object" && data.error && typeof data.error === "object" ? data.error : null;
  const error = {
    code: e && typeof e.code === "string" ? e.code : (res.status >= 500 ? "internal" : "unknown"),
    message: e && typeof e.message === "string" ? e.message : "",
  };
  return { ok: false, status: res.status, data, error, retryAfter };
}

/** How long to wait, in words: "a minute", "12 minutes", "an hour", "3 hours". */
export function waitWords(seconds) {
  const m = Math.max(1, Math.ceil((seconds || 60) / 60));
  if (m === 1) return "a minute";
  if (m < 60) return `${m} minutes`;
  const h = Math.ceil(m / 60);
  return h === 1 ? "an hour" : `${h} hours`;
}

/** A zone's or the site service's own message in this site's words: they call a bundle a
    "feature" (the spec's term), and this site says bundle (website#330). Commands (?features),
    config sections ([Features]), op and file names (update_feature, features.json, feature-bundle)
    are left as they are, since a reader may have to type them. */
export function bundleTerms(text) {
  return String(text).replace(/(?<![?[\w])\b([Ff])eature(s?)\b(?![\]\w-]|\.\w)/g,
    (_, f, s) => `${f === "F" ? "B" : "b"}undle${s}`);
}

/** The sentence to show for a failed request. The service's own message is used where it is
    the most precise (the rule a name or password broke); the rest are said here, in the site's voice. */
export function messageFor(r, form = "") {
  const code = r.error ? r.error.code : "";
  switch (code) {
    case "network":
      return "The account service did not answer. Check your connection and try again.";
    case "rate_limited":
      return `Too many tries from here. Try again in ${waitWords(r.retryAfter)}.`;
    case "wrong_credentials":
      return form === "password" || form === "add-email" ? "That is not the current password."
        : "That pilot name or email and password do not match an account.";
    case "email_not_verified":
      return "This account's email address is not confirmed yet. Use the link we sent, or send a new one below.";
    case "invalid_token":
      return "This link has expired or was already used.";
    case "not_signed_in":
      return "You are signed out. Sign in again to go on.";
    case "bad_origin":
      return "The request came from another site and was refused. Open this page on the site itself and try again.";
    case "internal":
      return "Something went wrong on our side. Try again in a minute.";
    case "catalogue_off":
      return "This site has no bundle catalogue yet.";
    case "not_official":
      return "That bundle and version are not in the Foundation's catalogue, so the site does not send it.";
    default:
      return r.error && r.error.message ? bundleTerms(r.error.message) : "That did not work. Try again in a minute.";
  }
}

/** Which form field an error code is about (null: the whole form). */
export function fieldFor(code, form) {
  // "Forgot password" has one field that takes either a pilot name or an email address.
  if (form === "forgot") return code === "invalid_name" || code === "invalid_email" ? "login" : null;
  const map = {
    invalid_name: "name", name_taken: "name", name_limit: "name",
    invalid_email: "email",
    invalid_password: form === "password" ? "new" : "password",
    wrong_credentials: form === "password" || form === "add-email" ? "current" : null,
  };
  return map[code] ?? null;
}

/** The single-use token after "#t=" in a link from an email, or "". */
export function tokenFromHash(hash) {
  const m = /^#?(?:.*&)?t=([A-Za-z0-9_-]{8,128})(?:&|$)/.exec(hash || "");
  return m ? m[1] : "";
}

/** Only local paths are followed after signing in (?next=/settings/), never another site. */
export function safeNext(search, fallback = PATHS.settings) {
  let next = "";
  try { next = new URLSearchParams(search || "").get("next") || ""; } catch { next = ""; }
  return /^\/(?![/\\])[A-Za-z0-9/_.~-]*$/.test(next) ? next : fallback;
}

/** Hosts a player may be sent back to after signing up or in: the Foundation's own site and its
    subdomains (where its zones' web clients live). Linked zones do not tell the site a web host
    yet, so none of theirs is on the list. */
export const RETURN_HOST = "subspacefoundation.com";
/** How long a return address waits for the email link to be followed (the link's 48 hours). */
export const RETURN_KEEP_MS = 48 * 3600 * 1000;
const RETURN_KEY = "foundation.return";

/** The place to send the player back to, from "?return=" in `search`: an https URL on
    RETURN_HOST or one of its subdomains, on the default port, with no user name in it.
    Anything else is "" (never an open redirect). */
export function safeReturn(search) {
  let raw = "";
  try { raw = new URLSearchParams(search || "").get("return") || ""; } catch { raw = ""; }
  return checkReturn(raw);
}
function checkReturn(raw) {
  if (!raw || raw.length > 2000) return "";
  let u;
  try { u = new URL(raw); } catch { return ""; }
  const host = u.hostname.toLowerCase();
  const ok = u.protocol === "https:" && !u.username && !u.password && u.port === ""
    && (host === RETURN_HOST || host.endsWith(`.${RETURN_HOST}`));
  return ok ? u.href : "";
}
/** Keeps a return address while the player confirms their email (the link opens a new tab). */
export function keepReturn(url, store = safeStore(), now = Date.now()) {
  if (!store) return;
  try {
    if (checkReturn(url)) store.setItem(RETURN_KEY, JSON.stringify({ url, at: now }));
    else store.removeItem(RETURN_KEY);
  } catch { /* private mode */ }
}
/** The kept return address, if it is still fresh and allowed; it is used up either way. */
export function takeReturn(store = safeStore(), now = Date.now()) {
  if (!store) return "";
  let kept = null;
  try {
    kept = JSON.parse(store.getItem(RETURN_KEY) || "null");
    store.removeItem(RETURN_KEY);
  } catch { kept = null; }
  if (!kept || typeof kept.url !== "string" || !(now - kept.at < RETURN_KEEP_MS)) return "";
  return checkReturn(kept.url);
}

/** The zone pages a game pass may go to, by host: a pass is a working login, so it only ever goes to
    a page the Foundation runs a zone's game on, never to any subdomain (one with a hole in it, or a
    name left pointing somewhere else, would collect them). Add a zone's host here when it gets one. */
export const PASS_HOSTS = Object.freeze(["wormhole.subspacefoundation.com"]);
/** The zone page a game pass goes back to, from "?return=": the rule above, and a host on PASS_HOSTS,
    with any fragment dropped. "" for anything else. */
export function passReturn(search) {
  const back = safeReturn(search);
  if (!back) return "";
  const u = new URL(back);
  if (!PASS_HOSTS.includes(u.hostname.toLowerCase())) return "";
  u.hash = "";
  return u.href;
}
/** Where a game pass goes: the zone page, with the pass in the fragment (#name=…&pass=…&exp=…).
    A fragment never reaches a server, nor a Referer; the zone page clears it from the address at once. */
export function passTarget(back, pass) {
  const u = new URL(back);
  u.hash = new URLSearchParams({ name: pass.name, pass: pass.pass, exp: String(pass.expires_at) }).toString();
  return u.href;
}
/** The header's Sign in, from the page `here` (a URL): back to that page after signing in, except
    from the account pages themselves (they go to the account page, as before). */
export function signInHref(here) {
  let u;
  try { u = new URL(here); } catch { return PATHS.signIn; }
  const own = ["/sign-in/", "/sign-up/", "/settings/", "/zones/"].some((p) => u.pathname.startsWith(p));
  u.hash = "";
  if (own || !safeReturn(`?return=${encodeURIComponent(u.href)}`)) return PATHS.signIn;
  return `${PATHS.signIn}?return=${encodeURIComponent(u.href)}`;
}

/** Checks the browser can make before asking the service; the service checks again. */
export function checkName(name) {
  const n = name.length;
  if (n < RULES.nameMin || n > RULES.nameMax) return `A pilot name is ${RULES.nameMin} to ${RULES.nameMax} characters.`;
  if (!/^[A-Za-z0-9]/.test(name)) return "A pilot name starts with a letter or a digit.";
  return "";
}
export function checkPassword(pw) {
  if (pw.length < RULES.passwordMin || pw.length > RULES.passwordMax) {
    return `A password is ${RULES.passwordMin} to ${RULES.passwordMax} characters.`;
  }
  return "";
}

/** "6 December 2026", from Unix seconds, in UTC so every reader sees the same date. */
export function dateWords(unix) {
  const d = new Date(unix * 1000);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/* ---------------------------------------------------------- the signed-in hint */

export function rememberPilot(account, store = safeStore(), doc = globalThis.document) {
  const name = account && Array.isArray(account.names) && account.names[0] ? account.names[0].name : "";
  labelKey(doc, name, Boolean(account));
  if (!store) return;
  try { if (name) store.setItem(HINT_KEY, name); else store.removeItem(HINT_KEY); } catch { /* private mode */ }
}
export function forgetPilot(store = safeStore(), doc = globalThis.document) {
  labelKey(doc, "");
  try { store && store.removeItem(HINT_KEY); } catch { /* private mode */ }
}
/** The header's account key: the pilot name (or "Account" when signed in without one) leading to
    the account page, or "Sign in". */
export function labelKey(doc, name, signedIn = Boolean(name)) {
  const key = doc && doc.querySelector ? doc.querySelector(".acct-key") : null;
  if (!key) return;
  key.textContent = signedIn ? name || "Account" : "Sign in";
  key.setAttribute("href", signedIn ? PATHS.settings : signInHref(doc.location ? doc.location.href : ""));
  if (signedIn) key.setAttribute("aria-label", `Your account${name ? `: ${name}` : ""}`);
  else key.removeAttribute("aria-label");
}

/**
 * Asks the service who is signed in and sets the header key from the answer: the account's first
 * pilot name, or "Sign in" on a 401. Any other answer (the service down, a network error) leaves
 * the key as the stored hint set it. Returns "in", "out" or null. `env` is for tests: { fetch, store }.
 */
export async function refreshKey(doc = globalThis.document, env = {}) {
  if (!doc || !doc.querySelector || !doc.querySelector(".acct-key")) return null;
  const store = "store" in env ? env.store : safeStore();
  const r = await api("/api/me", {}, env.fetch || globalThis.fetch.bind(globalThis));
  if (r.ok && r.data && typeof r.data === "object") {
    rememberPilot(r.data, store, doc);
    return "in";
  }
  if (r.status === 401) {
    forgetPilot(store, doc);
    return "out";
  }
  return null;
}
export function rememberedPilot(store = safeStore()) {
  try { return (store && store.getItem(HINT_KEY)) || ""; } catch { return ""; }
}
function safeStore() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/* ---------------------------------------------------------------- the pages */

/** Wires up the account page in `doc`. `env` is for tests: { fetch, location, store }. */
/**
 * Wires a form's submit to `handler` and only then enables its submit button. The pages render every
 * account form's button disabled, so a submit before this module has loaded (or with it blocked)
 * cannot post the form, password and all, to the static page: with the default button disabled,
 * browsers do not submit on Enter either. Returns whether the form was armed.
 */
export function armForm(form, handler) {
  if (!form) return false;
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    handler(ev);
  });
  const btn = form.querySelector("button[type=submit]");
  if (btn) btn.disabled = false;
  return true;
}

/** The admin guide's address, linked from the account page for admins only. */
export const ADMIN_GUIDE = "/settings/running-the-site/";

/**
 * The account page's "Running the site" link: made only when `admin` is true, and taken away
 * when it is false, so the page holds no link to it for anyone else. An answer without `admin`
 * (the name and email endpoints) leaves it as it is.
 */
export function adminLink(doc, container, admin) {
  if (!container || typeof admin !== "boolean") return;
  const old = container.querySelector("#admin-sec");
  if (!admin) { if (old) old.remove(); return; }
  if (old) return;
  const sec = doc.createElement("section");
  sec.className = "set-sec";
  sec.id = "admin-sec";
  const head = doc.createElement("div");
  head.className = "sec-head";
  const h = doc.createElement("h2");
  h.className = "h2";
  h.textContent = "Site admin";
  head.append(h);
  const p = doc.createElement("p");
  const a = doc.createElement("a");
  a.className = "arrow-link";
  a.href = ADMIN_GUIDE;
  a.textContent = "Running the site";
  p.append(a);
  sec.append(head, p);
  container.append(sec);
}

/** The account page's Zones and Armory lists (account-lists.js, website#326). If that module can't
    be loaded or fails, each section says so instead of staying on "Reading…". `load` is for tests. */
export async function showAccountLists(doc, env = {}, load = () => import("./account-lists.js")) {
  try {
    const m = await load();
    await m.showLists(doc, env);
  } catch {
    const say = (id, text) => {
      const n = doc.querySelector(`#${id}`);
      if (n && /^Reading/.test(n.textContent || "")) n.textContent = text;
    };
    say("zones-note", "Your zones couldn't be shown here. Reload the page, or open All of my zones.");
    say("armory-note", "Your Armory couldn't be shown here. Reload the page, or open All of my Armory.");
  }
}

export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-acct]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const store = "store" in env ? env.store : safeStore();
  const call = (path, opts) => api(path, opts, fetchImpl);
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const go = (path) => { loc.assign(path); };

  function show(el, on) { if (el) el.hidden = !on; }
  function say(el, text, kind = "err") {
    if (!el) return;
    el.textContent = text || "";
    el.dataset.kind = text ? kind : "";
  }
  function clear(form) {
    $$(".fieldmsg", form).forEach((m) => say(m, ""));
    $$("[aria-invalid]", form).forEach((i) => i.removeAttribute("aria-invalid"));
    say($(".formmsg", form), "");
  }
  function fieldError(form, field, text) {
    const input = form.elements[field];
    const msg = $(`#m-${form.dataset.form}-${field}`, form);
    if (input && msg) {
      input.setAttribute("aria-invalid", "true");
      say(msg, text);
      return input;
    }
    say($(".formmsg", form), text);
    return null;
  }
  /** Shows a failed request where it belongs and moves focus there. */
  function fail(form, r) {
    if (r.error && r.error.code === "not_signed_in") forgetPilot(store, doc);
    const field = fieldFor(r.error && r.error.code, form.dataset.form);
    const text = messageFor(r, form.dataset.form);
    const input = field ? fieldError(form, field, text) : null;
    if (!input) say($(".formmsg", form), text);
    (input || $(".formmsg", form))?.focus?.();
  }
  async function busy(form, work) {
    const btn = $("button[type=submit]", form);
    if (form.getAttribute("aria-busy") === "true") return;
    form.setAttribute("aria-busy", "true");
    if (btn) btn.disabled = true;
    try { await work(); } finally {
      form.removeAttribute("aria-busy");
      if (btn) btn.disabled = false;
    }
  }
  function onSubmit(form, handler) {
    armForm(form, () => {
      clear(form);
      busy(form, () => handler(form));
    });
  }
  const val = (form, name) => (form.elements[name] ? String(form.elements[name].value) : "");

  /* "Check your email", with a way to send the link again. Used by sign-up and sign-in. */
  function checkEmail(panel, email) {
    if (!panel) return;
    $$("[data-email]", panel).forEach((el) => { el.textContent = email; });
    const again = $("form[data-form=resend]", panel);
    if (again && again.elements.email) again.elements.email.value = email;
    show(panel, true);
    $("h2", panel)?.focus?.();
  }
  function resendForm(form) {
    onSubmit(form, async (f) => {
      const email = val(f, "email").trim();
      const r = await call("/api/accounts/verify/resend", { method: "POST", body: { email } });
      if (!r.ok) return fail(f, r);
      say($(".formmsg", f), `If ${email} has an account that is not confirmed yet, a new link is on its way.`, "ok");
    });
  }
  $$("form[data-form=resend]").forEach(resendForm);

  const page = root.dataset.acct;
  // "?return=": where to send the player when they are done (a zone's page). The links between
  // the account pages carry it along.
  const back = safeReturn(loc.search);
  if (back) {
    $$('a[href="/sign-in/"], a[href="/sign-up/"]').forEach((a) => {
      a.setAttribute("href", `${a.getAttribute("href")}?return=${encodeURIComponent(back)}`);
    });
  }

  if (page === "sign-up") {
    const form = $("form[data-form=sign-up]");
    const noEmail = () => Boolean(form && form.elements.mode && form.elements.mode.value === "none");
    const mode = () => {
      const none = noEmail();
      show($("#email-field"), !none);
      show($("#no-email-warn"), none);
      if (form && form.elements.email) form.elements.email.disabled = none;
    };
    $$("input[name=mode]", form || root).forEach((i) => i.addEventListener("change", mode));
    mode();
    onSubmit(form, async (f) => {
      const name = val(f, "name").trim(), email = val(f, "email").trim(), password = val(f, "password");
      const bad = checkName(name) ? ["name", checkName(name)] : checkPassword(password) ? ["password", checkPassword(password)] : null;
      if (bad) { fieldError(f, bad[0], bad[1])?.focus(); return; }
      if (noEmail()) {
        const r = await call("/api/accounts", { method: "POST", body: { name, password } });
        if (!(r.ok && r.data && r.data.account)) return fail(f, r);
        rememberPilot(r.data.account, store, doc);
        return go(back || PATHS.settings);
      }
      const r = await call("/api/accounts", { method: "POST", body: { name, email, password } });
      if (!r.ok) return fail(f, r);
      keepReturn(back, store);
      show(form, false);
      checkEmail($("#sent"), email);
    });
  }

  if (page === "confirm") {
    const token = tokenFromHash(loc.hash);
    const state = $("#confirm-state");
    if (!token) {
      say(state, "This page confirms an email address from the link we send. Open the link from the email, or send a new one.", "info");
      show($("#confirm-again"), true);
    } else {
      say(state, "Confirming your email address…", "info");
      (async () => {
        const r = await call("/api/accounts/verify", { method: "POST", body: { token } });
        if (globalThis.history && globalThis.history.replaceState) {
          try { globalThis.history.replaceState(null, "", loc.pathname); } catch { /* not allowed */ }
        }
        if (r.ok && r.data && r.data.account) {
          rememberPilot(r.data.account, store, doc);
          const to = back || takeReturn(store);
          if (to) return go(to);
          const name = r.data.account.names?.[0]?.name || "";
          say(state, "");
          $$("[data-name]").forEach((el) => { el.textContent = name; });
          show($("#confirmed"), true);
          $("#confirmed h2")?.focus?.();
        } else {
          say(state, messageFor(r) + (r.error?.code === "invalid_token" ? " Send a new one below." : ""));
          show($("#confirm-again"), true);
        }
      })();
    }
  }

  if (page === "pass") {
    // A game pass for a zone's browser game: signed in (or sent to sign in, and back here), pick a
    // pilot name if there are several, then back to the zone with the pass. The pass is never shown,
    // stored or logged; this page leaves history (replace) so Back from the zone does not come here.
    const zone = passReturn(loc.search);
    const state = $("#pass-state");
    const list = $("#pass-names");
    const leave = (url) => (loc.replace ? loc.replace(url) : loc.assign(url));
    const backLink = $("[data-back]");
    if (!zone) {
      show($("#pass-noreturn"), true);
    } else {
      if (backLink) backLink.setAttribute("href", zone);
      show($("#pass-back"), true);
      const here = new URL(`${PATHS.pass}?return=${encodeURIComponent(zone)}`, loc.href).href;
      const toSignIn = () => leave(`${PATHS.signIn}?return=${encodeURIComponent(here)}`);
      const buttons = () => (list ? Array.from(list.querySelectorAll("button")) : []);
      const fly = async (name) => {
        say(state, `Getting a pass for ${name}…`, "info");
        buttons().forEach((b) => { b.disabled = true; });
        const r = await call("/api/me/game-pass", { method: "POST", body: { name } });
        if (r.ok && r.data && typeof r.data.pass === "string") return leave(passTarget(zone, r.data));
        buttons().forEach((b) => { b.disabled = false; });
        if (r.error && r.error.code === "not_signed_in") return toSignIn();
        if (r.error && r.error.code === "email_not_verified") {
          say(state, "Confirm your email address first: use the link we sent, then come back here.");
        } else {
          say(state, messageFor(r));
        }
        if (state && state.focus) state.focus();
      };
      (async () => {
        say(state, "Checking who is signed in…", "info");
        const r = await call("/api/me");
        if (r.status === 401) {
          forgetPilot(store, doc);
          return toSignIn();
        }
        if (!(r.ok && r.data && Array.isArray(r.data.names))) return say(state, messageFor(r));
        rememberPilot(r.data, store, doc);
        const names = r.data.names.map((n) => n && n.name).filter((n) => typeof n === "string" && n);
        if (!names.length) { say(state, ""); return show($("#pass-noname"), true); }
        if (names.length === 1) return fly(names[0]);
        say(state, "");
        if (list) {
          for (const name of names) {
            const li = doc.createElement("li");
            const b = doc.createElement("button");
            b.type = "button";
            b.className = "btn btn-primary";
            b.textContent = name;
            b.addEventListener("click", () => fly(name));
            li.append(b);
            list.append(li);
          }
        }
        show($("#pass-pick"), true);
      })();
    }
  }

  if (page === "sign-in") {
    const form = $("form[data-form=sign-in]");
    onSubmit(form, async (f) => {
      const login = val(f, "login").trim(), password = val(f, "password");
      const r = await call("/api/sessions", { method: "POST", body: { login, password } });
      if (r.ok && r.data && r.data.account) {
        rememberPilot(r.data.account, store, doc);
        return go(back || safeNext(loc.search));
      }
      fail(f, r);
      if (r.error && r.error.code === "email_not_verified") {
        const again = $("#signin-again");
        if (again && login.includes("@")) again.querySelector("input[name=email]").value = login;
        show(again, true);
      }
    });
    // Already signed in (the hint says so): offer the account instead of a second sign-in.
    const name = rememberedPilot(store);
    if (name) {
      $$("[data-name]").forEach((el) => { el.textContent = name; });
      show($("#already"), true);
    }
  }

  if (page === "forgot") {
    const form = $("form[data-form=forgot]");
    onSubmit(form, async (f) => {
      // A pilot name, or an email address if it holds an "@"; the service tells them apart.
      const login = val(f, "login").trim();
      if (!login) { fieldError(f, "login", "Enter a pilot name or an email address.")?.focus(); return; }
      const r = await call("/api/password/forgot", { method: "POST", body: { login } });
      if (!r.ok) return fail(f, r);
      show(form, false);
      checkEmail($("#sent"), login);
    });
  }

  if (page === "reset") {
    const token = tokenFromHash(loc.hash);
    const form = $("form[data-form=reset]");
    if (globalThis.history && globalThis.history.replaceState && token) {
      try { globalThis.history.replaceState(null, "", loc.pathname); } catch { /* not allowed */ }
    }
    if (!token) {
      show(form, false);
      show($("#reset-none"), true);
    }
    onSubmit(form, async (f) => {
      const password = val(f, "password"), again = val(f, "again");
      const bad = checkPassword(password);
      if (bad) { fieldError(f, "password", bad)?.focus(); return; }
      if (password !== again) { fieldError(f, "again", "The two passwords are not the same.")?.focus(); return; }
      const r = await call("/api/password/reset", { method: "POST", body: { token, password } });
      if (r.ok && r.data && r.data.account) {
        rememberPilot(r.data.account, store, doc);
        return go(PATHS.settings);
      }
      fail(f, r);
      if (r.error && r.error.code === "invalid_token") show($("#reset-new-link"), true);
    });
  }

  if (page === "settings") settings();

  function settings() {
    const state = $("#settings-state");
    const body = $("#settings-body");
    let account = null;
    let listsShown = false;

    function render(a) {
      account = a;
      rememberPilot(a, store, doc);
      $$("[data-name]").forEach((el) => { el.textContent = a.names[0] ? a.names[0].name : ""; });
      $$("[data-email]").forEach((el) => { el.textContent = a.email || ""; });
      show($("#email-confirmed"), Boolean(a.email));
      show($("#email-none"), !a.email);
      show($("#add-email"), !a.email);
      $$("[data-since]").forEach((el) => { el.textContent = dateWords(a.created_at); });
      const list = $("#names");
      list.replaceChildren(...a.names.map((n) => nameRow(n, a.names.length)));
      $("#names-count").textContent = `${a.names.length} of ${RULES.names}`;
      const add = $("form[data-form=add-name]");
      const full = a.names.length >= RULES.names;
      add.elements.name.disabled = full;
      $("button[type=submit]", add).disabled = full;
      show($("#names-full"), full);
      adminLink(doc, body, a.admin);
      // Zones and Armory, listed (website#326): their own module, read once the account is known.
      if (!listsShown && $("#zones-list")) {
        listsShown = true;
        showAccountLists(doc, env);
      }
    }

    function nameRow(n, count) {
      const li = doc.createElement("li");
      li.className = "name-row";
      const main = doc.createElement("div");
      main.className = "name-main";
      const strong = doc.createElement("span");
      strong.className = "name";
      strong.textContent = n.name;
      const since = doc.createElement("span");
      since.className = "since";
      since.textContent = `Added ${dateWords(n.created_at)}`;
      main.append(strong, since);
      const acts = doc.createElement("div");
      acts.className = "name-acts";
      const rm = doc.createElement("button");
      rm.type = "button";
      rm.className = "btn btn-secondary btn-sm";
      rm.textContent = "Remove";
      rm.setAttribute("aria-label", `Remove ${n.name}`);
      if (count <= 1) {
        rm.disabled = true;
        rm.title = "";
        const why = doc.createElement("span");
        why.className = "why";
        why.textContent = "An account keeps at least one name.";
        acts.append(why);
      }
      rm.addEventListener("click", () => confirmRemove(li, n.name));
      acts.append(rm);
      li.append(main, acts);
      return li;
    }

    function confirmRemove(li, name) {
      const box = doc.createElement("div");
      box.className = "name-confirm";
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", `Remove ${name}`);
      const p = doc.createElement("p");
      p.textContent = `Remove ${name}? For ${RULES.holdDays} days only this account can take it back; after that anyone may.`;
      const yes = doc.createElement("button");
      yes.type = "button";
      yes.className = "btn btn-primary btn-sm";
      yes.textContent = "Remove";
      const no = doc.createElement("button");
      no.type = "button";
      no.className = "btn btn-secondary btn-sm";
      no.textContent = "Keep it";
      const msg = doc.createElement("p");
      msg.className = "formmsg";
      msg.setAttribute("role", "alert");
      msg.tabIndex = -1;
      const row = doc.createElement("div");
      row.className = "acts";
      row.append(yes, no);
      box.append(p, row, msg);
      li.replaceChildren(box);
      no.addEventListener("click", () => { render(account); $(`button[aria-label="Remove ${cssEscape(name)}"]`)?.focus(); });
      yes.addEventListener("click", async () => {
        yes.disabled = no.disabled = true;
        const r = await call(`/api/me/names/${encodeURIComponent(name)}`, { method: "DELETE" });
        if (r.ok && r.data) {
          render(r.data);
          say($("#names-msg"), `${name} was removed.`, "ok");
          return;
        }
        yes.disabled = no.disabled = false;
        if (r.error && r.error.code === "not_signed_in") return signedOut();
        say(msg, messageFor(r));
        msg.focus();
      });
      no.focus();
    }

    function signedOut() {
      forgetPilot(store, doc);
      go(`${PATHS.signIn}?next=${encodeURIComponent(PATHS.settings)}`);
    }

    onSubmit($("form[data-form=add-email]"), async (f) => {
      const email = val(f, "email").trim();
      if (!email) { fieldError(f, "email", "Enter an email address.")?.focus(); return; }
      const current = val(f, "current");
      if (!current) { fieldError(f, "current", "Enter your current password.")?.focus(); return; }
      const r = await call("/api/me/email", { method: "POST", body: { email, current } });
      if (r.ok) {
        f.elements.current.value = "";
        say($(".formmsg", f), `A link is on its way to ${email}. The address is added when you follow it.`, "ok");
        return;
      }
      if (r.error && r.error.code === "not_signed_in") return signedOut();
      fail(f, r);
    });

    onSubmit($("form[data-form=add-name]"), async (f) => {
      say($("#names-msg"), "");
      const name = val(f, "name").trim();
      const bad = checkName(name);
      if (bad) { fieldError(f, "name", bad)?.focus(); return; }
      const own = account && account.names.find((n) => n.name.toLowerCase() === name.toLowerCase());
      if (own) { fieldError(f, "name", `${own.name} is already on this account.`)?.focus(); return; }
      const r = await call("/api/me/names", { method: "POST", body: { name } });
      if (r.ok && r.data) {
        // only clear what was sent: a name typed while the request was out stays
        if (val(f, "name").trim() === name) f.elements.name.value = "";
        render(r.data);
        say($("#names-msg"), `${name} was added.`, "ok");
        return;
      }
      if (r.error && r.error.code === "not_signed_in") return signedOut();
      fail(f, r);
    });

    onSubmit($("form[data-form=password]"), async (f) => {
      const current = val(f, "current"), next = val(f, "new"), again = val(f, "again");
      const bad = checkPassword(next);
      if (bad) { fieldError(f, "new", bad)?.focus(); return; }
      if (next !== again) { fieldError(f, "again", "The two passwords are not the same.")?.focus(); return; }
      const r = await call("/api/me/password", { method: "POST", body: { current, new: next } });
      if (r.ok) {
        f.reset();
        say($(".formmsg", f), "Password changed. Every other session was signed out.", "ok");
        return;
      }
      if (r.error && r.error.code === "not_signed_in") return signedOut();
      fail(f, r);
    });

    const out = $("#sign-out");
    out?.addEventListener("click", async () => {
      out.disabled = true;
      const r = await call("/api/sessions/current", { method: "DELETE" });
      if (r.ok || (r.error && r.error.code === "not_signed_in")) {
        forgetPilot(store, doc);
        return go(PATHS.signIn);
      }
      out.disabled = false;
      say($("#sign-out-msg"), messageFor(r));
    });

    say(state, "Loading your account…", "info");
    (async () => {
      const r = await call("/api/me");
      if (r.ok && r.data) {
        say(state, "");
        render(r.data);
        show(body, true);
        return;
      }
      if (r.error && r.error.code === "not_signed_in") return signedOut();
      say(state, messageFor(r));
    })();
  }

  return page;
}

function cssEscape(s) {
  return globalThis.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&");
}
