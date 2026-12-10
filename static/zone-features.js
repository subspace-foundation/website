/* My zones → a zone's Features tab (/zones/#zone=<id>&tab=features): what the zone has installed
   and how it runs in each arena, the Foundation's features as this zone sees them, and adding one:
   what it does and may do, its settings, where it runs, then the zone's check and its install with
   live progress.

   zones.js calls showFeatures() for that view. Calls go to the site service (site-service
   docs/api.md, "Feature operations"): GET /api/me/zones/<id>/catalogue, and POST
   /api/me/zones/<id>/ops for list_features, list_arenas, get_map, check_feature and install_feature
   (the last as server-sent events). The page names a bundle by id and version only; the site fills
   in where to fetch it and its hash and signature, and the zone fetches, checks and installs it.

   The settings form is made from the module's [[setting]] tables (spec lua-server-api, "Settings
   schema"), which the Hub's features.json carries as `settings`. Values are checked here as they are
   typed, and the zone checks them again (check_feature) before Install.
   Text from a zone or a bundle (names, summaries, labels, help, errors) is only ever set as
   textContent. */

import { decodeLvl, drawLvl, MAP_TILES } from "./lvl-view.js";
import { Elvl } from "./map/elvl.js";

/* ------------------------------------------------------------ settings */

export const SETTING_TYPES = Object.freeze([
  "int", "number", "bool", "choice", "text", "freq",
  "region", "regions", "staged_regions", "point", "path", "stops",
]);
/** Types whose values name parts of an arena's map. */
export const MAP_BOUND = new Set(["region", "regions", "staged_regions", "point", "path", "stops"]);

const INT_MIN = -2147483648, INT_MAX = 2147483647, NUM_LIMIT = 1000000000;
const BOOL_YES = ["1", "yes", "true", "on"], BOOL_NO = ["0", "no", "false", "off"];
const utf8Length = (s) => new TextEncoder().encode(s).length;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** The text form of a setting's TOML default, what its field starts with; "" when it has none. */
export function defaultText(s) {
  const d = s ? s.default : undefined;
  if (d === undefined || d === null) return "";
  const list = (a, f = String) => (Array.isArray(a) ? a.map(f) : []);
  switch (s.type) {
    case "bool": return d ? "yes" : "no";
    case "regions": case "stops": return list(d).join(", ");
    case "staged_regions": return list(d, (st) => list(st).join(", ")).join("; ");
    case "point": return list(d).join(", ");
    case "path": return list(d, (p) => list(p).join(", ")).join("; ");
    default: return String(d);
  }
}

const valid = (value) => ({ value, error: null });
const invalid = (error) => ({ value: undefined, error });

function tile(text) {
  const m = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text);
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return x < MAP_TILES && y < MAP_TILES ? [x, y] : null;
}

/** Region names separated by ",": the names, or an error. */
function names(text, lo, hi, regions, what = "region") {
  const list = text ? text.split(",").map((n) => n.trim()) : [];
  if (list.some((n) => !n)) return invalid(`Names of ${what}s separated by commas.`);
  if (list.length < lo) return invalid(lo === 1 ? `Pick at least one ${what}.` : `Pick at least ${lo} ${what}s.`);
  if (list.length > hi) return invalid(`At most ${plural(hi, what)}.`);
  const twice = list.find((n, i) => list.indexOf(n) !== i);
  if (twice) return invalid(`“${twice}” is there twice.`);
  const missing = regions ? list.find((n) => !regions.has(n)) : undefined;
  if (missing) return invalid(`The map has no region “${missing}”.`);
  return valid(list);
}

/** A setting's text checked against its type and range keys, as the zone reads it.
    `ctx.regions` is the Set of the map's region names (null when no map is known: the zone checks
    those); `ctx.values` the values read so far, for a `stops` setting's path. */
