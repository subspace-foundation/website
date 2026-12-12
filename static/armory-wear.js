/* My Armory's sections, wearing and sets (website#296): pure, for node tests. armory-files.js and
   armory-sets.js draw with these.

   What an account wears comes from the site service (GET /api/me/armory/slots, site-service
   docs/api.md "Wearing Armory items"): `slots` [{ slot, ship, item }], where a slot is `ship` (ship
   1 to 8) or a sheet kind; the kinds a ship's own shots wear (`rules.per_ship`) hold one item for
   every ship (ship 0) and one per ship over it. Single icons are in armory-icons.js. Sets (GET
   /api/me/armory/sets) are named groups of items; applying one (POST .../apply) wears them all,
   and with `preview` only says what it would do, which the confirm window shows.

   Rewritten from the maintainer's Dare zone Armory (armory.js, armory-sets.js). */

import { cellsOf, describe, wearsOver } from "./armory-icons.js";

export const SHIPS = Object.freeze(["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"]);

/** The page's sections, in order. `kinds` lists the graphic sheets a section groups. */
export const SECTIONS = Object.freeze([
  { id: "sets", label: "Sets" },
  { id: "ships", label: "Ships" },
  { id: "weapons", label: "Weapons", group: "Weapons" },
  { id: "items", label: "Items", group: "Items" },
  { id: "effects", label: "Effects", group: "Effects" },
  { id: "mapart", label: "Map art", group: "Map art" },
  { id: "mapobjects", label: "Map objects" },
  { id: "screen", label: "Screen", group: "Screen" },
  { id: "hud", label: "HUD", group: "HUD" },
  { id: "banners", label: "Banners" },
  { id: "tilesets", label: "Tilesets" },
  { id: "maps", label: "Maps" },
  { id: "modes", label: "Game modes" },
].map((s) => Object.freeze(s)));
export const sectionNamed = (id) => SECTIONS.find((s) => s.id === id) || null;

/** Each worn sheet's label and group, as the Ship Lab names them (create/lab/modes.js KINDS). */
const kind = (label, group) => Object.freeze({ label, group });
export const KINDS = Object.freeze({
  bullets: kind("Bullets", "Weapons"), bombs: kind("Bombs", "Weapons"), mines: kind("Mines", "Weapons"),
  shrapnel: kind("Shrapnel", "Weapons"), repel: kind("Repel", "Weapons"), rocket: kind("Rocket", "Weapons"),
  prizes: kind("Greens", "Items"), powerb: kind("Powerball", "Items"), flag: kind("Flag", "Items"), goal: kind("Goal", "Items"),
  explode0: kind("Bullet hit", "Effects"), explode1: kind("Explosion", "Effects"), explode2: kind("Big explosion", "Effects"),
  empburst: kind("EMP burst", "Effects"), warp: kind("Warp", "Effects"), warppnt: kind("Warp point", "Effects"),
  exhaust: kind("Exhaust", "Effects"), trail: kind("Trail", "Effects"), shield: kind("Shield", "Effects"), super: kind("Super", "Effects"),
  over1: kind("Small asteroid", "Map art"), over2: kind("Large asteroid", "Map art"), over3: kind("Small asteroid 2", "Map art"),
  over4: kind("Space station", "Map art"), over5: kind("Wormhole", "Map art"), wall: kind("Bricks", "Map art"),
  gradient: kind("Gradient", "Screen"),
  hlthbar: kind("Energy bar", "HUD"), engyfont: kind("Energy digits", "HUD"), icons: kind("Item icons", "HUD"),
  icondoor: kind("Item counts", "HUD"), tallfont: kind("Text font", "HUD"), colors: kind("UI colours", "HUD"),
});
export const kindsIn = (group) => Object.keys(KINDS).filter((k) => KINDS[k].group === group);
/** A label inside a sentence: "Bombs" reads "bombs", but "UI colours" keeps its capitals. */
export const lower = (label) => (/^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1));

