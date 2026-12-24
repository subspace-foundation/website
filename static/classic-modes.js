/* The classic game modes the server plays from an arena's own settings, set up step by step in the
   game mode wizard (website#436): soccer, or powerball ([Soccer]), and flag games ([Flag]). Turf
   rewards ([TurfReward]) stay in the arena's All settings.

   A classic mode is not a bundle: nothing is installed. The wizard writes the arena's own settings
   with set_arena_settings, as its All settings editor does, so it offers only what the zone's
   operator lets owners set: arena_content's `settings`, or with OwnerSettings `all` (zone_info's
   owner_settings_all) any setting the zone doesn't lock. A mode is offered when its core setting is
   one of those: the number of balls, or of flags. Its steps ask only what setting the mode up needs
   (CLASSIC_MODES); the rest of [Soccer] and [Flag] stays in All settings (mode-coverage.js).

   Each mode is an entry the wizard takes as it takes a bundle's ({ id, name, summary, classic }),
   its fields in the form it already draws (zone-owner-features.js fieldsForm). A field's `setting`
   names the arena setting it writes; a `point` writes two, its X and its Y. Every field starts at
   the arena's own value, or the mode's when the arena has none, and Set up writes each field whose
   value isn't the arena's own already. Pure: no DOM. */

import { lockedReason } from "./owner-settings.js";

const lower = (s) => String(s).toLowerCase();
const TICKS = "ticks (100 a second)";

/** The wizard's classic modes, by id: the entry's words, its core setting, a note for its Review,
    and its fields in the order the steps ask them. `min`/`max` are the site's bounds, narrowed to the
    zone's own; `default` is the value a new setup starts from. */
export const CLASSIC_MODES = Object.freeze({
  "classic.soccer": {
    name: "Soccer",
    summary: "Powerball: teams carry a ball into the other side's goal, the map's goal tiles.",
    core: "Soccer:BallCount",
    note: "The goals are the map's goal tiles: a map without them has nowhere to score.",
    fields: [
      { key: "balls", setting: "Soccer:BallCount", type: "int", group: "Rules", label: "Balls", min: 1, max: 8, default: 1,
        help: "How many balls are in play at once." },
      // Soccer:Mode as the clients read it, a number (ASSS's $GOAL_* defines). oss-server#572: the
      // server's own scoring reads only the GOAL_* names for now.
      { key: "goals", setting: "Soccer:Mode", type: "choice", group: "Rules", label: "Goals", default: "1",
        choices: ["0", "1", "2", "3", "4", "5", "6"],
        choice_names: {
          0: "Any goal, for the scorer's team",
          1: "Two teams: the left and right halves",
          2: "Two teams: the top and bottom halves",
          3: "Four teams, a corner each: defend one goal",
          4: "Four teams, a corner each: defend three goals",
          5: "Four teams, a side each: defend one goal",
          6: "Four teams, a side each: defend three goals",
        },
        help: "Which goal tiles count for which team." },
      { key: "points", setting: "Soccer:CapturePoints", type: "int", group: "Rules", label: "Points", min: -100, max: 100, default: -5,
        help: "Negative: each goal is a point, and the first team to that many (without the minus) wins. Positive: each team starts with that many, a goal takes them from the team scored on, and a team with them all wins." },
      { key: "win_by", setting: "Soccer:WinBy", type: "int", group: "Rules", label: "Win by", min: 0, max: 100, default: 0,
        help: "How many goals ahead a team must be to win. 0: any lead." },
      { key: "pass_delay", setting: "Soccer:PassDelay", type: "int", group: "The ball", label: "Pass delay", min: 0, max: 1000, default: 20, unit: TICKS,
        help: "How long after the ball is fired before anyone can pick it up." },
      { key: "guns", setting: "Soccer:AllowGuns", type: "bool", group: "The ball", label: "The carrier can fire guns", default: true },
      { key: "bombs", setting: "Soccer:AllowBombs", type: "bool", group: "The ball", label: "The carrier can fire bombs", default: true },
      { key: "seen", setting: "Soccer:BallLocation", type: "bool", group: "The ball", label: "Everyone sees where the ball is", default: true },
      { key: "spawn", setting: ["Soccer:SpawnX", "Soccer:SpawnY"], type: "point", group: "Map", label: "Where the ball appears", default: [512, 512],
        help: "The tile the ball starts at, and comes back to after a goal." },
      { key: "spawn_radius", setting: "Soccer:SpawnRadius", type: "int", group: "Map", label: "How far from it", min: 0, max: 512, default: 20, unit: "tiles",
        help: "The ball appears anywhere within this many tiles of that spot." },
    ],
  },
  "classic.flags": {
    name: "Flag game",
    summary: "Teams carry the arena's flags; the team that holds them all wins the game and its reward.",
    core: "Flag:FlagCount",
    note: "The flags come out only when the zone runs a flag game in this arena: if none appear, ask the zone's staff to turn one on.",
    fields: [
      { key: "flags", setting: "Flag:FlagCount", type: "int", group: "Flags", label: "Flags", min: 1, max: 256, default: 5,
        help: "How many flags are in play." },
      // 0, flags that stay where they lie, is a turf game: the zone's other flag game, with turf
      // rewards, in All settings.
      { key: "carry", setting: "Flag:CarryFlags", type: "choice", group: "Flags", label: "Carrying", default: "1",
        choices: ["1", "2", "3", "4"],
        choice_names: {
          1: "A pilot carries any number of flags",
          2: "One flag at a time",
          3: "Two flags at a time",
          4: "Three flags at a time",
        },
        help: "How many flags a pilot can carry at once." },
      { key: "drop_delay", setting: "Flag:FlagDropDelay", type: "int", group: "Flags", label: "Carrying time", min: 0, max: 360000, default: 3000, unit: TICKS,
        help: "How long a pilot carries flags before dropping them. 0: until they die." },
      { key: "reward", setting: "Flag:FlagReward", type: "int", group: "Scoring", label: "Reward", min: 0, max: 1000000, default: 5000,
        help: "The winners' points, which grow with the players in the arena: players × players × this ÷ 1000." },
      { key: "split", setting: "Flag:SplitPoints", type: "bool", group: "Scoring", label: "Split the reward across the team", default: false,
        help: "No: each winner gets the whole reward." },
      { key: "reset_delay", setting: "Flag:ResetDelay", type: "int", group: "Scoring", label: "Time between games", min: 0, max: 8640000, default: 0, unit: TICKS,
        help: "How long after a win before the flags come out again." },
      { key: "spawn", setting: ["Flag:SpawnX", "Flag:SpawnY"], type: "point", group: "Map", label: "Where the flags appear", default: [512, 512],
        help: "The tile new flags appear around." },
      { key: "spawn_radius", setting: "Flag:SpawnRadius", type: "int", group: "Map", label: "How far from it", min: 0, max: 512, default: 50, unit: "tiles",
        help: "Flags appear anywhere within this many tiles of that spot." },
    ],
  },
});

