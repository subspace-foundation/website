// A pack's look (pack-format 0.5.0, "look"): its [[variant]] and [[setting]] tables, read as the
// client reads them, with the spec's codes and messages.
//
//   loadLook(setting, variant, files)   { variants, settings, problems }: each table's first problem
//                                       leaves the pack valid, without that table (the spec's load_look)
//   lookScalar(s, variants, v)          one typed value checked and made plain, or null
//   lookRoom(settings)                  { keys, bytes } of the pack settings store a look can use,
//                                       at worst, against LOOK_ROOM
//   TYPES, PLAYER_TYPES, TEAM_TYPES     the setting types, and those player / per_team are allowed on
//
// Numbers come as TOML gives them: readToml(text, { floats: true }) returns a float as a TomlFloat,
// so `min = 1.0` on an int setting is refused, as the client refuses it. Pure (no DOM). The same
// rules as build.py's load_look, tested against the spec's vectors (tests/vectors/look/look.json).

import { TomlFloat } from "./toml.js";
import { tomlString } from "./manifest.js";

const MESSAGES = {
  variant_type: 'variant must be a list of tables, each with the text fields set, id, name and dir.',
  variant_count: 'variant must list 1 to 128 variants.',
  variant_missing: 'variant {i} is missing the field "{f}".',
  variant_set: 'variant {i} set "{v}" is not valid: use lowercase letters, digits or "_", starting with a letter (at most 24).',
  variant_sets: 'variant {i} set "{v}" would be a ninth set: a pack has at most 8.',
  variant_id: 'variant {i} id "{v}" is not valid: use lowercase letters, digits, "_" or "-" (at most 32).',
  variant_duplicate: 'variant {i} id "{v}" is already used by an earlier variant of set "{s}".',
  variant_set_full: 'variant {i} would be the 17th variant of set "{v}": a set has at most 16.',
  variant_length: 'variant {i} {f} must be {lo} to {hi} characters long.',
  variant_dir: 'variant {i} dir "{v}" is not a folder of the pack.',
  variant_preview: 'variant {i} preview "{v}" is not a .png file of the pack.',
  setting_type: 'setting must be a list of tables, each with the text fields key, type and name.',
  setting_count: 'setting must list 1 to 32 settings.',
  setting_missing: 'setting {i} is missing the field "{f}".',
  setting_key: 'setting {i} key "{v}" is not valid: use lowercase letters, digits or "_", starting with a letter (at most 24).',
  setting_duplicate: 'setting {i} key "{v}" is already used by an earlier setting.',
  setting_kind: 'setting {i} type "{v}" is not a setting type.',
  setting_length: 'setting {i} {f} must be {lo} to {hi} characters long.',
  setting_player: 'setting {i} player may be true only on a color, bool, scale or volume setting.',
  setting_per_team: 'setting {i} per_team must be a whole number from 1 to 8, on a color, bool, int or number setting.',
  setting_range: 'setting {i} {f} is not valid for a {t} setting.',
  setting_from: 'setting {i} from "{v}" names no variant set of the pack.',
  setting_default: 'setting {i} default is not a valid value for it.',
  setting_show_if: 'setting {i} show_if must name another setting that is a bool, choice or variant, and one of its values.',
};

export const TYPES = ["color", "text", "int", "number", "bool", "choice", "variant", "anchor", "scale", "volume"];
export const PLAYER_TYPES = ["color", "bool", "scale", "volume"];
export const TEAM_TYPES = ["color", "bool", "int", "number"];
export const TOKENS = ["team", "player", "score"];
// The settings store's room for a look: 32 keys of at most 29 bytes ("look." and the key), each
// with a value of at most 135 bytes.
export const LOOK_ROOM = { keys: 32, bytes: 5248 };
export const LIMITS = { settings: 32, variants: 128, sets: 8, perSet: 16 };

const KEY = /^[a-z][a-z0-9_]{0,23}$/;
const ID = /^[a-z0-9_-]{1,32}$/;
const HEX = /^#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f{}]/;
const INT_MIN = -2147483648, INT_MAX = 2147483647;

