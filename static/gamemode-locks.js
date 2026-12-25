/* What a game mode from the editor (gamemode-editor.js) may write to an arena on a Foundation zone,
   and what stays locked. Pure: no DOM, for node tests.

   The editor's modules (gamemode-ships.js, gamemode-rules.js) turn the owner's answers into
   Section:Key values, each clamped to the setting's spec. Dare's zone gave them every setting of the
   arena; a Foundation zone gives an arena's owner only its owner settings (arena_content's
   `settings`, with their types), or with OwnerSettings `all` any setting it doesn't lock
   (classic-modes.js allowed). How much more an owner may set on a Foundation zone is the
   maintainer's open decision (website#339, decision 3). Until then a value the zone doesn't let the
   owner set is locked: the editor still shows it, with the reason, and never sends it.

   A ship's section is the same setting whether the zone names it Warbird or Ship1
   (owner-settings.js sectionId). */

import { lockedReason, sectionId } from "./owner-settings.js";
import { allowed } from "./classic-modes.js";
import * as Ships from "./gamemode-ships.js";
import * as Rules from "./gamemode-rules.js";

/** Why a value the zone doesn't offer is locked, when the zone gives no reason of its own. */
export const NOT_OFFERED = "this zone doesn't let arena owners set it";

/** Why a value is never sent to a Foundation zone, whatever it offers owners: the server doesn't
    read it, or reads it differently from the clients. "" when it may be sent. */
export function neverSent(section, key) {
  const s = String(section).toLowerCase(), k = String(key).toLowerCase();
  if (s === "gamemode") return "a Foundation server doesn't read GameMode settings (the Dare zone's own)";
  if (s === "soccer" && k === "mode") return "the server and the clients read which goal is whose differently until oss-server#572";
  return "";
}

/** The spec the editor's modules write every value against when no zone narrows it: the value as
    the mode means it, unclamped. */
const ANY = new Proxy({}, { get: (_, name) => (typeof name === "string" ? { type: "text" } : undefined), has: () => true });

const split = (id) => { const i = id.indexOf(":"); return [id.slice(0, i), id.slice(i + 1)]; };
const idOf = (section, key) => `${sectionId(section)}:${String(key).toLowerCase()}`;

/** The arena's owner settings by setting (sectionId:key in lower case). */
function byId(settings) {
  const out = new Map();
  for (const s of Array.isArray(settings) ? settings : []) {
    if (s && typeof s.section === "string" && typeof s.key === "string") out.set(idOf(s.section, s.key), s);
  }
  return out;
}

/** The editor's specs ("Section:Key" with the editor's names → { type, min, max, choices }) from
    the zone's types for the owner settings it lists. A setting the zone lists without a type, or
    with a type the editor doesn't know, is text. */
export function specsFrom(settings, names) {
  const have = byId(settings);
  const out = {};
  for (const name of names) {
    const s = have.get(idOf(...split(name)));
    if (!s) continue;
    const t = s.type && typeof s.type === "object" ? s.type : {};
    const num = (x) => (x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null);
    if (t.type === "int") out[name] = { type: "int", min: num(t.min), max: num(t.max) };
    else if (t.type === "bool") out[name] = { type: "bool" };
    else if (t.type === "choice" && Array.isArray(t.options)) out[name] = { type: "enum", choices: t.options.map(String) };
    else out[name] = { type: "text" };
  }
  return out;
}

/** Every value the mode `data` ({ ships, game }) sets, as the mode means it: "Section:Key" → text.
    Ships first, then the game, which wins where both set a key (as Dare's editor has it). */
export function intended(data) {
  return { ...Ships.settings(data.ships, ANY), ...(data.game ? Rules.settings(data.game, ANY) : {}) };
}

/** What applying mode `data` to an arena does, given arena_content's `settings` and whether the
    zone has OwnerSettings `all`:
    - `write`: { section, key, value } for set_arena_settings, each value clamped to the zone's
      range, and only where the arena doesn't hold that value already;
    - `same`: how many the arena holds already;
    - `locked`: { id, value, reason } for each value the zone doesn't let the owner set.
    With OwnerSettings `all`, a setting the zone doesn't list goes as the mode means it, and the
    zone checks it. */
export function applyPlan(data, settings, all = false) {
  const want = intended(data);
  const names = Object.keys(want);
  const specs = specsFrom(settings, names);
  const typed = { ...Ships.settings(data.ships, specs), ...(data.game ? Rules.settings(data.game, specs) : {}) };
  const have = byId(settings);
  const write = [], locked = [];
  let same = 0;
  for (const name of names) {
    const [section, key] = split(name);
    const listed = have.get(idOf(section, key));
    const never = neverSent(section, key);
    if (never) { locked.push({ id: name, value: want[name], reason: never }); continue; }
    if (!listed &&!(all === true && !lockedReason(section, key))) {
      locked.push({ id: name, value: want[name], reason: lockedReason(section, key) || NOT_OFFERED });
      continue;
    }
    const value = name in typed ? typed[name] : want[name];
    if (listed && listed.value !== null && listed.value !== undefined && String(listed.value) === value) { same++; continue; }
    write.push({ section: listed ? listed.section : section, key: listed ? listed.key : key, value });
  }
  return { write, same, locked };
}

/** Whether the zone lets an owner set "Section:Key" (for drawing a control locked). */
export function canSet(name, settings, all = false) {
  if (neverSent(...split(name))) return false;
  if (byId(settings).has(idOf(...split(name)))) return true;
  return allowed(name, settings, all);
}

/** A plan's locked values in a sentence, or "". */
export function lockedWords(plan) {
  const n = plan.locked.length;
  if (!n) return "";
  return `${n} ${n === 1 ? "setting stays" : "settings stay"} as ${n === 1 ? "it is" : "they are"}: this zone doesn't let arena owners set ${n === 1 ? "it" : "them"}, or a Foundation server doesn't read ${n === 1 ? "it" : "them"}.`;
}
