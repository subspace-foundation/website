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
   typed, and the zone checks them again (check_feature) before Install. A feature whose pack has
   a look (pack-format "Look") has Look beside Configure: the Look panel (look-editor.js
   showLookPanel), every look setting unlocked, previewed with configure_feature's `preview` and
   applied by it.
   Under the installed bundles, Zone packs (website#360, zone-link 0.23.0): the packs the zone's own
   configuration offers every player (list_zone_packs), each with Look when its pack has one, for
   the zone or one arena, previewed and written with configure_zone_pack. A zone or site that
   doesn't know the op shows no such part.
   Text from a zone or a bundle (names, summaries, labels, help, errors) is only ever set as
   textContent. */

import { MAP_TILES } from "./lvl-view.js";
import { directoryPath, joinHref } from "./arena-directory.js";
import { routeHash } from "./zones.js";
import { bundleTerms } from "./account.js";
import { lookOf, lookRows, showLookPanel } from "./look-editor.js";
import { MAP_BOUND, mapHint, clickText, regionAt, readMap, drawPlacement, listenForPlacing, isRectText, parseRect } from "./map-place.js";

// The placing of map-bound settings lives in map-place.js, shared with the owner's form.
export { MAP_BOUND, mapHint, clickText };

/* ------------------------------------------------------------ settings */

export const SETTING_TYPES = Object.freeze([
  "int", "number", "bool", "choice", "text", "freq",
  "region", "regions", "staged_regions", "point", "path", "stops",
]);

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
    those); `ctx.values` the values read so far, for a `stops` setting's path; `ctx.rect` lets a
    region be a rectangle, `rect:tx1,ty1,tx2,ty2`, read as [tx1, ty1, tx2, ty2] (an owner's). */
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
      // An owner's region may be a rectangle of tiles (zone-link, "Owner feature settings").
      if (ctx.rect && isRectText(t)) {
        const r = parseRect(t);
        return r ? valid(r) : invalid("A rectangle is rect: and four tile numbers, like rect:10,20,30,40 (each 0 to 1023, the first corner top left).");
      }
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
    // a point or path pack choice left empty is unset: the pack uses its own
    if (used === "" && s.pack_choice) continue;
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
  const required = mustPlace;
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
    : `A pack${size}. It is part of how the bundle plays.`;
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
      return `Another bundle on this zone already uses the name ${name} for its scripts${have ? ` (${have})` : ""}.`;
    case "module_changed":
      return "This version’s scripts replace the installed version’s, so it has to be removed and added again.";
    case "capability":
      return have
        ? `Needs ${newer(need) ? "a newer" : "another"} version of ${partWords(name)} (${want}; this zone has ${have}).`
        : `Needs ${partWords(name)} (this zone doesn’t have it).`;
    case "feature":
      return have
        ? `Needs another version of the bundle ${name} (${want}; this zone has ${have}).`
        : `Needs the bundle ${name} added first (${want}).`;
    case "scope":
      return `Can only run ${need === "zone" ? "in the whole zone" : "in chosen arenas"}, which this zone doesn’t allow from this site.`;
    default: return [name, need].filter(Boolean).join(" ") || "Something it needs is missing.";
  }
}