const chars = (s) => [...s].length; // as Python's len: code points
const bytes = (s) => new TextEncoder().encode(s).length;
const isFloat = (v) => v instanceof TomlFloat || (typeof v === "number" && !Number.isInteger(v));
const isInt = (v) => typeof v === "number" && Number.isInteger(v);
const num = (v) => (v instanceof TomlFloat ? v.valueOf() : v);
const isTable = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof TomlFloat);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const get = (o, k, fallback = null) => (has(o, k) ? o[k] : fallback);

/** A whole number or a float, no further than 1e9 from 0, with at most `places` decimals. */
function lookNumber(v, places) {
  if (!isInt(v) && !isFloat(v)) return false;
  const n = num(v);
  return Number.isFinite(n) && Math.abs(n) <= 1e9 && Number(n.toFixed(places)) === n;
}

function lookColor(v) {
  return typeof v === "string" && HEX.test(v) ? v.toUpperCase() : null;
}

class LookProblem extends Error {
  constructor(code, i = null, f = null, args = {}) {
    super(code);
    const table = code.split("_")[0];
    const message = MESSAGES[code].replace(/\{(\w+)\}/g, (_, k) => String({ i, f, ...args }[k]));
    this.problem = { code, where: i ? `${table}.${i}.${f}` : table, message };
  }
}

/** One typed value checked and made plain (a colour in capitals, an anchor with its dx and dy), or null. */
export function lookScalar(s, variants, v) {
  const t = s.type;
  if (t === "color") {
    const color = lookColor(v);
    if (!s.palette || s.palette.includes(color)) return color;
  } else if (t === "text" && typeof v === "string" && bytes(v) <= s.max) {
    let plain = v;
    for (const token of s.tokens) plain = plain.split(`{${token}}`).join(" ");
    if (!CONTROL.test(plain)) return v;
  } else if (t === "int" && isInt(v) && s.min <= v && v <= s.max && (v - s.min) % s.step === 0) {
    return v;
  } else if ((t === "number" || t === "scale") && lookNumber(v, t === "number" ? 6 : 2) && num(s.min) <= num(v) && num(v) <= num(s.max)) {
    return v;
  } else if (t === "volume" && isInt(v) && v >= 0 && v <= 100) {
    return v;
  } else if (t === "bool" && typeof v === "boolean") {
    return v;
  } else if (t === "choice" && s.choices.some((c) => c.id === v)) {
    return v;
  } else if (t === "variant" && variants.some((c) => c.set === s.from && c.id === v)) {
    return v;
  } else if (t === "anchor" && isTable(v)) {
    const a = get(v, "anchor"), x = get(v, "dx", 0), y = get(v, "dy", 0);
    if (typeof a === "string" && /^[tmb][lcr]$/.test(a) && [x, y].every((n) => isInt(n) && Math.abs(n) <= 200)) {
      return { anchor: a, dx: x, dy: y };
    }
  }
  return null;
}

// A table's rows, or [] when the pack has none: each a table whose listed fields have their type.
function lookRows(table, rows, fields, limit) {
  if (rows === null || rows === undefined) return [];
  const typed = (v, t) => (t === "str" ? typeof v === "string" : t === "bool" ? typeof v === "boolean"
    : t === "int" ? isInt(v) : isTable(v));
  if (!Array.isArray(rows) || rows.some((row) => !isTable(row)
      || Object.entries(fields).some(([k, t]) => has(row, k) && !typed(row[k], t)))) {
    throw new LookProblem(`${table}_type`);
  }
  if (rows.length < 1 || rows.length > limit) throw new LookProblem(`${table}_count`);
  return rows;
}

function lookPath(path) {
  return chars(path) <= 128 && path.split("/").every((p) => p !== "." && p !== ".." && /^[a-z0-9._-]+$/.test(p));
}

