/* The arena builder's Map and modes part (website#475): a game mode's checklist of the spots it
   needs, read from the map's labels, and the order of the Add game mode list.

   The map's labels are the one place a spot lives (static/map/labels.js, website#472), and a mode's
   map settings follow from them (mode-wizard.js labelTexts), so the builder keeps no second store:
   a checklist is the mode's map-bound fields checked against the labels, and each line reads
   ✓ — with what the map has — or ●, with a Place it button (place.js places it on the map, website#476).

   The functions are pure: no DOM, and node tests (tests/zones/arena-builder-modes.test.mjs) run
   them. showChecklist is the part that draws; text from the catalogue is only set as textContent. */

import { labelTexts, modeText, mapProblems } from "../mode-wizard.js";
import { ownerFields, needsPlacing } from "../zone-owner-features.js";
import { MODE_SPOTS } from "../map/spot-check.js";

const lower = (s) => String(s || "").toLowerCase();

/** The modes #472's mapping reads the map's labels for (mode-wizard.js `labelTexts`, by feature id).
    A checklist is that mapping's reading, so a bundle outside it gets no lines rather than ● for
    spots the site does not read from labels yet. When #472 maps another mode, it is named here. */
const READS_LABELS = new Set(["foundation.escort", "foundation.duel", "foundation.hold-base", "foundation.ctf"]);

/** Whether #472's mapping reads mode `id`'s spots from the map's labels. */
export const readsLabels = (id) => READS_LABELS.has(String(id || ""));

/** The Foundation's game modes, by feature id: the modes spot-check.js knows the map's spots of
    (MODE_SPOTS), and Time Trial, whose course is placed on the map too. This, not READS_LABELS,
    decides which bundles the Bundles part draws under Game modes: a mode whose spots #472's mapping
    does not read yet (Base duel, Time Trial) is still a game mode, only without a checklist. */
const GAME_MODES = new Set([...Object.keys(MODE_SPOTS), "foundation.time-trial"]);

/** Whether bundle `id` is a game mode (GAME_MODES). */
export const isGameMode = (id) => GAME_MODES.has(String(id || ""));

/** Whether a bundle's own setting `v` places its spot: a value the arena's settings hold. */
const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== "";
// a setting's text as compared with the map's: case and spaces aside
const same = (t) => lower(t).replace(/\s+/g, "");
/** The map problems (mode-wizard.js mapProblems) that put a spot off the map: a path through
    walls, a point on a wall, a region or rectangle all rock, a name the map has no region of. A
    path running near walls is only a warning in the wizard, so not here. The map editor's
    checklist (map/arena-modes.js) uses the same set. */
export const OFF_MAP = new Set(["no_region", "no_open", "wall", "walls"]);

/** The mode a set of fields belongs to, for a checklist called without one: the field keys
    #472's mapping reads (mode-wizard.js labelTexts), which each of those modes' map settings use.
    A caller that knows the mode (the Bundles part has the catalogue entry's id) says it. */
const MODE_OF_KEY = new Map([
  ["route", "foundation.escort"], ["attackerspawns", "foundation.escort"], ["defenderspawns", "foundation.escort"],
  ["spawna", "foundation.duel"], ["spawnb", "foundation.duel"],
  ["base", "foundation.hold-base"], ["bases", "foundation.hold-base"],
  ["basea", "foundation.ctf"], ["baseb", "foundation.ctf"], ["flaga", "foundation.ctf"], ["flagb", "foundation.ctf"],
]);

/** The mode `fields` belong to, by their keys, or "" when none of them says. */
export function modeOfFields(fields) {
  for (const f of Array.isArray(fields) ? fields : []) {
    const m = MODE_OF_KEY.get(lower(f && f.key));
    if (m) return m;
  }
  return "";
}

/** Whether a placed path or staged field has more points or stages than field `f` takes (its max). */
function overMax(f, text) {
  if (!f || !Number.isInteger(f.max) || (f.type !== "path" && f.type !== "staged_regions")) return false;
  return String(text).split(";").filter((x) => x.trim()).length > f.max;
}

/** What a placed field's value is, in words, for its ✓ line: a path's points, a staged field's
    stages, a point's tiles, a region's name. "" for nothing placed. */
