/* The account page's Zones and Armory sections (website#326): what the account has, listed the way
   Pilot names is, each row with a link, then a button to the whole page.

   Zones: GET /api/me/zones, and for each zone that can answer (online, a player bound) the ops
   zone_info (its name) and list_my_arenas (the arenas you own and help in). Armory: GET
   /api/me/armory, the latest few items with their kind and size, and a count by kind.
   Text from a zone or an item (names) is only ever set as textContent. account.js loads this module
   on the settings page only. */

import { api } from "./account.js";
import { zoneMessage, ZONES_PATH, routeHash, arenaPage } from "./zones.js";
import { editorHref } from "./armory-files.js";

/** How many Armory items the account page shows; the rest are on My Armory. */
export const ARMORY_SHOWN = 5;
export const ARMORY_PATH = "/armory/";

const KIND_WORDS = { mode: ["game mode", "game modes"], map: ["map", "maps"], tileset: ["tileset", "tilesets"],
  graphic: ["graphic", "graphics"], banner: ["banner", "banners"], mapobject: ["map object", "map objects"] };

/** "21 KB", "1.4 MB": an item's size. */
export function sizeWords(n) {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** "2 maps, 1 game mode": the Armory's items counted by kind, most first, in a fixed order on ties. */
export function countWords(items) {
  const n = new Map();
  for (const it of items) if (it && KIND_WORDS[it.kind]) n.set(it.kind, (n.get(it.kind) || 0) + 1);
  const order = Object.keys(KIND_WORDS);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([k, c]) => `${c} ${KIND_WORDS[k][c === 1 ? 0 : 1]}`).join(", ");
}

/** One Armory item's row: { name, sub, href, action }. Maps open in the map editor; the rest on
    My Armory, where each kind has its own actions. */
export function armoryRow(it) {
  const kind = KIND_WORDS[it.kind] ? KIND_WORDS[it.kind][0] : "item";
  const sub = [kind[0].toUpperCase() + kind.slice(1), sizeWords(it.size)].filter(Boolean).join(" · ");
  if (it.kind === "map" && typeof it.id === "string") return { name: it.name, sub, href: editorHref(it.id), action: "Open in map editor" };
  return { name: it.name, sub, href: ARMORY_PATH, action: "Open in My Armory" };
}

/** One zone's row: { name, sub, href, action, arenas: [{name, href}] }. `info` and `mine` are the
    zone_info and list_my_arenas answers (null when the zone wasn't asked). */
export function zoneRow(z, info, mine) {
  const i = info && info.ok && info.data && info.data.ok ? info.data.ok : null;
  const name = i && typeof i.name === "string" && i.name.trim() ? i.name.trim().slice(0, 64) : z.zone_id;
  const m = mine && mine.ok && mine.data && mine.data.ok ? mine.data.ok : null;
  const names = (xs) => (Array.isArray(xs) ? xs.filter((r) => r && typeof r.name === "string" && r.state !== "archived") : []);
  const own = m ? names(m.arenas) : [], help = m ? names(m.helping) : [];
  const parts = [z.online ? "Online" : "Offline"];
  if (z.owner) parts.push("you run it");
  if (own.length) parts.push(`you own ${own.length === 1 ? "1 arena" : `${own.length} arenas`}`);
  if (help.length) parts.push(`you help in ${help.length === 1 ? "1 arena" : `${help.length} arenas`}`);
  if (!z.owner && Array.isArray(z.bindings) && !z.bindings.length) parts.push("no player bound");
  return {
    name, sub: parts.join(" · "), href: `${ZONES_PATH}${routeHash({ zone: z.zone_id })}`, action: "Open",
    arenas: [...own, ...help].map((r) => ({ name: r.name, href: arenaPage({ zone: z.zone_id, arena: r.name }) })),
  };
}

/** Fills the two sections. `env` is for tests: { fetch }. Each section says on its own when it
    can't be read; the rest of the page goes on. */
export async function showLists(doc, env = {}) {
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const call = (path, opts = {}) => api(path, opts, fetchImpl);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const row = ({ name, sub, href, action, arenas }, label) => {
    const li = el("li", "name-row list-row");
    const main = el("div", "name-main");
    main.append(el("span", "name", name), el("span", "since", sub));
    if (arenas && arenas.length) {
      const ul = el("ul", "list-row-arenas");
      for (const a of arenas) {
        const ali = el("li", "");
        const link = el("a", "link", a.name);
        link.href = a.href;
        ali.append(link);
        ul.append(ali);
      }
      main.append(ul);
    }
    const acts = el("div", "name-acts");
    const a = el("a", "link", action);
    a.href = href;
    a.setAttribute("aria-label", `${action}: ${label || name}`);
    acts.append(a);
    li.append(main, acts);
    return li;
  };
  await Promise.all([zones(), armory()]);

  async function zones() {
    const list = doc.querySelector("#zones-list"), note = doc.querySelector("#zones-note");
    if (!list || !note) return;
    const r = await call("/api/me/zones");
    if (!r.ok || !r.data || !Array.isArray(r.data.zones)) {
      note.textContent = `Your zones could not be read: ${zoneMessage(r)}`;
      return;
    }
    const zs = r.data.zones.filter((z) => z && typeof z.zone_id === "string");
    if (!zs.length) {
      note.textContent = "No zones yet. On My zones, link a zone you run, or bind your player in a linked zone.";
      return;
    }
    const zid = (z) => encodeURIComponent(z.zone_id);
    const op = (z, o) => call(`/api/me/zones/${zid(z)}/ops`, { method: "POST", body: { op: o } });
    const canAsk = (z) => z.online && Array.isArray(z.bindings) && z.bindings.length > 0;
    const rows = await Promise.all(zs.map(async (z) => {
      if (!canAsk(z)) return zoneRow(z, null, null);
      const [info, mine] = await Promise.all([op(z, "zone_info"), op(z, "list_my_arenas")]);
      return zoneRow(z, info, mine);
    }));
    list.replaceChildren(...rows.map((x) => row(x)));
    list.hidden = false;
    note.textContent = "";
  }

  async function armory() {
    const list = doc.querySelector("#armory-list"), note = doc.querySelector("#armory-note");
    if (!list || !note) return;
    const r = await call("/api/me/armory");
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) {
      note.textContent = "Your Armory could not be read. Try again in a moment, or open My Armory.";
      return;
    }
    const items = r.data.items.filter((it) => it && typeof it.name === "string");
    if (!items.length) {
      note.textContent = "Nothing kept yet. Maps, tilesets, graphics, banners and game modes you keep show here.";
      return;
    }
    list.replaceChildren(...items.slice(0, ARMORY_SHOWN).map((it) => row(armoryRow(it))));
    list.hidden = false;
    const more = items.length > ARMORY_SHOWN ? ` The latest ${ARMORY_SHOWN} are above.` : "";
    note.textContent = `${countWords(items)}.${more}`;
  }
}