/** Whether `id` is a classic mode's. */
export const isClassic = (id) => Object.hasOwn(CLASSIC_MODES, String(id));

/** Every arena setting the classic modes write, "Section:Key" → where the wizard sets it. */
export function classicSettings() {
  const out = {};
  for (const m of Object.values(CLASSIC_MODES)) {
    for (const f of m.fields) for (const id of [].concat(f.setting)) out[id] = `the wizard's ${m.name} mode, its ${f.group} step: ${f.label}`;
  }
  return out;
}

const split = (id) => { const i = id.indexOf(":"); return [id.slice(0, i), id.slice(i + 1)]; };

/** The owner setting `id` ("Section:Key") in arena_content's `settings`, or null. */
function settingOf(settings, id) {
  const [sec, key] = split(id);
  return (Array.isArray(settings) ? settings : []).find((s) => s && lower(s.section) === lower(sec) && lower(s.key) === lower(key)) || null;
}

/** A setting's value in the arena, as text, or null when it has none. */
function valueOf(settings, id) {
  const s = settingOf(settings, id);
  return s && s.value !== null && s.value !== undefined ? String(s.value) : null;
}

/** Whether the zone lets an owner set `id`: one of its owner settings, or with OwnerSettings `all`
    any setting it doesn't lock (owner-settings.js lockedReason; the zone refuses the rest itself). */
export function allowed(id, settings, all = false) {
  if (settingOf(settings, id)) return true;
  const [sec, key] = split(id);
  return all === true && !lockedReason(sec, key);
}

/** `f` narrowed to what the zone's owner setting takes: an int's bounds, a choice's options. */
function narrowed(f, settings) {
  const s = settingOf(settings, [].concat(f.setting)[0]);
  const t = s && s.type && typeof s.type === "object" ? s.type : null;
  const out = { ...f };
  if (t && t.type === "int" && f.type === "int") {
    if (Number.isFinite(t.min)) out.min = Math.max(f.min, t.min);
    if (Number.isFinite(t.max)) out.max = Math.min(f.max, t.max);
  }
  if (t && t.type === "choice" && f.type === "choice" && Array.isArray(t.options)) out.choices = f.choices.filter((c) => t.options.includes(c));
  return out;
}

/** Whether `f`, narrowed to the zone's type, still has a value to take. */
const usable = (f) => (f.type === "int" ? f.min <= f.max : f.type === "choice" ? f.choices.length > 0 : true);

/** A field's text from the values of its settings (`vals`, each text or null): a point "x, y", a
    bool yes or no. A part the arena has no value for is the field's default. */
function textOf(f, vals) {
  if (f.type === "point") return vals.map((v, i) => (v === null ? String(f.default[i]) : v.trim())).join(", ");
  const v = vals[0];
  if (v === null) return f.type === "bool" ? (f.default ? "yes" : "no") : String(f.default);
  if (f.type === "bool") return /^\s*0*\s*$/.test(v) ? "no" : "yes";
  return v.trim();
}

