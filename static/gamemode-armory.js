/* A game mode editor mode as the Armory keeps it (website#576): a `foundation.mode/1` for the
   reserved feature `classic.custom`, whose `settings` are the editor's answers, flattened, keeping
   only those that differ from a blank mode. `classic.` as classic-modes.js's soccer and flag games:
   a mode made from an arena's own settings, not a bundle installed. site-service lets such an id
   stand (it "need not be in the Hub's catalogue") and checks the shape only.

   Small on purpose: the Foundry's card words a mode from here without loading the editor. */

import * as Ships from "./gamemode-ships.js";
import * as Rules from "./gamemode-rules.js";

/** The feature an editor mode names. */
export const EDITOR_FEATURE = Object.freeze({ id: "classic.custom", version: "1.0.0" });
export const MODE_FORMAT = "foundation.mode/1";

/** Whether an Armory item or Foundry share is a game mode editor mode. */
export const isEditorMode = (item) => !!item && !!item.feature && item.feature.id === EDITOR_FEATURE.id;

/** A blank mode's answers, as the editor's normalise fills one in. */
function blank() {
  const ships = Ships.defaults();
  return { ships: { ...ships, start: { ...ships.start }, roles: { ...ships.roles }, tweaks: {} }, game: Rules.withDefaults(undefined), wizard: { experience: "expert" } };
}

const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** `data`'s answers as flat keys: `ships.pace`, `game.teams.count`, a tweak as
    `ships.tweaks.Warbird:MaximumSpeed` (the tweak's own name kept whole). */
export function flatten(data) {
  const out = {};
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o)) {
      const key = path ? `${path}.${k}` : k;
      if (key === "ships.tweaks") { for (const [t, tv] of Object.entries(v || {})) out[`${key}.${t}`] = tv; continue; }
      if (plain(v)) walk(v, key);
      else out[key] = v;
    }
  };
  walk({ ships: data.ships || {}, wizard: data.wizard || {} }, "");
  if (data.game) walk({ game: data.game }, "");
  else out["game.none"] = true;
  return out;
}

/** The Armory's settings for `data` (a normalised editor mode): the answers that differ from a blank
    mode. A value the Armory can't keep (an object in a list, null) is left out, as is an answer the
    editor doesn't have. */
export function toSettings(data) {
  const base = flatten(blank());
  const out = {};
  for (const [k, v] of Object.entries(flatten(data))) {
    const kept = typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))
      || (Array.isArray(v) && v.every((n) => typeof n === "number" && Number.isFinite(n)));
    if (kept && !same(v, base[k])) out[k] = v;
  }
  return out;
}

/** An editor mode's answers from the Armory's `settings`, set over a blank mode, for the editor's
    normalise. A key that names no answer, or a value of another type than the answer's (a share is
    anyone's text), is left out. */
export function fromSettings(settings) {
  const d = blank();
  const s = plain(settings) ? settings : {};
  if (s["game.none"] === true) d.game = null;
  for (const [k, v] of Object.entries(s)) {
    if (k.startsWith("ships.tweaks.")) {
      const t = k.slice("ships.tweaks.".length);
      if (t && t !== "__proto__" && (typeof v === "string" || typeof v === "number")) d.ships.tweaks[t] = String(v);
      continue;
    }
    const path = k.split(".");
    let at = d;
    // only the answers' own members: a key such as "__proto__.__proto__" names none
    for (const p of path.slice(0, -1)) at = at && Object.hasOwn(at, p) && plain(at[p]) ? at[p] : null;
    const last = path[path.length - 1];
    const fits = (was) => (Array.isArray(was) ? Array.isArray(v) && v.every((n) => typeof n === "number") : typeof v === typeof was);
    if (at && Object.hasOwn(at, last) && !plain(at[last])) { if (fits(at[last])) at[last] = v; }
    else if (at && path[0] === "wizard" && path.length === 2 && last !== "__proto__" && typeof v === "string") at[last] = v; // template, and answers to come
  }
  return d;
}

/** The Armory's `foundation.mode/1` for an editor mode called `name`, made by `madeBy`. */
export function toArmory(name, data, madeBy) {
  return { format: MODE_FORMAT, name, made_by: madeBy, feature: { ...EDITOR_FEATURE }, settings: toSettings(data) };
}

/** What an editor mode sets, in the editor's words, for a Foundry card: { summary, ships }, the
    rules summary the editor's Review gives, and a line for each ship whose settings were tuned. */
export function editorWords(settings) {
  const d = fromSettings(settings);
  const pace = String(d.ships.pace || "standard");
  return {
    summary: d.game ? Rules.summary(d.game, d.ships) : `${pace[0].toUpperCase()}${pace.slice(1)} pace, ${d.ships.items || "standard"} items.`,
    ships: Ships.SHIPS.map((s) => [s, Ships.tweakCount(d.ships, s)]).filter(([, n]) => n > 0)
      .map(([s, n]) => `${s}: ${n} ${n === 1 ? "setting" : "settings"} tuned`),
  };
}