/** A feature's state in one arena ({arena, state, error}): { kind, text }. */
export function stateWords(st) {
  switch (st?.state) {
    case "running": return { kind: "ok", text: "Running" };
    case "stopped": return { kind: "idle", text: "Idle: the arena is not running; the bundle starts with it" };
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
  ["starting", "Start the bundle"],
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
  unknown: "is not a setting of this bundle",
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
  if (Array.isArray(p.by) && p.by.length) lines.push(`Installed bundles need it: ${p.by.join(", ")}.`);
  if (typeof p.arena === "string" && p.arena) lines.push(`In the arena ${p.arena}.`);
  return lines.filter(Boolean);
}

/** What a failed install did to the zone, in one sentence. */
export function outcomeWords(error) {
  const p = zoneProblem(error);
  const code = p ? p.code : error?.code;
  if (code === "rollback_failed") {
    return "The zone could not undo its changes. It stopped the bundle, and no bundle can change until its operator repairs the zone.";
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
// --- changing an installed feature (configure, update, remove)

/** Compares two `major.minor.patch` versions: <0, 0 or >0. Text that is not a version sorts first. */
export function cmpVersion(a, b) {
  const p = (v) => (/^\d+\.\d+\.\d+$/.test(String(v)) ? String(v).split(".").map(Number) : null);
  const x = p(a), y = p(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

const byteOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** What an update from `from` to `to` does to one target's settings ({key: text}), as the zone will
    do it (spec feature-bundle, "Migrate"): every [migrate] entry with from < V ≤ to, in version order;
    in each, renames in byte order of the old key, then drops, keys matched without regard to case.
    Returns { texts, renamed: [[old, new]], dropped: [key], conflicts: [key] }. */
export function migrateSettings(texts, migrate, from, to) {
  const out = { ...(texts && typeof texts === "object" ? texts : {}) };
  const renamed = [], dropped = [], conflicts = [];
  const steps = Object.keys(migrate && typeof migrate === "object" ? migrate : {})
    .filter((v) => cmpVersion(v, from) > 0 && cmpVersion(v, to) <= 0)
    .sort(cmpVersion);
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  for (const v of steps) {
    const step = migrate[v] || {};
    const ren = step.rename && typeof step.rename === "object" ? step.rename : {};
    for (const old of Object.keys(ren).sort(byteOrder)) {
      const nu = String(ren[old]);
      const matches = Object.keys(out).filter((k) => same(k, old)).sort(byteOrder);
      if (!matches.length) continue;
      const taken = Object.keys(out).some((k) => same(k, nu) && !same(k, old));
      matches.forEach((k, i) => {
        if (i === 0 && !taken) {
          const val = out[k];
          delete out[k];
          out[nu] = val;
          renamed.push([k, nu]);
        } else {
          delete out[k];
          conflicts.push(k);
        }
      });
    }
    for (const d of Array.isArray(step.drop) ? step.drop : []) {
      for (const k of Object.keys(out).filter((x) => same(x, String(d))).sort(byteOrder)) {
        delete out[k];
        dropped.push(k);
      }
    }
  }
  return { texts: out, renamed, dropped, conflicts };
}

/** The changelog's entries newer than `from` and up to `to`, when it has `## <version>` headings;
    otherwise all of it. Text, never markup. */
export function changelogSince(text, from, to) {
  const t = String(text || "").trim();
  if (!t) return "";
  const parts = t.split(/^(?=#{1,3}\s*\[?v?\d+\.\d+\.\d+)/m);
  const ver = (part) => (/^#{1,3}\s*\[?v?(\d+\.\d+\.\d+)/.exec(part) || [])[1];
  if (!parts.some(ver)) return t;
  return parts.filter((part) => {
    const v = ver(part);
    return v && cmpVersion(v, from) > 0 && cmpVersion(v, to) <= 0;
  }).join("").trim();
}

/** Where a feature's settings live: "zone" for scope "zone", otherwise each of its arenas. */
export function targetsOf(f) {
  if (f?.scope === "zone") return ["zone"];
  return Array.isArray(f?.arenas) ? f.arenas.map(String) : [];
}

/** A target in words. */
export const targetWords = (t) => (t === "zone" ? "the whole zone" : `the arena ${t}`);

/** The arenas a change to `target` reloads in: the feature's arenas that target covers and that are
    running (`stopped` is an arena that is not running; it picks the change up when it starts). */
export function touchedArenas(f, target) {
  const st = Array.isArray(f?.status) ? f.status : [];
  const names = st.filter((x) => x && x.state !== "stopped").map((x) => x.arena).filter((a) => typeof a === "string");
  return target === "zone" ? names : names.filter((a) => a === target);
}

/** configure_feature's `settings`: each key whose text changed from what the target has now. A field
    emptied that was set is null (back to the default). A key that was not set and still shows its
    default (the form fills defaults in) is left out, so the default stays a default. */
export function configureArgs(now, texts, schema = []) {
  const before = now && typeof now === "object" ? now : {};
  const defs = new Map((Array.isArray(schema) ? schema : []).filter((s) => s && s.key).map((s) => [s.key, defaultText(s)]));
  const out = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(texts || {})]);
  for (const k of [...keys].sort(byteOrder)) {
    const was = before[k] === undefined || before[k] === null ? null : String(before[k]);
    const raw = texts && k in texts ? String(texts[k] ?? "").trim() : was ?? "";
    let next = raw === "" ? null : raw;
    if (was === null && next !== null && defs.has(k) && next === defs.get(k)) next = null;
    if (next !== was) out[k] = next;
  }
  return out;
}

/** A configure preview's changes ({key, old, new}) in words, with the settings' labels and units. */
export function changeRows(changes, schema) {
  const byKey = new Map((Array.isArray(schema) ? schema : []).filter((s) => s && s.key).map((s) => [s.key.toLowerCase(), s]));
  return (Array.isArray(changes) ? changes : []).filter((c) => c && typeof c.key === "string").map((c) => {
    const s = byKey.get(c.key.toLowerCase());
    const show = (v) => {
      if (v === null || v === undefined) return s && defaultText(s) !== "" ? `default (${defaultText(s)}${s.unit ? ` ${s.unit}` : ""})` : "not set";
      return `${v}${s && s.unit && ["int", "number"].includes(s.type) ? ` ${s.unit}` : ""}`;
    };
    return { label: s ? s.label || s.key : c.key, key: c.key, old: show(c.old), new: show(c.new) };
  });
}

/** The lines that say what an update does to each target's settings, by the new version's labels.
    `migrated` is the zone's {target: {renamed, dropped, conflicts}}, or the page's own from
    migrateSettings; `schema` the new version's settings. A dropped setting has no label in the new
    version, so it is named by its old key. */
export function migrationLines(migrated, schema = []) {
  const byKey = new Map((Array.isArray(schema) ? schema : []).filter((s) => s && s.key).map((s) => [s.key.toLowerCase(), s]));
  const label = (k) => { const s = byKey.get(String(k).toLowerCase()); return s && s.label ? s.label : String(k); };
  const lines = [];
  for (const [t, m] of Object.entries(migrated && typeof migrated === "object" ? migrated : {})) {
    if (!m) continue;
    const where = t === "zone" ? "" : ` in ${t}`;
    for (const r of Array.isArray(m.renamed) ? m.renamed : []) {
      const [a, b] = Array.isArray(r) ? r : [r?.from, r?.to];
      if (a && b) lines.push(`${label(b)} (was ${a}) keeps its value${where}.`);
    }
    for (const d of Array.isArray(m.dropped) ? m.dropped : []) lines.push(`The old setting ${d} is dropped${where}: this version no longer has it.`);
    for (const c of Array.isArray(m.conflicts) ? m.conflicts : []) lines.push(`The old setting ${c} is dropped${where}: another spelling of it was kept.`);
  }
  return lines;
}

/** A changelog as plain blocks for the page to build as text: [{kind: "h" | "li" | "p", text}].
    Headings lose their #, bullets their marker, and inline marks (**, `, [text](link)) are taken
    out; nothing is ever markup. */
export function changelogBlocks(text) {
  const inline = (t) => t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").trim();
  const out = [];
  let para = [];
  const flush = () => { if (para.length) { out.push({ kind: "p", text: inline(para.join(" ")) }); para = []; } };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    if (!line) { flush(); continue; }
    if ((m = /^#{1,6}\s+(.*)$/.exec(line))) { flush(); out.push({ kind: "h", text: inline(m[1]) }); continue; }
    if ((m = /^[-*+]\s+(.*)$/.exec(line))) { flush(); out.push({ kind: "li", text: inline(m[1]) }); continue; }
    if (out.length && out[out.length - 1].kind === "li" && /^\s/.test(raw) && !para.length) {
      out[out.length - 1].text += ` ${inline(line)}`; // a bullet's continued line
      continue;
    }
    para.push(line);
  }
  flush();
  return out.filter((b) => b.text);
}

/** What a setting of the new version will be in each target, in words: "240 seconds in every arena",
    or per arena, "duel: 240 seconds; league: default (300 seconds)". `after` is {target: texts}. */
export function afterWords(s, targets, after) {
  return afterLines(s, targets, after).join("; ");
}

/** afterWords as lines: one line when every target agrees, else one per target. */
export function afterLines(s, targets, after) {
  const unit = s.unit && ["int", "number"].includes(s.type) ? ` ${s.unit}` : "";
  const def = defaultText(s);
  const one = (v) => (v !== undefined ? `${v}${unit}` : def !== "" ? `default (${def}${unit})` : needsValue(s, undefined) ? "needs a value" : "not set");
  const vals = targets.map((t) => (after[t] || {})[s.key]);
  if (vals.every((v) => v === vals[0])) {
    const w = one(vals[0]);
    if (targets.length <= 1) return [w.charAt(0).toUpperCase() + w.slice(1)];
    return [vals[0] === undefined ? `${w.charAt(0).toUpperCase() + w.slice(1)} in every arena` : `${w} in every arena`];
  }
  return targets.map((t, i) => `${t}: ${one(vals[i])}`);
}

/** Whether a setting of the new version needs a value from the person before an update: a map
    setting with no default and none set, or a value set here that the new version does not accept.
    Map values are left to the zone, which checks them against each arena's map. */
export function needsValue(s, text) {
  if (!s) return false;
  if (text === undefined || text === null || String(text).trim() === "") {
    return mustPlace(s);
  }
  return !MAP_BOUND.has(s.type) && Boolean(parseSetting(s, String(text)).error);
}

/** The words for a pack choice's key: "Layout" for the HUD layout (spec feature-bundle, "Pack
    choices"), and for any other its key made readable, "start_line" as "Start line": pack choices
    carry no label of their own. */
export const packChoiceLabel = (key) => {
  if (key === "layout") return "Layout";
  const w = String(key).replace(/_/g, " ");
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** Whether a setting needs a value before the zone can run it: a map-bound one (not stops) with
    no default. A point or path pack choice never does: unset, the pack uses its own place. */
export const mustPlace = (s) => Boolean(s) && MAP_BOUND.has(s.type) && s.type !== "stops" && !s.pack_choice && defaultText(s) === "";

/** A bundle's pack choices (features.json `pack_settings`) as settings of the form: the layout a
    `choice` of the pack's layout ids, the pack's default (its first layout) as the default, and
    `choice_names` giving each id's name; since feature-bundle 0.7.0 a `point` or a `path` (with
    its `min` and `max` tiles) placed on the arena's map like a module's, with no default. A pack
    choice is a setting of the bundle (spec feature-bundle, "Pack choices"), set and kept by its
    key as any other. */
export function packChoiceSettings(packSettings) {
  const out = [];
  if (!packSettings || typeof packSettings !== "object") return out;
  for (const key of Object.keys(packSettings).sort(byteOrder)) {
    const e = packSettings[key];
    if (e && (e.type === "point" || e.type === "path")) {
      const s = {
        key, type: e.type, label: packChoiceLabel(key), group: "Course", pack_choice: true,
        help: e.type === "point"
          ? "A tile of the arena's map for the bundle's display. Unset, it uses its own."
          : "Tiles of the arena's map in order, for the bundle's display. Unset, it uses its own.",
      };
      if (e.type === "path") {
        s.min = Number.isInteger(e.min) ? e.min : 2;
        s.max = Number.isInteger(e.max) ? e.max : 64;
      }
      out.push(s);
      continue;
    }
    const list = e && Array.isArray(e.choices) ? e.choices.filter((c) => c && typeof c.id === "string") : [];
    if (!list.length) continue;
    out.push({
      key, type: "choice", label: packChoiceLabel(key), group: "Looks", pack_choice: true,
      choices: list.map((c) => c.id), default: list[0].id,
      choice_names: Object.fromEntries(list.map((c) => [c.id, typeof c.name === "string" && c.name ? c.name : c.id])),
      help: `How the bundle's display looks. ${list[0].name || list[0].id} is the pack's own default.`,
    });
  }
  return out;
}

/** A catalogue entry's settings list for one version: its own when it is that version, else the
    older version's from `versions`, then its pack choices; null when the catalogue does not have
    that version. */
export function schemaFor(entry, version) {
  if (!entry) return null;
  const own = entry.version === version;
  const old = !own && entry.versions && typeof entry.versions === "object" ? entry.versions[version] : undefined;
  const list = own ? entry.settings : old ? old.settings : undefined;
  if (!Array.isArray(list)) return null;
  const choices = packChoiceSettings(own ? entry.pack_settings : old.pack_settings);
  return [...list.filter((s) => s && typeof s.key === "string"), ...choices];
}

/** Where an update moves each old key: following every [migrate] rename with from < V ≤ to, in
    version order, keys matched without regard to case. {oldKey: newKey} for the keys that move. */
export function renamesBetween(migrate, from, to) {
  const steps = Object.keys(migrate && typeof migrate === "object" ? migrate : {})
    .filter((v) => cmpVersion(v, from) > 0 && cmpVersion(v, to) <= 0).sort(cmpVersion);
  const now = new Map(); // original key → current key
  for (const v of steps) {
    const ren = (migrate[v] && migrate[v].rename) || {};
    for (const [a, b] of Object.entries(ren)) {
      let hit = false;
      for (const [orig, cur] of now) if (cur.toLowerCase() === a.toLowerCase()) { now.set(orig, String(b)); hit = true; }
      if (!hit) now.set(a, String(b));
    }
  }
  return Object.fromEntries([...now].filter(([a, b]) => a !== b));
}

const DIFF_FIELDS = [["type", "type"], ["default", "default"], ["min", "lowest"], ["max", "highest"], ["unit", "unit"], ["choices", "choices"]];

/** How the new version's settings differ from the installed version's: one row per setting of
    either, {key, label, status, notes}. status is "new", "changed", "renamed" (with `from`, and
    notes when it changed too), "removed" (only in the old one) or "same". */
export function settingsDiff(oldSchema, newSchema, migrate, from, to) {
  const ren = renamesBetween(migrate, from, to);
  const low = (k) => String(k).toLowerCase();
  const oldBy = new Map((oldSchema || []).filter((s) => s && s.key).map((s) => [low(s.key), s]));
  const fromKey = new Map(Object.entries(ren).map(([a, b]) => [low(b), a]));
  const show = (s, f) => {
    const v = s[f];
    if (v === undefined || v === null) return "none";
    if (f === "default") return defaultText(s) || "none";
    return Array.isArray(v) ? v.join(", ") : String(v);
  };
  const rows = [];
  const used = new Set();
  for (const s of (newSchema || []).filter((x) => x && x.key)) {
    const was = fromKey.has(low(s.key)) ? fromKey.get(low(s.key)) : s.key;
    const o = oldBy.get(low(was));
    if (!o) { rows.push({ key: s.key, label: s.label || s.key, status: "new", notes: [`Default: ${defaultText(s) || "none"}${s.unit ? ` ${s.unit}` : ""}`] }); continue; }
    used.add(low(was));
    const notes = DIFF_FIELDS.filter(([f]) => show(o, f) !== show(s, f)).map(([f, w]) => `${w} ${show(o, f)} → ${show(s, f)}`);
    const status = low(was) !== low(s.key) ? "renamed" : notes.length ? "changed" : "same";
    rows.push({ key: s.key, label: s.label || s.key, status, notes, ...(status === "renamed" ? { from: was } : {}) });
  }
  for (const [k, o] of oldBy) {
    if (!used.has(k)) rows.push({ key: o.key, label: o.label || o.key, status: "removed", notes: [] });
  }
  return rows;
}

/** A settingsDiff row's mark, in words. */
export function diffWords(row) {
  switch (row.status) {
    case "new": return "New";
    case "removed": return "Removed";
    case "renamed": return `Renamed from ${row.from}${row.notes.length ? `; ${row.notes.join("; ")}` : ""}`;
    case "changed": return `Changed: ${row.notes.join("; ")}`;
    default: return "";
  }
}

/** remove_feature's arguments, or why Remove is not ready. Deleting data needs its own yes. */
export function removeArgs(id, { typed = "", deleteData = false, sure = false } = {}) {
  if (String(typed).trim() !== id) return { error: `Type ${id} to remove it.` };
  if (deleteData && !sure) return { error: "Tick the box that says its saved data is deleted for good, or keep the data." };
  return { args: deleteData ? { id, delete_data: true, confirm: id } : { id, delete_data: false } };
}

/** The zone's own packs from a list_zone_packs answer (zone-link 0.23.0): [{pack_id, version,
    required, settings, look}], `settings` as `{target: {key: text}}` and `look` as the Look editor
    takes it, or null when the pack has none (or none the editor can read). None for a refusal. */
export function zonePacksOf(r) {
  const ok = r && r.ok && r.data && r.data.ok && typeof r.data.ok === "object" ? r.data.ok : null;
  const texts = (m) => (m && typeof m === "object" && !Array.isArray(m)
    ? Object.fromEntries(Object.entries(m).filter(([k, v]) => typeof k === "string" && typeof v === "string")) : {});
  const targets = (m) => (m && typeof m === "object" && !Array.isArray(m)
    ? Object.fromEntries(Object.entries(m).filter(([, v]) => v && typeof v === "object").map(([t, v]) => [t, texts(v)])) : {});
  return (ok && Array.isArray(ok.packs) ? ok.packs : []).flatMap((p) => {
    if (!p || typeof p.pack_id !== "string" || !p.pack_id) return [];
    return [{
      pack_id: p.pack_id, version: typeof p.version === "string" ? p.version : "", required: p.required === true,
      settings: targets(p.settings), look: lookOf(null, null, p.look),
    }];
  });
}

/** Whether a list_zone_packs refusal says the op isn't known: the site doesn't relay it
    (unknown_op), or the zone is older than zone-link 0.23.0 (zone_error unknown_op). Only these
    hide the Zone packs part; any other refusal is said in it. */
export function zonePacksUnknown(r) {
  if (!r || r.ok || !r.error) return false;
  if (r.error.code === "unknown_op") return true;
  return r.error.code === "zone_error" && Boolean(r.data && r.data.error && r.data.error.zone_code === "unknown_op");
}

/** What a zone pack's Look for `target` ("zone" or an arena) is told of the installed bundles that
    carry the same pack (list_features' `pack.id`, at any version): in each arena such a bundle runs
    in, the pack's look is the bundle's, and the zone keeps these values there without writing them
    (zone-link "Zone packs"). "" when none does. */
export function packOverlap(packId, feats, target) {
  const carrying = (Array.isArray(feats) ? feats : []).filter((f) => f && f.pack && f.pack.id === packId);
  if (!carrying.length) return "";
  const named = (list) => list.map((f) => f.name || f.id).join(", ");
  const bundles = (list) => (list.length === 1 ? `The bundle ${named(list)} carries` : `The bundles ${named(list)} carry`);
  const everywhere = carrying.filter((f) => f.scope === "zone");
  if (everywhere.length) {
    return `${bundles(everywhere)} this pack in every arena, so its look comes from ${everywhere.length === 1 ? "that bundle" : "those bundles"}: the zone keeps these values but writes them nowhere.`;
  }
  if (target !== "zone") {
    const here = carrying.filter((f) => targetsOf(f).includes(target));
    return here.length
      ? `${bundles(here)} this pack in ${target}, so its look there comes from ${here.length === 1 ? "that bundle" : "those bundles"}: the zone keeps these values but doesn't write them there.`
      : "";
  }
  const arenas = [...new Set(carrying.flatMap((f) => targetsOf(f)))].sort();
  return `${bundles(carrying)} this pack in ${arenas.join(", ")}, so its look there comes from ${carrying.length === 1 ? "that bundle" : "those bundles"}. These values apply in the zone's other arenas.`;
}

/** What removing a feature does, in lines. */
export function removeLines(f) {
  const lines = [];
  const where = touchedArenas(f, "zone");
  lines.push(f?.module
    ? (where.length ? `Its scripts stop in ${where.join(", ")}.` : "Its scripts are removed from the zone.")
    : "It has no scripts to stop.");
  lines.push("Its settings are removed from the zone.");
  if (f?.pack) lines.push("Its pack comes off the arenas’ lists. Players who have it keep their copy.");
  lines.push(f?.module
    ? `Its saved data is kept${f.module ? ` (under ${f.module})` : ""}, so adding it again finds it, unless you choose to delete it below.`
    : "It has no saved data.");
  lines.push("Money and items players hold are never touched.");
  return lines;
}

export async function showFeatures(z, body, ctx) {
  const { doc, el, say, ask, call, left, vstate, zoneMessage } = ctx;
  const zid = encodeURIComponent(z.zone_id);

  let cat = await call(`/api/me/zones/${zid}/catalogue`);
  // asked together; the bundles show once list_features and list_arenas answer, and the zone packs
  // part joins when list_zone_packs does, so a slow answer to it doesn't hold up the bundles
  const featsAsked = ask(z.zone_id, "list_features");
  const arenasAsked = ask(z.zone_id, "list_arenas");
  const packsAsked = ask(z.zone_id, "list_zone_packs");
  const [installed, arenasR] = await Promise.all([featsAsked, arenasAsked]);
  if (left() || !installed || !arenasR || (cat && ctx.common(cat))) return;
  say(vstate, "");
  const arenas = arenasR.ok ? ((arenasR.data.ok && arenasR.data.ok.arenas) || []) : [];

  const inst = el("section", "set-sec fx-installed");
  const list = el("div");
  inst.append(heading("Installed", "fx-installed-h"), list);
  const zpSec = el("section", "set-sec fx-zonepacks");
  zpSec.hidden = true;
  const manage = el("section", "set-sec fx-manage");
  manage.hidden = true;
  const add = el("section", "set-sec fx-catalogue");
  body.append(inst, zpSec, manage, add);
  let packsR = null; // list_zone_packs' answer, once it comes
  let zonePacks = [];
  let feats = []; // the installed features, as list_features last said
  let refreshLook = null; // an open zone pack Look's bundle-overlap note, said again on each redraw
  let busy = ""; // the id being updated, so its row says the old version still runs

  let blocked = Boolean(cat && cat.ok && cat.data && cat.data.blocked);
  /** The catalogue's entries, or [] when it could not be read or came without a body. */
  const catFeatures = () => (cat && cat.ok && cat.data && Array.isArray(cat.data.features) ? cat.data.features : []);
  const maps = new Map(); // arena → { tiles, regions } | null, read once per visit
  renderInstalled(installed);
  renderCatalogue();
  openAsked(ctx.open || {});
  packsAsked.then((r) => {
    if (left()) return;
    packsR = r;
    zonePacks = zonePacksOf(r);
    renderZonePacks();
  });

  /** "&add=<id>" or "&update=<id>" (the Add to my zone button on a feature's page): that feature's
      Add or Update opens at once, when the catalogue says it can. Otherwise the catalogue's own row
      says why not. "&manage=<id>" (an Edit link): an installed feature's settings open. */
  function openAsked({ add: addId = "", update: updateId = "", manage: manageId = "" }) {
    if (manageId) {
      const f = feats.find((x) => x.id === manageId);
      if (f && !blocked) configure(f);
      else if (!blocked) say(vstate, `${manageId} is not installed in this zone.`, "info");
      return;
    }
    const e = catFeatures().find((x) => x && x.id === (addId || updateId));
    if (!e || blocked) return;
    const f = feats.find((x) => x.id === e.id);
    if (f) {
      if (cmpVersion(e.version, f.version) > 0) update(f);
    } else if (addId && !e.installed && e.runnable !== false) {
      wizard(e);
    }
  }

  function heading(text, id) {
    const h = el("h2", "h2", text);
    h.id = id;
    return h;
  }

  /** The installed bundles, and the zone packs after them, whose Look buttons go off while the
      zone is blocked: each time list_features is read again. An open zone pack Look's note of the
      bundles carrying its pack is said again too. */
  function renderInstalled(r) {
    renderBundles(r);
    renderZonePacks();
    if (refreshLook) refreshLook();
  }

  function renderBundles(r) {
    list.replaceChildren();
    if (!r.ok) {
      list.append(el("p", "formmsg", zoneMessage(r)));
      return;
    }
    const res = r.data.ok || {};
    blocked = Boolean(res.blocked);
    if (blocked) {
      list.append(el("p", "notice fx-blocked", "This zone is blocked: a change could not be undone. No bundle can be added, changed or removed until its operator repairs the zone on the server."));
      lockPanels();
    }
    feats = Array.isArray(res.features) ? res.features.filter((f) => f && typeof f.id === "string") : [];
    if (!feats.length) { list.append(el("p", "hint", "No bundles installed.")); return; }
    const table = el("table", "mz-table fx-table");
    const tr = el("tr");
    ["Bundle", "Version", "Where", "State"].forEach((t) => tr.append(el("th", "", t)));
    const thead = el("thead");
    thead.append(tr);
    const tbody = el("tbody");
    for (const f of feats) {
      const row = el("tr");
      const name = el("td");
      name.append(el("span", "fx-name", f.name || f.id), el("span", "fx-id", f.id));
      name.append(rowActions(f));
      const state = el("td");
      const rows = el("ul", "fx-states");
      for (const st of Array.isArray(f.status) ? f.status : []) {
        const w = stateWords(st);
        const li = el("li", `fx-state fx-${w.kind}`);
        li.append(el("span", "fx-arena", st.arena), el("span", "", w.text));
        rows.append(li);
      }
      if (!rows.children.length) rows.append(el("li", "fx-state fx-idle", "Not running in any arena"));
      if (busy === f.id) rows.append(el("li", "fx-state fx-idle fx-updating", `Updating: ${f.version} keeps running until the new version has started.`));
      state.append(rows);
      row.append(name, el("td", "num", f.version), el("td", "", whereWords(f)), state);
      tbody.append(row);
    }
    table.append(thead, tbody);
    list.append(table);
  }

  function renderCatalogue() {
    add.replaceChildren(heading("Add a bundle", "fx-catalogue-h"));
    add.append(el("p", "hint", "The Foundation’s bundles, as this zone sees them. The zone fetches the bundle itself, checks it again and installs only bundles signed by a key it trusts."));
    if (!cat || !cat.ok || !cat.data) {
      add.append(el("p", "formmsg", cat && !cat.ok ? zoneMessage(cat) : "The catalogue could not be read."));
      return;
    }
    const entries = catFeatures();
    if (cat.data.installed_known === false) {
      add.append(el("p", "hint", "The zone does not show your player what it has installed, so this list cannot say what is already there or what can run."));
    }
    if (!entries.length) { add.append(el("p", "hint", "The Foundation offers no bundles yet.")); return; }
    const ul = el("ul", "fx-list");
    for (const e of entries) ul.append(catalogueItem(e));
    add.append(ul);
  }

  function catalogueItem(e) {
    const li = el("li", "fx-item");
    const main = el("div", "fx-item-main");
    const h = el("h3", "fx-item-name");
    const a = el("a", "", e.name || e.id);
    a.href = `/bundles/${encodeURIComponent(e.id)}/`;
    h.append(a, el("span", "fx-id", `${e.id} ${e.version}`));
    main.append(h);
    if (e.summary) main.append(el("p", "fx-line", e.summary));
    const why = el("div", "fx-why");
    let canAdd = !blocked;
    if (e.installed) {
      why.append(el("p", "fx-ok", e.installed === e.version ? "Installed" : `Version ${e.installed} is installed`));
      canAdd = false;
    } else if (e.runnable === false) {
      why.append(el("p", "fx-no", e.reason ? bundleTerms(e.reason) : "It cannot run in this zone."));
      const reasons = el("ul", "fx-reasons");
      for (const u of Array.isArray(e.unmet) ? e.unmet : []) reasons.append(el("li", "", unmetWords(u)));
      if (reasons.children.length) why.append(reasons);
      canAdd = false;
    } else if (e.runnable === null || e.runnable === undefined) {
      why.append(el("p", "fx-maybe", e.reason ? bundleTerms(e.reason) : "The zone does not say what it can run. It checks when you add it."));
    } else {
      why.append(el("p", "fx-ok", "Can run here"));
    }
    main.append(why);
    li.append(main);
    if (e.installed) {
      const f = feats.find((x) => x.id === e.id);
      if (f && cmpVersion(e.version, f.version) > 0) {
        const up = el("button", "btn btn-secondary btn-sm", `Update to ${e.version}`);
        up.type = "button";
        up.disabled = blocked;
        up.addEventListener("click", () => update(f));
        li.append(up);
      }
      return li;
    }
    const btn = el("button", "btn btn-secondary btn-sm", "Add");
    btn.type = "button";
    btn.disabled = !canAdd;
    btn.setAttribute("aria-label", `Add ${e.name || e.id}`);
    btn.addEventListener("click", () => wizard(e));
    li.append(btn);
    return li;
  }

  /** The settings form: a field per setting, grouped, advanced folded away, checked as typed, and
      one map for the map-bound settings, on the map of one of `mapArenas`. Edits `st.texts`. */
  function settingsForm(schema, st, holder, mapArenas, onEdit = () => {}) {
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
            const names = s.choice_names && typeof s.choice_names === "object" ? s.choice_names : {};
            const o = el("option", "", typeof names[c] === "string" ? names[c] : String(c));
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
    holder.append(grid);

    // The map: one canvas for every map-bound field, on the map of an arena the person picks.
    const canvas = doc.createElement("canvas");
    const mapNote = el("p", "hint fx-mapnote");
    const regionList = el("p", "hint fx-regions");
    const withMap = mapArenas.filter((a) => a && a.map);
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
        listenForPlacing(canvas, { onTile: (x, y) => {
          const m = maps.get(st.mapArena);
          if (!m || !active) return;
          const f = readForm(schema, st.texts, st.regions);
          st.texts[active.key] = clickText(active, st.texts[active.key], x, y, { regionAt: (tx, ty) => regionAt(m, tx, ty), values: f.values });
          const r2 = rows.get(active.key);
          if (r2) r2.input.value = st.texts[active.key];
          refresh();
          onEdit(); // a map click changes a value as typing does: say so, so a stale preview goes
        } });
        loadMap();
      }
    }

    async function loadMap() {
      const name = st.mapArena;
      if (!maps.has(name)) {
        mapNote.textContent = `Reading the map of ${name}…`;
        const { map: m, r } = await readMap((op, args) => ask(z.zone_id, op, args), name);
        if (!r) return;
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
      const shown = schema.filter((s) => f.shown.has(s.key));
      drawPlacement(canvas, maps.get(st.mapArena), shown, f.values, { active: active ? active.key : "" });
    }


    refresh();
    return { refresh };
  }


  // --- changing an installed feature

  function catEntry(id) {
    return catFeatures().find((e) => e && e.id === id) || null;
  }

  function rowActions(f) {
    const box = el("div", "fx-rowacts");
    const entry = catEntry(f.id);
    const mk = (words, label, fn) => {
      const b = el("button", "btn btn-text btn-sm", words);
      b.type = "button";
      b.disabled = blocked || Boolean(busy);
      b.setAttribute("aria-label", `${label} ${f.name || f.id}`);
      b.addEventListener("click", fn);
      box.append(b);
    };
    mk("Configure", "Configure", () => configure(f));
    if (lookOf(entry, f.version, f.look)) mk("Look", "Look of", () => lookPanel(f));
    if (entry && cmpVersion(entry.version, f.version) > 0) mk(`Update to ${entry.version}`, "Update", () => update(f));
    mk("Remove", "Remove", () => remove(f));
    return box;
  }

  function openManage(title) {
    refreshLook = null;
    manage.hidden = false;
    manage.replaceChildren(heading(title, "fx-manage-h"));
    const panel = el("div", "fx-add fx-panel");
    manage.append(panel);
    const h = manage.querySelector("h2");
    if (h && h.focus) { h.tabIndex = -1; h.focus(); }
    return panel;
  }

  function closeManage() {
    refreshLook = null;
    manage.hidden = true;
    manage.replaceChildren();
  }

  /** When the zone turns out to be blocked, an open Configure, Update, Remove, Look or Add panel can
      do nothing more: its controls go off (Cancel, Done, Back and Close stay) and it says why. */
  function lockPanels() {
    for (const panel of [manage.hidden ? null : manage, add.querySelector(".fx-add")]) {
      if (!panel || panel.querySelector(".fx-locked")) continue;
      for (const b of panel.querySelectorAll("button")) if (!["Cancel", "Done", "Back", "Close"].includes(b.textContent)) b.disabled = true;
      for (const i of [...panel.querySelectorAll("input"), ...panel.querySelectorAll("select"), ...panel.querySelectorAll("textarea")]) i.disabled = true;
      const note = el("p", "notice fx-blocked fx-locked", "The zone is now blocked, so this cannot go on. Its operator has to repair the zone on the server first.");
      const box = panel.querySelector(".fx-panel") || panel;
      box.append(note);
    }
  }

  /** Zone packs (website#360): the zone's own packs, each with Look when it has one. None when the
      zone has none, or when the site or the zone doesn't know list_zone_packs; any other refusal
      is said here. */
  function renderZonePacks() {
    zpSec.replaceChildren();
    zpSec.hidden = true;
    if (!packsR || zonePacksUnknown(packsR)) return;
    if (!packsR.ok) {
      zpSec.hidden = false;
      zpSec.append(heading("Zone packs", "fx-zonepacks-h"), el("p", "formmsg", zoneMessage(packsR)));
      return;
    }
    if (!zonePacks.length) return;
    zpSec.hidden = false;
    zpSec.append(heading("Zone packs", "fx-zonepacks-h"),
      el("p", "hint", "Packs the zone's own configuration offers every player, such as a HUD. Where a pack has a look, you can set it for the whole zone or one arena."));
    const table = el("table", "mz-table fx-table fx-zonepack-table");
    const tr = el("tr");
    ["Pack", "Version", "Players"].forEach((t) => tr.append(el("th", "", t)));
    const thead = el("thead");
    thead.append(tr);
    const tbody = el("tbody");
    for (const p of zonePacks) {
      const row = el("tr");
      row.dataset.packId = p.pack_id;
      const name = el("td");
      name.append(el("span", "fx-name", p.pack_id));
      if (p.look) {
        const box = el("div", "fx-rowacts");
        const b = el("button", "btn btn-text btn-sm", "Look");
        b.type = "button";
        b.disabled = blocked || Boolean(busy);
        b.setAttribute("aria-label", `Look of ${p.pack_id}`);
        // the pack as zonePacks holds it now: a write's entry replaces the one first listed
        b.addEventListener("click", () => zonePackLook(zonePacks.find((x) => x.pack_id === p.pack_id) || p));
        box.append(b);
        name.append(box);
      }
      row.append(name, el("td", "num", p.version), el("td", "", p.required ? "Required" : "Optional"));
      tbody.append(row);
    }
    table.append(thead, tbody);
    zpSec.append(table);
  }

  /** A zone pack's Look: the shared Look panel for the zone and each arena that exists, every look
      setting the staff's to set. Save… asks the zone (configure_zone_pack with `preview`) before
      Apply writes, and the panel then takes the values from the write's `pack` entry. A target
      where an installed bundle carries the same pack says that bundle's look applies there. */
  function zonePackLook(p) {
    if (!p.look) return;
    const panel = openManage(`Look of ${p.pack_id}`);
    const note = el("p", "notice fx-zonepack-note");
    note.hidden = true;
    panel.append(note);
    const targets = ["zone", ...arenas.map((a) => a && a.name).filter((n) => typeof n === "string" && n)];
    let fresh = null; // the pack entry the last write gave back
    const op = async (target, settings, more = {}) => {
      const r = await ask(z.zone_id, "configure_zone_pack", { pack_id: p.pack_id, target, settings, ...more });
      if (left()) return null;
      if (r && r.ok && !more.preview) {
        const entry = r.data && r.data.ok && r.data.ok.pack;
        fresh = entry && entry.pack_id === p.pack_id ? zonePacksOf({ ok: true, data: { ok: { packs: [entry] } } })[0] || null : null;
      }
      return r;
    };
    const { head } = showLookPanel(panel, {
      el, say, label: p.pack_id, look: p.look, rows: lookRows(p.look, { staff: true }),
      targets, values: p.settings, pickId: "fx-zonepack-target",
      check: (target, settings) => op(target, settings, { preview: true }),
      save: (target, settings) => op(target, settings),
      reread: async () => {
        if (!fresh) return null;
        const at = zonePacks.findIndex((x) => x.pack_id === p.pack_id);
        if (at >= 0) zonePacks[at] = fresh;
        p = fresh;
        fresh = null;
        return p.settings;
      },
      refused: (r) => {
        const code = zoneProblem(r && r.data && r.data.error)?.code;
        if (code === "no_such_pack") return "The zone no longer lists this pack. Open the Bundles tab again to see its packs now.";
        if (code === "forbidden") return "The zone does not let your player change this pack's look. Its staff list decides who may.";
        return installMessage(r, zoneMessage);
      },
      onClose: closeManage,
    });
    const pick = head.querySelector("#fx-zonepack-target");
    const showNote = () => {
      const words = packOverlap(p.pack_id, feats, pick ? pick.value : targets[0]);
      note.textContent = words;
      note.hidden = !words;
    };
    if (pick) pick.addEventListener("change", showNote);
    showNote();
    refreshLook = showNote; // list_features read again: the bundles carrying this pack may differ
  }

  async function reread() {
    const again = await ask(z.zone_id, "list_features");
    if (left()) return false;
    const fresh = await call(`/api/me/zones/${zid}/catalogue`);
    if (left()) return false;
    if (fresh.ok) cat = fresh;
    renderInstalled(again || { ok: true, data: { ok: { features: feats, blocked } } });
    if (!add.querySelector(".fx-add")) renderCatalogue(); // not in the middle of adding one
    return true;
  }

  /** A problem in a panel: the zone's words, its detail in lines, and what was changed. */
  function problemBox() {
    const node = el("div", "fx-problem");
    return {
      node,
      show(title, lines = [], outcome = "") {
        node.replaceChildren();
        if (!title) return;
        const p = el("p", "formmsg fx-fail", title);
        p.dataset.kind = "err";
        node.append(p);
        if (lines.length) { const ul = el("ul", "fx-reasons"); for (const l of lines) ul.append(el("li", "", l)); node.append(ul); }
        if (outcome) node.append(el("p", "fx-outcome", outcome));
      },
    };
  }

  /** The four stages as a list that fills in as the zone reports them. */
  function progressList() {
    const node = el("div", "checks fx-progress");
    const rows = new Map();
    for (const [key, words] of STAGES) {
      const d = el("details", "check check-wait");
      const sum = el("summary");
      sum.append(el("span", "ic", "·"), el("span", "name", words), el("span", "msg", "Waiting"));
      d.append(sum);
      node.append(d);
      rows.set(key, d);
    }
    let current = "";
    const mark = (key, cls, msg, icon) => {
      const d = rows.get(key);
      if (!d) return;
      d.className = `check ${cls}`;
      d.querySelector(".msg").textContent = msg;
      d.querySelector(".ic").textContent = icon;
    };
    return {
      node,
      get current() { return current; },
      stage(stg) {
        if (current) mark(current, "check-ok", "Done", "✓");
        current = stg;
        mark(stg, "check-run", "Working…", "…");
      },
      done() { for (const [key] of STAGES) mark(key, "check-ok", "Done", "✓"); },
      failed(at) { if (at) mark(at, "check-err", "Stopped here", "✕"); },
    };
  }

  function failTitle(r, at) {
    const words = (STAGES.find(([k]) => k === at) || [])[1];
    return `${words ? `Stopped at “${words}”: ` : ""}${installMessage(r, zoneMessage)}`;
  }

  /** Configure: the same form, filled in with what the target has now; Preview asks the zone what
      would change, Apply changes it and reloads only this feature's scripts. */
  function configure(f) {
    const entry = catEntry(f.id);
    const schema = schemaFor(entry, f.version); // the installed version's, from the catalogue
    const targets = targetsOf(f);
    const panel = openManage(`Configure ${f.name || f.id}`);
    let target = targets[0] || "zone";
    const head = el("div", "fx-step");
    const formBox = el("div", "fx-step");
    panel.append(head, formBox);
    if (targets.length > 1) {
      const lab = el("label", "fx-maplabel", "Settings for");
      lab.setAttribute("for", "fx-target");
      const wrap = el("span", "select-wrap");
      const pick = el("select", "select");
      pick.id = "fx-target";
      for (const t of targets) { const o = el("option", "", t); o.value = t; pick.append(o); }
      pick.value = target;
      pick.addEventListener("change", () => { target = pick.value; build(); });
      wrap.append(pick);
      const row = el("div", "fx-maphead");
      row.append(lab, wrap);
      head.append(row);
    }
    build();

    function build() {
      formBox.replaceChildren();
      const now = (f.settings && typeof f.settings === "object" && f.settings[target]) || {};
      formBox.append(el("p", "hint", `The settings ${targetWords(target)} has now. Change what you like, then preview: the zone says what would change before anything does.`));
      const st = { texts: {}, regions: null, mapArena: "" };
      let refresh = () => ({ errors: {}, shown: new Set() });
      let stale = () => {}; // set below, once the preview exists
      if (schema && schema.length) {
        st.texts = Object.fromEntries(schema.map((s) => [s.key, now[s.key] ?? defaultText(s)]));
        const mapArenas = arenas.filter((a) => touchedArenas(f, target).includes(a.name) || (target !== "zone" && a.name === target));
        ({ refresh } = settingsForm(schema, st, formBox, mapArenas.length ? mapArenas : arenas, () => stale()));
      } else {
        // The catalogue has another version's settings list, or none: the target's own keys as text.
        formBox.append(el("p", "hint", entry
          ? `The catalogue does not keep the settings list of ${f.version}, the version installed here. Its settings are shown as text, and the zone checks them.`
          : "This bundle is not in the catalogue, so its settings are shown as text. The zone checks them."));
        const form = el("form", "acct-form fx-form");
        const keys = Object.keys(now).sort(byteOrder);
        if (!keys.length) form.append(el("p", "hint", "Nothing is set here: every setting has its default."));
        for (const k of keys) {
          const row = el("div", "field fx-field");
          const id = `fx-set-${k}`;
          const lab = el("label", "", k);
          lab.setAttribute("for", id);
          const input = el("input");
          input.id = id;
          input.value = String(now[k]);
          input.addEventListener("input", () => { st.texts[k] = input.value; });
          st.texts[k] = String(now[k]);
          row.append(lab, input);
          form.append(row);
        }
        formBox.append(form);
      }

      const preview = el("div", "fx-preview");
      const problem = problemBox();
      const acts = el("div", "acts fx-acts");
      const msg = el("p", "formmsg");
      msg.setAttribute("role", "alert");
      const pv = el("button", "btn btn-primary", "Preview changes");
      pv.type = "button";
      const cancel = el("button", "btn btn-text", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", closeManage);
      acts.append(pv, cancel);
      formBox.append(msg, problem.node, acts, preview);
      // A preview is of the values asked about: changing the form clears it.
      stale = () => { if (preview.children.length) preview.replaceChildren(); };
      formBox.addEventListener("input", stale);
      formBox.addEventListener("change", stale);

      pv.addEventListener("click", async () => {
        const form = refresh();
        const bad = Object.keys(form.errors || {});
        if (bad.length) { msg.textContent = `Fix ${plural(bad.length, "setting")} marked above first.`; msg.dataset.kind = "err"; return; }
        const settings = configureArgs(now, st.texts, schema || []);
        if (!Object.keys(settings).length) { msg.textContent = "Nothing is changed yet."; msg.dataset.kind = "info"; return; }
        msg.textContent = "";
        problem.show("");
        pv.disabled = true;
        say(msg, "Asking the zone what would change…", "info");
        const args = { id: f.id, target, settings };
        const r = await ask(z.zone_id, "configure_feature", { ...args, preview: true });
        pv.disabled = false;
        if (left() || !r) return;
        say(msg, "");
        if (!r.ok) {
          const p = zoneProblem(r.data && r.data.error);
          problem.show(zoneMessage(r), problemLines(p), "Nothing was changed: this was a preview.");
          return;
        }
        showPreview(args, (r.data.ok && r.data.ok.changes) || []);
      });

      function showPreview(args, changes) {
        preview.replaceChildren(el("h3", "h3", "What would change"));
        const rows = changeRows(changes, schema || []);
        if (!rows.length) { preview.append(el("p", "hint", "The zone says nothing would change.")); return; }
        const table = el("table", "mz-table fx-diff");
        const tr = el("tr");
        ["Setting", "Now", "After"].forEach((t) => tr.append(el("th", "", t)));
        const thead = el("thead");
        thead.append(tr);
        const tbody = el("tbody");
        for (const c of rows) {
          const row = el("tr");
          const k = el("td");
          k.append(el("span", "fx-name", c.label));
          if (c.label !== c.key) k.append(el("span", "fx-id", c.key));
          row.append(k, el("td", "fx-old", c.old), el("td", "fx-new", c.new));
          tbody.append(row);
        }
        table.append(thead, tbody);
        const touched = touchedArenas(f, target);
        preview.append(table, el("p", "", touched.length
          ? `Applying reloads only ${f.name || f.id} in ${touched.join(", ")}. Players stay in the game; nothing else restarts.`
          : "No arena it runs in is running now, so nothing reloads; the new settings apply when they start."));
        const apply = el("button", "btn btn-primary", "Apply");
        apply.type = "button";
        const pacts = el("div", "acts fx-acts");
        pacts.append(apply);
        preview.append(pacts);
        apply.addEventListener("click", async () => {
          apply.disabled = true;
          pv.disabled = true;
          acts.hidden = true;
          pacts.hidden = true;
          problem.show("");
          say(msg, "Applying…", "info");
          const r = await ask(z.zone_id, "configure_feature", args);
          if (left() || !r) return;
          say(msg, "");
          if (!r.ok) {
            const e = r.data && r.data.error;
            const p = zoneProblem(e);
            problem.show(failTitle(r, p && p.stage), problemLines(p), outcomeWords(e ?? r.error));
            acts.hidden = false;
            pv.disabled = false;
            await reread();
            return;
          }
          preview.replaceChildren(el("p", "fx-done", `Applied. ${touched.length ? `${f.name || f.id} reloaded in ${touched.join(", ")}.` : "The new settings apply when its arenas start."}`));
          const done = el("button", "btn btn-primary", "Done");
          done.type = "button";
          done.addEventListener("click", closeManage);
          const dacts = el("div", "acts fx-acts");
          dacts.append(done);
          preview.append(dacts);
          if (await reread()) {
            const nf = feats.find((x) => x.id === f.id);
            if (nf) f = nf;
          }
        });
      }
    }
  }

  /** Look: the shared Look panel (showLookPanel) for the feature's targets, every look setting the
      staff's to set. Save… asks the zone (configure_feature with `preview`) before Apply writes, and
      a write reads the installed features again. */
  function lookPanel(f) {
    const look = lookOf(catEntry(f.id), f.version, f.look);
    if (!look) return;
    const label = f.name || f.id;
    const panel = openManage(`Look of ${label}`);
    const op = async (target, settings, more = {}) => {
      const r = await ask(z.zone_id, "configure_feature", { id: f.id, target, settings, ...more });
      return left() ? null : r;
    };
    showLookPanel(panel, {
      el, say, label, look, rows: lookRows(look, { staff: true }),
      targets: targetsOf(f), values: f.settings,
      check: (target, settings) => op(target, settings, { preview: true }),
      save: (target, settings) => op(target, settings),
      reread: async () => {
        if (!(await reread())) return null;
        const nf = feats.find((x) => x.id === f.id);
        if (!nf) return null;
        f = nf;
        return f.settings && typeof f.settings === "object" ? f.settings : {};
      },
      refused: (r) => installMessage(r, zoneMessage),
      onClose: closeManage,
    });
  }

  /** Update: what is new, what happens to the settings, then the zone's progress. The old version runs
      until the new one has started everywhere. */
  function update(f) {
    const entry = catEntry(f.id);
    if (!entry) return;
    const from = f.version, to = entry.version;
    const schema = schemaFor(entry, entry.version) || [];
    const panel = openManage(`Update ${f.name || f.id} to ${to}`);
    const step = el("div", "fx-step");
    panel.append(step);

    step.append(el("h3", "h3", "What is new"));
    const log = changelogSince(entry.changelog, from, to);
    const blocks = changelogBlocks(log);
    if (blocks.length) {
      const box = el("div", "fx-changelog");
      let list = null;
      for (const b of blocks) {
        if (b.kind === "li") {
          if (!list) { list = el("ul", "fx-changes"); box.append(list); }
          list.append(el("li", "", b.text));
          continue;
        }
        list = null;
        box.append(el(b.kind === "h" ? "h4" : "p", b.kind === "h" ? "fx-sub" : "", b.text));
      }
      step.append(box);
    } else step.append(el("p", "hint", "It has no changelog."));

    step.append(el("h3", "h3", "Your settings"));
    const targets = targetsOf(f);
    const migrated = {};
    const after = {};
    for (const t of targets) {
      const m = migrateSettings(f.settings && f.settings[t], entry.migrate, from, to);
      migrated[t] = m;
      after[t] = m.texts;
    }
    const lines = migrationLines(migrated, schema);
    if (lines.length) {
      const ul = el("ul", "fx-reasons fx-migrate");
      for (const l of lines) ul.append(el("li", "", l));
      step.append(ul);
    } else step.append(el("p", "", "They carry over as they are: no setting is renamed or dropped."));

    // Every setting of the new version, and what it will be here; with the installed version's list,
    // what is new, changed or removed since.
    const needs = new Map(); // key → setting that has no valid value after migrating
    const oldSchema = schemaFor(entry, from);
    const diff = oldSchema ? settingsDiff(oldSchema, schema, entry.migrate, from, to) : null;
    const mark = new Map((diff || []).map((d) => [d.key, d]));
    if (!oldSchema && schema.length) step.append(el("p", "hint", `The catalogue does not keep the settings list of ${from}, so this cannot mark what is new in ${to}.`));
    if (schema.length || (diff && diff.some((d) => d.status === "removed"))) {
      const table = el("table", "mz-table fx-diff fx-after");
      const tr = el("tr");
      ["Setting", `In ${to}`].forEach((t) => tr.append(el("th", "", t)));
      const thead = el("thead");
      thead.append(tr);
      const tbody = el("tbody");
      for (const s of schema) {
        const words = el("td");
        const d = mark.get(s.key);
        if (d && d.status !== "same") words.append(el("div", `fx-mark fx-mark-${d.status}`, diffWords(d)));
        for (const l of afterLines(s, targets, after)) words.append(el("div", "fx-afterline", l));
        const row = el("tr");
        const k = el("td");
        k.append(el("span", "fx-name", s.label || s.key), el("span", "fx-id", s.key));
        row.append(k, words);
        tbody.append(row);
        if (targets.some((t) => needsValue(s, (after[t] || {})[s.key]))) needs.set(s.key, s);
      }
      for (const d of (diff || []).filter((x) => x.status === "removed")) {
        const row = el("tr", "fx-removed");
        const k = el("td");
        k.append(el("span", "fx-name", d.label), el("span", "fx-id", d.key));
        const w = el("td");
        w.append(el("div", "fx-mark fx-mark-removed", `Removed in ${to}`));
        row.append(k, w);
        tbody.append(row);
      }
      table.append(thead, tbody);
      step.append(table);
    }
    const extra = {};
    if (needs.size) {
      step.append(el("p", "", `Give ${needs.size === 1 ? "this setting a value" : "these settings values"} for ${to}. ${targets.length > 1
        ? `What you give here is set in every arena it runs in (${targets.join(", ")}), replacing what each has now.`
        : "It replaces what is set now."}`));
      const form = el("form", "acct-form fx-form");
      for (const s of needs.values()) {
        const row = el("div", "field fx-field");
        const id = `fx-up-${s.key}`;
        const lab = el("label", "", s.label || s.key);
        lab.setAttribute("for", id);
        const input = el("input");
        input.id = id;
        const m = el("p", "fieldmsg");
        input.addEventListener("input", () => {
          extra[s.key] = input.value;
          const t = input.value.trim();
          m.textContent = t === "" ? "Needs a value." : parseSetting(s, t).error || "";
        });
        row.append(lab, input);
        if (s.help) row.append(el("p", "hint", s.help));
        row.append(m);
        form.append(row);
      }
      step.append(form);
    }

    step.append(el("p", "hint fx-keeps", `${from} keeps running until ${to} has started in every arena. If anything fails, the zone puts ${from} back. Saved data, money and items are not touched.`));
    const progress = progressList();
    progress.node.hidden = true;
    const problem = problemBox();
    const msg = el("p", "acct-state fx-checkmsg");
    msg.setAttribute("role", "status");
    const result = el("div", "fx-result");
    const acts = el("div", "acts fx-acts");
    const go = el("button", "btn btn-primary", `Update to ${to}`);
    go.type = "button";
    const cancel = el("button", "btn btn-text", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", closeManage);
    acts.append(go, cancel);
    step.append(msg, progress.node, problem.node, result, acts);

    go.addEventListener("click", async () => {
      const missing = [...needs.values()].filter((s) => String(extra[s.key] ?? "").trim() === "" || parseSetting(s, String(extra[s.key]).trim()).error);
      if (missing.length) {
        say(msg, `Give ${missing.map((s) => s.label || s.key).join(", ")} a value first.`, "err");
        return;
      }
      const args = { id: f.id, version: to };
      const settings = Object.fromEntries([...needs.keys()].map((k) => [k, String(extra[k]).trim()]));
      if (Object.keys(settings).length) args.settings = settings;
      acts.hidden = true;
      problem.show("");
      progress.node.hidden = false;
      say(msg, `Updating… ${from} is running until ${to} has started.`, "info");
      busy = f.id;
      renderInstalled({ ok: true, data: { ok: { features: feats, blocked } } });
      const r = await streamOp(ctx.fetchImpl, `/api/me/zones/${zid}/ops`, { op: "update_feature", args }, (stg) => progress.stage(stg));
      busy = "";
      if (left() || ctx.common(r)) return;
      if (r.ok) {
        progress.done();
        say(msg, `${f.name || f.id} ${to} is running.`, "ok");
        const ml = migrationLines(r.data && r.data.migrated, schema);
        if (ml.length) {
          result.append(el("p", "", "The zone moved your settings:"));
          const ul = el("ul", "fx-reasons");
          for (const l of ml) ul.append(el("li", "", l));
          result.append(ul);
        }
        acts.replaceChildren();
        const done = el("button", "btn btn-primary", "Done");
        done.type = "button";
        done.addEventListener("click", closeManage);
        acts.append(done);
        acts.hidden = false;
        await reread();
        return;
      }
      const e = r.data && r.data.error;
      const p = zoneProblem(e);
      const at = (p && p.stage) || progress.current;
      progress.failed(at);
      say(msg, "");
      const out = outcomeWords(e ?? r.error);
      problem.show(failTitle(r, at), problemLines(p), p && p.rolled_back === true ? `${out} ${from} is running as before.` : out);
      acts.hidden = false;
      go.textContent = "Try the update again";
      await reread();
    });
  }

  /** Remove: what stops and what is kept; the id typed to confirm; deleting saved data a second yes. */
  function remove(f) {
    const panel = openManage(`Remove ${f.name || f.id}`);
    const step = el("div", "fx-step");
    panel.append(step);
    const ul = el("ul", "fx-reasons fx-remove");
    for (const l of removeLines(f)) ul.append(el("li", "", l));
    step.append(ul);

    const form = el("form", "acct-form fx-form");
    form.setAttribute("novalidate", "");
    form.addEventListener("submit", (ev) => ev.preventDefault?.());
    const row = el("div", "field fx-field");
    const lab = el("label", "", "Type its id to confirm");
    lab.setAttribute("for", "fx-remove-id");
    const typed = el("input");
    typed.id = "fx-remove-id";
    typed.setAttribute("autocomplete", "off");
    typed.setAttribute("spellcheck", "false");
    typed.setAttribute("placeholder", f.id);
    row.append(lab, typed, el("p", "hint", `Its id is ${f.id}.`));
    form.append(row);

    const del = el("input");
    del.type = "checkbox";
    del.id = "fx-remove-data";
    const delLab = el("label", "fopt fx-checkline");
    delLab.append(del, el("span", "box"), el("span", "", "Also delete its saved data"));
    const warn = el("div", "fx-danger-box");
    warn.hidden = true;
    const sure = el("input");
    sure.type = "checkbox";
    sure.id = "fx-remove-sure";
    const sureLab = el("label", "fopt fx-checkline");
    sureLab.append(sure, el("span", "box"), el("span", "", "Yes, delete its saved data for good"));
    warn.append(el("p", "", `What ${f.name || f.id} saved in this zone is deleted and cannot be brought back. Adding it again starts from nothing. Money and items players hold are still not touched.`), sureLab);
    if (f.module) form.append(delLab, warn);
    step.append(form);

    const problem = problemBox();
    const msg = el("p", "formmsg");
    msg.setAttribute("role", "alert");
    const acts = el("div", "acts fx-acts");
    const go = el("button", "btn fx-danger", "Remove");
    go.type = "button";
    const cancel = el("button", "btn btn-text", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", closeManage);
    acts.append(go, cancel);
    step.append(msg, problem.node, acts);

    const state = () => removeArgs(f.id, { typed: typed.value, deleteData: del.checked, sure: sure.checked });
    const sync = () => {
      warn.hidden = !del.checked;
      if (!del.checked) sure.checked = false;
      go.disabled = Boolean(state().error);
      go.textContent = del.checked ? "Remove and delete its data" : "Remove";
    };
    typed.addEventListener("input", sync);
    del.addEventListener("change", sync);
    sure.addEventListener("change", sync);
    sync();

    go.addEventListener("click", async () => {
      const a = state();
      if (a.error) { msg.textContent = a.error; msg.dataset.kind = "err"; return; }
      msg.textContent = "";
      problem.show("");
      acts.hidden = true;
      say(msg, "Removing…", "info");
      const r = await ask(z.zone_id, "remove_feature", a.args);
      if (left() || !r) return;
      say(msg, "");
      if (!r.ok) {
        const e = r.data && r.data.error;
        const p = zoneProblem(e);
        problem.show(installMessage(r, zoneMessage), problemLines(p), outcomeWords(e ?? r.error));
        acts.hidden = false;
        await reread();
        return;
      }
      const gone = r.data.ok || {};
      step.replaceChildren(el("p", "fx-done", `${f.name || f.id} is removed. ${gone.data_deleted ? "Its saved data was deleted." : "Its saved data is kept, so adding it again finds it."}`));
      const done = el("button", "btn btn-primary", "Done");
      done.type = "button";
      done.addEventListener("click", closeManage);
      const dacts = el("div", "acts fx-acts");
      dacts.append(done);
      step.append(dacts);
      await reread();
    });
  }

  // --- adding one

  function wizard(entry) {
    const schema = schemaFor(entry, entry.version) || [];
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
      const more = el("a", "link", "Its page on the Bundles list");
      more.href = `/bundles/${encodeURIComponent(entry.id)}/`;
      const p = el("p", "fx-more");
      p.append(more);
      stage.append(p);
      nav(false, () => show(2));
    }

    function stepSettings() {
      stage.append(el("h3", "h3", "Settings"));
      if (!schema.length) {
        stage.append(el("p", "hint", "This bundle has no settings."));
        nav(true, () => show(3));
        return;
      }
      stage.append(el("p", "hint", "Checked as you type. The zone checks them again before it installs."));
      const { refresh } = settingsForm(schema, st, stage, arenas);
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
        words.append(el("b", "", title), el("span", "fx-optnote", input.disabled ? "This bundle does not run this way." : text));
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
      row("Bundle", `${entry.name || entry.id} ${entry.version}`);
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
          // Done: back to the tab, where the installed list (read again below) has it.
          done.addEventListener("click", () => {
            renderCatalogue();
            const h = inst.querySelector("h2");
            if (h) { h.setAttribute("tabindex", "-1"); h.focus?.(); h.scrollIntoView?.({ block: "start" }); }
          });
          acts.append(done);
          acts.hidden = false;
          await whereItRuns(f);
          if (left()) return;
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

      /** Under "It runs in": Edit (its settings, on this tab), Play in each arena it runs in where
          the arena directory has a join link (http or https only), and the zone's arenas page. */
      async function whereItRuns(f) {
        const name = entry.name || entry.id;
        const links = el("p", "acts fx-where");
        const edit = el("a", "btn btn-secondary btn-sm", `Edit ${name}`);
        edit.href = routeHash({ zone: z.zone_id, tab: "features", manage: entry.id });
        links.append(edit);
        const dir = await call(directoryPath({ zone: z.zone_id }));
        if (left()) return;
        const runsIn = f && f.scope !== "zone" && Array.isArray(f.arenas) ? new Set(f.arenas) : null;
        const open = dir && dir.ok && dir.data && Array.isArray(dir.data.arenas) ? dir.data.arenas : [];
        for (const a of open.filter((x) => x && typeof x.arena === "string" && (!runsIn || runsIn.has(x.arena))).slice(0, 3)) {
          const join = joinHref(a.join);
          if (!join) continue;
          const play = el("a", "btn btn-primary btn-sm", `Play ${a.arena}`);
          play.href = join;
          play.setAttribute("rel", "noopener");
          links.append(play);
        }
        const page = el("a", "btn btn-text btn-sm", "The zone's arenas");
        page.href = `/arenas/?${new URLSearchParams({ zone: z.zone_id })}`;
        links.append(page);
        result.append(links);
      }

      check();
    }

    show(1);
  }
}