/** The kinds a ship's own shots wear, one per ship over the one for every ship, when the service
    doesn't say. */
export const PER_SHIP = Object.freeze(["bullets", "bombs", "mines", "shrapnel"]);
export const perShip = (wearing) => (wearing && wearing.rules && Array.isArray(wearing.rules.per_ship) ? wearing.rules.per_ship : PER_SHIP);

const SHIP_SHEET = /^ship([1-8])$/;

/** The section an Armory item is listed in. */
export function sectionOf(item) {
  switch (item && item.kind) {
    case "mode": return "modes";
    case "map": return "maps";
    case "tileset": return "tilesets";
    case "banner": return "banners";
    case "mapobject": return "mapobjects";
    case "graphic": {
      if (item.sheet === "ships" || SHIP_SHEET.test(item.sheet || "")) return "ships";
      const k = KINDS[item.sheet];
      return k ? SECTIONS.find((s) => s.group === k.group).id : "effects";
    }
    default: return null;
  }
}

/** The slot an item is worn on: `ship`, its sheet, `banner`, or null for one that isn't worn
    (maps, tilesets, game modes, map objects, the sheet of all eight ships). */
export function slotOf(item) {
  if (!item) return null;
  if (item.kind === "banner") return "banner";
  if (item.kind !== "graphic") return null;
  if (SHIP_SHEET.test(item.sheet || "")) return "ship";
  return KINDS[item.sheet] ? item.sheet : null;
}

/** The item worn on `slot` for `ship`, or null. */
export function wornOn(wearing, slot, ship = 0) {
  const s = wearing && Array.isArray(wearing.slots) ? wearing.slots.find((x) => x && x.slot === slot && x.ship === ship) : null;
  return s ? s.item : null;
}

/** The ships (1 to 8) `slot` holds item `id` on, not counting ship 0. */
export const shipsWearing = (wearing, slot, id) =>
  (wearing && Array.isArray(wearing.slots) ? wearing.slots : []).filter((x) => x && x.slot === slot && x.item === id && x.ship > 0).map((x) => x.ship).sort((a, b) => a - b);

const shipList = (ships) => ships.map((n) => SHIPS[n - 1]).join(", ");

/** What a card's badge says about wearing it: "As Warbird, Spider" for a ship; "Wearing" on every
    ship and "On Javelin" for one; "Your banner"; "Wearing over" or "3 icons" for single icons;
    "" when it isn't worn. */
export function badge(wearing, item) {
  const slot = slotOf(item);
  if (!slot) return "";
  if (cellsOf(wearing, item).length) return wearsOver(wearing, item.id) ? "Wearing over" : describe(cellsOf(wearing, item));
  if (slot === "ship") { const on = shipsWearing(wearing, "ship", item.id); return on.length ? `As ${shipList(on)}` : ""; }
  if (slot === "banner") return wornOn(wearing, "banner") === item.id ? "Your banner" : "";
  const parts = [];
  if (wornOn(wearing, slot) === item.id) parts.push("Wearing");
  const on = shipsWearing(wearing, slot, item.id);
  if (on.length) parts.push(`${parts.length ? "on" : "On"} ${shipList(on)}`);
  return parts.join(", ");
}

/** The ships `slot` holds a file of its own for (a shot kind's per-ship overrides): [{ ship, item }],
    by ship. */
export const overridesOf = (wearing, slot) =>
  (wearing && Array.isArray(wearing.slots) ? wearing.slots : []).filter((x) => x && x.slot === slot && x.ship > 0 && x.item)
    .map((x) => ({ ship: x.ship, item: x.item })).sort((a, b) => a.ship - b.ship);

/** The stock sheet's badge: "Wearing" when nothing of yours is on that slot; "Wearing, except on
    Javelin" when only some ships wear one of yours; "" when every ship does. */
