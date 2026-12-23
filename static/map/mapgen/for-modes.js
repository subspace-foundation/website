// A random map for a set of game modes (website#477): the arena builder's Random map. Each of the
// generator's map kinds (modes.js MODES) lays out some modes' spots: a CTF map has two team bases,
// flag spots and team spawns, which Capture the flag, Hold the base and Duel read; an Escort map has
// the route, its stages and team spawns, which Escort and Duel read. forModes picks the map kind
// that serves the most of the modes asked for, and says, in words, each mode it can't serve, so none
// is dropped unseen. Works in the browser and in Node (for tests).
import { generate, Mapgen } from "./index.js";

/** The game modes (feature ids) whose spots each map kind places. */
export const SERVES = {
  ctf: ["foundation.ctf", "foundation.hold-base", "foundation.duel"],
  escort: ["foundation.escort", "foundation.duel"],
  duel: ["foundation.ctf", "foundation.hold-base", "foundation.duel"],
  asteroids: ["foundation.duel"],
};
/** The map kinds in the order they are tried: on a tie, the first. */
const ORDER = ["ctf", "escort", "duel", "asteroids"];
/** What each mode needs from a map, in words, for what can't be served. */
const NEEDS = {
  "foundation.ctf": "two team bases with their flags",
  "foundation.hold-base": "a base to hold",
  "foundation.duel": "two team spawns",
  "foundation.escort": "an escort route with its stages",
};
/** The modes a random map can place spots for. */
export const KNOWN = new Set(Object.keys(NEEDS));
/** The map kinds in words. */
const KIND_WORDS = { ctf: "a capture-the-flag map", escort: "an escort map", duel: "a base duel map", asteroids: "an open asteroid field" };

/** The map kind for game modes `ids` (feature ids, in the arena's order): { kind, serves, cannot },
    where `serves` are the ids whose spots it places and `cannot` the ones it can't (known modes only;
    a mode that reads no spots from a map needs none). */
export function kindFor(ids) {
  const want = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => KNOWN.has(id)))];
  let best = { kind: "ctf", serves: [] };
  for (const kind of ORDER) {
    const serves = want.filter((id) => SERVES[kind].includes(id));
    if (serves.length > best.serves.length) best = { kind, serves };
  }
  if (!want.length) best = { kind: "ctf", serves: [] };
  return { ...best, cannot: want.filter((id) => !best.serves.includes(id)) };
}

/** Words for what a random map for modes `ids` couldn't place, by mode name (`name(id)`), or "".
    `how`: where the player places it themselves (the builder's Place it; the map editor's labels). */
export function cannotWords(kind, cannot, name = (id) => id, how = "with Place it") {
  if (!cannot.length) return "";
  const list = cannot.map((id) => `${name(id)} needs ${NEEDS[id]}`);
  return `No random map has spots for every mode here: this is ${KIND_WORDS[kind] || "a map"}. ${list.join("; ")}: place ${cannot.length > 1 ? "those" : "that"} ${how}.`;
}

const listOf = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** The map editor's Random map for an arena (website#477): the kind of random map to start at, for
    `features` (arena_content's: { id, name }) of arena `arena`, as the kind select's value
    ("mode:ctf"), with words for it, and `other`, words for when another kind is chosen. null when
    none of the arena's modes reads spots from a map. */
export function editorPick(features, arena) {
  const feats = (Array.isArray(features) ? features : []).filter((f) => f && typeof f.id === "string");
  const k = kindFor(feats.map((f) => f.id));
  if (!k.serves.length) return null;
  const name = (id) => (feats.find((f) => f.id === id) || {}).name || id;
  const words = [`A game-mode map with the spots for ${arena}'s ${listOf(k.serves.map(name))}.`,
    cannotWords(k.kind, k.cannot, name, "with the labels")].filter(Boolean).join(" ");
  const other = `For the spots ${arena}'s ${listOf(k.serves.map(name))} ${k.serves.length > 1 ? "need" : "needs"}, choose ${Mapgen.MODES[k.kind]}.`;
  return { value: `mode:${k.kind}`, kind: k.kind, words, other };
}

/** A random map for game modes `ids` from `seed`: Mapgen.generate's answer for the map kind that serves
    the most of them, with { kind, serves, cannot }. `options` as generate's (size, curve, …), mode aside. */
export function forModes(seed, ids, options = {}) {
  const pick = kindFor(ids);
  const g = generate(seed, { ...options, mode: pick.kind });
  return { ...g, kind: pick.kind, serves: pick.serves, cannot: pick.cannot };
}
