/* A featured zone's page (/zones/wormhole/): its open arenas, from the arena directory, and, for a
   signed-in player, their own arena there first ("Your arena": Edit, Play, or Start an arena).
   For "Your arena" it reads GET /api/me/zones, finds the zone among them by the directory's zone
   names, and asks that zone list_my_arenas, and arena_content for an open arena (what runs in it).
   Signed out, it reads nothing more and the card stays hidden. Create's Build an arena uses the same
   reads (markPicker) to say "Edit your arena" on the zone's choice.

   It reads one public endpoint of the site service (site-service docs/api.md, "The arena
   directory"): GET /api/arenas, keeping the arenas of the zone with the page's name (data-zone-name):
   the zone's id lives only in the site service, so the page finds the zone by name. Text from a zone is only ever set as textContent, and a join
   link is followed only when it is an http or https address. site.js imports it on the page that
   has [data-zone-page]. */

import { api } from "./account.js";
import { playersWords, agoWords, joinHref, readWords } from "./arena-directory.js";
import { findZoneByName, routeHash, arenaPage, ZONES_PATH } from "./zones.js";
import { stateWords } from "./zone-arenas.js";

/** The directory read for the page: the newest arenas of every zone, as many as one read gives. */
export const ZONE_PATH = "/api/arenas?limit=100";

/** The entries of the zone called `name` (without regard to case). */
export function zoneArenas(arenas, name) {
  const want = String(name || "").trim().toLowerCase();
  if (!Array.isArray(arenas) || !want) return [];
  return arenas.filter((a) => a && typeof a === "object" && a.zone && typeof a.arena === "string" && a.arena
    && typeof a.owner === "string" && typeof a.zone.name === "string" && a.zone.name.trim().toLowerCase() === want);
}

/** The player's own arenas in the zone called `name`: { zoneId, arenas }, or null when signed out
    or the site can't say. `directory` is the arena directory's entries, which name the zones with
    open arenas; a zone it doesn't name is not looked for (zoneId ""). Declined requests are left out. */
export async function yourArenas(name, directory, fetchImpl) {
  const me = await api("/api/me/zones", {}, fetchImpl);
  if (!me.ok || !me.data || !Array.isArray(me.data.zones)) return null;
  const zones = me.data.zones.filter((z) => z && typeof z.zone_id === "string");
  const zoneId = await findZoneByName(zones, name, { directory });
  if (!zoneId) return { zoneId: "", arenas: [] };
  const r = await api(`/api/me/zones/${encodeURIComponent(zoneId)}/ops`, { method: "POST", body: { op: "list_my_arenas" } }, fetchImpl);
  const list = r.ok && r.data && r.data.ok && Array.isArray(r.data.ok.arenas) ? r.data.ok.arenas : [];
  return { zoneId, arenas: list.filter((a) => a && typeof a.name === "string" && a.name && a.state !== "declined") };
}

/** An arena's page on My arenas, or (with no arena) the zone's arenas there, with Start an arena. */
export const editHref = (zoneId, arena = "") => arenaPage({ zone: zoneId, arena });

/** Create's Build an arena: the zone's choice says "Edit your arena" and opens its editors when the
    signed-in player has an open arena there. Returns whether it changed the choice. */
export async function markPicker(doc = document, env = {}) {
  const link = doc.querySelector("[data-your-arena]");
  if (!link) return false;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const dir = await api(ZONE_PATH, {}, fetchImpl);
  const directory = dir.ok && dir.data && Array.isArray(dir.data.arenas) ? dir.data.arenas : [];
  const mine = await yourArenas(link.dataset.yourArena, directory, fetchImpl);
  const open = mine && mine.arenas.find((a) => a.state === "active");
  if (!open) return false;
  link.href = editHref(mine.zoneId, open.name);
  const go = link.querySelector(".zone-choice-go");
  if (go) {
    const arrow = doc.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    go.replaceChildren(`Edit your arena, ${open.name} `, arrow);
  }
  return true;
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
  const name = root.dataset.zoneName || "";
  say("Loading…", "info");
  const r = await api(ZONE_PATH, {}, fetchImpl);
  if (!r.ok || !r.data || !Array.isArray(r.data.arenas)) { say(readWords(r)); return { shown: 0 }; }
  const got = zoneArenas(r.data.arenas, name);
  const yours = showYours(r.data.arenas, got);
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
  await yours;
  return { shown: got.length };

  /** "Your arena", for a signed-in player: each of their arenas here with its state, what runs in
      an open one, Edit and Play; Start an arena when they have none. Hidden when signed out. */
  async function showYours(directory, here) {
    const sec = root.querySelector("#zp-yours");
    const box = root.querySelector("#zp-yours-body");
    if (!sec || !box) return;
    const mine = await yourArenas(name, directory, fetchImpl);
    if (!mine) return;
    const cards = [];
    for (const a of mine.arenas) {
      const card = el("div", "zp-yours-card");
      const head = el("div", "ad-head");
      head.append(el("h3", "ad-name", a.name), el("span", `zp-state zp-${a.state}`, stateWords(a.state)));
      card.append(head);
      if (a.state === "active") {
        const c = await api(`/api/me/zones/${encodeURIComponent(mine.zoneId)}/ops`,
          { method: "POST", body: { op: "arena_content", args: { name: a.name } } }, fetchImpl);
        const feats = c.ok && c.data && c.data.ok && Array.isArray(c.data.ok.features)
          ? c.data.ok.features.filter((f) => f && typeof f.id === "string") : null;
        if (feats) {
          card.append(el("p", "zp-runs", feats.length
            ? `Running: ${feats.map((f) => f.name || f.id).join(", ")}.` : "No game mode yet. Add one from Edit."));
        }
      }
      const acts = el("p", "zone-acts");
      const edit = el("a", "btn btn-secondary btn-sm", a.state === "active" ? `Edit ${a.name}` : "Open in My zones");
      // An open arena's page; one that isn't open is on the zone's Arena requests tab, with its state.
      edit.href = a.state === "active" ? editHref(mine.zoneId, a.name) : `${ZONES_PATH}${routeHash({ zone: mine.zoneId, tab: "requests" })}`;
      acts.append(edit);
      const entry = here.find((d) => d.arena === a.name);
      const join = a.state === "active" && entry ? joinHref(entry.join) : "";
      if (join) {
        const p = el("a", "btn btn-primary btn-sm", `Play ${a.name}`);
        p.href = join;
        p.setAttribute("rel", "noopener");
        acts.append(p);
      }
      card.append(acts);
      cards.push(card);
    }
    if (!cards.length) {
      const p = el("p", "hint", "You have no arena here yet. ");
      const start = el("a", "btn btn-primary btn-sm", "Start an arena");
      start.href = mine.zoneId ? editHref(mine.zoneId) : root.dataset.owned || ZONES_PATH;
      cards.push(p, start);
    }
    box.replaceChildren(...cards);
    sec.hidden = false;
  }
}
