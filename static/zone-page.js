/* A featured zone's page (/zones/wormhole/): its open arenas, from the arena directory.

   It reads one public endpoint of the site service (site-service docs/api.md, "The arena
   directory"): GET /api/arenas. With the zone's id (data-zone-id) it asks for that zone's arenas;
   while the build does not know the id it reads the directory and keeps the arenas of the zone with
   the page's name (data-zone-name). Text from a zone is only ever set as textContent, and a join
   link is followed only when it is an http or https address. site.js imports it on the page that
   has [data-zone-page]. */

import { api } from "./account.js";
import { directoryPath, playersWords, agoWords, joinHref, readWords } from "./arena-directory.js";

/** The directory read for the page: the zone's own, or (no id) the newest of every zone. */
export function zonePath(zoneId) {
  return zoneId ? directoryPath({ zone: zoneId }) : "/api/arenas?limit=100";
}

/** The entries of the zone: by id when the page has one, else by the zone's name. */
export function zoneArenas(arenas, { id = "", name = "" } = {}) {
  if (!Array.isArray(arenas)) return [];
  return arenas.filter((a) => a && typeof a === "object" && a.zone && typeof a.arena === "string" && a.arena
    && typeof a.owner === "string"
    && (id ? a.zone.id === id : (typeof a.zone.name === "string" && a.zone.name === name)));
}

/** Wires up the page in `doc`. `env` is for tests: { fetch, now }. */
export async function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-zone-page]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const now = env.now || (() => Date.now() / 1000);
  const list = root.querySelector("#zp-list"), msg = root.querySelector("#zp-msg");
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (text, kind = "err") => { msg.textContent = text || ""; msg.dataset.kind = text ? kind : ""; };
  const id = root.dataset.zoneId || "", name = root.dataset.zoneName || "";
  say("Loading…", "info");
  const r = await api(zonePath(id), {}, fetchImpl);
  if (!r.ok || !r.data || !Array.isArray(r.data.arenas)) { say(readWords(r)); return { shown: 0 }; }
  const got = zoneArenas(r.data.arenas, { id, name });
  list.replaceChildren(...got.map((a) => {
    const li = el("li", "ad-card");
    const head = el("div", "ad-head");
    head.append(el("h3", "ad-name", a.arena));
    li.append(head, el("p", "ad-owner", `Owned by ${a.owner}`));
    if (typeof a.pitch === "string" && a.pitch) li.append(el("p", "ad-pitch", a.pitch));
    const facts = el("p", "ad-facts");
    const players = playersWords(a.players);
    if (players) facts.append(el("span", "ad-players", players));
    const ago = agoWords(a.changed_at, now());
    if (ago) facts.append(el("span", "ad-when", `Changed ${ago}`));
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
  }));
  say(got.length ? "" : "No arenas are open here yet. Be the first: build one.", got.length ? "err" : "info");
  return { shown: got.length };
}