export function parseSetting(s, raw, ctx = {}) {
  const t = String(raw ?? "").trim();
  const regions = ctx.regions || null;
  const unit = s.unit ? ` ${s.unit}` : "";
  switch (s.type) {
    case "int":
    case "number": {
      const isInt = s.type === "int";
      if (!(isInt ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/).test(t)) return invalid(isInt ? "A whole number, like 300." : "A number, like 2.5.");
      const v = Number(t);
      const min = num(s.min, isInt ? INT_MIN : -NUM_LIMIT), max = num(s.max, isInt ? INT_MAX : NUM_LIMIT);
      if (v < min) return invalid(`At least ${min}${unit}.`);
      if (v > max) return invalid(`At most ${max}${unit}.`);
      return valid(v);
    }
    case "bool": {
      const l = t.toLowerCase();
      if (BOOL_YES.includes(l)) return valid(true);
      if (BOOL_NO.includes(l)) return valid(false);
      return invalid("Yes or no.");
    }
    case "choice": {
      const choices = Array.isArray(s.choices) ? s.choices : [];
      const c = choices.find((x) => String(x).toLowerCase() === t.toLowerCase());
      return c === undefined ? invalid(`One of: ${choices.join(", ")}.`) : valid(c);
    }
    case "text": {
      const max = num(s.max, 64), n = utf8Length(t);
      return n > max ? invalid(`At most ${max} bytes; this is ${n}.`) : valid(t);
    }
    case "freq":
      return /^\d+$/.test(t) && Number(t) <= 9999 ? valid(Number(t)) : invalid("A team number from 0 to 9999.");
    case "region": {
      if (!t) return invalid("Pick a region.");
      if (regions && !regions.has(t)) return invalid(`The map has no region “${t}”.`);
      return valid(t);
    }
    case "regions":
      return names(t, num(s.min, 1), num(s.max, 16), regions);
    case "staged_regions": {
      const stages = t ? t.split(";").map((st) => st.trim()) : [];
      const lo = num(s.min, 1), hi = num(s.max, 16);
      if (stages.length < lo) return invalid(lo === 1 ? "At least one stage." : `At least ${lo} stages.`);
      if (stages.length > hi) return invalid(`At most ${plural(hi, "stage")}.`);
      const out = [];
      for (let i = 0; i < stages.length; i++) {
        const r = names(stages[i], 1, 8, regions);
        if (r.error) return invalid(`Stage ${i + 1}: ${r.error}`);
        out.push(r.value);
      }
      return valid(out);
    }
    case "point": {
      const p = tile(t);
      return p ? valid(p) : invalid("A tile, like 512, 512 (each 0 to 1023).");
    }
    case "path": {
      const parts = t ? t.split(";") : [];
      const pts = parts.map(tile);
      if (pts.some((p) => !p)) return invalid("Tiles separated by semicolons, like 10, 20; 30, 40 (each 0 to 1023).");
      const lo = num(s.min, 2), hi = num(s.max, 64);
      if (pts.length < lo) return invalid(`At least ${plural(lo, "point")}.`);
      if (pts.length > hi) return invalid(`At most ${plural(hi, "point")}.`);
      return valid(pts);
    }
    case "stops": {
      const parts = t ? t.split(",").map((x) => x.trim()) : [];
      if (parts.some((x) => !/^\d+$/.test(x))) return invalid("Point numbers separated by commas, like 0, 3.");
      const v = parts.map(Number);
      if (v.some((n, i) => i > 0 && n <= v[i - 1])) return invalid("In increasing order, each once.");
      const lo = num(s.min, 0), hi = num(s.max, 16);
      if (v.length < lo) return invalid(`At least ${plural(lo, "stop")}.`);
      if (v.length > hi) return invalid(`At most ${plural(hi, "stop")}.`);
      const path = ctx.values ? ctx.values[s.path] : undefined;
      if (v.length && !Array.isArray(path)) return invalid("Set its path first.");
      const off = v.find((n) => n >= path?.length);
      if (off !== undefined) return invalid(`The path has points 0 to ${path.length - 1}.`);
      return valid(v);
    }
    default:
      return invalid("This page does not know this kind of setting; the zone checks it.");
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Reads a form's texts against the schema: { values, errors, send, shown }.
    An empty field means the default. `send` holds the texts that differ from the default, for
    shown settings only: a hidden setting keeps its default. `shown` is the Set of keys whose
    `show_if` holds (a setting whose controlling setting is hidden is hidden too). */
export function readForm(schema, texts = {}, regions = null) {
  const list = Array.isArray(schema) ? schema.filter((s) => s && typeof s.key === "string") : [];
  const values = {}, errors = {}, send = {};
  const order = [...list.filter((s) => s.type !== "stops"), ...list.filter((s) => s.type === "stops")];
  for (const s of order) {
    const raw = String(texts[s.key] ?? "").trim();
    const def = defaultText(s);
    const used = raw === "" ? def : raw;
    if (used === "" && MAP_BOUND.has(s.type) && s.type !== "stops") {
      errors[s.key] = "Needs a value: this setting has no default.";
      continue;
    }
    const r = parseSetting(s, used, { regions, values });
    if (r.error) { errors[s.key] = raw === "" ? `Its default does not fit here: ${r.error}` : r.error; continue; }
    values[s.key] = r.value;
    if (raw !== "" && raw !== def) send[s.key] = raw;
  }
  const byKey = new Map(list.map((s) => [s.key, s]));
  const memo = new Map();
  const isShown = (s, depth = 0) => {
    if (memo.has(s.key)) return memo.get(s.key);
    let ok = true;
    const cond = s.show_if;
    if (cond && typeof cond === "object" && typeof cond.key === "string") {
      const ctl = byKey.get(cond.key);
      ok = Boolean(ctl) && depth < 32 && isShown(ctl, depth + 1) && same(values[cond.key], cond.equals);
    }
    memo.set(s.key, ok);
    return ok;
  };
  const shown = new Set(list.filter((s) => isShown(s)).map((s) => s.key));
  // A hidden setting's error is dropped, except a missing value: the zone reads every setting
  // whether it is shown or not, so a required one must have a value either way.
  const required = (s) => MAP_BOUND.has(s.type) && s.type !== "stops" && defaultText(s) === "";
  for (const k of Object.keys(errors)) {
    if (!shown.has(k) && !(required(byKey.get(k)) && String(texts[k] ?? "").trim() === "")) delete errors[k];
  }
  for (const k of Object.keys(send)) if (!shown.has(k)) delete send[k];
  return { values, errors, send, shown };
}

/** The form's layout: groups in the order they first appear, each { group, basic, advanced }. */
export function formLayout(schema) {
  const groups = new Map();
  for (const s of Array.isArray(schema) ? schema : []) {
    if (!s || typeof s.key !== "string") continue;
    const g = typeof s.group === "string" ? s.group : "";
    if (!groups.has(g)) groups.set(g, { group: g, basic: [], advanced: [] });
    groups.get(g)[s.advanced ? "advanced" : "basic"].push(s);
  }
  return Array.from(groups.values());
}

/** What a map-bound field asks of a click on the map, in words. */
export function mapHint(s) {
  return {
    point: "Click the map to set this tile.",
    path: "Click the map to add points, in order.",
    stops: "Click a point of the path to make it a stop, or click it again to undo.",
    region: "Click a region on the map to pick it.",
    regions: "Click regions on the map to add or remove them.",
    staged_regions: "Click regions to add them to the last stage.",
  }[s.type] || "";
}

/** A click on tile (x, y) applied to a map-bound field's text: the new text. `regionAt(x, y)` names
    the region there (or ""); `values` holds the form's values, for a stops setting's path. */
export function clickText(s, text, x, y, { regionAt = () => "", values = {} } = {}) {
  const t = String(text || "").trim();
  const split = (str, sep) => (str ? str.split(sep).map((p) => p.trim()).filter(Boolean) : []);
  switch (s.type) {
    case "point": return `${x}, ${y}`;
    case "path": return t ? `${t}; ${x}, ${y}` : `${x}, ${y}`;
    case "stops": {
      const path = values[s.path];
      if (!Array.isArray(path) || !path.length) return t;
      let best = -1, bestD = 13 * 13;
      path.forEach(([px, py], i) => {
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < bestD) { best = i; bestD = d; }
      });
      if (best < 0) return t;
      const set = new Set(split(t, ",").map(Number).filter(Number.isInteger));
      if (set.has(best)) set.delete(best); else set.add(best);
      return Array.from(set).sort((a, b) => a - b).join(", ");
    }
    case "region": return regionAt(x, y) || t;
    case "regions": {
      const name = regionAt(x, y);
      if (!name) return t;
      const list = split(t, ",");
      return (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]).join(", ");
    }
    case "staged_regions": {
      const name = regionAt(x, y);
      if (!name) return t;
      const stages = t ? t.split(";").map((st) => split(st, ",")) : [[]];
      const last = stages[stages.length - 1];
      stages[stages.length - 1] = last.includes(name) ? last.filter((n) => n !== name) : [...last, name];
      return stages.map((st) => st.join(", ")).join("; ");
    }
    default: return t;
  }
}

/* ---------------------------------------------------------- in words */

const SCOPE_WORDS = {
  arena: "In the arenas you choose.",
  zone: "In the whole zone, new arenas too.",
  "arena,zone": "In the whole zone, or in the arenas you choose.",
};
const amount = (n) => new Intl.NumberFormat("en").format(n);