export function defaultBadge(wearing, slot) {
  if (wornOn(wearing, slot)) return "";
  const over = overridesOf(wearing, slot);
  return over.length ? `Wearing, except on ${shipList(over.map((o) => o.ship))}` : "Wearing";
}

/** What wearing the stock sheet on every ship clears: [ship] (0 for every ship, then overrides). */
export const stockClears = (wearing, slot) => [...(wornOn(wearing, slot) ? [0] : []), ...overridesOf(wearing, slot).map((o) => o.ship)];

/** After taking a file off, what still flies on some ships: "The Javelin still flies Red bombs.", or "".
    `name(id)` names a file. */
export function stillWorn(wearing, slot, name = (id) => id) {
  const over = overridesOf(wearing, slot);
  if (!over.length) return "";
  const by = new Map();
  for (const o of over) by.set(o.item, [...(by.get(o.item) || []), o.ship]);
  return [...by].map(([item, ships]) => {
    const who = ships.map((n) => `the ${SHIPS[n - 1]}`);
    const list = who.length < 2 ? who[0] : `${who.slice(0, -1).join(", ")} and ${who.at(-1)}`;
    return `${list[0].toUpperCase()}${list.slice(1)} still ${ships.length === 1 ? "flies" : "fly"} ${name(item) || "a file of yours"}.`;
  }).join(" ");
}

/** What a ship sheet's "Fly as" picker offers: each ship, marked where this one flies. */
export const flyAsChoices = (wearing, id) =>
  SHIPS.map((name, i) => ({ ship: i + 1, label: wornOn(wearing, "ship", i + 1) === id ? `${name} (now)` : name }));

/** What a shot kind's "Wear on" picker offers: every ship, then each ship. */
export const wearOnChoices = (wearing, slot, id) =>
  [{ ship: 0, label: "Every ship" }, ...SHIPS.map((name, i) => ({ ship: i + 1, label: name }))]
    .map((c) => (wornOn(wearing, slot, c.ship) === id ? { ...c, label: `${c.label} (now)` } : c));

/* ---------------------------------------------------------------- credits */

const PROVIDERS = { shiplab: "the Ship Lab", pixellab: "PixelLab", tripo: "Tripo" };
const providerName = (p) => PROVIDERS[p] || p;
const dayOf = (t) => (Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString().slice(0, 10) : "");

/** How a file was made, in words, from its `credit` (site-service docs/api.md "Credits"); "" for
    none. The prompt is quoted whole: it is the maker's own words. */
export function creditWords(credit) {
  if (!credit || typeof credit !== "object") return "";
  const by = credit.provider ? providerName(credit.provider) : "";
  const model = credit.model ? ` (${credit.model})` : "";
  let s;
  switch (credit.source) {
    case "procedural": s = `Made by ${by || "a generator"}${model}`; break;
    case "picture": s = `Made from a picture${by ? ` in ${by}` : ""}${model}`; break;
    case "model": s = `Rendered from a 3D model${by ? ` by ${by}` : ""}${model}`; break;
    case "prompt": s = `Made by ${by || "an image service"}${model} from a prompt`; break;
    case "restyle": s = `Restyled by ${by || "an image service"}${model} from a picture`; break;
    default: return "";
  }
  const day = dayOf(credit.made_at);
  if (day) s += ` on ${day}`;
  if (credit.prompt) s += `: “${credit.prompt}”`;
  return s;
}

/** Where ships and graphics are made: the Ship Lab. */
export const LAB_PATH = "/create/lab/";
/** Worn sheets the Ship Lab doesn't make yet. */
export const NOT_IN_LAB = Object.freeze(["trail"]);
/** The Lab, opened on what makes `slot`: its ship mode, or Graphics on that sheet (create/lab/page.js
    fromAddress reads it). */
export function labHref(slot) {
  if (slot === "ship" || !KINDS[slot]) return LAB_PATH;
  const q = new URLSearchParams({ mode: "graphics" });
  if (!NOT_IN_LAB.includes(slot)) q.set("kind", slot);
  return `${LAB_PATH}?${q}`;
}