export function placedWords(f, text) {
  const t = String(text || "").trim();
  if (!t) return "";
  const type = f && f.type;
  if (type === "path" || type === "staged_regions") {
    const n = t.split(";").filter((s) => s.trim()).length;
    const one = type === "path" ? "point" : "stage";
    return `${n} ${n === 1 ? one : `${one}s`}`;
  }
  if (type === "stops") {
    const n = t.split(",").filter((s) => s.trim()).length;
    return `${n} ${n === 1 ? "checkpoint" : "checkpoints"}`;
  }
  if (type === "point") return `at ${t}`;
  return t;
}

/** A game mode's checklist: the lines for each of its map-bound fields, read from the map's
    `labels` (labels.js fromRegions), for mode `id` (a feature id; when it isn't given, the mode the
    fields' keys say). `settings` are the installed bundle's own (its arena_content `settings`): a
    spot set there (a rectangle drawn, a region named, a path laid) is placed whatever the labels
    say, and the arena runs with it, so its line is ✓ "set in this arena's settings". Each line is
    { key, label, type, ok, say, place }: `ok` when the spot is placed, with where; `place` when it
    is missing and the mode needs it to run, for the Place it button. A map-bound field with a
    default nothing fills is left out: the mode runs with it. [] for a mode with no map-bound
    settings; for one #472's mapping does not read the labels of (READS_LABELS), as the site cannot
    say where its spots are yet; and for `labels` null, a map that could not be read, so nothing is
    said to be missing.

    A spot held in the settings is judged against the map the labels are of (website#503): the map
    can change under the settings (a new map put on, here, in the map editor or pending and gone in
    later), and the settings keep the old map's spots. With `map` (map-place.js mapOf: tiles,
    regions, walls) a held spot in rock, or a region the map has none of, is ● "not on this map";
    one that differs from the map's label for it is ◐ "another spot than the map's". Both carry
    `use`, the map's own spot, when it has one (Use it), and `was`, the held one as text, so Use it
    replaces only what was seen. */
export function modeChecklist(fields, labels, id = "", settings = {}, map = null) {
  if (labels === null) return [];
  const list = (Array.isArray(fields) ? fields : []).filter((f) => f && f.map);
  if (!list.length) return [];
  const mode = String(id || "") || modeOfFields(list);
  if (!READS_LABELS.has(mode)) return [];
  const texts = labelTexts(mode, list, Array.isArray(labels) ? labels : []);
  const own = new Map(Object.entries(settings && typeof settings === "object" ? settings : {}).map(([k, v]) => [lower(k), v]));
  const rows = [];
  for (const f of list) {
    const label = f.label || f.key;
    const row = { key: f.key, label, type: f.type };
    const text = String(texts[f.key] ?? "").trim();
    const held = own.get(lower(f.key));
    if (isSet(held)) {
      const was = modeText(f, held).trim() || String(held).trim();
      const mapUse = text && !overMax(f, text) ? { use: text } : {};
      const bad = map ? mapProblems([f], { [f.key]: was }, map, settings).find((p) => p.key === f.key && OFF_MAP.has(p.kind)) : null;
      if (bad) rows.push({ ...row, ok: false, held: true, was, ...mapUse, say: `${label}: set in this arena's settings to ${bad.kind === "no_region" ? "a region this map doesn't have" : "a spot in rock on this map"}`, place: !text && needsPlacing(f) });
      else if (text && same(text) !== same(was)) rows.push({ ...row, ok: true, held: true, was, ...mapUse, say: `${label}: set in this arena's settings to another spot than the map's` });
      else rows.push({ ...row, ok: true, say: `${label}: set in this arena's settings`, place: false });
    }
    // on the map, and not in the bundle's settings: `use`, the text Use it would set (showChecklist)
    // more points or stages than the mode takes: the zone would refuse it, so it is placed again
    else if (text && overMax(f, text)) rows.push({ ...row, ok: false, say: `${label}: ${placedWords(f, text)} on the map, more than the ${f.max} it takes`, place: true });
    else if (text) rows.push({ ...row, ok: true, say: `${label}: ${placedWords(f, text)}, on the map`, place: false, use: text });
    else if (needsPlacing(f)) rows.push({ ...row, ok: false, say: `${label}: not on the map`, place: true });
  }
  return rows;
}

/** What a mode's map still needs, in words, for the Add list: "needs Team A's base, Team B's base",
    or "needs 2 bases" when the same spot is missing twice. "" when the map has them all. */
export function needsWords(rows) {
  const miss = (Array.isArray(rows) ? rows : []).filter((r) => r && !r.ok);
  if (!miss.length) return "";
  const counts = new Map();
  for (const r of miss) counts.set(r.label, (counts.get(r.label) || 0) + 1);
  const each = [...counts].map(([label, n]) => (n > 1 && !lower(label).endsWith("s") ? `${n} ${label}s` : n > 1 ? `${n} ${label}` : label));
  return `needs ${each.join(", ")}`;
}

