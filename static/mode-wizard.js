/* The game mode wizard: how an arena's owner adds a game mode, or any feature the zone lists for
   owners, to their arena (My zones → Owned arenas → Change an arena → Features → Add).

   It opens with "First time?":
   - Yes: one step at a time;
   - No: every step on one page;
   - "I know what I'm doing": the full form, as the Add part has always had it.

   The steps:
   - the mode, a picture and a line each, from those the arena may take (the operator's owner list
     and the catalogue), and last, when the page offers it (ctx.makeOwn), Make your own: the game
     mode editor (gamemode-editor.js, website#339) for a mode of the owner's own;
   - a step for each of the module's setting groups, the settings its publisher lets owners set;
   - the Map step, only when the mode has map-bound settings: the arena's own map, from
     map-place.js, as the owner form places them, with a check of the map before install;
   - a Review, a plain summary of what will be set, then Install, and Save to my Armory (with an
     account session): the mode as a foundation.mode/1 the account keeps (site-service docs/api.md,
     "Armory"). Saving never installs, and installing never saves. Share to the Foundry shares it
     for everyone to browse (docs/api.md, "Foundry"), saving it to the Armory first when it isn't.

   Beside the bundles it sets up the classic modes an arena's own settings make, soccer and flag
   games (classic-modes.js, website#436): entries with `classic` set, whose fields start at the
   arena's own values. Their Review says what changes, and Set up writes it with set_arena_settings.
   A classic mode isn't saved to the Armory: it is the arena's settings, not a bundle.

   It can also start from a mode saved in the Armory (fromArmory, for an "&mode=" link): each step
   is filled in from it. A setting this version of the feature no longer has is left out, and
   values placed on another map are asked for again on the Map step; the Review says both.

   zone-owner-features.js shows it and gives it its form (fieldsForm), the arena's map and the
   install. The pure parts below have no DOM. Text from a zone or the catalogue is only ever set as
   textContent. */

import { defaultText } from "./zone-features.js";
import { stopsShown, pathWalls, pathNearWalls, nearWords, openTiles, parseRect, rectWords, stagedNames, stagedWords, stopsWords, lastPointOf } from "./map-place.js";
import { valueWords, placedValues, placedWords, placeExtras, lateStages, lateWords, needsPlacing, installArgs } from "./zone-owner-features.js";
import { MODE_FORMAT, LIMITS, modeProblem, armoryMessage } from "./armory-api.js";
import { isEditorMode } from "./gamemode-armory.js";
import { isLayoutField, layoutOptions, layoutForm, layoutName } from "./layout-picker.js";
import { slotsFor, picksToKeep, pickLines } from "./gamemode-graphics.js";
import { graphicsForm } from "./mode-graphics.js";
import { fromRegions } from "./map/labels.js";
import { spotProblems, spotsFit } from "./map/spot-check.js";
import { modePicture } from "./mode-pictures.js";

/* ------------------------------------------------------------ pure parts */

/** The opening question's answers, in order: { id, label, words }. */
export const EXPERIENCES = [
  { id: "steps", label: "Yes", words: "One step at a time, with what each choice does. Every setting starts at the mode's own value." },
  { id: "page", label: "No", words: "Every step on one page, defaults filled in." },
  { id: "full", label: "I know what I'm doing", words: "The full form: every setting at once." },
];

/** The mode step's last card, when the page offers the game mode editor (ctx.makeOwn). */
export const OWN = Object.freeze({ name: "Make your own", line: "Your own rules: what pilots try to do, the teams, scoring, time and ships." });

/** The picture of a mode: a path under /static/modes/ (mode-pictures.js, website#640). */
export { modePicture };

/** A step's question, by the module's group name; another group is asked by its own name. */
const QUESTIONS = {
  teams: "Who plays against whom?",
  rules: "How is a round won?",
  timing: "How long does each part take?",
  time: "How long does each part take?",
  scoring: "What scores?",
  map: "Where on the map?",
  hud: "How does it look on screen?",
  graphics: "Which pictures does it use?",
  flags: "How do the flags work?",
  "the ball": "How does the ball play?",
};

/** The steps for a mode's owner fields: one per group, in the order the module first uses each,
    then the HUD step, the Graphics step, then the Map step: { id, title, question, fields, map,
    hud, graphics }. The Graphics step (website#315) is there when `entry`'s bundle has graphics
    slots (gamemode-graphics.js), and has no fields: its picks are kept with a saved mode. The HUD step
    (website#166) has the layout, picked from cards, and is there when `entry`'s pack offers the
    owner two or more layouts (`hud` is then layoutOptions'). The Map step has the map-bound fields
    and the rest of the module's "Map" group, and is there only when some field is map-bound. A
    field with no group is in "Settings". Advanced fields come last in their step. */
export function modeSteps(fields, entry = null) {
  const all = Array.isArray(fields) ? fields : [];
  const layoutField = entry ? all.find((f) => isLayoutField(f)) : null;
  const hud = layoutField ? layoutOptions(entry, entry.version, layoutField) : null;
  const list = hud ? all.filter((f) => f !== layoutField) : all;
  const hasMap = list.some((f) => f && f.map);
  const groups = new Map();
  const mapStep = { id: "map", title: "Map", question: QUESTIONS.map, fields: [], map: true };
  for (const f of list) {
    if (!f) continue;
    const g = typeof f.group === "string" && f.group.trim() ? f.group.trim() : "Settings";
    if (hasMap && (f.map || g.toLowerCase() === "map")) { mapStep.fields.push(f); continue; }
    const id = `g-${g.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "settings"}`;
    if (!groups.has(id)) groups.set(id, { id, title: g, question: QUESTIONS[g.toLowerCase()] || g, fields: [], map: false });
    groups.get(id).fields.push(f);
  }
  const later = (s) => ({ ...s, fields: [...s.fields.filter((f) => !f.advanced), ...s.fields.filter((f) => f.advanced)] });
  const steps = [...groups.values()].map(later);
  if (hud) steps.push({ id: "hud", title: "HUD", question: QUESTIONS.hud, fields: [layoutField], map: false, hud });
  if (entry && slotsFor(entry.id).length) steps.push({ id: "graphics", title: "Graphics", question: QUESTIONS.graphics, fields: [], map: false, graphics: true });
  if (hasMap) steps.push(later(mapStep));
  return steps;
}

/** The step names shown above the steps: "Mode", each step's title, then "Review". Before a mode
    is picked (`steps` null), its steps are not known yet: "Settings" stands for them. */
export function stepNames(steps) {
  if (!steps) return ["Mode", "Settings", "Review"];
  return ["Mode", ...steps.map((s) => s.title), "Review"];
}

const lower = (s) => String(s).toLowerCase();

/** The map's region named `name` (any case), or null. */
function regionNamed(map, name) {
  const n = lower(String(name || "").trim());
  return n && map && Array.isArray(map.regions) ? map.regions.find((r) => lower(r.name) === n) || null : null;
}

/** A region of the map that matches a field by name (its key or its label, any case): the one an
    owner probably means when the box is empty, or null. */
