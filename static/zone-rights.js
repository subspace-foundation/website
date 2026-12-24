/* What a signed-in player may do in a zone and its arenas, as the zone says (website#501; spec
   zone-link 0.28.0 "Who may use the link", site-service docs/api.md "Staff rights").

   GET /api/me/zones/{zone}/rights asks the zone `my_rights` for the account's player now. Its
   answer is { zone: {group, level, capabilities}, arenas: [{arena, group, level, from, record,
   capabilities}] }, or null for a zone that doesn't offer `my_rights` (before 0.28.0). Pages ask
   again each time rather than remember, and use it only to choose which tools to show: the zone
   still checks every request, with its operator's switches (OwnerWrites, OwnerControls, ...).

   Where the rights aren't known (an older zone, or the question failed) every helper here answers
   as before this module: the tools the role and the operator's switches give, and the zone decides.
   Group names are the zone's text: a page shows one only through groupWords(), in its own <bdi>. */

import { api } from "./account.js";

/** The eight arena capabilities, each with what it lets a player do on the site. */
export const ARENA_CAPS = Object.freeze([
  "arena_settings", // settings, and a bundle's settings
  "arena_bots",
  "arena_controls", // restart, messages
  "arena_upload", // map, level files, pack
  "arena_features", // add or remove a bundle
  "arena_privacy",
  "arena_comods",
  "arena_scripts",
]);

/** The rights the zone gives the account's player: the `ok` of GET .../rights; null when they
    aren't known (a zone without `my_rights`, or the question failed: the tools are offered as
    before, and the zone decides). */
export async function myRights(zid, fetchImpl = globalThis.fetch) {
  const r = await api(`/api/me/zones/${encodeURIComponent(zid)}/rights`, {}, fetchImpl);
  const ok = r && r.ok && r.data && typeof r.data === "object" ? r.data.ok : null;
  if (!ok || typeof ok !== "object" || !ok.zone || typeof ok.zone !== "object") return null;
  return ok;
}

const capsOf = (x) => new Set(x && Array.isArray(x.capabilities) ? x.capabilities.filter((c) => typeof c === "string") : []);

/** The player's rights in arena `arena`, from `rights` (myRights): { group, level, from, record,
    caps, bundles } with caps a Set of capability names, record the state of the player's own record
    there (or null); null when `rights` is null (not known). The entry is the arena's own; for a public
    arena (a number) the zone's "(public)" entry; for a numbered copy (duel2) its base name's (duel),
    since a staff list line covers its copies; else the zone-wide group's. The caps are the entry's
    with the zone-wide group's (the zone counts both), and a zone-wide `zonelink_arenas` allows every
    owner op in every arena.
    A copy has no record of the player's: where the base name's entry is their record's (owned or
    co-moderated, `record` set), its caps may be the record's grants, which hold only in that arena,
    and the zone's answer doesn't say which of them a staff line there gives. So the copy gets the
    zone-wide group's alone: the site offers less, never more, and the zone decides each request.
    `bundles` is what the bundle ops look at, which zonelink_arenas doesn't cover: install_arena_feature
    takes arena_features and set_arena_feature_settings arena_settings, held for the arena, or the
    zone-wide zonelink_features, which gives both. */
export function arenaRights(rights, arena) {
  if (!rights || typeof rights !== "object" || !rights.zone) return null;
  const list = Array.isArray(rights.arenas) ? rights.arenas.filter((a) => a && typeof a.arena === "string") : [];
  const name = String(arena || "");
  let e = list.find((a) => a.arena === name);
  if (!e && /^[0-9]+$/.test(name)) e = list.find((a) => a.arena === "(public)");
  if (!e) {
    const base = name.replace(/[0-9]+$/, "");
    const b = base && base !== name ? list.find((a) => a.arena === base) : null;
    if (b && (b.record === null || b.record === undefined)) e = b; // a staff line's: it covers copies
  }
  const zoneCaps = capsOf(rights.zone);
  const from = e || rights.zone;
  const caps = new Set([...zoneCaps, ...capsOf(e)]);
  const bundles = new Set(["arena_features", "arena_settings"].filter((c) => caps.has(c) || zoneCaps.has("zonelink_features")));
  if (zoneCaps.has("zonelink_arenas")) for (const c of ARENA_CAPS) caps.add(c);
  return {
    group: typeof from.group === "string" ? from.group : "",
    level: typeof from.level === "string" ? from.level : "",
    from: e ? (typeof e.from === "string" ? e.from : "") : "zone",
    record: e && typeof e.record === "string" ? e.record : null,
    caps,
    bundles,
  };
}

/** Whether `ar` (arenaRights) allows `cap`; true when the rights aren't known. */
export const may = (ar, cap) => !ar || ar.caps.has(cap);

/** Whether the player may decide on arenas zone-wide (approve, decline, suspend, transfer...): the
    zone-wide `zonelink_arenas`. True when the rights aren't known. */
export const decidesArenas = (rights) => !rights || capsOf(rights.zone).has("zonelink_arenas");

/** Whether the zone-wide group alone lets the player set bots in any arena, whatever OwnerWrites
    says (spec: set_bots skips OwnerWrites for a zone-wide `arena_bots` or `zonelink_arenas`). */
export const botsZoneWide = (rights) => {
  const c = capsOf(rights && rights.zone);
  return c.has("arena_bots") || c.has("zonelink_arenas");
};

/** The owner write kinds (settings, map, files, pack) of `kinds` that `ar` allows: settings needs
    arena_settings; the map, level files and pack need arena_upload. `kinds` itself when not known. */
export function rightKinds(kinds, ar) {
  if (!ar) return kinds;
  const need = { settings: "arena_settings", map: "arena_upload", files: "arena_upload", pack: "arena_upload" };
  return new Set([...kinds].filter((k) => need[k] && ar.caps.has(need[k])));
}

/** The control kinds (privacy, restart, messages) of `controls` that `ar` allows: privacy needs
    arena_privacy, the others arena_controls. null stays null (no controls from the zone). */
export function rightControls(controls, ar) {
  if (!ar || !controls) return controls;
  const need = { privacy: "arena_privacy", restart: "arena_controls", messages: "arena_controls" };
  return new Set([...controls].filter((k) => need[k] && ar.caps.has(need[k])));
}

const LEVEL_WORDS = { default: "player", mod: "moderator", smod: "super moderator", sysop: "operator" };

/** "duelstaff (moderator)": the group, isolated in its own <bdi> so its text can't reorder the line
    around it, and its level in words. A node made with `el`. */
export function groupWords(el, ar) {
  const span = el("span", "ma-rights");
  const bdi = el("bdi", "", ar.group || "?");
  span.append(bdi);
  const lw = LEVEL_WORDS[ar.level];
  if (lw) span.append(` (${lw})`);
  return span;
}

/** The note for a part the player's rights here don't include. */
export const notYoursWords = (what) => `Your rights in this arena don't include ${what}. The zone's staff list decides that.`;
