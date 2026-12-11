/* The public arena page (/arenas/?zone=<id>): a linked zone's open owned arenas and its public arena
   log, for anyone, signed in or not. site.js imports this module on the page that has [data-arenas].
   With no zone in the address it is the arena directory of every linked zone (arena-directory.js).

   It reads two public endpoints of the site service (site-service docs/api.md, "Arenas"):
   GET /api/zones/<id>/arenas and GET /api/zones/<id>/arena-log. Both hold only what the zone's log
   makes public: arena and player names, pitches, times, decisions and their reasons.
   Text from a zone is only ever set as textContent. */

import { api, messageFor, dateWords } from "./account.js";
import { eventWords, whenWords, LOG_PAGE, LOG_SHOWN } from "./zone-arenas.js";
import { mountDirectory } from "./arena-directory.js";

/** The zone id the address's query names (`?zone=<id>`), or "". */
export function zoneFrom(search) {
  let p;
  try { p = new URLSearchParams(String(search || "").replace(/^\?/, "")); } catch { return ""; }
  const z = p.get("zone") || "";
  return /^[A-Za-z0-9_-]{1,64}$/.test(z) ? z : "";
}

/** The sentence for a failed read. */
export function readMessage(r) {
  if (r && r.status === 404) return "No zone with that id is linked to this site.";
  if (r && r.error && r.error.code === "link_off") return "Zone links are not available on this site yet.";
  return messageFor(r);
}

/** Wires up the page in `doc`. `env` is for tests: { fetch, location, window, now }. */
export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-arenas]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const call = (path) => api(path, {}, fetchImpl);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  let seq = 0;
  let zone = "";
  let directory = null;

  /** The whole log as the site keeps it (2000 events at most), read in pages of 200; then shown
      newest first, LOG_SHOWN at a time. */
  let events = [];
  let shown = LOG_SHOWN;

  async function readLog(mine) {
    events = [];
    let after = 0;
    for (;;) {
      const r = await call(`/api/zones/${encodeURIComponent(zone)}/arena-log?after=${after}`);
      if (mine !== seq) return false;
      if (!r.ok || !r.data || !Array.isArray(r.data.events)) { say($("#ar-log-msg"), readMessage(r)); return false; }
      const page = r.data.events.filter((e) => e && Number.isInteger(e.seq) && e.seq > after);
      events.push(...page);
      if (r.data.events.length < LOG_PAGE || !page.length) return true;
      after = page[page.length - 1].seq;
    }
  }

  function renderLog() {
    const ol = $("#ar-log");
    const newest = events.slice(-shown).reverse();
    ol.replaceChildren(...newest.map((e) => {
      const li = el("li", "ar-event");
      li.append(el("span", "ar-when", whenWords(e.at)), el("span", "ar-what", eventWords(e)));
      return li;
    }));
    $("#ar-more").hidden = events.length <= shown;
    if (!events.length) say($("#ar-log-msg"), "Nothing has happened yet.", "info");
    else if (events.length > shown) say($("#ar-log-msg"), `Showing the newest ${newest.length} of ${events.length}.`, "info");
    else say($("#ar-log-msg"), "");
  }

  async function show() {
    const mine = ++seq;
    zone = zoneFrom(loc.search);
    shown = LOG_SHOWN;
    const state = $("#ar-state");
    const view = $("#ar-view");
    const dir = $("#ad-view");
    if (!zone) {
      view.hidden = true;
      $("#ar-zone").textContent = "Open arenas in every zone linked to this site.";
      say(state, "");
      dir.hidden = false;
      if (directory) directory.load();
      else directory = mountDirectory(doc, dir, { fetch: fetchImpl, now: env.now });
      return;
    }
    dir.hidden = true;
    $("#ar-zone").textContent = `Zone ${zone}`;
    $("#ar-start").href = `/my-arenas/#${new URLSearchParams({ zone })}`; // its Start an arena form
    say(state, "Loading…", "info");
    const r = await call(`/api/zones/${encodeURIComponent(zone)}/arenas`);
    if (mine !== seq) return;
    if (!r.ok || !r.data || !Array.isArray(r.data.arenas)) { view.hidden = true; say(state, readMessage(r)); return; }
    say(state, "");
    view.hidden = false;
    const list = r.data.arenas;
    const box = $("#ar-open");
    if (!list.length) {
      box.replaceChildren();
      say($("#ar-open-msg"), "No owned arenas are open now.", "info");
    } else {
      say($("#ar-open-msg"), "");
      const table = el("table", "mz-table ar-table");
      const head = el("tr");
      ["Arena", "Owner", "About", "Opened"].forEach((t) => head.append(el("th", "", t)));
      const thead = el("thead");
      thead.append(head);
      const tbody = el("tbody");
      for (const a of list) {
        const tr = el("tr");
        tr.append(el("td", "ar-arena", a.name), el("td", "ar-owner", a.owner), el("td", "ar-about", a.pitch || ""),
          el("td", "", Number.isFinite(a.created) ? dateWords(a.created) : ""));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      box.replaceChildren(table);
    }
    $("#ar-log").replaceChildren();
    if (await readLog(mine)) renderLog();
  }

  $("#ar-more").addEventListener("click", () => { shown += LOG_SHOWN; renderLog(); });
  root.classList.add("mz-on");
  show();
  return { show };
}