/** A classic mode's fields for the wizard, { fields, elsewhere, now }, or null for an id that isn't
    one: `fields`, those whose settings the zone lets owners set (a point needs both) and whose type
    leaves a value, narrowed to the zone's types, the point ones placed on the map; `elsewhere`, the
    labels of the rest, which stay as the zone has them; `now`, each field's starting text: the
    arena's own value, else the mode's default; `unset`, the keys of the fields the arena has no
    value for (a point: either half), which Set up writes even at that default. */
export function classicFields(id, settings, all = false) {
  const m = isClassic(id) ? CLASSIC_MODES[id] : null;
  if (!m) return null;
  const fields = [], elsewhere = [], now = {}, unset = [];
  for (const f of m.fields) {
    const ids = [].concat(f.setting);
    const field = narrowed({ ...f, map: f.type === "point" }, settings);
    if (!ids.every((x) => allowed(x, settings, all)) || !usable(field)) { elsewhere.push(f.label); continue; }
    fields.push(field);
    const vals = ids.map((x) => valueOf(settings, x));
    now[f.key] = textOf(field, vals);
    if (vals.includes(null)) unset.push(f.key);
  }
  return { fields, elsewhere, now, unset };
}

/** The classic modes this arena may take, as wizard entries { id, name, summary, note, classic,
    version: "" }: each whose core setting the zone lets owners set. */
export function classicEntries(settings, all = false) {
  return Object.entries(CLASSIC_MODES)
    .filter(([id, m]) => classicFields(id, settings, all).fields.some((f) => f.setting === m.core))
    .map(([id, m]) => ({ id, name: m.name, summary: m.summary, note: m.note, classic: true, version: "" }));
}

/** The values one field's text writes, one a setting, or null when it isn't a value of its type.
    An empty text is the field's default. */
function valuesOf(f, text) {
  let t = String(text ?? "").trim();
  if (!t) t = textOf(f, [].concat(f.setting).map(() => null));
  if (f.type === "point") {
    const p = t.split(",").map((x) => x.trim());
    return p.length === 2 && p.every((x) => /^\d+$/.test(x)) ? p.map((x) => String(Number(x))) : null;
  }
  if (f.type === "bool") return /^(yes|on|true|1)$/i.test(t) ? ["1"] : /^(no|off|false|0)$/i.test(t) ? ["0"] : null;
  if (f.type === "int") return /^-?\d+$/.test(t) ? [String(Number(t))] : null;
  return [t];
}

/** set_arena_settings' `changes` for a classic mode's typed `fields`: { section, key, value } for each
    setting whose value isn't the arena's own already (`settings`, arena_content's), in the fields'
    order. A field whose text isn't a value of its type writes nothing (the form says so first). */
export function classicChanges(fields, typed, settings) {
  const out = [];
  for (const f of fields || []) {
    const vals = valuesOf(f, typed ? typed[f.key] : "");
    if (!vals) continue;
    [].concat(f.setting).forEach((id, i) => {
      const was = valueOf(settings, id);
      const same = was !== null && (f.type === "bool" ? (/^\s*0*\s*$/.test(was) ? "0" : "1") : was.trim()) === vals[i];
      if (same) return;
      const [section, key] = split(id);
      out.push({ section, key, value: vals[i] });
    });
  }
  return out;
}

/** `settings` (arena_content's) with the values of set_arena_settings' result `done` ({section, key,
    value}, value null for one taken away); a setting the list didn't have is added at its end. */
export function settingsAfter(settings, done) {
  const out = (Array.isArray(settings) ? settings : []).map((s) => ({ ...s }));
  for (const c of Array.isArray(done) ? done : []) {
    if (!c || typeof c.section !== "string" || typeof c.key !== "string") continue;
    const s = out.find((x) => x && lower(x.section) === lower(c.section) && lower(x.key) === lower(c.key));
    if (s) s.value = c.value ?? null;
    else out.push({ section: c.section, key: c.key, type: { type: "text", max: 1024 }, value: c.value ?? null });
  }
  return out;
}

/** The sentence for a refused set_arena_settings of a classic mode: a refused value said by its
    field's label, the rest as `other(r)` says them (zone-owner.js ownerRefusal's words). */
export function classicRefusal(r, fields, other) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  if (zcode === "bad_value" && typeof d.section === "string" && typeof d.key === "string") {
    const f = (fields || []).find((x) => [].concat(x.setting).some((id) => {
      const [sec, key] = split(id);
      return lower(sec) === lower(d.section) && lower(key) === lower(d.key);
    }));
    return `The zone did not take the value for ${f ? f.label : `${d.section}:${d.key}`}. Check it against what the zone takes, in the arena's All settings.`;
  }
  if (zcode === "forbidden") return "The zone doesn't let you change these settings. Only the arena's owner can, and only those the zone's operator allows.";
  return other(r);
}