function lookVariants(rows, files) {
  const fields = { set: "str", id: "str", name: "str", description: "str", dir: "str", preview: "str" };
  const sets = new Map();
  const out = [];
  lookRows("variant", rows, fields, LIMITS.variants).forEach((row, n) => {
    const i = n + 1;
    let ids;
    for (const f of Object.keys(fields)) {
      if (!has(row, f)) {
        if (f === "description" || f === "preview") continue;
        throw new LookProblem("variant_missing", i, f);
      }
      const v = row[f];
      if (f === "set") {
        if (!KEY.test(v)) throw new LookProblem("variant_set", i, f, { v });
        if (!sets.has(v)) sets.set(v, new Set());
        ids = sets.get(v);
        if (sets.size > LIMITS.sets) throw new LookProblem("variant_sets", i, f, { v });
      } else if (f === "id") {
        if (!ID.test(v)) throw new LookProblem("variant_id", i, f, { v });
        if (ids.has(v)) throw new LookProblem("variant_duplicate", i, f, { v, s: row.set });
        ids.add(v);
        if (ids.size > LIMITS.perSet) throw new LookProblem("variant_set_full", i, f, { v: row.set });
      } else if (f === "name" || f === "description") {
        const limit = f === "name" ? 64 : 280;
        if (chars(v) < 1 || chars(v) > limit) throw new LookProblem("variant_length", i, f, { lo: 1, hi: limit });
      } else if (f === "dir" && !(lookPath(v) && files.some((p) => p.startsWith(`${v}/`)))) {
        throw new LookProblem("variant_dir", i, f, { v });
      } else if (f === "preview" && !(lookPath(v) && v.endsWith(".png") && files.includes(v))) {
        throw new LookProblem("variant_preview", i, f, { v });
      }
    }
    out.push(Object.fromEntries(Object.keys(fields).map((k) => [k, get(row, k)])));
  });
  return out;
}

// The type's range keys filled in on `s`, and its implicit default, if any.
function lookRange(row, s, i, variants) {
  const t = s.type;
  const check = (key, valid) => { if (!valid) throw new LookProblem("setting_range", i, key, { t }); };
  if (t === "color") {
    let palette = get(row, "palette");
    if (palette !== null) {
      check("palette", Array.isArray(palette) && palette.length >= 1 && palette.length <= 32);
      palette = palette.map(lookColor);
      check("palette", !palette.includes(null) && new Set(palette).size === palette.length);
    }
    s.palette = palette;
  } else if (t === "text") {
    const n = get(row, "max", 32), tokens = get(row, "tokens", []);
    check("max", isInt(n) && n >= 1 && n <= 64);
    check("tokens", Array.isArray(tokens) && tokens.every((x) => TOKENS.includes(x)) && new Set(tokens).size === tokens.length);
    s.max = n;
    s.tokens = tokens;
  } else if (t === "int" || t === "number" || t === "scale") {
    const [lo, hi] = { int: [INT_MIN, INT_MAX], number: [-1e9, 1e9], scale: [new TomlFloat(0.5), new TomlFloat(2)] }[t];
    for (const [key, fallback] of [["min", lo], ["max", hi]]) {
      const v = get(row, key, fallback);
      check(key, t === "int" ? isInt(v) : lookNumber(v, t === "scale" ? 2 : 6));
      check(key, num(lo) <= num(v) && num(v) <= num(hi) && (key === "min" || num(v) >= num(s.min)));
      s[key] = v;
    }
    if (t === "scale") return new TomlFloat(1);
    const step = get(row, "step", t === "int" ? 1 : null), unit = get(row, "unit");
    if (step !== null) check("step", (t === "int" ? isInt(step) : lookNumber(step, 6)) && num(step) > 0);
    check("unit", unit === null || (typeof unit === "string" && bytes(unit) >= 1 && bytes(unit) <= 16));
    s.step = step;
    s.unit = unit;
  } else if (t === "choice") {
    if (!has(row, "choices")) throw new LookProblem("setting_missing", i, "choices");
    const choices = row.choices;
    check("choices", Array.isArray(choices) && choices.length >= 1 && choices.length <= 16);
    s.choices = [];
    for (const c of choices) {
      check("choices", isTable(c) && typeof get(c, "id") === "string" && ID.test(c.id)
        && typeof get(c, "name") === "string" && chars(c.name) >= 1 && chars(c.name) <= 64
        && s.choices.every((x) => x.id !== c.id));
      s.choices.push({ id: c.id, name: c.name });
    }
    return choices[0].id;
  } else if (t === "variant") {
    if (!has(row, "from")) throw new LookProblem("setting_missing", i, "from");
    s.from = row.from;
    check("from", typeof s.from === "string");
    const v = variants.find((x) => x.set === s.from);
    if (v) return v.id;
    throw new LookProblem("setting_from", i, "from", { v: s.from });
  } else if (t === "bool") {
    return false;
  } else if (t === "volume") {
    return 100;
  }
  return null;
}

