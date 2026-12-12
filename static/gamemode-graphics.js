/* Game mode graphics, with no DOM: which graphics each game mode bundle uses (its slots), the
   owner's pick for each, and what applying a mode does with them. Pure, for node tests.

   A slot is either a game graphic the arena wears instead of the stock one (the flag: an Armory or
   Foundry graphic made for that sheet) or a map object (a picture the mode places on the map as an
   LVZ image: the Escort beacon).
   A pick: { from: "stock" } (the game's own, or the slot's stock picture when it has one),
   { from: "mine", id, name } (a file in the picker's Armory) or { from: "foundry", id, name } (a
   shared Foundry file, anyone's to use).

   Rewritten from the maintainer's Dare zone module (gamemode-graphics.js), keyed by the
   Foundation's game mode bundles instead of Dare's objectives. */
import { ARMORY, FOUNDRY } from "./armory-api.js";
import { ITEMS, url as artUrl } from "./gamemode-art/index.js";

/** Every slot: id, label, type (graphic or object), what it takes (a graphic for `sheet`, or a map
    object), the bundles that use it, and its stock picture in static/gamemode-art/ if it has one. */
export const SLOTS = Object.freeze([
  { id: "flag", label: "Flag", type: "graphic", sheet: "flag", features: ["foundation.ctf"], stock: null,
    hint: "The flags on the map and on a carrier." },
  { id: "beacon", label: "Beacon", type: "object", sheet: null, features: ["foundation.escort"], stock: "escort-beacon.bmp",
    hint: "The beacon the attackers push along the route." },
].map(Object.freeze));

/** The slot called `id`, or null. */
export const find = (id) => SLOTS.find((s) => s.id === id) || null;
/** The slots a mode for bundle `featureId` uses, in table order. */
export const slotsFor = (featureId) => SLOTS.filter((s) => s.features.includes(featureId));

/** Whether an Armory or Foundry file (its kind and sheet) can fill `slot`. */
export function fits(slot, file) {
  if (!slot || !file) return false;
  if (slot.type === "object") return file.kind === "mapobject";
  return file.kind === "graphic" && file.sheet === slot.sheet;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const NAME_CHARS = 48;
/** One pick made safe: a known source with an id the service could have made, and a short name;
    anything else is stock. */
export function cleanPick(p) {
  if (!p || typeof p !== "object") return { from: "stock" };
  if ((p.from === "mine" || p.from === "foundry") && typeof p.id === "string" && ID.test(p.id)) {
    return { from: p.from, id: p.id, name: [...String(p.name ?? "")].slice(0, NAME_CHARS).join("") };
  }
  return { from: "stock" };
}

/** Picks for every slot the bundle uses (stock where none was made); picks for other slots are
    dropped. */
export function normalise(graphics, featureId) {
  const out = {};
  for (const s of slotsFor(featureId)) out[s.id] = cleanPick(graphics && graphics[s.id]);
  return out;
}

/** Where a pick's picture is: its Armory or Foundry file, or the slot's stock picture (null: the
    game's own). */
export function url(slot, pick) {
  const p = cleanPick(pick);
  if (p.from === "mine") return `${ARMORY}/${encodeURIComponent(p.id)}/file`;
  if (p.from === "foundry") return `${FOUNDRY}/${encodeURIComponent(p.id)}/file`;
  const art = slot.stock && ITEMS.find((i) => i.file === slot.stock);
  return art ? artUrl(art) : null;
}

/** How a pick reads on its card. */
export function describe(slot, pick) {
  const p = cleanPick(pick);
  if (p.from === "mine") return `${p.name || slot.label}, from your Armory`;
  if (p.from === "foundry") return `${p.name || slot.label}, from the Foundry`;
  return slot.stock ? "The stock one" : "The game's own";
}

/**
 * What applying the mode does with its graphics: each game-graphic slot picked from the Armory or
 * the Foundry is worn by the arena ({ slot, sheet, url, from }); stock leaves the arena's graphic as
 * it is. Map objects are placed by the mode itself, not here.
 */
export function applyPlan(graphics, featureId) {
  const picks = normalise(graphics, featureId);
  return slotsFor(featureId).filter((s) => s.type === "graphic" && picks[s.id].from !== "stock")
    .map((s) => ({ slot: s.id, sheet: s.sheet, url: url(s, picks[s.id]), from: picks[s.id].from }));
}

/** The picks a saved mode keeps: every slot the bundle uses, when one of them is not stock; null
    when all are (the mode then has no graphics member). */
export function picksToKeep(graphics, featureId) {
  const picks = normalise(graphics, featureId);
  return Object.values(picks).some((p) => p.from !== "stock") ? picks : null;
}

/** The Review's lines for the picks: "Flag: Gold flag, from your Armory". */
export const pickLines = (graphics, featureId) =>
  slotsFor(featureId).map((s) => `${s.label}: ${describe(s, normalise(graphics, featureId)[s.id])}`);