export function matchingRegion(f, map) {
  return regionNamed(map, f && f.key) || regionNamed(map, f && f.label);
}

/** Form texts from eLVL labels. Reference regions by name so their geometry stays on the map. */
export function labelTexts(id, fields, labels) {
  const out = {};
  const of = (kind) => labels.filter((l) => l.kind === kind);
  const byIndex = (a, b) => (a.index ?? 0) - (b.index ?? 0);
  const route = of("route").find((l) => l.points?.length >= 2);
  const points = route ? route.points : of("route").filter((l) => !l.points).sort(byIndex).map((l) => [l.x, l.y]);
  function stages(team) {
    const groups = [];
    for (const l of of("stage").filter((l) => l.team === team).sort(byIndex)) {
      const i = l.index ?? 0;
      if (i < 0 || i >= 16) continue;
      if (!groups.length && i) return "";
      while (groups.length < i) groups.push(groups.at(-1));
      (groups[i] ??= []).push(l.name);
    }
    if (groups.length) return groups.map((g) => g.join(", ")).join("; ");
    // Random maps also use numbered defender rooms and an initial attacker spawn.
    if (!route) return "";
    if (team === 0) return of("spawn").find((l) => l.team === 0)?.name;
    return of("area").filter((l) => /^Defenders stage \d+$/.test(l.name))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })).map((l) => l.name).join("; ");
  }
  for (const f of fields) {
    const key = lower(f.key);
    const team = key.endsWith("b") ? 1 : 0;
    let spot, text;
    if (id === "foundation.escort") {
      if (f.type === "path" && key === "route" && points.length >= 2) text = modeText(f, points);
      if (f.type === "stops" && lower(f.path) === "route" && route?.stops?.length) text = modeText(f, route.stops);
      if (f.type === "staged_regions" && /^(attacker|defender)spawns$/.test(key)) text = stages(key === "attackerspawns" ? 0 : 1);
    }
    if (id === "foundation.duel" && /^spawn[ab]$/.test(key)) {
      spot = of("spawn").find((l) => l.team === team);
      // A team start inside an imported region leaves two possible Duel regions.
      // Let the owner choose between the single tile and the surrounding region.
      if (spot && f.type === "region" && of("foreign").some((l) => {
        const tiles = l.region.tiles;
        return tiles.size > 1 && tiles.has(spot.y * 1024 + spot.x);
      })) continue;
    }
    if (id === "foundation.hold-base") {
      if (key === "base") spot = of("base")[0];
      if (key === "bases" && f.type === "regions") text = of("base").map((l) => l.name).join(", ");
    }
    if (id === "foundation.ctf" && /^(base|flag)[ab]$/.test(key)) {
      const flags = of("flagspot");
      const flag = flags.find((l) => l.team === team) || flags.find((l) => l.team == null && l.index === team);
      spot = key.startsWith("base") ? of("base").find((l) => l.team === team) || flag : flag;
    }
    if (spot && f.type === "region") text = spot.name;
    if (spot && f.type === "point") text = modeText(f, [spot.x, spot.y]);
    if (text) out[f.key] = text;
  }
  return out;
}

/** The map check before install: what is wrong on the arena's map with the placed fields, each
    { key, label, kind, say, region? }. kind "unplaced": a region the mode needs with no region of
    the map and no rectangle (`region` names a map region that matches it by name, to offer);
    "no_region": a name the map has no region of; "no_open": a region or rectangle with no open
    tile, all wall; "walls": a path through walls, said where; "near_walls": a path that runs
    within a tile of walls (PATH_MARGIN); "late_stage": a stage that opens only once the round
    has ended; "wall": a tile on a wall. `texts` are the fields' box texts; `now` the arena's own settings (a
    stops field's path). No map, nothing to check: the zone checks the values against it. */
export function mapProblems(fields, texts, map, now = {}) {
  const out = [];
  if (!map) return out;
  const list = (Array.isArray(fields) ? fields : []).filter((f) => f && f.map);
  const values = placedValues(list, texts || {}, now);
  for (const f of list) {
    const label = f.label || f.key;
    const t = String((texts || {})[f.key] ?? "").trim() || defaultText(f);
    if (f.type === "region") {
      if (!t) {
        if (!needsPlacing(f)) continue;
        const m = matchingRegion(f, map);
        out.push({
          key: f.key, label, kind: "unplaced", region: m ? m.name : "",
          say: m
            ? `${label} is not set. This map has a region called ${m.name}: use it, or drag a rectangle on the map.`
            : map.regions.length
              ? `${label} is not set, and no region of this map is picked for it. Click one, or drag a rectangle on the map.`
              : `${label} is not set, and this map has no regions. Drag a rectangle on the map to mark it.`,
        });
      } else if (!parseRect(t) && !/^\s*rect:/i.test(t) && !regionNamed(map, t)) {
        out.push({ key: f.key, label, kind: "no_region", say: `${label}: this map has no region called ${t}. Pick one of its regions, or drag a rectangle.` });
      }
    }
    if (f.type === "staged_regions") {
      if (!t) {
        if (!needsPlacing(f)) continue;
        const m = matchingRegion(f, map);
        out.push({
          key: f.key, label, kind: "unplaced", region: m ? m.name : "",
          say: m
            ? `${label} is not set. This map has a region called ${m.name}: use it, or click regions and drag rectangles on the map, a stage at a time.`
            : `${label} is not set. Click regions or drag rectangles on the map, a stage at a time.`,
        });
        continue;
      }
      const missing = stagedNames(t).flat().filter((n) => n && !n.startsWith("rect:") && !regionNamed(map, n));
      if (missing.length) out.push({ key: f.key, label, kind: "no_region", say: `${label}: this map has no ${missing.length === 1 ? "region" : "regions"} called ${missing.join(", ")}. Pick its regions, or drag rectangles.` });
      const shut = [];
      stagedNames(t).forEach((st, i) => st.forEach((n) => {
        const area = n.startsWith("rect:") ? parseRect(n) : n;
        if (area && openTiles(map, area) === 0) shut.push(`stage ${i + 1}'s ${Array.isArray(area) ? `rectangle, ${rectWords(area)}` : `region ${n}`}`);
      }));
      if (shut.length) out.push({ key: f.key, label, kind: "no_open", say: `${label}: ${shut.join("; ")} ${shut.length === 1 ? "is" : "are"} all wall, so no ship can come into play there. Move ${shut.length === 1 ? "it" : "them"} onto open tiles.` });
      const ex = placeExtras(f, list, texts || {}, now, values);
      const late = lateStages(values[f.key], ex.step, ex.count);
      if (late.length) out.push({ key: f.key, label, kind: "late_stage", say: `${label}: ${lateWords(late, ex.count)}` });
    }
    if (f.type === "region" && t) {
      const area = parseRect(t) || (regionNamed(map, t) ? t : null);
      if (area && openTiles(map, area) === 0) out.push({ key: f.key, label, kind: "no_open", say: `${label}: ${Array.isArray(area) ? `the rectangle, ${rectWords(area)},` : `the region ${t}`} is all wall. Pick open tiles.` });
    }
    if (f.type === "regions" && t) {
      const missing = t.split(",").map((n) => n.trim()).filter((n) => n && !regionNamed(map, n));
      if (missing.length) out.push({ key: f.key, label, kind: "no_region", say: `${label}: this map has no ${missing.length === 1 ? "region" : "regions"} called ${missing.join(", ")}.` });
    }
    if (f.type === "path" && Array.isArray(values[f.key])) {
      const w = pathWalls(values[f.key], map.walls);
      if (w.length) {
        out.push({
          key: f.key, label, kind: "walls",
          say: `${label} crosses ${w.length} wall ${w.length === 1 ? "tile" : "tiles"}, first at ${w[0][0]}, ${w[0][1]}: ships can't fly through. Move a point so each leg goes round the walls.`,
        });
      }
      const near = w.length ? [] : pathNearWalls(values[f.key], map.walls);
      if (near.length) out.push({ key: f.key, label, kind: "near_walls", say: `${nearWords(near, label)} Move a point to give it room.` });
    }
    if (f.type === "point" && Array.isArray(values[f.key])) {
      const [x, y] = values[f.key];
      if (map.walls && map.walls.has(y * 1024 + x)) out.push({ key: f.key, label, kind: "wall", say: `${label} is on a wall tile, at ${x}, ${y}. Pick an open tile.` });
    }
  }
  return out;
}