function lookSettings(rows, variants) {
  const fields = { key: "str", type: "str", name: "str", group: "str", help: "str", player: "bool", per_team: "int", show_if: "table" };
  const byKey = new Map();
  lookRows("setting", rows, fields, LIMITS.settings).forEach((row, n) => {
    const i = n + 1;
    const s = Object.fromEntries(Object.keys(fields).map((k) => [k, get(row, k)]));
    const { key, type: t } = s;
    if (key === null) throw new LookProblem("setting_missing", i, "key");
    if (!KEY.test(key)) throw new LookProblem("setting_key", i, "key", { v: key });
    if (byKey.has(key)) throw new LookProblem("setting_duplicate", i, "key", { v: key });
    if (t === null) throw new LookProblem("setting_missing", i, "type");
    if (!TYPES.includes(t)) throw new LookProblem("setting_kind", i, "type", { v: t });
    if (!has(row, "name")) throw new LookProblem("setting_missing", i, "name");
    for (const [f, limit] of [["name", 64], ["group", 32], ["help", 200]]) {
      if (has(row, f) && (chars(row[f]) < 1 || chars(row[f]) > limit)) throw new LookProblem("setting_length", i, f, { lo: 1, hi: limit });
    }
    s.player = get(row, "player", false);
    if (s.player && !PLAYER_TYPES.includes(t)) throw new LookProblem("setting_player", i, "player");
    const teams = s.per_team;
    if (teams !== null && (teams < 1 || teams > 8 || !TEAM_TYPES.includes(t))) throw new LookProblem("setting_per_team", i, "per_team");
    const implicit = lookRange(row, s, i, variants);
    const def = get(row, "default", implicit);
    if (def === null) throw new LookProblem("setting_missing", i, "default");
    let values = teams && Array.isArray(def) ? def : Array(teams || 1).fill(def);
    values = values.map((v) => lookScalar(s, variants, v));
    if (values.length !== (teams || 1) || values.includes(null)) throw new LookProblem("setting_default", i, "default");
    s.default = teams ? values : values[0];
    byKey.set(key, s);
  });
  [...byKey.values()].forEach((s, n) => {
    const cond = s.show_if;
    if (cond === null) return;
    const key = get(cond, "key");
    const other = typeof key === "string" ? byKey.get(key) : undefined;
    if (!other || other === s || other.per_team || !["bool", "choice", "variant"].includes(other.type)
        || lookScalar(other, variants, get(cond, "equals")) === null) {
      throw new LookProblem("setting_show_if", n + 1, "show_if");
    }
    s.show_if = { key, equals: cond.equals };
  });
  return [...byKey.values()];
}

// The longest text form (pack-format "look values") a setting's value can take, in bytes.
function widest(s, variants) {
  const longest = (xs, fallback) => Math.max(fallback, ...xs.map((x) => bytes(String(x))));
  const one = {
    color: () => (s.palette ? longest(s.palette, 0) : 9),
    text: () => s.max,
    int: () => longest([s.min, s.max], 1),
    number: () => 16,
    scale: () => 4,
    volume: () => 3,
    bool: () => 1,
    choice: () => longest(s.choices.map((c) => c.id), 1),
    variant: () => longest(variants.filter((v) => v.set === s.from).map((v) => v.id), 1),
    anchor: () => 12, // tl,-200,-200
  }[s.type]();
  const n = s.per_team || 1;
  return n * one + (n - 1); // per team, with ";" between
}

