/* The arena directory (/arenas/ with no ?zone=): the open owned arenas of every zone linked to this
   site, newest change first, for anyone, signed in or not. static/arenas.js runs it when the address
   names no zone; with ?zone=<id> it shows that zone's own arena page instead.

   It reads one public endpoint of the site service (site-service docs/api.md, "The arena
   directory"): GET /api/arenas?zone=&q=&name=&after=&limit=, which answers { arenas: [...], next }
   (name=, one arena by its exact name, since site-service#97).
   Text from a zone is only ever set as textContent, and a join link is followed only when it is an
   http or https address. */

import { api, messageFor } from "./account.js";
import { whenWords } from "./zone-arenas.js";

/** How many arenas one read asks for (the service allows 1 to 100). */
export const PAGE = 24;
/** The service's limit on a search: 64 characters on one line. */
export const Q_MAX = 64;

/** A search as the service takes it: trimmed, or a problem to say instead of asking. */
export function searchProblem(q) {
  const s = String(q || "");
  if (/[\r\n]/.test(s)) return "Search on one line.";
  if (s.trim().length > Q_MAX) return `At most ${Q_MAX} characters; this is ${s.trim().length}.`;
  return "";
}

/** The directory's address for one read; `name` asks for one arena by its exact name. */
export function directoryPath({ zone = "", q = "", name = "", after = "" } = {}) {
  const p = new URLSearchParams();
  if (zone) p.set("zone", zone);
  if (q.trim()) p.set("q", q.trim());
  if (name.trim()) p.set("name", name.trim());
  if (after) p.set("after", after);
  p.set("limit", String(PAGE));
  return `/api/arenas?${p}`;
}

/** How long ago `unix` was, from `now` (both in seconds), in words. */
export function agoWords(unix, now = Date.now() / 1000) {
  if (!Number.isFinite(unix)) return "";
  const s = Math.max(0, Math.floor(now - unix));
  const n = (v, one) => `${v} ${one}${v === 1 ? "" : "s"} ago`;
  if (s < 60) return "just now";
  if (s < 3600) return n(Math.floor(s / 60), "minute");
  if (s < 86400) return n(Math.floor(s / 3600), "hour");
  if (s < 86400 * 30) return n(Math.floor(s / 86400), "day");
  return whenWords(unix).replace(/, \d\d:\d\d UTC$/, "");
}

/** The players line, or "" when the zone has not counted them lately. */
export function playersWords(n) {
  if (!Number.isInteger(n) || n < 0) return "";
  return n === 0 ? "No one playing" : `${n} playing`;
}

/** A join link to follow, or "" (null today; only http and https addresses are ever followed). */
export function joinHref(join) {
  if (typeof join !== "string") return "";
  let u;
  try { u = new URL(join); } catch { return ""; }
  return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
}

/** The zone's name to show: its name, or its id until the zone has given one. */
export function zoneWords(zone) {
  if (!zone || typeof zone !== "object") return "";
  return typeof zone.name === "string" && zone.name ? zone.name : `Zone ${zone.id}`;
}

const ZONE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Only entries with the fields every card needs. */
function usable(a) {
  return a && typeof a === "object" && a.zone && typeof a.zone.id === "string" && ZONE_ID.test(a.zone.id)
    && typeof a.arena === "string" && a.arena && typeof a.owner === "string";
}

/** The sentence for a failed read. */
export function readWords(r) {
  if (r && r.error && r.error.code === "link_off") return "Zone links are not available on this site yet.";
  if (r && r.status === 400) return "That search can't be used. Try fewer words, on one line.";
  return messageFor(r);
}

/**
 * Runs the directory inside `box` (the page's #ad-view). `env`: { fetch, now } for tests.
 * Returns { load } (a fresh first page with the current search).
 */
export function mountDirectory(doc, box, env = {}) {
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const now = env.now || (() => Date.now() / 1000);
  const $ = (s) => box.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const list = $("#ad-list"), msg = $("#ad-msg"), more = $("#ad-more"), q = $("#ad-q"), zoneSel = $("#ad-zone");
  /** Every zone seen in an answer, for the zone filter: id → name to show. */
  const zones = new Map();
  let seq = 0, next = null, shown = 0;

  function card(a) {
    const li = el("li", "ad-card");
    const head = el("div", "ad-head");
    head.append(el("h3", "ad-name", a.arena));
    const zl = el("a", "link ad-zone", zoneWords(a.zone));
    zl.href = `/arenas/?${new URLSearchParams({ zone: a.zone.id })}`;
    head.append(zl);
    li.append(head);
    li.append(el("p", "ad-owner", `Owned by ${a.owner}`));
    if (typeof a.pitch === "string" && a.pitch) li.append(el("p", "ad-pitch", a.pitch));
    const facts = el("p", "ad-facts");
    const players = playersWords(a.players);
    if (players) facts.append(el("span", "ad-players", players));
    const ago = agoWords(a.changed_at, now());
    if (ago) {
      const t = el("span", "ad-when", `Changed ${ago}`);
      t.setAttribute("title", whenWords(a.changed_at));
      facts.append(t);
    }
    li.append(facts);
    const href = joinHref(a.join);
    if (href) {
      const j = el("a", "btn btn-primary btn-sm ad-join", "Join");
      j.href = href;
      j.setAttribute("aria-label", `Join ${a.arena}`);
      j.setAttribute("rel", "noopener");
      li.append(j);
    }
    return li;
  }

  function fillZones() {
    const picked = zoneSel.value;
    const opts = [["", "All zones"], ...[...zones].sort((x, y) => x[1].localeCompare(y[1]))];
    zoneSel.replaceChildren(...opts.map(([id, name]) => {
      const o = el("option", "", name);
      o.value = id;
      return o;
    }));
    zoneSel.value = picked;
  }

  async function read(fresh) {
    const mine = ++seq;
    const problem = searchProblem(q.value);
    if (problem) { say(msg, problem); return; }
    if (fresh) { next = null; shown = 0; }
    more.disabled = true;
    say(msg, fresh ? "Loading…" : "Loading more…", "info");
    const r = await api(directoryPath({ zone: zoneSel.value, q: q.value, after: fresh ? "" : next }), {}, fetchImpl);
    if (mine !== seq) return;
    more.disabled = false;
    if (!r.ok || !r.data || !Array.isArray(r.data.arenas)) {
      if (fresh) list.replaceChildren();
      more.hidden = fresh || !next;
      say(msg, readWords(r));
      return;
    }
    const got = r.data.arenas.filter(usable);
    for (const a of got) zones.set(a.zone.id, zoneWords(a.zone));
    fillZones();
    const cards = got.map(card);
    if (fresh) list.replaceChildren(...cards); else list.append(...cards);
    shown += cards.length;
    next = typeof r.data.next === "string" && r.data.next ? r.data.next : null;
    more.hidden = !next;
    if (shown) say(msg, "");
    else if (q.value.trim() || zoneSel.value) say(msg, "No open arena matches that search.", "info");
    else say(msg, "No arenas are open yet. Start one in a zone you play in.", "info");
  }

  $("#ad-search").addEventListener("submit", (e) => { e.preventDefault(); read(true); });
  zoneSel.addEventListener("change", () => read(true));
  more.addEventListener("click", () => read(false));
  q.addEventListener("input", () => { const p = searchProblem(q.value); if (p) say(msg, p); else if (msg.dataset.kind === "err") say(msg, ""); });
  fillZones();
  read(true);
  return { load: () => read(true) };
}