/** Whether a map problem stops the install: a region the mode needs, or one the map lacks. Walls
    under a path are said, and the owner may go on (the zone has the last word). */
export const stopsInstall = (p) => p.kind === "unplaced" || p.kind === "no_region" || p.kind === "no_open";

/** Map problems the owner may go on past, having seen them, with a button to move the setting. */
const WARNINGS = new Set(["walls", "near_walls", "late_stage"]);

/** One field's line in the summary: "Label: value", its default said as such, a placed one in
    words (a rectangle's tiles, a path's length). */
export function summaryLine(f, text, value, walls = null, values = null, extra = {}) {
  const label = f.label || f.key;
  const t = String(text ?? "").trim();
  // a mode that ends the round at its path's last point: said even with no stops listed
  const last = f.type === "stops" ? lastPointOf(f, values) : 0;
  if (!t && last && !defaultText(f)) return `${label}: ${stopsWords([], { last })}`;
  if (!t) {
    const d = defaultText(f);
    return d ? `${label}: ${valueWords(f, d, values)} (the mode's own)` : `${label}: not set`;
  }
  if (f.map) {
    const r = f.type === "region" ? parseRect(t) : null;
    if (r) return `${label}: a rectangle, ${rectWords(r)}`;
    const placed = placedWords(f, value, walls, extra);
    if (f.type === "path" && placed) return `${label}: ${placed}`;
    if (f.type === "region") return `${label}: the region ${t}`;
    if (f.type === "staged_regions" && Array.isArray(value)) {
      const late = lateStages(value, extra.step, extra.count);
      return `${label}: ${value.length === 1 ? "one stage" : `${value.length} stages`}, ${stagedWords(value, extra.step)}${late.length ? `. ${lateWords(late, extra.count)}` : ""}`;
    }
    if (f.type === "point" && Array.isArray(value)) return `${label}: tile ${value[0]}, ${value[1]}`;
    if (f.type === "stops" && Array.isArray(value)) return `${label}: ${stopsWords(value, { last })}`;
  }
  return `${label}: ${valueWords(f, t)}`;
}

/** The Review's summary: a lead sentence and, for each step, its lines. `texts` the fields' box
    texts. { lead, parts: [{ title, lines }], changed } where `changed` counts the settings set
    away from the mode's own values; for a classic mode (classic-modes.js), the fields its Set up
    writes: those away from the arena's own (`now`), and those it has no value for (`unset`). */
export function modeSummary(entry, steps, texts, { arena = "", walls = null, now = {}, unset = [] } = {}) {
  const name = (entry && (entry.name || entry.id)) || "This mode";
  const classic = !!(entry && entry.classic);
  const all = (steps || []).flatMap((s) => s.fields);
  const values = placedValues(all, texts || {}, now);
  let changed = 0;
  const parts = (steps || []).map((s) => ({
    title: s.title,
    lines: s.fields.map((f) => {
      const t = String((texts || {})[f.key] ?? "").trim();
      // a classic mode's starting values are the arena's own (classic-modes.js classicFields)
      if (classic ? unset.includes(f.key) || t !== String((now || {})[f.key] ?? "").trim() : t && t !== defaultText(f)) changed++;
      return summaryLine(f, t, values[f.key], walls, values, placeExtras(f, all, texts || {}, now, values));
    }),
  })).filter((p) => p.lines.length);
  const set = classic
    ? (changed === 0 ? "every setting as the arena has it already" : `${changed} of its settings to set${changed < all.length ? ", the rest as the arena has them already" : ""}`)
    : changed === 0 ? "every setting at the mode's own value" : `${changed} ${changed === 1 ? "setting" : "settings"} of yours, the rest at the mode's own values`;
  const lead = `${name}${arena ? ` in ${arena}` : ""}, with ${set}.${entry && entry.summary ? ` ${entry.summary}` : ""}`;
  return { lead, parts, changed };
}

/* ------------------------------------------------------------ the wizard */

/* ------------------------------------------------- the Armory (foundation.mode/1) */

const NUMBER_TYPES = new Set(["int", "number", "freq"]);

/** A setting's text (as an install sends it) as a mode keeps it: numbers and yes/no as such, a
    rectangle, a tile, a path and stops as lists of numbers, the rest (names, choices, text) as text. */
