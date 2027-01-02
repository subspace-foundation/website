// The header's inbox key (every page, once signed in): how much is unread, and a pop-up when
// something new comes. Ported from the inbox block of the Dare zone's header, on the site
// service's GET /api/me/inbox/count (site-service docs/api.md "Inbox").
//
// It asks every half minute while the page is in view, and when the page comes back into view.
// What it has already popped up is kept in this browser and read again before each check, so
// another page or tab doesn't pop it up again.
// The inbox page itself pops nothing up: it hears the same answer ("foundation:inbox") and brings
// its lists up to date. Pilots' text is set as text.

import { api } from "./account.js";
import { pilotHref } from "./mentions.js";

export const CHECK_MS = 30000;
/** How long a pop-up stays, and how long it takes to fade. */
export const TOAST_MS = 9000;
export const FADE_MS = 600;
export const STORE_KEY = "foundation.inbox";

/** What a pop-up says happened. */
export const SAID = Object.freeze({
  reply: "replied in your thread",
  mention: "mentioned you",
  wall: "wrote on your wall",
});

/** The badge's text: nothing, the count, or "99+". */
export const badgeWords = (n) => (n > 99 ? "99+" : n > 0 ? String(n) : "");

/** A pop-up's text, at most 120 characters (whole code points). */
export function clip(text, max = 120) {
  const cs = [...String(text ?? "")];
  return cs.length > max ? cs.slice(0, max - 1).join("") + "…" : cs.join("");
}

function safeStore() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function mount(doc = document, env = {}) {
  const key = doc.querySelector(".inbox-key");
  if (!key) return null;
  const badge = key.querySelector(".inbox-badge");
  // the account menu's Inbox, shown with the key once the service answers
  const menuLink = doc.querySelector(".acct-inbox");
  const shown = (on) => { key.hidden = !on; if (menuLink) menuLink.hidden = !on; };
  const clock = env.now || (() => Date.now());
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const win = env.window || globalThis;
  const store = "store" in env ? env.store : safeStore();
  const later = env.setTimeout || ((f, ms) => setTimeout(f, ms));
  const every = env.setInterval || ((f, ms) => setInterval(f, ms));
  // who is signed in as far as this browser knows; read again at each check
  let who = "";
  const whoNow = typeof env.who === "function"
    ? () => { try { return env.who() || ""; } catch { return who; } }
    : () => env.who || "";
  who = whoNow();
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // what was popped up already: { who, seen (the `latest` seen), msgs (unread messages) }
  let seen = null, seenMsgs = null;
  function recall() {
    let kept = {};
    try { kept = JSON.parse((store && store.getItem(STORE_KEY)) || "{}") || {}; } catch { kept = {}; }
    // another pilot signed in since this page opened: start over, as on a first check
    const now = whoNow();
    if (now !== who) { who = now; seen = null; seenMsgs = null; }
    // another pilot signed in on this browser: nothing of theirs counts as seen
    if (kept.who !== who) return;
    if (Number.isInteger(kept.seen)) seen = kept.seen;
    if (Number.isInteger(kept.msgs)) seenMsgs = kept.msgs;
  }
  const keep = () => {
    try { store && store.setItem(STORE_KEY, JSON.stringify({ who, seen, msgs: seenMsgs })); } catch { /* private mode */ }
  };

  // the pop-ups' live region, there from the start so the first is announced
  const host = el("div", "toasts");
  host.setAttribute("role", "status");
  host.setAttribute("aria-live", "polite");
  // each pop-up is announced alone, not with the ones still up
  host.setAttribute("aria-atomic", "false");
  doc.body.append(host);
  function toast(title, text, href) {
    const t = el("div", "toast");
    const a = el("a", "toast-link");
    a.href = href;
    const b = el("b", "toast-title");
    b.append(...title);
    a.append(b);
    if (text) {
      const s = el("span", "toast-text", clip(text));
      s.setAttribute("dir", "auto");
      a.append(s);
    }
    const x = el("button", "toast-x", "✕");
    x.type = "button";
    x.setAttribute("aria-label", "Dismiss");
    x.addEventListener("click", () => t.remove());
    t.append(a, x);
    host.append(t);
    // it stays while the pointer is on it or it has the focus, and goes TOAST_MS after it is let
    // go (or after it came, if it never was held); letting it go again cancels the earlier timer
    let held = 0, turn = 0;
    const goLater = () => {
      const mine = ++turn;
      later(() => {
        if (held || mine !== turn) return;
        t.classList.add("gone");
        later(() => t.remove(), FADE_MS);
      }, TOAST_MS);
    };
    const hold = () => { held++; };
    const free = () => {
      if (!held) return;
      held--;
      if (!held) goLater();
    };
    t.addEventListener("pointerenter", hold);
    t.addEventListener("pointerleave", free);
    t.addEventListener("focusin", hold);
    t.addEventListener("focusout", free);
    goLater();
    return t;
  }
  const named = (name) => { const b = el("bdi", "", name); return b; };

  // stopped: signed out, or a service without the inbox; quietUntil: what a 429 asked
  let running = false, stopped = false, quietUntil = 0;
  async function check() {
    if (doc.hidden || running || stopped || clock() < quietUntil) return null;
    running = true;
    recall();
    // the first check in this browser only learns where things stand
    const after = seen === null ? "" : `?after=${seen}`;
    const r = await api("/api/me/inbox/count" + after, {}, fetchImpl);
    running = false;
    if (r.status === 401 || r.status === 404) { stopped = true; shown(false); return null; }
    if (r.status === 429) { quietUntil = clock() + (r.retryAfter ?? CHECK_MS / 1000) * 1000; return null; }
    if (!r.ok || !r.data) return null;
    const b = r.data;
    const notes = Number(b.notes) || 0, msgs = Number(b.messages) || 0;
    const unread = notes + msgs;
    shown(true);
    if (badge) { badge.textContent = badgeWords(unread); badge.hidden = unread === 0; }
    key.setAttribute("aria-label", unread ? `Inbox, ${unread} unread` : "Inbox");
    const onInbox = String(loc.pathname || "").startsWith("/inbox/");
    if (seen !== null && !onInbox) {
      for (const n of (Array.isArray(b.fresh) ? b.fresh : []).slice().reverse()) {
        toast([named(n.actor), ` ${SAID[n.kind] || "wrote"}`], n.text, `${pilotHref(n.wall)}#post-${n.id}`);
      }
      if (seenMsgs !== null && msgs > seenMsgs) {
        toast(["New message"], msgs === 1 ? "You have an unread message." : `You have ${msgs} unread messages.`, "/inbox/#messages");
      }
    }
    seen = Number(b.latest) || 0;
    seenMsgs = msgs;
    keep();
    try { win.dispatchEvent?.(new win.CustomEvent("foundation:inbox", { detail: b })); } catch { /* no events here */ }
    return b;
  }

  win.foundationCheckInbox = check;
  every(() => void check(), CHECK_MS);
  // coming back into view asks once more, even after a 401 or 404: the pilot may have signed in
  // again elsewhere, or the service come back; a refusal stops it again
  doc.addEventListener?.("visibilitychange", () => { if (!doc.hidden) { stopped = false; void check(); } });
  const first = check();
  return { check, first };
}
