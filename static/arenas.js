/* The public arena page (/arenas/#zone=<id>): a linked zone's open owned arenas and its public arena
   log, for anyone, signed in or not. site.js imports this module on the page that has [data-arenas].

   It reads two public endpoints of the site service (site-service docs/api.md, "Arenas"):
   GET /api/zones/<id>/arenas and GET /api/zones/<id>/arena-log. Both hold only what the zone's log
   makes public: arena and player names, pitches, times, decisions and their reasons.
   Text from a zone is only ever set as textContent. */

import { api, messageFor, dateWords } from "./account.js";
import { eventWords, whenWords } from "./zone-arenas.js";

/** The zone id a hash names, or "". */
export function zoneFrom(hash) {
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return ""; }
  const z = p.get("zone") || "";
  return /^[A-Za-z0-9_-]{1,64}$/.test(z) ? z : "";
}

/** The sentence for a failed read. */
export function readMessage(r) {
  if (r && r.status === 404) return "No zone with that id is linked to this site.";
  if (r && r.error && r.error.code === "link_off") return "Zone links are not available on this site yet.";
  return messageFor(r);
}

/** Wires up the page in `doc`. `env` is for tests: { fetch, location, window }. */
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
  let after = 0;
  let zone = "";

  async function more() {
    const mine = seq;
    const btn = $("#ar-more");
    btn.disabled = true;
    const r = await call(`/api/zones/${encodeURIComponent(zone)}/arena-log?after=${after}`);
    btn.disabled = false;
    if (mine !== seq) return;
    if (!r.ok || !r.data || !Array.isArray(r.data.events)) { say($("#ar-log-msg"), readMessage(r)); return; }
    const events = r.data.events;
    const ol = $("#ar-log");
    // Newest first: later pages go on top.
    const items = events.map((e) => {
      const li = el("li", "ar-event");
      li.append(el("span", "ar-when", whenWords(e.at)), el("span", "ar-what", eventWords(e)));
      return li;
    }).reverse();
    ol.replaceChildren(...items, ...ol.children);
    if (events.length) after = events[events.length - 1].seq;
    btn.hidden = events.length < 200;
    if (!ol.children.length) say($("#ar-log-msg"), "Nothing has happened yet.", "info");
    else say($("#ar-log-msg"), "");
  }

  async function show() {
    const mine = ++seq;
    zone = zoneFrom(loc.hash);
    after = 0;
    const state = $("#ar-state");
    const view = $("#ar-view");
    if (!zone) {
      view.hidden = true;
      $("#ar-zone").textContent = "";
      say(state, "Open this page from a zone's link: it needs the zone's id after #zone=.", "info");
      return;
    }
    $("#ar-zone").textContent = `Zone ${zone}`;
    $("#ar-start").href = `/zones/#${new URLSearchParams({ zone, tab: "owned" })}`;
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
    await more();
  }

  $("#ar-more").addEventListener("click", () => { more(); });
  (env.window || globalThis).addEventListener?.("hashchange", () => { show(); });
  root.classList.add("mz-on");
  show();
  return { show };
}