export function modeValue(f, text) {
  const t = String(text ?? "").trim();
  if (NUMBER_TYPES.has(f.type) && /^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (f.type === "bool") return t === "yes";
  if (f.type === "region" && parseRect(t)) return parseRect(t);
  const nums = (x) => x.split(",").map((n) => Number(n.trim()));
  const ok = (a) => a.length && a.every((n) => Number.isInteger(n) && n >= 0);
  if (f.type === "point") { const p = nums(t); if (p.length === 2 && ok(p)) return p; }
  if (f.type === "path") { const ps = t.split(";").map(nums); if (ps.every((p) => p.length === 2 && ok(p))) return ps; }
  if (f.type === "stops") { const v = t ? nums(t) : []; if (!t || ok(v)) return v; }
  return t;
}

/** A kept value back as the form's text for field `f`, or "" when it can't be one. */
export function modeText(f, v) {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return f.type === "bool" ? (v ? "yes" : "no") : String(v);
  if (typeof v === "string") return v;
  if (!Array.isArray(v)) return "";
  if (f.type === "region" && v.length === 4 && v.every(Number.isInteger)) return `rect:${v.join(",")}`;
  if (f.type === "point" && v.length === 2) return `${v[0]}, ${v[1]}`;
  if (f.type === "path" && v.every((p) => Array.isArray(p) && p.length === 2)) return v.map((p) => `${p[0]}, ${p[1]}`).join("; ");
  if (f.type === "stops" && v.every(Number.isInteger)) return v.join(", ");
  return "";
}

/** The mode to save: { mode, unkept } (`unkept`: labels of placed values left out because the
    arena's map, and so its SHA-256, isn't known). Only the settings that differ from the
    feature's defaults; the map-bound ones under `placed`, with the map's hash; the graphics picks
    under `graphics` when one is not stock. */
export function modeToSave(entry, fields, typed, { name, madeBy, mapSha = "", graphics = null }) {
  const texts = installArgs(typed, fields);
  const settings = {}, placed = {}, unkept = [];
  for (const f of fields) {
    if (!(f.key in texts)) continue;
    if (!f.map) settings[f.key] = modeValue(f, texts[f.key]);
    else if (mapSha) placed[f.key] = modeValue(f, texts[f.key]);
    else unkept.push(f.label || f.key);
  }
  const mode = { format: MODE_FORMAT, name: String(name).trim(), made_by: madeBy, feature: { id: entry.id, version: entry.version }, settings };
  if (Object.keys(placed).length) mode.placed = { map_sha256: mapSha, settings: placed };
  const picks = picksToKeep(graphics, entry.id);
  if (picks) mode.graphics = picks;
  return { mode, unkept };
}

/** How a saved mode fills the wizard for `fields` (the arena's version of the feature): { now }
    the form texts, `dropped` the settings this version has no field for (their keys), `again` the
    labels of values placed on another map, asked for again, `unoffered` the choices this version
    doesn't offer ({ key, label, value }: such as a HUD layout it lacks), left at the default,
    `graphics` its graphics picks as kept. A placed value is used only when the mode was placed on
    this map (`mapSha`). */
export function fillFrom(mode, fields, { mapSha = "" } = {}) {
  const byKey = new Map(fields.map((f) => [f.key.toLowerCase(), f]));
  const now = {}, dropped = [], again = [], unoffered = [];
  const use = (k, v) => {
    const f = byKey.get(String(k).toLowerCase());
    const t = f ? modeText(f, v) : "";
    if (!f || t === "") { dropped.push(k); return; }
    if (f.type === "choice" && Array.isArray(f.choices) && !f.choices.some((c) => String(c).toLowerCase() === t.toLowerCase())) {
      unoffered.push({ key: f.key, label: f.label || f.key, value: t });
      return;
    }
    now[f.key] = t;
  };
  for (const [k, v] of Object.entries(mode.settings || {})) use(k, v);
  const p = mode.placed;
  if (p && p.settings) {
    const same = mapSha && String(p.map_sha256 || "").toLowerCase() === mapSha;
    for (const [k, v] of Object.entries(p.settings)) {
      if (same) { use(k, v); continue; }
      const f = byKey.get(String(k).toLowerCase());
      if (f) again.push(f.label || f.key); else dropped.push(k);
    }
  }
  const graphics = mode.graphics && typeof mode.graphics === "object" && !Array.isArray(mode.graphics) ? mode.graphics : {};
  return { now, dropped, again, unoffered, graphics };
}

/** Shows the wizard in `box` (the Features part's Add). `ctx`:
    - el(tag, cls, text), button(text, cls?), say(node, text, kind?), msg: the part's status line;
    - arena: the arena's name; entries: the catalogue entries the owner may add;
    - fieldsOf(entry) → { fields, elsewhere, now?, unset?, retyped? } | null: its owner fields, and
      for a classic mode the text each starts at, those the arena has no value for, and those to
      set in All settings (classic-modes.js classicFields);
    - fieldsForm(fields, now, idPrefix, { required }) → { form, read() → { typed, bad }, inputOf(key) };
    - arenaMap() → Promise<{ map, note }>;
    - install(entry, typed, fields, buttonEl) → Promise: asks the zone and says how it went (for a
      classic mode, sets the arena's settings);
    - full(box, preselect): draws the full form (the answer "I know what I'm doing");
    - arena map: arenaMap() also answers `sha`, the map file's SHA-256 ("" when not known);
    - armory (optional): { load(id), save(mode), share(id) → account.js answers; names() → Promise
      of the account's pilot names, or null without an account session (then no Save or Share) };
    - graphicsSources (optional): the Graphics step's { mine(), foundry(kind, page) }, as
      mode-graphics.js takes them. Without them, only the stock pictures are offered.
    - mapEditor (optional): (feature id) → the map editor's address for the arena's map, with the way
      back; arenaMap(true) reads the map anew.
    Returns { pick(id), fromArmory(id), backFromEditor() }: picks that mode, as the hidden picker (a link's "&add=")
    does; starts from that mode in the account's Armory (a link's "&mode="). */
export function showModeWizard(box, ctx) {
  const { el, button, say, msg, arena, entries } = ctx;
  // `fromMap`: which fields were filled from the map's labels (website#472), by field key. The
  // stamp lives here, not on the boxes: a step's form is rebuilt now and then, and a stamp on the
  // DOM would be lost with it, leaving the map's own values read as the owner's.
  const state = { how: "", entry: null, step: 0, forms: [], warned: "", from: null, saved: null, fromMap: {} };
  /** What a save is of: the mode and its typed settings. A save of the same is shared, not saved again. */
  const savedKey = (typed) => JSON.stringify([state.entry ? state.entry.id : "", typed, picksNow()]);
  /** What the mode from the Armory fills in, for the picked mode only. */
  const fromHere = () => (state.from && state.entry && state.from.entryId === state.entry.id ? state.from : null);
  const top = el("div", "mw");
  // The deep link's picker: openOwnerPart (zone-owner.js) picks the feature an "&add=" link names
  // with the Add part's first <select>. Hidden; the cards are what people use.
  const hook = el("select", "mw-hook");
  hook.hidden = true;
  hook.setAttribute("aria-hidden", "true");
  hook.tabIndex = -1;
  for (const e of entries) {
    const o = el("option", "", e.name || e.id);
    o.value = e.id;
    hook.append(o);
  }
  hook.addEventListener("change", () => pick(hook.value));
  const body = el("div", "mw-body");
  box.append(hook, top, body);

  const entryOf = (id) => entries.find((e) => e.id === id) || null;

  function pick(id) {
    const e = entryOf(id);
    if (!e) return;
    state.entry = e;
    state.forms = [];
    state.fromMap = {};
    if (!state.how) { ask(); return; }
    if (state.how === "full") { showFull(); return; }
    state.step = 1;
    draw();
  }

  /** The opening question. */
  function ask() {
    top.replaceChildren();
    body.replaceChildren();
    const q = el("div", "mw-ask");
    const h = el("h5", "h3", "First time adding a game mode?");
    h.setAttribute("tabindex", "-1");
    q.append(h);
    if (state.entry) q.append(el("p", "hint", `You picked ${state.entry.name || state.entry.id}.`));
    const opts = el("div", "mw-how");
    for (const x of EXPERIENCES) {
      const b = button(x.label, "mw-how-btn");
      b.append(el("span", "mw-how-words", x.words));
      b.setAttribute("aria-label", `${x.label}: ${x.words}`);
      b.addEventListener("click", () => choose(x.id));
      opts.append(b);
    }
    q.append(opts, el("p", "hint", "You can change this as you go."));
    body.append(q);
  }

  function choose(how) {
    state.how = how;
    state.forms = []; // the forms are rebuilt; the fromMap stamp stays with the wizard, not with them
    if (how === "full") { showFull(); return; }
    state.step = state.entry ? 1 : 0;
    draw();
  }

  /** The switch under the title: the other two ways. */
  function switcher() {
    const p = el("p", "mw-switch");
    const other = EXPERIENCES.filter((x) => x.id !== state.how);
    p.append(el("span", "hint", "Show it "));
    other.forEach((x, i) => {
      const b = button({ steps: "a step at a time", page: "on one page", full: "as the full form" }[x.id], "btn btn-text mw-switch-btn");
      b.addEventListener("click", () => choose(x.id));
      if (i) p.append(el("span", "hint", " or "));
      p.append(b);
    });
    return p;
  }

  function showFull() {
    top.replaceChildren(switcher());
    body.replaceChildren();
    ctx.full(body, state.entry ? state.entry.id : "");
  }

  /** The steps of the picked mode, or none before one is picked. */
  const steps = () => {
    const of = state.entry ? ctx.fieldsOf(state.entry) : null;
    return of ? modeSteps(of.fields, state.entry) : [];
  };
  const elsewhere = () => {
    const of = state.entry ? ctx.fieldsOf(state.entry) : null;
    return of ? of.elsewhere : [];
  };
  /** The texts the fields start at: a mode from the Armory's, else a classic mode's (the arena's own
      values), else none (each the mode's own default). */
  const startTexts = () => {
    if (fromHere()) return fromHere().now;
    const of = state.entry ? ctx.fieldsOf(state.entry) : null;
    return (of && of.now) || {};
  };

  /** Each step's form, made once per mode so what was typed stays as the owner moves about. */
  function formOf(i, s) {
    if (!state.forms[i]) {
      const idp = `mw-${state.entry.id.replace(/[^a-z0-9]+/gi, "-")}-${s.id}`;
      const now = startTexts();
      state.forms[i] = s.hud
        ? layoutForm(el, s.hud, now, state.entry.name || state.entry.id)
        : s.graphics
          ? graphicsForm(el, button, { featureId: state.entry.id, picks: fromHere() ? fromHere().graphics : {}, label: state.entry.name || state.entry.id, sources: ctx.graphicsSources || {} })
          : ctx.fieldsForm(s.fields, now, idp, { required: true });
    }
    return state.forms[i];
  }
  const typedAll = () => Object.assign({}, ...state.forms.filter(Boolean).map((f) => f.read().typed));
  /** The Graphics step's picks: as picked, or as the mode from the Armory had them before the step
      was shown. */
  function picksNow() {
    const f = state.forms.find((x) => x && x.picks);
    if (f) return f.picks();
    return fromHere() ? fromHere().graphics : {};
  }

  // the Map step on screen now ({ s, into }); whether the editor was opened; whether the owner came back
  // from it while the step was off screen, so the map is to be read again
  let shown = null, opened = false, stale = false;
  function draw() {
    shown = null; // editorLink sets it again when the Map step is drawn
    top.replaceChildren(switcher());
    const from = fromHere();
    if (from) top.append(el("p", "hint mw-from", `From your Armory: ${from.name}. Each step is filled in from it; change what you like.`));
    body.replaceChildren();
    if (state.how === "page") drawPage(); else drawStep();
  }

  /** The step names, the current one marked. */
  function stepper(list, at) {
    const ol = el("ol", "mw-steps");
    stepNames(state.entry ? list : null).forEach((n, i) => {
      const li = el("li", i === at ? "mw-step mw-on" : i < at ? "mw-step mw-done" : "mw-step");
      li.append(el("span", "mw-num", String(i + 1)), el("span", "mw-name", n));
      if (i === at) li.setAttribute("aria-current", "step");
      ol.append(li);
    });
    return ol;
  }

  /** The mode cards. `then` runs after a pick. */
  function modeCards(then) {
    const wrap = el("div", "mw-modes");
    wrap.setAttribute("role", "list");
    for (const e of entries) {
      const card = button("", "mw-card");
      card.setAttribute("role", "listitem");
      card.setAttribute("aria-pressed", state.entry && state.entry.id === e.id ? "true" : "false");
      card.setAttribute("aria-label", `${e.name || e.id}${e.summary ? `: ${e.summary}` : ""}`);
      const img = el("img", "mw-pic");
      img.setAttribute("src", modePicture(e.id));
      img.setAttribute("alt", "");
      img.setAttribute("width", "160");
      img.setAttribute("height", "90");
      card.append(img, el("span", "mw-card-name", e.name || e.id), el("span", "mw-card-line", e.summary || ""));
      card.addEventListener("click", () => {
        state.entry = e;
        state.forms = [];
        state.fromMap = {};
        then();
      });
      wrap.append(card);
    }
    // A mode of the owner's own, from the game mode editor (gamemode-editor.js, website#339): the
    // page that shows the wizard opens it in the wizard's place.
    if (typeof ctx.makeOwn === "function") {
      const card = button("", "mw-card mw-own");
      card.setAttribute("role", "listitem");
      card.setAttribute("aria-label", `${OWN.name}: ${OWN.line}`);
      const img = el("img", "mw-pic");
      img.setAttribute("src", modePicture(""));
      img.setAttribute("alt", "");
      img.setAttribute("width", "160");
      img.setAttribute("height", "90");
      card.append(img, el("span", "mw-card-name", OWN.name), el("span", "mw-card-line", OWN.line));
      card.addEventListener("click", () => ctx.makeOwn());
      wrap.append(card);
    }
    return wrap;
  }

  /** One step at a time. */
  function drawStep() {
    const list = steps();
    const at = Math.min(state.step, list.length + 1);
    body.append(stepper(list, at));
    const sec = el("div", "mw-page");
    body.append(sec);
    const h = el("h5", "h3");
    h.setAttribute("tabindex", "-1");
    sec.append(h);
    const acts = el("div", "acts mw-acts");
    const back = button("Back", "btn btn-text");
    back.addEventListener("click", () => {
      if (at === 0) { state.how = ""; ask(); return; }
      state.step = at - 1;
      draw();
    });
    if (at === 0) {
      h.textContent = "Which game?";
      sec.append(el("p", "hint", `The modes ${arena} can have, from those the zone's operator lists for owners${entries.some((e) => e.classic) ? ", and the classic ones its settings make" : ""}.`));
      sec.append(modeCards(() => { state.step = 1; draw(); }));
      acts.append(back);
      sec.append(acts);
      h.focus?.();
      return;
    }
    if (at <= list.length) {
      const s = list[at - 1];
      h.textContent = s.question;
      if (s.map) sec.append(el("p", "hint", `Check the placements on the map of ${arena}. For any missing spots, click a box below, then click or drag on the map.`));
      if (s.map && fromHere() && fromHere().again.length) sec.append(el("p", "hint mw-again", againWords(fromHere())));
      const { form } = formOf(at - 1, s);
      sec.append(form);
      if (s.fields.some((f) => f.advanced)) sec.append(el("p", "hint", "The last ones are for fine-tuning: most arenas leave them as they are."));
      const checks = el("div", "mw-checks");
      sec.append(checks);
      if (s.map) sec.append(editorLink(s, checks, form));
      const next = button(at === list.length ? "Next: Review" : `Next: ${list[at].title}`, "btn btn-primary");
      acts.append(back, next);
      sec.append(acts);
      next.addEventListener("click", async () => {
        if (s.map) await shown.ready;
        const { bad } = formOf(at - 1, s).read();
        // On the Map step the check runs either way, for its ways to fix what is wrong.
        const ok = s.map ? await mapCheck(s, checks) : true;
        if (bad) { say(msg, bad); return; }
        if (!ok) return;
        say(msg, "", "info");
        state.step = at + 1;
        draw();
      });
      h.focus?.();
      return;
    }
    h.textContent = state.entry.classic ? "Ready to set up" : "Ready to add";
    review(sec, list, acts, back);
    h.focus?.();
  }

  /** Every step on one page. */
  function drawPage() {
    const list = steps();
    const page = el("div", "mw-page mw-all");
    body.append(page);
    const h = el("h5", "h3", "Which game?");
    h.setAttribute("tabindex", "-1");
    page.append(h, modeCards(draw));
    if (!state.entry) { h.focus?.(); return; }
    let mapChecks = null, mapStep = null;
    list.forEach((s, i) => {
      const sec = el("section", "mw-sec");
      sec.append(el("h5", "h3", s.question));
      sec.append(formOf(i, s).form);
      if (s.map && fromHere() && fromHere().again.length) sec.append(el("p", "hint mw-again", againWords(fromHere())));
      if (s.map) { mapChecks = el("div", "mw-checks"); mapStep = s; sec.append(mapChecks, editorLink(s, mapChecks, state.forms[i].form)); }
      page.append(sec);
    });
    const end = el("section", "mw-sec");
    const go = button("Review", "btn btn-primary");
    const acts = el("div", "acts mw-acts");
    acts.append(go);
    end.append(acts);
    page.append(end);
    go.addEventListener("click", async () => {
      if (mapStep) await shown.ready;
      const bad = state.forms.map((f) => f.read().bad).find(Boolean);
      const ok = mapStep ? await mapCheck(mapStep, mapChecks) : true;
      if (bad) { say(msg, bad); return; }
      if (!ok) return;
      say(msg, "", "info");
      const r = el("div", "mw-review");
      shown = null; // the review is up: the map step's check stays as it was
      const rh = el("h5", "h3", state.entry.classic ? "Ready to set up" : "Ready to add");
      rh.setAttribute("tabindex", "-1");
      r.append(rh);
      end.replaceChildren(r);
      const back = button("Change something", "btn btn-text");
      back.addEventListener("click", () => draw());
      review(r, list, el("div", "acts mw-acts"), back);
      rh.focus?.();
    });
  }

  /** The map check: says each problem in `into`, with a way to fix it. False when one stops the
      install, or when it has just said a warning (walls under a path): the owner goes on with the
      next press, having seen it. */
  async function mapCheck(s, into) {
    const { map } = await ctx.arenaMap();
    const typed = typedAll();
    const probs = mapProblems(s.fields, typed, map, fromHere() ? fromHere().now : {});
    // the map's own labels for this mode (website#240): warnings, fixed in the map editor
    let spots = [];
    if (map) { try { spots = spotProblems(fromRegions(map.regions || []), state.entry.id, map.walls); } catch { spots = []; } }
    into.replaceChildren();
    const seen = [...probs, ...spots].map((p) => p.say).join("\n");
    const fit = map ? spotsFit(spots) : "";
    if (!probs.length && !spots.length) { state.warned = ""; if (fit) into.append(el("p", "hint mw-fit", fit)); return true; }
    const ul = el("ul", "mw-problems");
    for (const p of spots) {
      const li = el("li", "mw-problem mw-spot");
      li.append(el("span", "", p.say));
      ul.append(li);
    }
    for (const p of probs) {
      const li = el("li", stopsInstall(p) ? "mw-problem mw-stop" : "mw-problem");
      li.append(el("span", "", p.say));
      const input = findInput(p.key);
      if (p.kind === "unplaced" && p.region && input) {
        const use = button(`Use ${p.region}`, "btn btn-sm");
        use.addEventListener("click", () => {
          input.value = p.region;
          input.dispatchEvent(new Event("input"));
          into.replaceChildren();
        });
        li.append(use);
      }
      if (input && state.fromMap[p.key]) li.append(editorAction("Change"));
      else if (input && !WARNINGS.has(p.kind)) {
        const draw = button(p.kind === "wall" ? "Pick another tile" : "Draw it on the map", "btn btn-sm");
        draw.addEventListener("click", () => {
          place(input);
          li.className = "mw-problem mw-doing";
          li.replaceChildren(el("span", "", p.kind === "wall"
            ? `Click an open tile on the map for ${p.label}, then go on.`
            : `Drag a rectangle on the map for ${p.label}, or click one of its regions, then go on.`));
        });
        li.append(draw);
      } else if (input) {
        const fix = button(`Move ${p.label}`, "btn btn-sm");
        fix.addEventListener("click", () => place(input));
        li.append(fix);
      }
      ul.append(li);
    }
    into.append(ul);
    const stop = probs.some(stopsInstall);
    if (stop) { say(msg, "The map needs a look first: see under the map."); state.warned = ""; return false; }
    into.append(el("p", "hint", "You can go on as it is; the zone checks it again. Press the button again to go on."));
    if (state.warned === seen) return true;
    state.warned = seen;
    return false;
  }

  /** "Open this map in the map editor" (website#240): the arena's map in the editor, in a tab of its
      own, so what is typed here stays. When the owner comes back to this tab, the wizard reads the
      map again and checks it, as the step's button does. */
  /** After the map editor: reads the arena's map again and checks the Map step on screen. With the
      step off screen (another step, the review), the map is read again when the step is next drawn.
      Once the wizard is closed, it stops listening; the link listens again when pressed. */
  async function backFromEditor() {
    if (top.isConnected === false) { stopListening(); return; }
    const at = shown;
    if (!at || at.into.isConnected === false) { stale = true; return; }
    at.ready = syncLabels(at, true);
    await at.ready;
    if (shown === at && at.into.isConnected !== false) await mapCheck(at.s, at.into);
  }
  function stopListening() {
    if (!opened) return;
    opened = false;
    if (typeof window !== "undefined" && window.removeEventListener) window.removeEventListener("focus", backFromEditor);
  }
  // Change edits the label itself. Only unbound settings accept clicks here.
  async function syncLabels(at, refresh) {
    const read = at.read = ctx.arenaMap(refresh);
    const { map } = await read;
    if (at.read !== read || shown !== at || !map || !ctx.mapEditor) return;
    const { s, form, placed } = at;
    const texts = labelTexts(state.entry.id, s.fields, fromRegions(map.regions || []));
    placed.replaceChildren();
    let first;
    for (const f of s.fields.filter((f) => f.map)) {
      const input = findInput(f.key);
      if (!input) continue;
      const fromMap = !!state.fromMap[f.key];
      // A new label must not erase a placement the owner already made here.
      const value = input.value && !fromMap ? "" : texts[f.key];
      if (!value) first ||= input;
      if (!value && !fromMap) continue;
      state.fromMap[f.key] = !!value;
      input.value = f.type === "stops" ? stopsShown(value || "") : value || "";
      input.dispatchEvent(new Event("input"));
      const wrap = input.closest?.(".field") || input.parent;
      if (wrap) wrap.hidden = !!value;
      if (value) {
        const row = el("p", "mw-placed", `${f.label || f.key} already placed on the map. `);
        row.append(editorAction("Change"));
        placed.append(row);
      }
    }
    const canvas = form.querySelector(".of-canvas");
    if (canvas) canvas.inert = !first;
    const active = form.querySelector(".of-active");
    if (active) active.hidden = !first;
    if (first && (refresh || Object.keys(texts).length)) first.dispatchEvent(new Event("focus"));
  }

  function editorLink(s, into, form) {
    const p = el("div", "mw-editor");
    const placed = el("div", "mw-placements");
    const at = shown = { s, into, form, placed };
    at.ready = syncLabels(at, stale);
    stale = false;
    if (!ctx.mapEditor) return p;
    p.append(placed, editorAction("Open this map in the map editor"), el("span", "hint", " Change its spawns, bases and labels there, then Put on: the wizard checks the map again when you come back."));
    return p;
  }

  function editorAction(title) {
    const a = el("a", "link", title);
    a.setAttribute("href", ctx.mapEditor(state.entry.id));
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "opener"); // same site: the editor's "Back to the wizard" comes back to this tab
    a.addEventListener("click", () => {
      if (opened) return;
      opened = true;
      if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("focus", backFromEditor);
    });
    return a;
  }

  /** The box of field `key` in the wizard's forms. */
  function findInput(key) {
    for (const f of state.forms.filter(Boolean)) {
      const box = f.inputOf ? f.inputOf(key) : null;
      if (box) return box;
    }
    return null;
  }

  /** Makes `input` the box map clicks set, and brings the map into view. */
  function place(input) {
    input.focus?.();
    input.dispatchEvent(new Event("focus"));
    input.closest?.("form")?.querySelector?.("canvas")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }

  /** Says which placed values of a saved mode are asked for again, and why. */
  function againWords(from) {
    return `${from.name} was placed on another map, so place ${from.again.join(", ")} again on the map of ${arena}.`;
  }

  /** Starts from mode `id` in the account's Armory: reads it, picks its feature, and fills each
      step from it. When the arena can't take that feature, says so and shows the modes it can. */
  async function fromArmory(id) {
    if (!ctx.armory) return;
    say(msg, "Reading the mode from your Armory…", "info");
    const r = await ctx.armory.load(id);
    const m = r && r.ok && r.data && r.data.mode && typeof r.data.mode === "object" ? r.data.mode : null;
    if (!m || !m.feature) { say(msg, armoryMessage(r || {})); return; }
    // a game mode editor mode opens in the editor, where the page offers it (website#576)
    if (isEditorMode(m)) {
      if (typeof ctx.makeOwn === "function") { say(msg, ""); ctx.makeOwn(id, r.data); return; } // read once: the editor takes it
      say(msg, `${m.name} was made in the game mode editor, which ${arena} doesn't offer: the zone doesn't let owners write the settings it sets.`);
      return;
    }
    const e = entryOf(m.feature.id);
    if (state.how !== "page") state.how = "steps";
    state.forms = [];
    state.fromMap = {};
    if (!e) {
      state.from = null;
      state.entry = null;
      state.step = 0;
      draw();
      say(msg, `${m.name} is a mode for ${m.feature.id}, which ${arena} can't take now: the zone may not list it for owners, or it may be in the arena already. Pick one of the modes ${arena} can take below.`);
      return;
    }
    const { sha } = await ctx.arenaMap();
    const of = ctx.fieldsOf(e);
    state.from = { id, name: m.name, entryId: e.id, version: m.feature.version, ...fillFrom(m, of ? of.fields : [], { mapSha: sha || "" }) };
    state.entry = e;
    state.step = 1;
    draw();
    say(msg, `Started from ${m.name}.`, "ok");
  }

  /** The Review's notes on a mode started from the Armory: what was left out, what to place again. */
  function fromNotes(sec) {
    const from = fromHere();
    if (!from) return;
    const name = state.entry.name || state.entry.id;
    if (from.version !== state.entry.version) sec.append(el("p", "hint mw-note", `${from.name} was saved for ${name} ${from.version}; ${arena} gets ${state.entry.version}.`));
    if (from.dropped.length) sec.append(el("p", "hint mw-note", `Not used from ${from.name}: ${from.dropped.join(", ")}. This version of ${name} has no such settings for owners.`));
    for (const u of from.unoffered || []) {
      const hud = steps().find((s) => s.hud && s.hud.key === u.key);
      sec.append(el("p", "hint mw-note", hud
        ? `The ${u.value} HUD layout isn't in ${name} ${state.entry.version}, so ${arena} uses the default, ${layoutName(hud.hud, hud.hud.defaultId)}.`
        : `${u.label}: ${u.value} isn't a choice in ${name} ${state.entry.version}, so ${arena} uses the default.`));
    }
    if (from.again.length) sec.append(el("p", "hint mw-note", `${from.name} was placed on another map, so ${from.again.join(", ")} were placed again here.`));
  }

  /** Shares Armory item `id` (called `name`) in the Foundry and says how it went in `into`. `saved`:
      it was saved just now, which the message says too. */
  async function shareSaved(into, id, name, saved) {
    say(into, "Sharing…", "info");
    const r = await ctx.armory.share(id);
    const done = el("p", "formmsg mw-saved");
    done.setAttribute("role", "status");
    if (!r || !r.ok) {
      done.dataset.kind = "err";
      done.append(`${saved ? `Saved ${name} to your Armory, but it wasn't shared: ` : ""}${armoryMessage(r || {})} `);
      const a = el("a", "link", "See My Armory");
      a.href = "/armory/";
      done.append(a);
      into.replaceChildren(done);
      return;
    }
    done.dataset.kind = "ok";
    done.append(`${saved ? `Saved ${name} to your Armory and shared it` : `Shared ${name}`} in the Foundry: everyone can see it now. `);
    const a = el("a", "link", "See it in the Foundry");
    a.href = `/foundry/#${new URLSearchParams({ item: r.data && r.data.fid ? r.data.fid : "" })}`;
    done.append(a);
    into.replaceChildren(done);
  }

  /** Save to my Armory: a name and, with more than one pilot name, which gets the credit; then the
      mode is posted. Never installs. With `share`, it is shared in the Foundry once saved. */
  function saveForm(into, list, typed, names, sha, { share = false } = {}) {
    const fields = list.flatMap((s) => s.fields);
    const entry = state.entry;
    const form = el("form", "acct-form mw-save");
    form.setAttribute("novalidate", "");
    const nameId = `mw-save-name-${entry.id.replace(/[^a-z0-9]+/gi, "-")}`;
    const nl = el("label", "", "Name");
    nl.setAttribute("for", nameId);
    const nameBox = el("input", "input");
    nameBox.id = nameId;
    nameBox.type = "text";
    nameBox.setAttribute("autocomplete", "off");
    nameBox.setAttribute("maxlength", String(LIMITS.name_chars));
    nameBox.value = (fromHere() ? fromHere().name : `${entry.name || entry.id} for ${arena}`).slice(0, LIMITS.name_chars);
    const nf = el("div", "field");
    nf.append(nl, nameBox);
    form.append(nf);
    let who = null;
    if (names.length > 1) {
      const wl = el("label", "", "Made by");
      wl.setAttribute("for", `${nameId}-by`);
      who = el("select", "select");
      who.id = `${nameId}-by`;
      for (const n of names) { const o = el("option", "", n); o.value = n; who.append(o); }
      const sw = el("span", "select-wrap");
      sw.append(who);
      const wf = el("div", "field");
      wf.append(wl, sw);
      form.append(wf);
    }
    const ok = button(share ? "Save and share" : "Save", "btn btn-primary");
    ok.type = "submit";
    if (share) form.append(el("p", "hint", "It's saved to your Armory first, then shared in the Foundry, where everyone can see it."));
    const cancel = button("Cancel", "btn btn-text");
    const row = el("div", "acts mw-acts");
    row.append(ok, cancel);
    const note = el("p", "formmsg mw-saved");
    note.setAttribute("role", "status");
    form.append(row, note);
    into.replaceChildren(form);
    nameBox.focus?.();
    cancel.addEventListener("click", () => into.replaceChildren());
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault?.();
      const name = nameBox.value.trim();
      if (!name) { say(note, "A saved mode needs a name."); return; }
      const { mode, unkept } = modeToSave(entry, fields, typed, { name, madeBy: who ? who.value : names[0], mapSha: sha, graphics: picksNow() });
      const problem = modeProblem(mode, { text: JSON.stringify(mode) });
      if (problem) { say(note, problem); return; }
      ok.disabled = true;
      say(note, "Saving…", "info");
      const r = await ctx.armory.save(mode);
      ok.disabled = false;
      if (!r || !r.ok) { say(note, armoryMessage(r || {})); return; }
      state.saved = { key: savedKey(typed), id: r.data && r.data.id, name: mode.name };
      if (share) { await shareSaved(into, state.saved.id, mode.name, true); return; }
      const done = el("p", "formmsg mw-saved");
      done.setAttribute("role", "status");
      done.dataset.kind = "ok";
      done.append(`Saved ${mode.name} to your Armory${unkept.length ? `, without ${unkept.join(", ")}: the arena's map could not be read` : ""}. `);
      const a = el("a", "link", "See My Armory");
      a.href = "/armory/";
      done.append(a);
      into.replaceChildren(done);
    });
  }

  /** The Review: the summary, Install, Save to my Armory, and Share to the Foundry. */
  function review(sec, list, acts, back) {
    const typed = typedAll();
    ctx.arenaMap().then(({ map, sha }) => {
      const begun = ctx.fieldsOf(state.entry);
      const unset = !fromHere() && begun && Array.isArray(begun.unset) ? begun.unset : [];
      const sum = modeSummary(state.entry, list, typed, { arena, walls: map ? map.walls : null, now: startTexts(), unset });
      sec.append(el("p", "mw-lead", sum.lead));
      for (const p of sum.parts) {
        const d = el("div", "mw-part");
        d.append(el("h6", "mw-part-title", p.title));
        const ul = el("ul", "mw-lines");
        for (const l of p.lines) ul.append(el("li", "", l));
        d.append(ul);
        sec.append(d);
      }
      if (list.some((s) => s.graphics)) {
        const d = el("div", "mw-part");
        d.append(el("h6", "mw-part-title", "Graphics"));
        const ul = el("ul", "mw-lines");
        for (const l of pickLines(picksNow(), state.entry.id)) ul.append(el("li", "", l));
        d.append(ul, el("p", "hint", "Kept with the mode when you save it to your Armory. The arena keeps the game's own pictures for now."));
        sec.append(d);
      }
      const classic = !!state.entry.classic;
      const away = elsewhere();
      if (away.length) sec.append(el("p", "hint", classic ? `Owners can't set these here, so they stay as the zone has them: ${away.join(", ")}.` : `Set on the zone, not here: ${away.join(", ")}.`));
      // a classic mode's settings the zone types otherwise than the wizard asks them
      const of = ctx.fieldsOf(state.entry);
      const retyped = of && Array.isArray(of.retyped) ? of.retyped : [];
      if (retyped.length) sec.append(el("p", "hint", `Set these in the arena's All settings, where the zone says what they take: ${retyped.join(", ")}.`));
      fromNotes(sec);
      if (state.entry.note) sec.append(el("p", "hint mw-note", state.entry.note));
      sec.append(el("p", "hint", classic
        ? "You can change these settings later in the arena's All settings, or set the mode up again here."
        : "You can change these settings later from the arena's bundle list."));
      const go = button(`${classic ? "Set up" : "Install"} ${state.entry.name || state.entry.id} in ${arena}`, "btn btn-primary");
      acts.append(back, go);
      sec.append(acts);
      const saveBox = el("div", "mw-savebox");
      sec.append(saveBox);
      const fields = list.flatMap((s) => s.fields);
      go.addEventListener("click", () => ctx.install(state.entry, typed, fields, go));
      // Save to my Armory and Share to the Foundry, with an account session only, for a bundle: a
      // classic mode is the arena's settings.
      if (!ctx.armory || classic) return;
      ctx.armory.names().then((names) => {
        if (!names || !names.length) return;
        const save = button("Save to my Armory", "btn btn-secondary");
        save.addEventListener("click", () => saveForm(saveBox, list, typed, names, sha || ""));
        const share = button("Share to the Foundry", "btn btn-secondary");
        share.addEventListener("click", () => {
          // Saved already, just as it is now: share that. Otherwise save it first.
          const s = state.saved && state.saved.key === savedKey(typed) ? state.saved : null;
          if (s) shareSaved(saveBox, s.id, s.name, false);
          else saveForm(saveBox, list, typed, names, sha || "", { share: true });
        });
        acts.append(save, share);
      });
    });
  }

  ask();
  return { pick, fromArmory, backFromEditor };
}