/** What a feature may do in the zone, from its [uses], as the Hub's page says it. */
export function usesLines(uses) {
  const u = uses && typeof uses === "object" ? uses : {};
  const lines = [];
  const led = u.ledger;
  if (!led || typeof led !== "object") {
    lines.push("Never touches players’ balances or items in the zone’s ledger.");
  } else {
    const earn = num(led.earn_per_player_hour, 0), spend = num(led.spend_per_player_hour, 0);
    lines.push(earn ? `Can pay each player up to ${amount(earn)} an hour from the zone’s ledger.` : "Never pays players from the zone’s ledger.");
    lines.push(spend ? `Can take up to ${amount(spend)} an hour from each player.` : "Never takes anything from players’ balances.");
    const items = Array.isArray(led.items) ? led.items.map(String) : [];
    lines.push(items.length
      ? `Can give or take the items ${items.join(", ")}, at most ${plural(num(led.items_per_player_hour, 0), "item")} per player an hour.`
      : "Never gives or takes items.");
  }
  lines.push(u.store === "module" ? "Keeps its own saved data in the zone." : "Keeps no saved data.");
  const scope = (Array.isArray(u.scope) ? u.scope : ["zone", "arena"]).map(String).sort().join(",");
  lines.push(SCOPE_WORDS[scope] || `In: ${scope}.`);
  return lines;
}

/** What players download, in words. */
export function packLine(pack) {
  if (!pack || typeof pack !== "object") return "Nothing to download: it runs on the zone only.";
  const size = typeof pack.size === "number" ? `, ${sizeText(pack.size)}` : "";
  return pack.cosmetic
    ? `A pack${size}. It is cosmetic: it changes only how the game looks, and each player can turn it off.`
    : `A pack${size}. It is part of how the feature plays.`;
}

function sizeText(n) {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** A version range in words: ">=0.4, <1" → "0.4 or later, before 1". */
export function rangeWords(range) {
  const parts = String(range || "").split(",").map((p) => p.trim()).filter(Boolean);
  const words = parts.map((p) => {
    const m = /^(>=|<=|>|<|=|==)?\s*(.+)$/.exec(p);
    const [op, v] = m ? [m[1] || "=", m[2]] : ["=", p];
    return { ">=": `${v} or later`, ">": `later than ${v}`, "<": `before ${v}`, "<=": `${v} or earlier`, "=": v, "==": v }[op];
  });
  return words.join(", ") || "any version";
}

/** Zone parts a feature may need, by capability name, in words. */
const PARTS = { ledger: "the zone’s money and items system" };
const partWords = (name) => PARTS[name] || `the zone part “${name}”`;
const newer = (need) => /^\s*>/.test(need) && !need.includes("<");

/** One unmet condition from resolving a bundle against the zone ({kind, name, need, have}). */
export function unmetWords(u) {
  const name = String(u?.name ?? ""), need = String(u?.need ?? "");
  const have = u?.have === null || u?.have === undefined || u?.have === "" ? "" : String(u.have);
  const want = rangeWords(need);
  switch (u?.kind) {
    case "server_api":
      return `Needs ${newer(need) ? "a newer" : "another version of the"} zone server (${want}${have ? `; this zone runs ${have}` : ""}).`;
    case "module_api":
      return `Needs ${newer(need) ? "newer" : "other"} scripting support on the zone server (${want}${have ? `; this zone has ${have}` : ""}).`;
    case "module_taken":
      return `Another feature on this zone already uses the name ${name} for its scripts${have ? ` (${have})` : ""}.`;
    case "module_changed":
      return "This version’s scripts replace the installed version’s, so it has to be removed and added again.";
    case "capability":
      return have
        ? `Needs ${newer(need) ? "a newer" : "another"} version of ${partWords(name)} (${want}; this zone has ${have}).`
        : `Needs ${partWords(name)} (this zone doesn’t have it).`;
    case "feature":
      return have
        ? `Needs another version of the feature ${name} (${want}; this zone has ${have}).`
        : `Needs the feature ${name} added first (${want}).`;
    case "scope":
      return `Can only run ${need === "zone" ? "in the whole zone" : "in chosen arenas"}, which this zone doesn’t allow from this site.`;
    default: return [name, need].filter(Boolean).join(" ") || "Something it needs is missing.";
  }
}

/** A feature's state in one arena ({arena, state, error}): { kind, text }. */
export function stateWords(st) {
  switch (st?.state) {
    case "running": return { kind: "ok", text: "Running" };
    case "stopped": return { kind: "idle", text: "Idle: the arena is not running; the feature starts with it" };
    case "failed": return { kind: "err", text: st.error ? `Stopped with an error: ${st.error}` : "Stopped: its scripts are not running" };
    default: return { kind: "idle", text: "Unknown" };
  }
}

/** Where an installed feature runs. */
export function whereWords(f) {
  if (f?.scope === "zone") return "The whole zone";
  const a = Array.isArray(f?.arenas) ? f.arenas : [];
  return a.length ? a.join(", ") : "No arenas";
}

/** ASSS-style public arenas are named with digits only; a pack is never required there. */
export const isPublicArena = (name) => /^\d+$/.test(String(name));

export const STAGES = Object.freeze([
  ["fetching", "Fetch the bundle"],
  ["checking", "Check it works on this zone"],
  ["installing", "Install"],
  ["starting", "Start the feature"],
]);

/** A zone's error, from an op's answer or a `failed` event, as one object with the spec's members
    (code, message, stage, rolled_back, arena, check, unmet, settings, by), or null when the error
    is the site's own (offline, timeout and the like). */
export function zoneProblem(e) {
  if (!e || typeof e !== "object") return null;
  if (typeof e.zone_code === "string") {
    const d = e.detail && typeof e.detail === "object" && !e.detail.omitted ? e.detail : {};
    return { ...d, code: e.zone_code, message: typeof e.message === "string" ? e.message : "" };
  }
  return null;
}

const SETTING_PROBLEMS = {
  unknown: "is not a setting of this feature",
  invalid: "is not a valid value",
  unbound: "needs a value that fits this arena’s map",
};

/** The lines that say what went wrong, from a zone's problem object. */
export function problemLines(p) {
  if (!p) return [];
  const lines = [];
  if (p.check && typeof p.check === "object") {
    lines.push([p.check.where, p.check.message].filter((x) => typeof x === "string" && x).join(": "));
  }
  for (const u of Array.isArray(p.unmet) ? p.unmet : []) lines.push(unmetWords(u));
  for (const s of Array.isArray(p.settings) ? p.settings : []) {
    if (!s || typeof s !== "object" || typeof s.key !== "string") continue;
    lines.push(`${s.key}${s.arena ? ` in ${s.arena}` : ""} ${SETTING_PROBLEMS[s.problem] || String(s.problem)}.`);
  }
  if (Array.isArray(p.by) && p.by.length) lines.push(`Installed features need it: ${p.by.join(", ")}.`);
  if (typeof p.arena === "string" && p.arena) lines.push(`In the arena ${p.arena}.`);
  return lines.filter(Boolean);
}

/** What a failed install did to the zone, in one sentence. */
export function outcomeWords(error) {
  const p = zoneProblem(error);
  const code = p ? p.code : error?.code;
  if (code === "rollback_failed") {
    return "The zone could not undo its changes. It stopped the feature, and no feature can change until its operator repairs the zone.";
  }
  // Say nothing changed only when the zone said so; otherwise (offline or timed out mid-install,
  // a site error, detail omitted) the zone may have gone on without us.
  if (p && p.rolled_back === true) return "The zone undid what it had done: nothing in the zone was changed.";
  if (p && p.rolled_back === false) return "Nothing in the zone was changed.";
  return "It may still finish; check the installed list in a minute.";
}

/** The sentence for a failed install. Where the zone may still be installing, it never says to try
    again at once: that can only meet the feature already installed. */
export function installMessage(r, zoneMessage) {
  const code = r && r.error ? r.error.code : "";
  switch (code) {
    case "zone_timeout": return "The zone did not answer in time; check the installed list before trying again.";
    case "zone_offline": return "The zone lost its connection to the site; check the installed list before trying again.";
    case "network": case "stream_ended":
      return "The connection to the site ended before the zone answered; check the installed list before trying again.";
    default: return zoneMessage(r);
  }
}

/** The settings an install changes, in words: "Round length: 240 seconds", "Runner route: 6 points".
    `send` is readForm's (texts that differ from the default), `values` its parsed values. */
export function settingsSummary(schema, send, values) {
  const lines = [];
  for (const s of Array.isArray(schema) ? schema : []) {
    if (!s || !(s.key in (send || {}))) continue;
    const v = values ? values[s.key] : undefined;
    const label = s.label || s.key;
    let words;
    switch (s.type) {
      case "int": case "number": words = `${v}${s.unit ? ` ${s.unit}` : ""}`; break;
      case "bool": words = v ? "On" : "Off"; break;
      case "freq": words = `team ${v}`; break;
      case "regions": words = Array.isArray(v) ? v.join(", ") : String(send[s.key]); break;
      case "staged_regions": words = Array.isArray(v) ? plural(v.length, "stage") : String(send[s.key]); break;
      case "point": words = Array.isArray(v) ? `tile ${v[0]}, ${v[1]}` : String(send[s.key]); break;
      case "path": words = Array.isArray(v) ? plural(v.length, "point") : String(send[s.key]); break;
      case "stops": words = Array.isArray(v) ? (v.length ? plural(v.length, "stop") : "none") : String(send[s.key]); break;
      default: words = v === undefined ? String(send[s.key]) : String(v);
    }
    lines.push(`${label}: ${words}`);
  }
  return lines;
}

/** The install arguments for where it runs, or { error } in words. */
export function placeArgs({ scope, arenas = [], required = false }, allowed = ["zone", "arena"]) {
  if (!allowed.includes(scope)) return { error: "Pick where it runs." };
  if (scope === "zone") return { args: { scope: "zone" } };
  const list = Array.from(arenas);
  if (!list.length) return { error: "Pick at least one arena." };
  if (list.length > 64) return { error: "At most 64 arenas." };
  const args = { scope: "arena", arenas: list };
  if (required) {
    if (list.some(isPublicArena)) return { error: "A public arena never requires a pack." };
    args.pack_required = true;
  }
  return { args };
}

/** Server-sent events in `buf`: { events: [{ event, data }], rest }, `rest` being an unfinished
    event to keep for the next chunk. `data` is parsed JSON, or null. */
export function readEvents(buf) {
  const parts = String(buf).split(/\r?\n\r?\n/);
  const rest = parts.pop();
  const events = [];
  for (const block of parts) {
    let event = "message";
    const data = [];
    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(":")) continue;
      const i = line.indexOf(":");
      const field = i < 0 ? line : line.slice(0, i);
      let v = i < 0 ? "" : line.slice(i + 1);
      if (v.startsWith(" ")) v = v.slice(1);
      if (field === "event") event = v;
      else if (field === "data") data.push(v);
    }
    if (!data.length) continue;
    let parsed = null;
    try { parsed = JSON.parse(data.join("\n")); } catch { parsed = null; }
    events.push({ event, data: parsed });
  }
  return { events, rest };
}