/* ---------------------------------------------------------------- sets */

/** The set item `id` is in, or null. */
export const setOf = (sets, id) => (sets || []).find((s) => Array.isArray(s.items) && s.items.includes(id)) || null;

/** "Part of set: Money", or "". */
export const partOf = (sets, id) => { const s = setOf(sets, id); return s ? `Part of set: ${s.name}` : ""; };

/** A set's items, in the order they were put in, that are still in the Armory. */
export const members = (set, items) => {
  const byId = new Map((items || []).map((i) => [i.id, i]));
  return (set && Array.isArray(set.items) ? set.items : []).map((id) => byId.get(id)).filter(Boolean);
};

/** Each ship of the set on ships 1, 2, 3... in set order: { item id: ship }. */
export function defaultShips(list) {
  const out = {};
  let n = 0;
  for (const it of list) if (slotOf(it) === "ship") out[it.id] = n < SHIPS.length ? ++n : 0;
  return out;
}

/** "A and B are both on the Spider…" for two ships picked for one ship, else "". */
export function shipClash(ships, list) {
  const seen = new Map();
  for (const it of list) {
    const n = Number(ships[it.id]) || 0;
    if (!n) continue;
    if (seen.has(n)) return `${seen.get(n).name} and ${it.name} are both on the ${SHIPS[n - 1]}. Pick another ship for one of them.`;
    seen.set(n, it);
  }
  return "";
}

/** Where a step of a set's plan goes, in words. */
export function stepWhere(step) {
  if (step.slot === "ship") return SHIPS[step.ship - 1] || "A ship";
  const label = KINDS[step.slot] ? KINDS[step.slot].label : step.slot === "banner" ? "Banner" : step.slot;
  if (step.over) return `Over ${lower(label)}`;
  return step.ship ? `${label} on the ${SHIPS[step.ship - 1]}` : label;
}

/** The confirm window's rows from the service's preview ({ steps, skipped }): `name(id)` names an
    item. Returns { rows: [{ where, name, replaces, same, skipped, why }], changes, replaced, ok }. */
export function planRows(preview, name = (id) => id) {
  const steps = preview && Array.isArray(preview.steps) ? preview.steps : [];
  const skipped = preview && Array.isArray(preview.skipped) ? preview.skipped : [];
  const named = (r) => (Array.isArray(r) ? r : r ? [r] : []).map(name).filter(Boolean).join(", ");
  const rows = steps.map((s) => ({ where: stepWhere(s), name: s.name || name(s.item), replaces: s.same ? "" : named(s.replaces), same: !!s.same, skipped: false, why: "" }));
  for (const k of skipped) rows.push({ where: "", name: k.name || name(k.item), replaces: "", same: false, skipped: true, why: k.why || "" });
  const changes = rows.filter((r) => !r.skipped && !r.same).length;
  const replaced = rows.filter((r) => r.replaces).length;
  return { rows, changes, replaced, ok: changes > 0 };
}

/** The confirm window's warning: "This replaces 2 pictures you wear now.", or "". */
export const replacedWords = (n) => (n ? `This replaces ${n === 1 ? "1 picture" : `${n} pictures`} you wear now. They stay in your Armory.` : "");

/** What a refused wear or set call says. */
export function wearMessage(r) {
  const code = r && r.error ? r.error.code : "";
  switch (code) {
    case "no_such_item": return "That file is no longer in your Armory. Reload the page to see what is.";
    case "no_such_set": return "That set is no longer in your Armory. Reload the page to see what is.";
    case "invalid_item": return r.error.message ? `The service refused: ${r.error.message}` : "The service refused that.";
    case "rate_limited": return "Too many changes at once. Wait a moment and try again.";
    case "network": return "The site service could not be reached. Check your connection and try again.";
    default: return "That didn't work. Try again in a moment.";
  }
}