/**
 * The room a look's settings can take in the pack's settings store, at worst: { keys, bytes },
 * each key "look." and the setting's key, against LOOK_ROOM. The spec's limits keep a valid look
 * within it.
 */
export function lookRoom(settings, variants = []) {
  return {
    keys: settings.length,
    bytes: settings.reduce((sum, s) => sum + bytes(`look.${s.key}`) + widest(s, variants), 0),
  };
}

/**
 * A pack's look from its manifest's `setting` and `variant` (as readToml gives them, floats kept)
 * and its files' paths: { variants, settings, problems }. Each table's first problem is reported
 * and that table is left out; the pack stays valid.
 */
export function loadLook(setting, variant, files) {
  const problems = [];
  let variants = [], settings = [];
  try { variants = lookVariants(variant, files); } catch (e) { if (!(e instanceof LookProblem)) throw e; problems.push(e.problem); }
  try { settings = lookSettings(setting, variants); } catch (e) { if (!(e instanceof LookProblem)) throw e; problems.push(e.problem); }
  return { variants, settings, problems };
}

// ---- writing [[variant]], [[setting]] and [[ship_sheet]] -----------------------------------------

// Each table's fields in the order the creator writes them; a field it doesn't know follows, as it came.
const ORDER = {
  variant: ["set", "id", "name", "description", "dir", "preview"],
  setting: ["key", "type", "name", "group", "help", "palette", "tokens", "min", "max", "step", "unit",
    "choices", "from", "default", "player", "per_team", "show_if"],
  // The Skins tab's (skins-page.js): ship-visual's "Ship sheets".
  ship_sheet: ["id", "name", "asset", "frame_width", "frame_height", "roll_asset", "skin_ships"],
};
/** The look's tables, in the order the spec checks them and the creator writes them. */
export const LOOK_TABLES = ["variant", "setting"];
/** Every array of tables a save may write afresh (open.js rewriteManifest): the look's, then the ship sheets. */
export const TABLES = Object.keys(ORDER);
const BARE = /^[A-Za-z0-9_-]+$/;
const tomlKey = (k) => (BARE.test(k) ? k : tomlString(k));

/** One TOML value: a TomlFloat (or a number that isn't whole) as a float, tables inline. */
export function tomlValue(v) {
  if (typeof v === "string") return tomlString(v);
  if (typeof v === "boolean") return String(v);
  if (v instanceof TomlFloat || typeof v === "number") {
    const n = Number(v);
    if (Number.isNaN(n)) return "nan";
    if (!Number.isFinite(n)) return n > 0 ? "inf" : "-inf";
    if (Object.is(n, -0)) return v instanceof TomlFloat ? "-0.0" : "-0"; // String(-0) is "0"
    const s = String(n);
    return v instanceof TomlFloat && !/[.eE]/.test(s) ? `${s}.0` : s;
  }
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(", ")}]`;
  if (v && typeof v === "object") {
    const kv = Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${tomlKey(k)} = ${tomlValue(x)}`);
    return kv.length ? `{ ${kv.join(", ")} }` : "{}";
  }
  throw new Error(`${String(v)} can't be written as TOML`);
}

/** `rows` as [[table]] tables (variant or setting), each after a blank line; "" for none. Unset (undefined) fields are left out. */
export function lookToml(table, rows) {
  const order = ORDER[table];
  return rows.map((row) => {
    const keys = [...order.filter((k) => k in row), ...Object.keys(row).filter((k) => !order.includes(k))];
    const lines = keys.filter((k) => row[k] !== undefined).map((k) => `${tomlKey(k)} = ${tomlValue(row[k])}`);
    return ["", `[[${table}]]`, ...lines].join("\n");
  }).join("\n");
}

/** `rows` as [[setting]] tables. */
export const settingsToml = (rows) => lookToml("setting", rows);
/** `rows` as [[variant]] tables. */
export const variantsToml = (rows) => lookToml("variant", rows);