/** Posts an op that answers with progress events. `onStage(stage)` is called for each stage.
    Answers like api() in account.js: { ok, status, data, error }, `data` being the op's result
    for `done`, or { error } for a failure. */
export async function streamOp(fetchImpl, path, body, onStage = () => {}) {
  const fail = (error, status = 200) => ({ ok: false, status, data: { error }, error: { code: error.code, message: error.message || "" } });
  let res;
  try {
    res = await fetchImpl(path, {
      method: "POST", credentials: "same-origin",
      headers: { Accept: "text/event-stream", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return fail({ code: "network", message: "" }, 0);
  }
  const type = res.headers?.get?.("Content-Type") || "";
  if (!type.includes("text/event-stream") || !res.body?.getReader) {
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.ok && data && data.ok) return { ok: true, status: res.status, data: data.ok, error: null };
    const e = data && data.error && typeof data.error === "object" ? data.error : { code: res.status >= 500 ? "internal" : "unknown", message: "" };
    return fail(e, res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    let chunk;
    try { chunk = await reader.read(); } catch { return fail({ code: "stream_ended", message: "" }); }
    if (chunk.value) buf += dec.decode(chunk.value, { stream: true });
    const { events, rest } = readEvents(chunk.done ? `${buf}\n\n` : buf);
    buf = rest;
    for (const ev of events) {
      if (ev.event === "progress" && ev.data && typeof ev.data.stage === "string") onStage(ev.data.stage);
      else if (ev.event === "done") return { ok: true, status: 200, data: (ev.data && ev.data.ok) || {}, error: null };
      else if (ev.event === "failed") return fail((ev.data && ev.data.error) || { code: "unknown", message: "" });
    }
    if (chunk.done) return fail({ code: "stream_ended", message: "" });
  }
}

/* ------------------------------------------------------------ the tab */

/** Shows the Features tab of zone `z` in `body`. `ctx` comes from zones.js:
    { doc, el, say, ask, call, fetchImpl, common, zoneMessage, left, vstate, urls }. */
export async function showFeatures(z, body, ctx) {
  const { doc, el, say, ask, call, left, vstate, zoneMessage } = ctx;
  const zid = encodeURIComponent(z.zone_id);

  let cat = await call(`/api/me/zones/${zid}/catalogue`);
  const installed = await ask(z.zone_id, "list_features");
  const arenasR = await ask(z.zone_id, "list_arenas");
  if (left() || !installed || !arenasR || (cat && ctx.common(cat))) return;
  say(vstate, "");
  const arenas = arenasR.ok ? ((arenasR.data.ok && arenasR.data.ok.arenas) || []) : [];

  const inst = el("section", "set-sec fx-installed");
  const list = el("div");
  inst.append(heading("Installed", "fx-installed-h"), list);
  const add = el("section", "set-sec fx-catalogue");
  body.append(inst, add);

  let blocked = Boolean(cat && cat.ok && cat.data && cat.data.blocked);
  renderInstalled(installed);
  renderCatalogue();

  function heading(text, id) {
    const h = el("h2", "h2", text);
    h.id = id;
    return h;
  }

  function renderInstalled(r) {
    list.replaceChildren();
    if (!r.ok) {
      list.append(el("p", "formmsg", zoneMessage(r)));
      return;
    }
    const res = r.data.ok || {};
    blocked = Boolean(res.blocked);
    if (blocked) {
      list.append(el("p", "notice fx-blocked", "This zone is blocked: a change could not be undone. No feature can be added, changed or removed until its operator repairs the zone on the server."));
    }
    const feats = Array.isArray(res.features) ? res.features : [];
    if (!feats.length) { list.append(el("p", "hint", "No features installed.")); return; }
    const table = el("table", "mz-table fx-table");
    const tr = el("tr");
    ["Feature", "Version", "Where", "State"].forEach((t) => tr.append(el("th", "", t)));
    const thead = el("thead");
    thead.append(tr);
    const tbody = el("tbody");
    for (const f of feats) {
      const row = el("tr");
      const name = el("td");
      name.append(el("span", "fx-name", f.name || f.id), el("span", "fx-id", f.id));
      const state = el("td");
      const rows = el("ul", "fx-states");
      for (const st of Array.isArray(f.status) ? f.status : []) {
        const w = stateWords(st);
        const li = el("li", `fx-state fx-${w.kind}`);
        li.append(el("span", "fx-arena", st.arena), el("span", "", w.text));
        rows.append(li);
      }
      if (!rows.children.length) rows.append(el("li", "fx-state fx-idle", "Not running in any arena"));
      state.append(rows);
      row.append(name, el("td", "num", f.version), el("td", "", whereWords(f)), state);
      tbody.append(row);
    }
    table.append(thead, tbody);
    list.append(table);
  }

  function renderCatalogue() {
    add.replaceChildren(heading("Add a feature", "fx-catalogue-h"));
    add.append(el("p", "hint", "The Foundation’s features, as this zone sees them. The zone fetches the bundle itself, checks it again and installs only bundles signed by a key it trusts."));
    if (!cat || !cat.ok) {
      add.append(el("p", "formmsg", cat ? zoneMessage(cat) : "The catalogue could not be read."));
      return;
    }
    const entries = Array.isArray(cat.data.features) ? cat.data.features : [];
    if (cat.data.installed_known === false) {
      add.append(el("p", "hint", "The zone does not show your player what it has installed, so this list cannot say what is already there or what can run."));
    }
    if (!entries.length) { add.append(el("p", "hint", "The Foundation offers no features yet.")); return; }
    const ul = el("ul", "fx-list");
    for (const e of entries) ul.append(catalogueItem(e));
    add.append(ul);
  }

  function catalogueItem(e) {
    const li = el("li", "fx-item");
    const main = el("div", "fx-item-main");
    const h = el("h3", "fx-item-name");
    const a = el("a", "", e.name || e.id);
    a.href = `/features/${encodeURIComponent(e.id)}/`;
    h.append(a, el("span", "fx-id", `${e.id} ${e.version}`));
    main.append(h);
    if (e.summary) main.append(el("p", "fx-line", e.summary));
    const why = el("div", "fx-why");
    let canAdd = !blocked;
    if (e.installed) {
      why.append(el("p", "fx-ok", e.installed === e.version ? "Installed" : `Version ${e.installed} is installed`));
      canAdd = false;
    } else if (e.runnable === false) {
      why.append(el("p", "fx-no", e.reason || "It cannot run in this zone."));
      const reasons = el("ul", "fx-reasons");
      for (const u of Array.isArray(e.unmet) ? e.unmet : []) reasons.append(el("li", "", unmetWords(u)));
      if (reasons.children.length) why.append(reasons);
      canAdd = false;
    } else if (e.runnable === null || e.runnable === undefined) {
      why.append(el("p", "fx-maybe", e.reason || "The zone does not say what it can run. It checks when you add it."));
    } else {
      why.append(el("p", "fx-ok", "Can run here"));
    }
    main.append(why);
    li.append(main);
    if (e.installed) return li; // already there: changing it comes with update and configure
    const btn = el("button", "btn btn-secondary btn-sm", "Add");
    btn.type = "button";
    btn.disabled = !canAdd;
    btn.setAttribute("aria-label", `Add ${e.name || e.id}`);
    btn.addEventListener("click", () => wizard(e));
    li.append(btn);
    return li;
  }

  // --- adding one

  function wizard(entry) {
    const schema = Array.isArray(entry.settings) ? entry.settings.filter((s) => s && typeof s.key === "string") : [];
    const scopes = Array.isArray(entry.uses?.scope) && entry.uses.scope.length ? entry.uses.scope : ["zone", "arena"];
    const st = {
      step: 1,
      texts: Object.fromEntries(schema.map((s) => [s.key, defaultText(s)])),
      scope: scopes.includes("zone") ? "zone" : "arena",
      arenas: new Set(),
      required: false,
      regions: null,
      mapArena: "",
    };
    const maps = new Map(); // arena → { tiles, regions } | null
    const panel = el("div", "fx-add");
    add.replaceChildren(heading(`Add ${entry.name || entry.id}`, "fx-catalogue-h"), panel);
    const steps = el("ol", "fx-steps");
    const names = ["What it does", "Settings", "Where", "Install"];
    names.forEach((n, i) => { const li = el("li", "", n); li.dataset.n = String(i + 1); steps.append(li); });
    const stage = el("div", "fx-step");
    panel.append(steps, stage);

    const show = (n) => {
      st.step = n;
      for (let i = 0; i < steps.children.length; i++) steps.children[i].setAttribute("aria-current", i + 1 === n ? "step" : "false");
      stage.replaceChildren();
      [null, stepWhat, stepSettings, stepWhere, stepInstall][n]();
      const h = stage.querySelector("h3");
      if (h && h.focus) { h.tabIndex = -1; h.focus(); }
    };

    const nav = (back, next, nextText = "Next") => {
      const acts = el("div", "acts fx-acts");
      const msg = el("p", "formmsg");
      msg.setAttribute("role", "alert");
      if (next) {
        const b = el("button", "btn btn-primary", nextText);
        b.type = "button";
        b.addEventListener("click", () => next(msg));
        acts.append(b);
      }
      const c = el("button", "btn btn-text", back ? "Back" : "Cancel");
      c.type = "button";
      c.addEventListener("click", () => (back ? show(st.step - 1) : renderCatalogue()));
      acts.append(c);
      stage.append(msg, acts);
      return msg;
    };

    function stepWhat() {
      stage.append(el("h3", "h3", "What it does"));
      if (entry.summary) stage.append(el("p", "fx-lead", entry.summary));
      stage.append(el("h4", "fx-sub", "What it may do"));
      const ul = el("ul", "uses");
      for (const l of usesLines(entry.uses)) ul.append(el("li", "", l));
      stage.append(ul, el("p", "hint", "These are limits, not labels: the zone holds the module to them."));
      stage.append(el("h4", "fx-sub", "What players get"), el("p", "", packLine(entry.pack)));
      const more = el("a", "link", "Its page on the Features list");
      more.href = `/features/${encodeURIComponent(entry.id)}/`;
      const p = el("p", "fx-more");
      p.append(more);
      stage.append(p);
      nav(false, () => show(2));
    }

    function stepSettings() {
      stage.append(el("h3", "h3", "Settings"));
      if (!schema.length) {
        stage.append(el("p", "hint", "This feature has no settings."));
        nav(true, () => show(3));
        return;
      }
      stage.append(el("p", "hint", "Checked as you type. The zone checks them again before it installs."));
      const form = el("form", "acct-form fx-form");
      form.setAttribute("novalidate", "");
      form.addEventListener("submit", (ev) => ev.preventDefault?.());
      const rows = new Map();
      let active = null;
      const mapBox = el("div", "fx-mapbox");
      const anyMap = schema.some((s) => MAP_BOUND.has(s.type));

      const field = (s) => {
        const id = `fx-set-${s.key}`;
        const row = el("div", "field fx-field");
        const msg = el("p", "fieldmsg");
        msg.id = `m-${id}`;
        let input;
        if (s.type === "bool") {
          const lab = el("label", "switch");
          input = el("input");
          input.type = "checkbox";
          input.id = id;
          input.checked = parseSetting(s, st.texts[s.key] || defaultText(s)).value === true;
          input.addEventListener("change", () => { st.texts[s.key] = input.checked ? "yes" : "no"; refresh(); });
          lab.append(el("span", "", s.label || s.key), input, el("span", "track"));
          row.append(lab);
        } else {
          const lab = el("label", "", s.label || s.key);
          lab.setAttribute("for", id);
          row.append(lab);
          if (s.type === "choice") {
            const wrap = el("span", "select-wrap");
            input = el("select", "select");
            for (const c of Array.isArray(s.choices) ? s.choices : []) {
              const o = el("option", "", String(c));
              o.value = String(c);
              input.append(o);
            }
            input.value = parseSetting(s, st.texts[s.key]).value ?? "";
            input.addEventListener("change", () => { st.texts[s.key] = input.value; refresh(); });
            wrap.append(input);
            row.append(wrap);
          } else {
            const line = el("div", "fx-input");
            // Lists (regions, paths, stages) wrap, so the whole value shows, not only its end.
            const long = ["regions", "staged_regions", "path", "stops"].includes(s.type);
            input = el(long ? "textarea" : "input");
            if (long) input.setAttribute("rows", "2");
            input.id = id;
            input.value = st.texts[s.key] || "";
            input.setAttribute("autocomplete", "off");
            input.setAttribute("spellcheck", "false");
            if (["int", "number", "freq"].includes(s.type)) input.setAttribute("inputmode", s.type === "number" ? "decimal" : "numeric");
            const def = defaultText(s);
            if (def) input.setAttribute("placeholder", def);
            input.addEventListener("input", () => { st.texts[s.key] = input.value; refresh(); });
            input.addEventListener("focus", () => { if (MAP_BOUND.has(s.type)) { active = s; refresh(); } });
            line.append(input);
            if (s.unit) line.append(el("span", "fx-unit", s.unit));
            row.append(line);
          }
          input.id = id;
        }
        input.setAttribute("aria-describedby", msg.id);
        const help = [s.help, MAP_BOUND.has(s.type) ? mapHint(s) : ""].filter(Boolean).join(" ");
        if (help) row.append(el("p", "hint", help));
        row.append(msg);
        rows.set(s.key, { row, msg, input });
        return row;
      };

      for (const g of formLayout(schema)) {
        const fs = el("fieldset", "fx-group");
        if (g.group) fs.append(el("legend", "fx-legend", g.group));
        for (const s of g.basic) fs.append(field(s));
        if (g.advanced.length) {
          const d = el("details", "fx-advanced");
          d.append(el("summary", "", `Advanced (${g.advanced.length})`));
          for (const s of g.advanced) d.append(field(s));
          fs.append(d);
        }
        form.append(fs);
      }
      const grid = el("div", anyMap ? "fx-settings fx-with-map" : "fx-settings");
      grid.append(form);
      if (anyMap) grid.append(mapBox);
      stage.append(grid);

      // The map: one canvas for every map-bound field, on the map of an arena the person picks.
      const canvas = doc.createElement("canvas");
      const mapNote = el("p", "hint fx-mapnote");
      const regionList = el("p", "hint fx-regions");
      const withMap = arenas.filter((a) => a && a.map);
      if (anyMap) {
        const pick = el("select", "select");
        pick.id = "fx-map-arena";
        for (const a of withMap) { const o = el("option", "", a.name); o.value = a.name; pick.append(o); }
        const lab = el("label", "fx-maplabel", "Draw on the map of");
        lab.setAttribute("for", "fx-map-arena");
        const head = el("div", "fx-maphead");
        const wrap = el("span", "select-wrap");
        wrap.append(pick);
        head.append(lab, wrap);
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "The arena’s map, with the settings drawn on it");
        canvas.className = "fx-canvas";
        mapBox.append(head, canvas, mapNote, regionList);
        if (!withMap.length) {
          head.hidden = true;
          canvas.hidden = true;
          mapNote.textContent = "No arena here has a map the link can read. Type the values; the zone checks them against each arena’s map.";
        } else {
          st.mapArena = st.mapArena || withMap[0].name;
          pick.value = st.mapArena;
          pick.addEventListener("change", () => { st.mapArena = pick.value; loadMap(); });
          canvas.addEventListener("click", (ev) => {
            const m = maps.get(st.mapArena);
            if (!m || !active || !canvas.getBoundingClientRect) return;
            const r = canvas.getBoundingClientRect();
            const x = Math.min(MAP_TILES - 1, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * MAP_TILES)));
            const y = Math.min(MAP_TILES - 1, Math.max(0, Math.floor(((ev.clientY - r.top) / r.height) * MAP_TILES)));
            const f = readForm(schema, st.texts, st.regions);
            st.texts[active.key] = clickText(active, st.texts[active.key], x, y, { regionAt: (tx, ty) => regionAt(m, tx, ty), values: f.values });
            const r2 = rows.get(active.key);
            if (r2) r2.input.value = st.texts[active.key];
            refresh();
          });
          loadMap();
        }
      }

      async function loadMap() {
        const name = st.mapArena;
        if (!maps.has(name)) {
          mapNote.textContent = `Reading the map of ${name}…`;
          const r = await ask(z.zone_id, "get_map", { arena: name });
          if (!r) return;
          let m = null;
          const raw = r.ok && r.data.ok && r.data.ok.map ? fromB64(r.data.ok.map.data) : null;
          const lvl = raw && decodeLvl(raw);
          if (lvl) {
            let regs = [];
            try { regs = Elvl.regions(raw); } catch { regs = []; }
            m = { tiles: lvl.tiles, regions: regs };
          }
          maps.set(name, m);
          if (!r.ok) mapNote.textContent = zoneMessage(r);
        }
        if (name !== st.mapArena) return;
        const m = maps.get(name);
        st.regions = m ? new Set(m.regions.map((x) => x.name)) : null;
        mapNote.textContent = m ? `Region names are checked against the map of ${name}.` : (mapNote.textContent || "That map could not be read.");
        regionList.textContent = m && m.regions.length ? `Regions on this map: ${m.regions.map((x) => x.name).join(", ")}` : (m ? "This map has no regions." : "");
        refresh();
      }

      function refresh() {
        const f = readForm(schema, st.texts, st.regions);
        for (const s of schema) {
          const r = rows.get(s.key);
          if (!r) continue;
          r.row.hidden = !f.shown.has(s.key);
          const err = f.errors[s.key] || "";
          r.msg.textContent = err;
          r.input.setAttribute("aria-invalid", err ? "true" : "false");
        }
        draw(f);
        return f;
      }

      function draw(f) {
        const m = maps.get(st.mapArena);
        if (!m || !drawLvl(canvas, m.tiles)) return;
        const g = canvas.getContext && canvas.getContext("2d");
        if (!g) return;
        const chosen = new Set();
        for (const s of schema) {
          if (!f.shown.has(s.key)) continue;
          const v = f.values[s.key];
          if (s.type === "region" && v) chosen.add(v);
          if (s.type === "regions" && Array.isArray(v)) v.forEach((n) => chosen.add(n));
          if (s.type === "staged_regions" && Array.isArray(v)) v.flat().forEach((n) => chosen.add(n));
        }
        for (const r of m.regions) {
          g.fillStyle = chosen.has(r.name) ? "rgba(80, 220, 230, .55)" : "rgba(80, 220, 230, .14)";
          for (const t of r.tiles) g.fillRect(t % MAP_TILES, Math.floor(t / MAP_TILES), 1, 1);
        }
        for (const s of schema) {
          if (!f.shown.has(s.key)) continue;
          const v = f.values[s.key];
          const hot = active && active.key === s.key;
          if (s.type === "point" && v) dot(g, v[0], v[1], hot ? "#ffd24a" : "#f0f3f8", 7);
          if (s.type === "path" && Array.isArray(v)) {
            g.strokeStyle = hot ? "#ffd24a" : "#f0f3f8";
            g.lineWidth = 3;
            g.beginPath();
            v.forEach(([x, y], i) => (i ? g.lineTo(x + 0.5, y + 0.5) : g.moveTo(x + 0.5, y + 0.5)));
            g.stroke();
            v.forEach(([x, y]) => dot(g, x, y, g.strokeStyle, 6));
          }
          if (s.type === "stops" && Array.isArray(v) && Array.isArray(f.values[s.path])) {
            for (const i of v) { const p = f.values[s.path][i]; if (p) dot(g, p[0], p[1], "#ff8a3d", 12); }
          }
        }
      }

      refresh();
      nav(true, (msg) => {
        const f = refresh();
        const bad = Object.keys(f.errors);
        if (bad.length) {
          // A hidden setting that still needs a value is named, since its field is not on screen.
          const hidden = bad.filter((k) => !f.shown.has(k)).map((k) => (schema.find((x) => x.key === k) || {}).label || k);
          const shownBad = bad.length - hidden.length;
          msg.textContent = [
            shownBad ? `Fix ${plural(shownBad, "setting")} marked above first.` : "",
            hidden.length ? `${hidden.join(", ")} ${hidden.length === 1 ? "is" : "are"} hidden but still need${hidden.length === 1 ? "s" : ""} a value: the zone reads every setting. Change what hides ${hidden.length === 1 ? "it" : "them"} to set ${hidden.length === 1 ? "it" : "them"}.` : "",
          ].filter(Boolean).join(" ");
          msg.dataset.kind = "err";
          return;
        }
        show(3);
      });
    }

    function stepWhere() {
      stage.append(el("h3", "h3", "Where it runs"));
      const form = el("div", "acct-form fx-where");
      const radios = el("div", "fgroup");
      radios.setAttribute("role", "radiogroup");
      radios.setAttribute("aria-label", "Where it runs");
      const opt = (value, title, text) => {
        const lab = el("label", "fopt");
        const input = el("input");
        input.type = "radio";
        input.name = "fx-scope";
        input.value = value;
        input.checked = st.scope === value;
        input.disabled = !scopes.includes(value);
        input.addEventListener("change", () => { st.scope = value; update(); });
        const words = el("span");
        words.append(el("b", "", title), el("span", "fx-optnote", input.disabled ? "This feature does not run this way." : text));
        lab.append(input, el("span", "box"), words);
        radios.append(lab);
      };
      opt("zone", "The whole zone", "Every arena, new ones too.");
      opt("arena", "Chosen arenas", "Only the arenas you tick below.");
      form.append(radios);

      const box = el("fieldset", "fx-arenas");
      box.append(el("legend", "fx-legend", "Arenas"));
      if (!arenas.length) box.append(el("p", "hint", "The zone lists no arenas."));
      const checks = [];
      for (const a of arenas) {
        const lab = el("label", "fopt");
        const input = el("input");
        input.type = "checkbox";
        input.value = a.name;
        input.checked = st.arenas.has(a.name);
        input.addEventListener("change", () => { if (input.checked) st.arenas.add(a.name); else st.arenas.delete(a.name); update(); });
        const words = el("span", "fx-arenaname", a.name);
        if (isPublicArena(a.name)) words.append(el("span", "fx-optnote fx-inline", "public"));
        lab.append(input, el("span", "box"), words);
        box.append(lab);
        checks.push(input);
      }
      form.append(box);

      let req = null;
      const reqNote = el("p", "hint");
      if (entry.pack) {
        const lab = el("label", "switch fx-required");
        req = el("input");
        req.type = "checkbox";
        req.checked = st.required;
        req.addEventListener("change", () => { st.required = req.checked; update(); });
        lab.append(el("span", "", "Players must have the pack to enter"), req, el("span", "track"));
        form.append(lab, reqNote);
      }
      stage.append(form);

      function update() {
        const arenaScope = st.scope === "arena";
        box.hidden = !arenaScope;
        for (const c of checks) c.disabled = !arenaScope;
        if (req) {
          const chosen = Array.from(st.arenas);
          const publicOne = chosen.find(isPublicArena);
          const can = arenaScope && chosen.length > 0 && !publicOne;
          req.disabled = !can;
          if (!can) { req.checked = false; st.required = false; }
          reqNote.textContent = !arenaScope
            ? "Only for chosen arenas that are not public: in the whole zone the pack is offered, never required."
            : publicOne
              ? `The arena ${publicOne} is public, and a public arena never requires a pack. The pack is offered there.`
              : "Players on classic clients, which cannot load packs, then cannot enter these arenas. Otherwise the pack is offered and players may skip it.";
        }
      }
      update();
      nav(true, (msg) => {
        const p = placeArgs(st, scopes);
        if (p.error) { msg.textContent = p.error; msg.dataset.kind = "err"; return; }
        show(4);
      });
    }

    function installArgs() {
      const f = readForm(schema, st.texts, st.regions);
      return { id: entry.id, version: entry.version, settings: f.send, ...placeArgs(st, scopes).args };
    }

    function stepInstall() {
      stage.append(el("h3", "h3", "Install"));
      const args = installArgs();
      const dl = el("dl", "dl acct-dl fx-review");
      const row = (k, v) => dl.append(el("dt", "", k), el("dd", "", v));
      row("Feature", `${entry.name || entry.id} ${entry.version}`);
      row("Where", args.scope === "zone" ? "The whole zone" : args.arenas.join(", "));
      const f = readForm(schema, st.texts, st.regions);
      const summary = settingsSummary(schema, f.send, f.values);
      if (summary.length) {
        const ul = el("ul", "fx-summary");
        for (const l of summary) ul.append(el("li", "", l));
        dl.append(el("dt", "", "Settings"));
        const dd = el("dd");
        dd.append(ul);
        dl.append(dd);
      } else row("Settings", "All defaults");
      if (entry.pack) row("Pack", args.pack_required ? "Required to enter" : "Offered; players may skip it");
      stage.append(dl);

      const checkMsg = el("p", "acct-state fx-checkmsg");
      checkMsg.setAttribute("role", "status");
      const problem = el("div", "fx-problem");
      const progress = el("div", "checks fx-progress");
      progress.hidden = true;
      const rowsByStage = new Map();
      for (const [key, words] of STAGES) {
        const d = el("details", "check check-wait");
        const sum = el("summary");
        sum.append(el("span", "ic", "·"), el("span", "name", words), el("span", "msg", "Waiting"));
        d.append(sum);
        progress.append(d);
        rowsByStage.set(key, d);
      }
      const result = el("div", "fx-result");
      stage.append(checkMsg, progress, problem, result);

      const acts = el("div", "acts fx-acts");
      const install = el("button", "btn btn-primary", "Install");
      install.type = "button";
      install.disabled = true;
      const again = el("button", "btn btn-secondary", "Check again");
      again.type = "button";
      const back = el("button", "btn btn-text", "Back");
      back.type = "button";
      back.addEventListener("click", () => show(3));
      acts.append(install, again, back);
      stage.append(acts);

      const showProblem = (title, lines, outcome) => {
        problem.replaceChildren();
        if (!title) return;
        problem.append(el("p", "formmsg fx-fail", title));
        problem.lastChild.dataset.kind = "err";
        if (lines.length) { const ul = el("ul", "fx-reasons"); for (const l of lines) ul.append(el("li", "", l)); problem.append(ul); }
        if (outcome) problem.append(el("p", "fx-outcome", outcome));
      };

      async function check() {
        install.disabled = true;
        again.disabled = true;
        say(checkMsg, "Asking the zone to check it: it fetches the bundle and tries it, changing nothing…", "info");
        showProblem("");
        const r = await ask(z.zone_id, "check_feature", args);
        again.disabled = false;
        if (!r) return;
        if (!r.ok) {
          say(checkMsg, "");
          const p = zoneProblem(r.data && r.data.error);
          showProblem(zoneMessage(r), problemLines(p), "");
          return;
        }
        const res = r.data.ok || {};
        if (res.installable) {
          say(checkMsg, "The zone checked it: it can be installed.", "ok");
          install.disabled = false;
          return;
        }
        say(checkMsg, "");
        const p = res.problem || {};
        const at = STAGES.find(([k]) => k === p.stage);
        showProblem(`The zone’s check stopped${at ? ` at “${at[1]}”` : ""}: ${p.message || p.code || "it cannot be installed"}`,
          problemLines(p), "Nothing in the zone was changed.");
      }
      again.addEventListener("click", check);

      install.addEventListener("click", async () => {
        install.disabled = true;
        again.disabled = true;
        back.disabled = true;
        acts.hidden = true; // nothing to press until the zone answers
        say(checkMsg, "Installing…", "info");
        progress.hidden = false;
        let current = "";
        const mark = (key, cls, msg, icon) => {
          const d = rowsByStage.get(key);
          if (!d) return;
          d.className = `check ${cls}`;
          d.querySelector(".msg").textContent = msg;
          d.querySelector(".ic").textContent = icon;
        };
        const r = await streamOp(ctx.fetchImpl, `/api/me/zones/${zid}/ops`, { op: "install_feature", args }, (stg) => {
          if (current) mark(current, "check-ok", "Done", "✓");
          current = stg;
          mark(stg, "check-run", "Working…", "…");
        });
        if (left() || ctx.common(r)) return;
        if (r.ok) {
          for (const [key] of STAGES) mark(key, "check-ok", "Done", "✓");
          say(checkMsg, `${entry.name || entry.id} is installed.`, "ok");
          const f = r.data.feature;
          result.replaceChildren(el("p", "", f ? `It runs in: ${whereWords(f)}.` : ""));
          acts.replaceChildren();
          const done = el("button", "btn btn-primary", "Done");
          done.type = "button";
          done.addEventListener("click", () => renderCatalogue());
          acts.append(done);
          acts.hidden = false;
          const again2 = await ask(z.zone_id, "list_features");
          if (left()) return;
          if (again2) renderInstalled(again2);
          const fresh = await call(`/api/me/zones/${zid}/catalogue`);
          if (left()) return;
          if (fresh.ok) cat = fresh; // so the list says it is installed
          return;
        }
        const e = r.data && r.data.error;
        const p = zoneProblem(e);
        const failedAt = (p && p.stage) || (e && e.detail && e.detail.stage) || current;
        if (failedAt) mark(failedAt, "check-err", "Stopped here", "✕");
        say(checkMsg, "");
        const words = STAGES.find(([k]) => k === failedAt);
        showProblem(`${words ? `Stopped at “${words[1]}”: ` : ""}${installMessage(r, zoneMessage)}`, problemLines(p), outcomeWords(e ?? r.error));
        back.disabled = false;
        again.disabled = false;
        acts.hidden = false; // Install stays off until the zone's check passes again
        const again2 = await ask(z.zone_id, "list_features");
        if (left()) return;
        if (again2) renderInstalled(again2);
      });

      check();
    }

    show(1);
  }
}

function dot(g, x, y, colour, size) {
  g.fillStyle = colour;
  g.fillRect(x - size / 2 + 0.5, y - size / 2 + 0.5, size, size);
}

function regionAt(m, x, y) {
  const t = y * MAP_TILES + x;
  const hit = m.regions.find((r) => r.tiles && r.tiles.has(t));
  return hit ? hit.name : "";
}

function fromB64(b64) {
  if (typeof b64 !== "string") return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