/** A mode's checklist and what it still needs, for one catalogue entry: { entry, rows, missing,
    needs, fits }. `missing` is Infinity for an entry the catalogue says nothing about (it can't be
    added, so it goes last). */
export function modeFit(entry, labels) {
  const of = ownerFields(entry, entry && entry.version);
  if (!of) return { entry, rows: [], missing: Infinity, needs: "", fits: false };
  const rows = modeChecklist(of.fields, labels, entry.id);
  // A mode #472 does not read: the spots it needs to run are the ones the site cannot see on the
  // labels, so each counts as one to place and none is said (the site cannot read what it needs).
  const missing = readsLabels(entry.id)
    ? rows.filter((r) => !r.ok).length
    : of.fields.filter((f) => f && f.map && needsPlacing(f)).length;
  return { entry, rows, missing, needs: needsWords(rows), fits: missing === 0 };
}

/** The catalogue's entries for the Add game mode list, in the order the map's labels suit them:
    the game modes first (isGameMode), those the map already fits ahead, then the fewest spots to
    place; then the other bundles, which are no game mode however few spots they need, by the same
    count. Each group keeps the catalogue's own order (Array#sort is stable). null for `labels` null,
    a map that could not be read: the list then keeps the catalogue's order and says nothing. */
export function modesTheMapFits(catalogue, labels) {
  if (labels === null) return null;
  const list = (Array.isArray(catalogue) ? catalogue : []).filter((e) => e && typeof e.id === "string");
  const rank = (x) => (isGameMode(x.entry.id) ? 0 : 1);
  const fewer = (a, b) => (a.missing === b.missing ? 0 : a.missing - b.missing);
  return list.map((e) => modeFit(e, labels)).sort((a, b) => rank(a) - rank(b) || fewer(a, b));
}

/** Draws a checklist in `host`: each line ✓ or ● with its words, and a Place it button on each
    missing spot the mode needs: `hooks.place(row)` places it, on the builder's map in place
    (arena-builder/place.js, website#476) or, where there is none, through the bundle's settings. A
    spot on the map the mode's settings don't hold says the mode isn't using it, with Use it
    (`hooks.use(row, button)`), when given. `hooks`: { el, button, place(row), use?, name? }. The
    list, or null for no lines. */
export function showChecklist(host, rows, hooks) {
  const { el, button, place, use } = hooks;
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && String(r.say || "").trim() !== "");
  if (!list.length) return null;
  const ul = el("ul", "ab-need");
  for (const r of list) {
    // a spot on the map that the mode's settings don't hold yet: the mode isn't using it (website#476),
    // and Use it sets it, where the player may (hooks.use, with hooks.name, the mode's name)
    const unused = r.ok && r.use && !r.held && typeof use === "function";
    // a spot held in the settings that isn't the map's (modeChecklist `held`): Use it sets the map's
    const moved = r.held && r.ok;
    const offered = r.use && typeof use === "function";
    // a map pending (hooks.pending, its name): a spot on the map now is on the map it replaces
    const going = r.ok && hooks.pending;
    const li = el("li", going ? "ab-going" : unused || moved ? "ab-unused" : r.ok ? "ab-ok" : "ab-miss");
    if (going) {
      li.append(el("span", "going", "…"), el("span", "grow", `${r.say} now, until ${hooks.pending} goes in`));
      ul.append(li);
      continue;
    }
    li.append(unused || moved ? el("span", "unused", "◐") : el("span", r.ok ? "ok" : "miss", r.ok ? "✓" : "●"), el("span", "grow", unused ? `${r.say}, but ${hooks.name || "the mode"} isn't using it` : r.say));
    if (unused || (r.held && offered)) {
      const b = button("Use it", "btn btn-secondary btn-sm");
      b.setAttribute("aria-label", `Use it: ${r.label}`);
      b.addEventListener("click", () => use(r, b));
      li.append(b);
    }
    if (!r.ok && r.place && typeof place === "function") {
      const b = button("Place it", "btn btn-primary btn-sm");
      b.setAttribute("aria-label", `Place it: ${r.label}`);
      b.addEventListener("click", () => place(r));
      li.append(b);
    }
    ul.append(li);
  }
  host.append(ul);
  return ul;
}