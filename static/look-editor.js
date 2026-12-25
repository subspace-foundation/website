/* The Look editor (website#208): how a feature's pack looks in an arena, as its look settings
   (spec pack-format, "Look settings") let an arena's owner, a co-moderator or the zone's staff
   set it. My zones → Owned arenas → the arena → Bundles shows it for an owner
   (zone-owner-features.js), and the Bundles tab for the zone's staff (zone-features.js).

   A pack's look is `{settings, variants}`, from the zone's own feature entry when it sends one
   (zone-link 0.18.0, "Look settings") and else from the catalogue (features.json `look`, #207). Each
   setting is the feature setting `look.<key>`, its value in pack-format's text form ("Look
   values"). An owner may set those the bundle's `[owner] settings` names, within their limits, and
   text only while the zone's `OwnerLookText` is on; the rest show locked, "Set by the zone".

   Controls by type, grouped by the setting's `group`: variants and choices as cards, colours as a
   swatch with a hex box (a palette as swatches), `per_team` values a row of teams, text with its
   byte count and tokens, numbers as sliders, bools as switches, an anchor as a 3×3 grid with its
   offsets. A setting's `show_if` hides it while the other setting's value differs. A drawn sketch
   beside them follows the values (phase 1: no game client).

   Save… shows what would change. It asks the zone first: for staff configure_feature `preview`,
   for an owner set_arena_feature_settings `dry_run` (zone-link 0.30.0, website#508), whose refused
   keys land on their controls beside the changes that would still apply. A zone too old for a dry
   run answers `bad_request`, and the review is then the editor's own checks, the same rules as
   pack-format's `read_look_value` and `[owner]`'s narrowing. Apply writes;
   "Reset to the zone's look" sends `null` for each value the arena has of its own, and each row
   whose arena has a value of its own has "Use the zone's look", sending `null` for that one key
   alone (website#446); a row with none shows where its value comes from — the zone's or the
   pack's default. A refusal shows on its control. Text from a zone, a pack or the catalogue is
   only ever set as textContent. */

import { layoutCards } from "./layout-picker.js";

const lower = (s) => String(s).toLowerCase();
const HEX = /^#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?$/;
const INTEGER = /^-?(?:0|[1-9][0-9]*)$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f{}]/;
const TYPES = new Set(["color", "text", "int", "number", "bool", "choice", "variant", "anchor", "scale", "volume"]);
const bytes = (s) => new TextEncoder().encode(String(s)).length;

/** The prefix of a look setting's key among a feature's settings. */
export const LOOK = "look.";
/** The nine anchors, as the 3×3 grid lays them out, with their names. */
export const ANCHORS = [
  ["tl", "Top left"], ["tc", "Top centre"], ["tr", "Top right"],
  ["ml", "Middle left"], ["mc", "Centre"], ["mr", "Middle right"],
  ["bl", "Bottom left"], ["bc", "Bottom centre"], ["br", "Bottom right"],
];

/* ------------------------------------------------------------ the look */

/** A look as `{settings, variants}` when it is one (settings a non-empty list), else null. */
function asLook(l) {
  if (!l || typeof l !== "object" || !Array.isArray(l.settings) || !l.settings.length) return null;
  const settings = l.settings.filter((s) => s && typeof s.key === "string" && TYPES.has(s.type));
  if (!settings.length) return null;
  const variants = Array.isArray(l.variants) ? l.variants.filter((v) => v && typeof v.set === "string" && typeof v.id === "string") : [];
  return { settings, variants };
}

/** The look of an installed feature: the zone's (`zoneLook`, the installed pack's own) when it sends
    one, else the catalogue's for that version. Null when its pack has none. */
export function lookOf(entry, version, zoneLook = null) {
  const own = asLook(zoneLook);
  if (own) return own;
  if (!entry) return null;
  const v = entry.version === version ? entry : entry.versions && typeof entry.versions === "object" ? entry.versions[version] : null;
  return asLook(v && v.look);
}

/* ------------------------------------------------------------ values */

function scalar(s, variants, v) {
  switch (s.type) {
    case "color": {
      if (typeof v !== "string" || !HEX.test(v)) return undefined;
      const c = v.toUpperCase();
      return !Array.isArray(s.palette) || s.palette.map((p) => String(p).toUpperCase()).includes(c) ? c : undefined;
    }
    case "text": {
      if (typeof v !== "string" || bytes(v) > (s.max ?? 32)) return undefined;
      let plain = v;
      for (const t of s.tokens || []) plain = plain.split(`{${t}}`).join(" ");
      return CONTROL.test(plain) ? undefined : v;
    }
    case "int": {
      const step = s.step ?? 1, min = s.min ?? -2147483648, max = s.max ?? 2147483647;
      return Number.isInteger(v) && v >= min && v <= max && (v - min) % step === 0 ? v : undefined;
    }
    case "number": case "scale": {
      const places = s.type === "number" ? 6 : 2;
      const [min, max] = s.type === "number" ? [s.min ?? -1e9, s.max ?? 1e9] : [s.min ?? 0.5, s.max ?? 2];
      return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e9 && Number(v.toFixed(places)) === v && v >= min && v <= max ? v : undefined;
    }
    case "volume": return Number.isInteger(v) && v >= 0 && v <= 100 ? v : undefined;
    case "bool": return typeof v === "boolean" ? v : undefined;
    case "choice": return (s.choices || []).some((c) => c && c.id === v) ? v : undefined;
    case "variant": return variants.some((x) => x.set === s.from && x.id === v) ? v : undefined;
    case "anchor": {
      if (!v || typeof v !== "object") return undefined;
      const a = v.anchor, dx = v.dx ?? 0, dy = v.dy ?? 0;
      return typeof a === "string" && /^[tmb][lcr]$/.test(a) && [dx, dy].every((n) => Number.isInteger(n) && Math.abs(n) <= 200)
        ? { anchor: a, dx, dy } : undefined;
    }
    default: return undefined;
  }
}

/** Reads a look value from its text form, as pack-format's `read_look_value` does: the value, or
    null when the text is not one (a reader then uses the default). */
export function readLookValue(s, variants, text) {
  const parse = (t) => {
    let v = t;
    if (s.type === "bool") v = { 0: false, 1: true }[t];
    else if ((s.type === "int" || s.type === "volume") && INTEGER.test(t)) v = Number(t);
    else if (s.type === "number" && t.length <= 16 && /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$/.test(t)) v = Number(t);
    else if (s.type === "scale" && /^[0-9]+(?:\.[0-9]{1,2})?$/.test(t)) v = Number(t);
    else if (s.type === "anchor") {
      const parts = t.split(",");
      if (parts.length === 1) v = { anchor: t };
      else if (parts.length === 3 && parts.slice(1).every((n) => INTEGER.test(n))) v = { anchor: parts[0], dx: Number(parts[1]), dy: Number(parts[2]) };
    }
    return scalar(s, variants, v);
  };
  if (typeof text !== "string" || bytes(text) > 135) return null;
  if (!s.per_team) { const v = parse(text); return v === undefined ? null : v; }
  const values = text.split(";").map(parse);
  return values.length === s.per_team && !values.includes(undefined) ? values : null;
}

/** A value's text form as a writer writes it: colours upper-case, an anchor alone when both
    offsets are 0, a number with no trailing zeros, a `per_team` value its teams' joined by `;`. */
export function lookText(s, value) {
  const one = (v) => {
    switch (s.type) {
      case "color": return String(v).toUpperCase();
      case "bool": return v ? "1" : "0";
      case "number": case "scale": return Number(v).toFixed(s.type === "number" ? 6 : 2).replace(/\.?0+$/, "");
      case "anchor": return v.dx || v.dy ? `${v.anchor},${v.dx || 0},${v.dy || 0}` : v.anchor;
      default: return String(v);
    }
  };
  return s.per_team ? value.map(one).join(";") : one(value);
}

/** A setting's default as a value (a `per_team` one as a list of its teams'). */
export function defaultOf(s) {
  if (s.per_team) return Array.isArray(s.default) ? s.default.slice() : Array.from({ length: s.per_team }, () => s.default);
  return s.default;
}

/** A setting's value in words, for the review and a locked row. */
export function lookWords(s, variants, value) {
  if (value === null || value === undefined) return "";
  if (s.per_team) return value.map((v) => lookWords({ ...s, per_team: null }, variants, v)).join(", ");
  switch (s.type) {
    case "bool": return value ? "On" : "Off";
    case "choice": return ((s.choices || []).find((c) => c.id === value) || {}).name || value;
    case "variant": return (variants.find((v) => v.set === s.from && v.id === value) || {}).name || value;
    case "anchor": {
      const name = (ANCHORS.find(([a]) => a === value.anchor) || [])[1] || value.anchor;
      return value.dx || value.dy ? `${name}, moved ${value.dx || 0} across and ${value.dy || 0} down` : name;
    }
    case "scale": return `${Math.round(value * 100)}%`;
    case "volume": return `${value}%`;
    case "text": return `“${value}”`;
    default: return s.unit ? `${lookText({ ...s, per_team: null }, value)} ${s.unit}` : lookText({ ...s, per_team: null }, value);
  }
}

/* ------------------------------------------------------------ who may set what */

/** `[owner] settings`' limits of the look settings, by lower-case key (without `look.`). */
export function ownerLookLimits(owner) {
  const out = new Map();
  const set = owner && owner.settings && typeof owner.settings === "object" ? owner.settings : {};
  for (const [k, v] of Object.entries(set)) {
    if (lower(k).startsWith(LOOK)) out.set(lower(k).slice(LOOK.length), v && typeof v === "object" ? v : {});
  }
  return out;
}

/** The editor's rows: each look setting with whether it is `locked` (and the `reason`), and the
    `narrow` limits an owner sets it within ({min, max} for numbers, {choices} for cards). For staff
    (`owner` null) nothing is locked or narrowed. `ownerLookText` is the zone's `OwnerLookText`
    ("off" locks an owner's text settings). */
export function lookRows(look, { owner = null, staff = false, ownerLookText = "on" } = {}) {
  if (!look) return [];
  const limits = ownerLookLimits(owner);
  return look.settings.map((s) => {
    if (staff) return { s, locked: false, reason: "", narrow: {} };
    const lim = limits.get(lower(s.key));
    if (!lim) return { s, locked: true, reason: "The bundle's publisher leaves this to the zone.", narrow: {} };
    if (s.type === "text" && lower(ownerLookText) === "off") return { s, locked: true, reason: "The zone's operator doesn't let owners change text.", narrow: {} };
    const narrow = {};
    if (["int", "number", "scale"].includes(s.type)) {
      if (typeof lim.min === "number") narrow.min = lim.min;
      if (typeof lim.max === "number") narrow.max = lim.max;
    }
    if (["choice", "variant"].includes(s.type) && Array.isArray(lim.choices)) narrow.choices = lim.choices.map(lower);
    return { s, locked: false, reason: "", narrow };
  });
}

/** The ids a card setting offers, narrowed: [{id, name, description, preview, thumb}]. */
export function cardsOf(s, variants, narrow = {}) {
  const all = s.type === "variant"
    ? variants.filter((v) => v.set === s.from).map((v) => ({ id: v.id, name: v.name || v.id, description: v.description || "", preview: typeof v.preview === "string" ? v.preview : "", thumb: typeof v.thumb === "string" ? v.thumb : "" }))
    : (s.choices || []).map((c) => ({ id: c.id, name: c.name || c.id, description: "", preview: "", thumb: "" }));
  return narrow.choices ? all.filter((c) => narrow.choices.includes(lower(c.id))) : all;
}

const INT_MIN = -2147483648, INT_MAX = 2147483647;

/** The values an owner (or staff, with no `narrow`) may give a number setting: { lo, hi }. A
    `volume` is always 0–100: `[owner]` takes `min` and `max` only for `int`, `number` and `scale`
    (feature-bundle, Owner), so it never narrows one. */
export function numberRange(s, narrow = {}) {
  if (s.type === "volume") return { lo: 0, hi: 100 };
  const own = s.type === "scale" ? [0.5, 2] : [-Infinity, Infinity];
  return { lo: Math.max(s.min ?? own[0], narrow.min ?? -Infinity), hi: Math.min(s.max ?? own[1], narrow.max ?? Infinity) };
}

/** A slider's { lo, hi, step } for a number setting, or null for a box. An `int` takes whole
    `step`s counted from its own `min` (pack-format), so its slider runs from the first to the last
    such value within the range, wherever `[owner]` puts the ends; with none there, a box. */
export function sliderRange(s, narrow = {}) {
  let { lo, hi } = numberRange(s, narrow);
  const step = s.type === "scale" ? 0.05 : s.type === "volume" ? 1 : s.step ?? (s.type === "int" ? 1 : 0);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(step > 0)) return null;
  if (s.type === "int") {
    const base = s.min ?? INT_MIN;
    lo = Math.max(lo, INT_MIN); hi = Math.min(hi, INT_MAX);
    lo = base + Math.ceil((lo - base) / step) * step;
    hi = base + Math.floor((hi - base) / step) * step;
  }
  if (lo > hi || (hi - lo) / step > 2000) return null;
  return { lo, hi, step };
}

/** What is wrong with `value` for setting `s` (within `narrow`), or "": in words for the owner. */
export function lookProblem(s, variants, value, narrow = {}) {
  if (s.per_team) {
    if (!Array.isArray(value) || value.length !== s.per_team) return `One value for each of the ${s.per_team} teams.`;
    for (let i = 0; i < value.length; i++) {
      const p = lookProblem({ ...s, per_team: null }, variants, value[i], narrow);
      if (p) return s.per_team > 1 ? `Team ${i + 1}: ${p}` : p;
    }
    return "";
  }
  const ok = scalar(s, variants, value) !== undefined;
  const unit = s.unit ? ` ${s.unit}` : "";
  switch (s.type) {
    case "color":
      if (typeof value !== "string" || !HEX.test(value)) return "A colour as # and six hex digits, like #46E0EE.";
      return ok ? "" : "One of the pack's colours only.";
    case "text": {
      if (typeof value !== "string") return "Text only.";
      const n = bytes(value), max = s.max ?? 32;
      if (n > max) return `At most ${max} bytes; this is ${n}.`;
      if (!ok) {
        const toks = (s.tokens || []).map((t) => `{${t}}`);
        return toks.length ? `One line, with braces only in ${toks.join(" and ")}.` : "One line, with no braces or special characters.";
      }
      return "";
    }
    case "int": case "number": case "scale": case "volume": {
      const { lo, hi } = numberRange(s, narrow);
      const kind = s.type === "number" || s.type === "scale" ? "A number" : "A whole number";
      const steps = s.type === "int" && (s.step ?? 1) > 1 ? `, in steps of ${s.step} from ${s.min ?? INT_MIN}` : "";
      const range = Number.isFinite(lo) && Number.isFinite(hi) ? ` from ${lo} to ${hi}${unit}${steps}` : "";
      if (typeof value !== "number" || !Number.isFinite(value)) return `${kind}${range}.`;
      if (!ok || value < lo || value > hi) {
        if (ok && (value < lo || value > hi) && (narrow.min !== undefined || narrow.max !== undefined)) return `The zone lets owners set${range}.`;
        if (s.type === "int" && (s.step ?? 1) > 1 && value >= lo && value <= hi) return `In steps of ${s.step}${unit} from ${s.min ?? INT_MIN}.`;
        return `${kind}${range}.`;
      }
      return "";
    }
    case "bool": return ok ? "" : "On or off.";
    case "choice": case "variant": {
      if (!ok) return "One of the cards.";
      return narrow.choices && !narrow.choices.includes(lower(value)) ? "The zone doesn't let owners pick this one." : "";
    }
    case "anchor": return ok ? "" : "A place on the grid, moved at most 200 either way.";
    default: return "";
  }
}

/** Whether a row shows, by its setting's `show_if` and the `values` now (key → value). */
export function shown(s, values) {
  const c = s.show_if;
  if (!c || typeof c.key !== "string") return true;
  if (!(c.key in values)) return true;
  return values[c.key] === c.equals;
}

/** The arena's own look values (`look.<key>` among `settings`, key → text), by setting key. */
export function ownTexts(look, settings) {
  const out = {};
  if (!look) return out;
  const by = new Map(Object.entries(settings && typeof settings === "object" ? settings : {}).map(([k, v]) => [lower(k), v]));
  for (const s of look.settings) {
    const v = by.get(lower(LOOK + s.key));
    if (v !== null && v !== undefined) out[s.key] = String(v);
  }
  return out;
}

/** The value each setting starts at: the arena's own when it reads, else `fallback`'s (for staff
    the zone's), else the default. */
export function startValues(look, own = {}, fallback = {}) {
  const out = {};
  for (const s of look.settings) {
    const a = s.key in own ? readLookValue(s, look.variants, own[s.key]) : null;
    const b = a === null && s.key in fallback ? readLookValue(s, look.variants, fallback[s.key]) : null;
    out[s.key] = a !== null ? a : b !== null ? b : defaultOf(s);
  }
  return out;
}

/** The `settings` to send for the edits (key → value, or null to take the arena's own away): each
    `look.<key>` whose text differs from what it was, and a null only where the arena has a value
    of its own. Only of `rows` not locked, and, given the `values` now, not hidden by `show_if`.
    `baseKnown`: whether `start` is what a setting with no value of the arena's own really uses
    (staff, who see the zone's values). An owner isn't told the zone's, so an owner's edit of such a
    setting is always sent, even one to the pack's default: it pins that value for the arena. */
export function lookArgs(rows, own, start, edits, { baseKnown = true, values = null } = {}) {
  const out = {};
  for (const { s, locked } of rows) {
    if (locked || !(s.key in edits)) continue;
    if (values && !shown(s, values)) continue;
    const v = edits[s.key];
    if (v === null) { if (s.key in own) out[LOOK + s.key] = null; continue; }
    const text = lookText(s, v);
    if (!(s.key in own) && !baseKnown) { out[LOOK + s.key] = text; continue; }
    const was = s.key in own ? own[s.key] : lookText(s, start[s.key]);
    if (text !== was) out[LOOK + s.key] = text;
  }
  return out;
}

/** The `settings` that take every value of the arena's own away, of `rows` not locked. */
export function resetArgs(rows, own) {
  const out = {};
  for (const { s, locked } of rows) if (!locked && s.key in own) out[LOOK + s.key] = null;
  return out;
}

/** A note for an `int` whose range for owners holds no value on its step grid, or "": nothing
    there is one the zone takes, so the owner can set none. */
export function gridNote(s, narrow) {
  if (s.type !== "int" || !narrow || (narrow.min === undefined && narrow.max === undefined) || !((s.step ?? 1) > 1)) return "";
  const { lo, hi } = numberRange(s, narrow);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return "";
  const base = s.min ?? INT_MIN, step = s.step;
  if (base + Math.ceil((lo - base) / step) * step <= hi) return "";
  const unit = s.unit ? ` ${s.unit}` : "";
  return `The zone lets owners set from ${lo} to ${hi}${unit}, and this setting goes in steps of ${step} from ${base}: there is no value you can set.`;
}

/** A note for a value the arena has that the owner may no longer set as it is (outside `[owner]`'s
    limits now), or "". */
export function outsideNote(s, variants, own, narrow) {
  if (!(s.key in own) || !narrow || !Object.keys(narrow).length) return "";
  const v = readLookValue(s, variants, own[s.key]);
  if (v === null || !lookProblem(s, variants, v, narrow)) return "";
  return `The arena has ${lookWords(s, variants, v)}, which the zone no longer lets owners set. It stays until you pick another.`;
}

/** The review's lines for `args`: [{key, label, from, to}], in words. `unset` says what a setting
    with no value of the arena's own uses ("the zone's look"); with `baseKnown` false (an owner) that
    is all it says, as the value isn't known. */
export function reviewLines(look, own, start, args, unset = "the zone's look", { baseKnown = true } = {}) {
  const by = new Map(look.settings.map((s) => [lower(LOOK + s.key), s]));
  return Object.entries(args).map(([k, text]) => {
    const s = by.get(lower(k));
    const from = s.key in own ? lookWords(s, look.variants, readLookValue(s, look.variants, own[s.key]) ?? start[s.key])
      : baseKnown ? `${lookWords(s, look.variants, start[s.key])} (${unset})` : unset;
    const to = text === null ? unset : lookWords(s, look.variants, readLookValue(s, look.variants, text));
    return { key: s.key, label: s.name || s.key, from, to };
  });
}

/** An owner's dry run (set_arena_feature_settings `dry_run`, zone-link 0.30.0) as the editor's
    `check` answers: `{ own: true }` when the zone doesn't know dry runs (it answers `bad_request`),
    so the editor uses its own checks; else the zone's answer with its `changes`, a non-empty
    `refused` written as the `bad_settings` refusal the write would get, so it lands on the controls.
    Null for null (the page went away). */
export function dryRunAnswer(r) {
  if (!r) return null;
  if (!r.ok) return r.data && r.data.error && r.data.error.zone_code === "bad_request" ? { own: true } : r;
  const a = r.data && r.data.ok && typeof r.data.ok === "object" ? r.data.ok : {};
  const changes = Array.isArray(a.changes) ? a.changes.filter((c) => c && typeof c.key === "string") : [];
  const refused = Array.isArray(a.refused) ? a.refused.filter((p) => p && typeof p === "object") : [];
  if (!refused.length) return { ok: true, data: r.data, changes };
  const error = { code: "zone_error", message: "", zone_code: "bad_settings", detail: { settings: refused } };
  return { ok: false, status: 409, data: { error }, error: { code: "zone_error", message: "" }, changes };
}

/** A dry run's changes that are look settings, in words: [{key, label, from, to}], `unset` for no
    value of the arena's own. */
export function zoneChangeLines(look, changes, unset = "the zone's look") {
  const by = new Map(look.settings.map((s) => [lower(LOOK + s.key), s]));
  const words = (s, text) => {
    if (text === null || text === undefined) return unset;
    const v = readLookValue(s, look.variants, text);
    return v === null ? `“${text}”` : lookWords(s, look.variants, v);
  };
  return (changes || []).flatMap((c) => {
    const s = by.get(lower(c.key));
    return s ? [{ key: s.key, label: s.name || s.key, from: words(s, c.old), to: words(s, c.new) }] : [];
  });
}

/** The editor's message while the zone checks a review. */
const ASKING = "Asking the zone what would change…";

/** Spaces out the zone checks a page sends, since the link limits them only by `busy`. The
    returned function, given `current()` (false once the check is overtaken), waits its turn: calls
    that overlap go one after another rather than all at once, each at least `gap` ms after the last
    check sent. It answers true when the check may be sent now, and it then takes that slot; false
    when the check was overtaken before its turn or while it waited, and then it takes none, so the
    next check isn't kept waiting for one that was never sent (website#526). */
export function pacer(gap, now = () => Date.now(), sleep = (ms) => new Promise((done) => setTimeout(done, ms))) {
  let last = -Infinity;
  let chain = Promise.resolve();
  return (current = () => true) => {
    const turn = chain.then(async () => {
      if (!current()) return false;
      const t = now(), at = Math.max(t, last + gap);
      if (at > t) await sleep(at - t);
      if (!current()) return false;
      last = Math.max(at, now()); // a sleep that overslept: the gap runs from when it is sent
      return true;
    });
    chain = turn.then(() => {}, () => {});
    return turn;
  };
}

/** A refused write's problems by setting key: { byKey: Map(key → words), locked: Set(key) (owner
    refusals the zone makes because it doesn't let owners set it), other: the count of problems
    with keys that are not look settings }. Null when the refusal is not about the settings. */
export function lookRefusals(r, look) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  if (err.zone_code !== "bad_settings") return null;
  const list = err.detail && Array.isArray(err.detail.settings) ? err.detail.settings : [];
  const by = new Map(look.settings.map((s) => [lower(LOOK + s.key), s]));
  const byKey = new Map(), locked = new Set();
  let other = 0;
  for (const p of list) {
    const s = p && typeof p.key === "string" ? by.get(lower(p.key)) : null;
    if (!s) { other++; continue; }
    const where = p.arena ? ` in ${p.arena}` : "";
    if (p.problem === "not_owner") {
      locked.add(s.key);
      byKey.set(s.key, s.type === "text" ? "The zone doesn't let owners change text." : "The zone doesn't let owners change this.");
    } else if (p.problem === "unknown") {
      byKey.set(s.key, "The zone's version of this pack has no such setting. Its staff can update the bundle.");
    } else {
      byKey.set(s.key, `The zone did not take this value${where}.`);
    }
  }
  return { byKey, locked, other };
}

/** The values the sketch draws with: the first `per_team` colour as the teams' colours, the first
    other colour as the accent, the first anchor and scale, the first text with its tokens filled,
    the bools that are on, and each card setting's pick by name. Only of settings shown. */
export function sketchOf(look, values, teamNames = []) {
  const shownS = look.settings.filter((s) => shown(s, values));
  const first = (f) => shownS.find(f);
  const teamS = first((s) => s.type === "color" && s.per_team);
  const teams = teamS ? values[teamS.key].map(String) : ["#F5D04A", "#4AA8F5"];
  const accentS = first((s) => s.type === "color" && !s.per_team);
  const anchorS = first((s) => s.type === "anchor");
  const scaleS = first((s) => s.type === "scale" && !s.per_team);
  const textS = first((s) => s.type === "text");
  const fill = (t) => String(t)
    .split("{team}").join(String(teamNames[0] || "Yellow").toUpperCase())
    .split("{player}").join("Vex")
    .split("{score}").join("3");
  return {
    teams: teams.filter((c) => HEX.test(c)),
    accent: accentS && HEX.test(values[accentS.key]) ? values[accentS.key] : "#46E0EE",
    anchor: anchorS ? values[anchorS.key].anchor : "tc",
    scale: scaleS ? values[scaleS.key] : 1,
    banner: textS ? fill(values[textS.key]) : "",
    on: shownS.filter((s) => s.type === "bool" && !s.per_team && values[s.key]).map((s) => s.name || s.key),
    picks: shownS.filter((s) => s.type === "variant" || s.type === "choice").map((s) => ({ label: s.name || s.key, value: lookWords(s, look.variants, values[s.key]) })),
  };
}

/** The groups the rows go under, in the order each first appears; rows with no `group` last, under
    "Other" (or the only group, "Look", when none has one). */
export function groupsOf(rows) {
  const named = rows.some((r) => typeof r.s.group === "string" && r.s.group);
  const order = [];
  const by = new Map();
  for (const r of rows) {
    const g = typeof r.s.group === "string" && r.s.group ? r.s.group : named ? "Other" : "Look";
    if (!by.has(g)) { by.set(g, []); if (g !== "Other") order.push(g); }
    by.get(g).push(r);
  }
  if (by.has("Other") && named) order.push("Other");
  return order.map((name) => ({ name, rows: by.get(name) }));
}

/* ------------------------------------------------------------ the editor */

let seq = 0;

/**
 * The control of a look setting's value: { node, inputs, base? }. `r` is { s, narrow } (a row of
 * lookRows), `id` the row's id (its name is `${id}-name`, its hint `${id}-hint`), `value()` the value
 * now and `set(value)` takes a new one. `kit` has el, button, for per_team rows teamNames, and
 * optionally picture(card), which draws a card's picture (layoutCards).
 * The owner's Look editor and the pack creator's Look tab both draw values with it.
 */
export function lookControl(kit, r, variants, id, value, set) {
  const { el, button } = kit;
  const { s, narrow } = r;
  const v = value();
  const described = (i) => { i.setAttribute("aria-describedby", `${id}-hint`); return i; };
  if (s.type === "variant" || s.type === "choice") {
    // kit.picture, when the page has one, draws each card's picture (see layoutCards).
    const opts = { layouts: cardsOf(s, variants, narrow), ...(kit.picture ? { picture: kit.picture } : {}) };
    const { group, cards } = layoutCards(el, opts, v, `${id}-name`);
    group.className = "hl-grid lk-cards";
    for (const c of cards) {
      described(c.r);
      c.r.addEventListener("change", () => { if (c.r.checked) set(c.l.id); });
    }
    return { node: group, inputs: cards.map((c) => c.r) };
  }
  if (s.type === "anchor") {
    const box = el("div", "lk-pos");
    const grid3 = el("div", "lk-anchor");
    grid3.setAttribute("role", "radiogroup");
    grid3.setAttribute("aria-labelledby", `${id}-name`);
    const inputs = [];
    const now = () => value();
    for (const [a, words] of ANCHORS) {
      const rb = el("input", "lk-cell");
      rb.type = "radio";
      rb.name = `${id}-anchor`;
      rb.value = a;
      rb.id = `${id}-${a}`;
      rb.checked = v.anchor === a;
      rb.setAttribute("aria-label", words);
      described(rb);
      rb.addEventListener("change", () => { if (rb.checked) set({ ...now(), anchor: a }); });
      grid3.append(rb);
      inputs.push(rb);
    }
    const offs = el("div", "lk-offsets");
    for (const [k, words] of [["dx", "Across"], ["dy", "Down"]]) {
      const f = el("label", "lk-off");
      const i = el("input", "input lk-num");
      i.type = "text";
      i.setAttribute("inputmode", "numeric");
      i.value = String(v[k] || 0);
      i.id = `${id}-${k}`;
      described(i);
      i.addEventListener("input", () => {
        const t = i.value.trim();
        set({ ...now(), [k]: INTEGER.test(t) ? Number(t) : NaN });
      });
      f.append(el("span", "", words), i);
      offs.append(f);
      inputs.push(i);
    }
    box.append(grid3, offs);
    return { node: box, inputs, base: [s.help || "", "Where it sits on the screen, and how far it is moved from there, in HUD units."].filter(Boolean).join(" ") };
  }
  const teams = s.per_team ? s.per_team : 0;
  const each = teams ? Array.from({ length: teams }, (_, i) => i) : [null];
  const wrap = el("div", teams ? "lk-teams" : "lk-one");
  const inputs = [];
  const get = (i) => (i === null ? value() : value()[i]);
  const put = (i, x) => {
    if (i === null) return set(x);
    const list = value().slice();
    list[i] = x;
    set(list);
  };
  for (const i of each) {
    const teamLabel = i === null ? null : (kit.teamNames && kit.teamNames[i]) || `Team ${i + 1}`;
    const cell = el(teams ? "div" : "div", teams ? "lk-team" : "lk-cell1");
    const cid = i === null ? id : `${id}-t${i}`;
    if (teamLabel) {
      const tl = el(s.type === "bool" ? "span" : "label", "lk-teamname", teamLabel);
      tl.id = `${cid}-name`;
      if (s.type !== "bool") tl.setAttribute("for", cid);
      cell.append(tl);
    }
    const nameId = teamLabel ? `${cid}-name` : `${id}-name`;
    if (s.type === "color") {
      if (Array.isArray(s.palette)) {
        const pal = el("div", "lk-palette");
        pal.setAttribute("role", "radiogroup");
        pal.setAttribute("aria-labelledby", nameId);
        for (const c of s.palette) {
          const rb = el("input", "lk-swatch");
          rb.type = "radio";
          rb.name = `${cid}-pal`;
          rb.value = String(c).toUpperCase();
          rb.checked = String(get(i)).toUpperCase() === rb.value;
          rb.setAttribute("aria-label", rb.value);
          paint(rb, rb.value);
          described(rb);
          rb.addEventListener("change", () => { if (rb.checked) put(i, rb.value); });
          pal.append(rb);
          inputs.push(rb);
        }
        cell.append(pal);
      } else {
        const pick = el("input", "lk-color");
        pick.type = "color";
        pick.value = String(get(i)).slice(0, 7).toLowerCase();
        pick.setAttribute("aria-label", `${teamLabel || s.name || s.key}: pick a colour`);
        const hex = el("input", "input lk-hex");
        hex.type = "text";
        hex.id = cid;
        hex.value = String(get(i)).toUpperCase();
        hex.setAttribute("spellcheck", "false");
        hex.setAttribute("autocomplete", "off");
        if (!teamLabel) hex.setAttribute("aria-labelledby", `${id}-name`);
        described(hex);
        pick.addEventListener("input", () => {
          const alpha = String(get(i)).length === 9 ? String(get(i)).slice(7) : "";
          hex.value = (pick.value + alpha).toUpperCase();
          put(i, hex.value);
        });
        hex.addEventListener("input", () => {
          const t = hex.value.trim();
          if (HEX.test(t)) pick.value = t.slice(0, 7).toLowerCase();
          put(i, t);
        });
        cell.append(pick, hex);
        inputs.push(pick, hex);
      }
    } else if (s.type === "bool") {
      const sw = el("button", "lk-switch");
      sw.type = "button";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-checked", get(i) ? "true" : "false");
      sw.setAttribute("aria-labelledby", nameId);
      described(sw);
      sw.addEventListener("click", () => {
        const on = sw.getAttribute("aria-checked") !== "true";
        sw.setAttribute("aria-checked", on ? "true" : "false");
        put(i, on);
      });
      cell.append(sw);
      inputs.push(sw);
    } else if (s.type === "text") {
      const box2 = el("div", "lk-field");
      const t = el("input", "input lk-text");
      t.type = "text";
      t.id = cid;
      t.value = String(get(i));
      t.setAttribute("autocomplete", "off");
      described(t);
      const max = s.max ?? 32;
      const count = el("span", "lk-count", `${bytes(t.value)}/${max}`);
      count.setAttribute("aria-hidden", "true");
      const typed = () => { count.textContent = `${bytes(t.value)}/${max}`; put(i, t.value); };
      t.addEventListener("input", typed);
      box2.append(t);
      for (const tok of s.tokens || []) {
        const b = button(`{${tok}}`, "lk-tok");
        b.type = "button";
        b.setAttribute("aria-label", `Add {${tok}} to ${s.name || s.key}`);
        b.addEventListener("click", () => { t.value = `${t.value}${t.value && !t.value.endsWith(" ") ? " " : ""}{${tok}}`; typed(); });
        box2.append(b);
        inputs.push(b);
      }
      box2.append(count);
      cell.append(box2);
      inputs.push(t);
    } else {
      // int, number, scale, volume: a slider when the range is small, else a box
      const range = sliderRange(s, narrow);
      const { lo, hi, step } = range || {};
      // a box when the value now is off the slider: it could not show it, nor pick its own end
      const v0 = get(i);
      const onGrid = (x) => Math.abs((x - lo) / step - Math.round((x - lo) / step)) < 1e-9;
      const slider = range !== null && typeof v0 === "number" && v0 >= lo && v0 <= hi && onGrid(v0);
      const shownV = (x) => (s.type === "scale" ? `${Math.round(x * 100)}%` : s.type === "volume" ? `${x}%` : `${x}${s.unit ? ` ${s.unit}` : ""}`);
      const read = (t) => (s.type === "int" || s.type === "volume" ? (INTEGER.test(t) ? Number(t) : NaN) : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN);
      if (slider) {
        const rg = el("input", "lk-range");
        rg.type = "range";
        rg.id = cid;
        rg.min = String(lo); rg.max = String(hi); rg.step = String(step);
        rg.setAttribute("min", String(lo)); rg.setAttribute("max", String(hi)); rg.setAttribute("step", String(step));
        rg.value = String(get(i));
        const out = el("output", "lk-out", shownV(get(i)));
        out.setAttribute("for", cid);
        rg.setAttribute("aria-valuetext", shownV(get(i)));
        described(rg);
        rg.addEventListener("input", () => {
          const x = read(rg.value);
          out.textContent = Number.isFinite(x) ? shownV(x) : "";
          rg.setAttribute("aria-valuetext", out.textContent);
          put(i, x);
        });
        cell.append(rg, out);
        inputs.push(rg);
      } else {
        const t = el("input", "input lk-num");
        t.type = "text";
        t.id = cid;
        t.setAttribute("inputmode", s.type === "int" ? "numeric" : "decimal");
        t.value = String(get(i));
        described(t);
        t.addEventListener("input", () => put(i, read(t.value.trim())));
        cell.append(t);
        if (s.unit) cell.append(el("span", "lk-unit", s.unit));
        inputs.push(t);
      }
    }
    wrap.append(cell);
  }
  return { node: wrap, inputs };
}

/** Sets a node's colour through its style (the site's CSP allows no style attributes). */
function paint(node, color, prop = "--lk-c") {
  if (node.style && typeof node.style.setProperty === "function" && HEX.test(color)) node.style.setProperty(prop, color);
}

/** Shows the Look editor in `box` (its children replaced). `kit`:
    - `el(tag, cls, text)`, `button(text, cls)`, `say(node, text, kind)`: the page's makers;
    - `label`: the feature's name; `look`: lookOf's; `rows`: lookRows';
    - `own`: the target's settings (key → text, look keys among them); `fallback`: what an unset
      setting takes, key → text (for staff, the zone's own values; {} for an owner, who isn't told);
    - `unset`: that in words ("the zone's look"); `baseKnown`: whether `fallback` is all an unset
      setting can take (staff, true), so an edit back to it changes nothing; `teamNames`: the
      arena's team names, if known;
    - `check(settings, current)`: the zone's check before a write (staff: configure_feature
      `preview`; an owner: dryRunAnswer's of set_arena_feature_settings `dry_run`), → the op's
      answer, `{ own: true }` for the editor's own checks, or null. `current()` is false once the
      review it is for has been overtaken (an edit, another review), so a check still waiting to
      be sent is not sent;
    - `save(settings)` → the op's answer; `refused(r)` → words for a refusal;
    - `onSaved(settings)`: the target's settings after a write; `onClose()`.
    Returns the editor's section. */
export function showLookEditor(box, kit) {
  const { el, button, say, label, look, rows } = kit;
  const n = ++seq;
  const idp = `lk${n}`;
  let own = ownTexts(look, kit.own);
  const fallback = ownTexts(look, kit.fallback ? Object.fromEntries(Object.entries(kit.fallback).map(([k, v]) => [lower(k).startsWith(LOOK) ? k : LOOK + k, v])) : {});
  const unset = kit.unset || "the zone's look";
  let start = startValues(look, own, fallback);
  let values = { ...start };
  let edits = {};
  const problems = new Map(); // key → the editor's own problem
  const refusedBy = new Map(); // key → the zone's refusal
  const lockedNow = new Set(rows.filter((r) => r.locked).map((r) => r.s.key));
  const baseKnown = Boolean(kit.baseKnown);
  /** The rows with those the zone has since refused as not the owner's locked. */
  const curRows = () => rows.map((r) => (lockedNow.has(r.s.key) && !r.locked ? { ...r, locked: true } : r));
  const pendingArgs = () => lookArgs(curRows(), own, start, edits, { baseKnown, values });
  // Each review is numbered: an edit (refresh) or a newer review moves the number on, and a zone
  // check that answers for an older one is dropped. `checking`: the review whose check is pending, 0
  // for none; Save, Reset and each row's "Use the zone's look" stay off meanwhile (website#526).
  let reviewSeq = 0, checking = 0;
  const rowResets = new Set(); // the rows' "Use the zone's look" buttons drawn now
  const rowResetsOff = (off) => { for (const b of rowResets) b.disabled = off; };
  const notes = () => new Map(curRows().filter((r) => !r.locked).map((r) => [r.s.key, outsideNote(r.s, look.variants, own, r.narrow)]).filter(([, w]) => w));
  const grids = new Map(rows.filter((r) => !r.locked).map((r) => [r.s.key, gridNote(r.s, r.narrow)]).filter(([, w]) => w));

  const sec = el("section", "lk");
  sec.dataset.lookOf = label;
  const h = el("h5", "h3 lk-title", `Look of ${label}`);
  h.id = `${idp}-h`;
  h.setAttribute("tabindex", "-1");
  sec.setAttribute("aria-labelledby", h.id);
  const lead = el("p", "hint lk-lead", `How ${label} looks in the arena. Players see a change as soon as it is applied, with nothing to download.`);
  const grid = el("div", "lk-grid");
  const controls = el("div", "lk-controls");
  const aside = el("aside", "lk-aside");
  grid.append(controls, aside);
  sec.append(h, lead, grid);

  // the sketch
  const screen = el("div", "lk-screen");
  screen.setAttribute("role", "img");
  const ships = [el("span", "lk-ship lk-ship0"), el("span", "lk-ship lk-ship1")];
  const hud = el("div", "lk-hud");
  const banner = el("div", "lk-banner");
  screen.append(el("span", "lk-stars"), ...ships, hud, banner);
  const pnote = el("p", "hint lk-pnote", "A sketch that follows the settings. Players see the real HUD, drawn by their client.");
  const acts = el("div", "acts lk-acts");
  const saveB = button("Save…", "btn btn-primary");
  const resetB = button("Reset to the zone's look", "btn btn-secondary");
  const closeB = button("Close", "btn btn-text");
  acts.append(saveB, resetB, closeB);
  const pending = el("p", "hint lk-pending");
  const msg = el("p", "formmsg lk-msg");
  msg.setAttribute("role", "status");
  const review = el("div", "lk-review");
  review.hidden = true;
  const summary = el("dl", "lk-summary");
  aside.append(screen, pnote, acts, pending, msg, review, summary);
  // How tall the sketch's column is, so on a phone, where it sticks above the controls, a focused
  // control scrolls clear of it (look-editor.css, --lk-aside-h).
  if (typeof ResizeObserver === "function" && sec.style && typeof sec.style.setProperty === "function") {
    new ResizeObserver(() => sec.style.setProperty("--lk-aside-h", `${Math.ceil(aside.getBoundingClientRect().height)}px`)).observe(aside);
  }

  const rowNodes = new Map(); // key → { node, hint, base (its hint words), refresh() }

  function render() {
    controls.replaceChildren();
    rowNodes.clear();
    rowResets.clear();
    for (const g of groupsOf(rows)) {
      const panel = el("section", "lk-panel");
      const gh = el("h6", "lk-group", g.name);
      gh.id = `${idp}-g-${controls.children.length}`;
      panel.setAttribute("role", "group");
      panel.setAttribute("aria-labelledby", gh.id);
      panel.append(gh);
      for (const r of g.rows) panel.append(rowOf(r));
      controls.append(panel);
    }
    refresh();
  }

  function rowOf(r) {
    const { s } = r;
    const id = `${idp}-${s.key}`;
    const locked = lockedNow.has(s.key);
    const multi = !locked && (s.per_team || ["variant", "choice", "anchor"].includes(s.type) || (s.type === "color" && Array.isArray(s.palette)));
    const node = el(multi ? "fieldset" : "div", `lk-row${locked ? " lk-locked" : ""}`);
    node.dataset.key = s.key;
    const head = el(multi ? "legend" : "div", "lk-lab");
    const name = el(multi || locked || s.type === "bool" ? "span" : "label", "lk-name", s.name || s.key);
    name.id = `${id}-name`;
    if (!multi && !locked && s.type !== "bool") name.setAttribute("for", id);
    head.append(name);
    if (locked) head.append(el("span", "lk-tag", "Set by the zone"));
    else if (s.key in own) {
      // website#446: take this one value away, as the whole-look Reset does for every one
      const rb = button("Use the zone's look", "btn btn-text");
      rb.type = "button";
      rb.setAttribute("aria-label", `Use the zone's look for ${s.name || s.key}`);
      rb.disabled = checking !== 0;
      rowResets.add(rb);
      rb.addEventListener("click", () => removeOwn(s, rb));
      head.append(rb);
    } else head.append(el("span", "lk-tag", `From ${inheritedOf(s)}`));
    node.append(head);
    const hint = el("p", "hint lk-hint");
    hint.id = `${id}-hint`;
    let base = s.help || "";
    if (locked) {
      const v = s.key in own ? readLookValue(s, look.variants, own[s.key]) : null;
      node.append(el("p", "lk-value", v !== null ? lookWords(s, look.variants, v) : `${unset[0].toUpperCase()}${unset.slice(1)}`));
      base = [lockedReason(r), s.help || ""].filter(Boolean).join(" ");
      hint.textContent = base;
      node.append(hint);
      rowNodes.set(s.key, { node, hint, base });
      return node;
    }
    const set = (v) => {
      values[s.key] = v;
      edits[s.key] = v;
      refusedBy.delete(s.key);
      const p = lookProblem(s, look.variants, v, r.narrow);
      if (p) problems.set(s.key, p); else problems.delete(s.key);
      refresh();
    };
    const extra = lookControl(kit, r, look.variants, id, () => values[s.key], set);
    if (extra.base !== undefined) base = extra.base;
    node.append(extra.node);
    hint.textContent = base;
    node.append(hint);
    rowNodes.set(s.key, { node, hint, base, inputs: extra.inputs || [] });
    return node;
  }

  function lockedReason(r) {
    if (r.locked) return r.reason;
    return r.s.type === "text" ? "The zone doesn't let owners change text." : "The zone doesn't let owners change this.";
  }

  /** Where a row's value comes from when the arena has no value of its own: the fallback's — the
      zone's, for staff — when it has the key, else the pack's default. An owner isn't told the
      zone's (baseKnown false), so there it is `unset`: the zone's look, whichever of the two. */
  function inheritedOf(s) {
    if (!baseKnown) return unset;
    return s.key in fallback ? "the zone's value" : "the pack's default";
  }

  function refresh() {
    const outside = notes();
    for (const r of rows) {
      const x = rowNodes.get(r.s.key);
      if (!x) continue;
      x.node.hidden = !shown(r.s, values);
      const p = refusedBy.get(r.s.key) || problems.get(r.s.key) || "";
      const note = p ? "" : grids.get(r.s.key) || (r.s.key in edits ? "" : outside.get(r.s.key) || "");
      x.hint.textContent = p || note || x.base;
      x.hint.dataset.kind = p ? "err" : note ? "info" : "";
      for (const i of x.inputs || []) i.setAttribute("aria-invalid", p ? "true" : "false");
    }
    drawSketch();
    const n2 = Object.keys(pendingArgs()).length;
    pending.textContent = n2 ? `${n2} ${n2 === 1 ? "change" : "changes"} not applied: players see the old look until you apply.` : "";
    resetB.disabled = checking !== 0 || !Object.keys(resetArgs(curRows(), own)).length;
    review.hidden = true;
    review.replaceChildren();
    reviewSeq++; // a review asked for before this is out of date
  }

  function drawSketch() {
    const k = sketchOf(look, values, kit.teamNames || []);
    ships.forEach((sh, i) => paint(sh, k.teams[i] || k.teams[0] || "#FFFFFF"));
    paint(hud, k.accent, "--lk-accent");
    paint(banner, k.teams[0] || "#FFFFFF");
    hud.className = `lk-hud lk-at-${k.anchor}`;
    if (hud.style && typeof hud.style.setProperty === "function") hud.style.setProperty("--lk-scale", String(k.scale));
    hud.replaceChildren();
    const score = el("div", "lk-score");
    const a = el("span", "lk-t0", "2"), b = el("span", "lk-t1", "1");
    paint(a, k.teams[0] || "#FFFFFF");
    paint(b, k.teams[1] || k.teams[0] || "#FFFFFF");
    score.append(a, el("span", "lk-sep", ":"), b);
    hud.append(el("div", "lk-clock", "04:12"), score);
    for (const w of k.on) hud.append(el("div", "lk-on", `✓ ${w}`));
    banner.textContent = k.banner;
    banner.hidden = !k.banner;
    screen.setAttribute("aria-label", `A sketch of ${label}'s look${k.banner ? `, with the banner “${k.banner}”` : ""}`);
    summary.replaceChildren();
    for (const p of k.picks) summary.append(el("dt", "", p.label), el("dd", "", p.value));
    summary.append(el("dt", "", "Download for players"), el("dd", "lk-live", "None: applied live"));
  }

  function showRefusal(r) {
    const by = lookRefusals(r, look);
    if (by) {
      for (const k of by.locked) {
        // no longer the owner's: its edit goes, and it shows what the arena has
        lockedNow.add(k);
        delete edits[k];
        problems.delete(k);
        values[k] = start[k];
      }
      if (by.locked.size) render();
      for (const [k, w] of by.byKey) refusedBy.set(k, w);
      refresh();
      const nk = by.byKey.size;
      say(msg, nk
        ? `The zone did not take ${nk === 1 ? "one setting" : `${nk} settings`}; ${nk === 1 ? "it is" : "they are"} marked above.${by.other ? " " + kit.refused(r) : ""}`
        : kit.refused(r));
      focusAfterRefusal([...by.byKey.keys()]);
      return;
    }
    say(msg, kit.refused(r));
    focusAfterRefusal([]);
  }

  /** After a refusal the button that was pressed is gone or off: the first refused setting that
      still has a control shown takes the focus, else the editor's heading. */
  function focusAfterRefusal(keys) {
    for (const k of keys) {
      const x = rowNodes.get(k);
      const i = x && !x.node.hidden && x.inputs ? x.inputs.find((n) => !n.disabled) : null;
      if (i && i.focus) { i.focus(); return; }
    }
    h.focus?.();
  }

  saveB.addEventListener("click", async () => {
    if (saveB.disabled) return; // a check is pending
    say(msg, "");
    const bad = [...problems.keys()].filter((k) => { const r = rows.find((x) => x.s.key === k); return r && shown(r.s, values); });
    if (bad.length) { say(msg, `Fix ${bad.length === 1 ? "the setting" : `the ${bad.length} settings`} marked first.`); return; }
    const args = pendingArgs();
    if (!Object.keys(args).length) { say(msg, "Nothing has changed.", "info"); return; }
    await showReview(args);
  });

  resetB.addEventListener("click", async () => {
    if (resetB.disabled) return; // a check is pending, or nothing to reset
    say(msg, "");
    const args = resetArgs(curRows(), own);
    if (!Object.keys(args).length) { say(msg, "The arena has no look of its own to take away.", "info"); return; }
    await showReview(args, true);
  });

  closeB.addEventListener("click", () => { if (kit.onClose) kit.onClose(); });

  /** website#446, a row's "Use the zone's look": the reset's one key — `null` for it alone through
      the same save the review applies — then the look is re-read and only that row returns to what
      it inherits; the other rows keep their values and any edits not applied. */
  async function removeOwn(s, b) {
    if (b.disabled || checking) return; // a check is pending: its answer would overwrite this one's
    say(msg, "Applying…", "info");
    b.disabled = true;
    const args = { [LOOK + s.key]: null };
    const r = await kit.save(args);
    b.disabled = checking !== 0; // a check that began while this wrote keeps it off
    if (!r) return;
    if (!r.ok) { showRefusal(r); return; }
    const { settings, ok } = afterWrite(args, r, [s.key]);
    say(msg, `Applied: ${s.name || s.key} uses ${inheritedOf(s)} again.`, "ok");
    h.focus?.(); // the button is gone with the value it took away: keep the keyboard's place
    if (kit.onSaved) kit.onSaved(settings, ok);
  }

  /** Re-reads the target's settings after a write of `args`, and the editor with them: what the
      target has now, and every value back at what it starts at, nothing pending — except given
      `keys` (a row's removal, website#446): only those rows come back to their start and lose
      their edits, and the other rows keep their values and pending edits as they were. The write's
      answer. */
  function afterWrite(args, r, keys = null) {
    const after = { ...(kit.own || {}) };
    for (const [k, v] of Object.entries(args)) {
      for (const x of Object.keys(after)) if (lower(x) === lower(k)) delete after[x];
      if (v !== null) after[k] = v;
    }
    const ok = r.data && r.data.ok ? r.data.ok : {};
    const settings = kit.settingsAfter ? kit.settingsAfter(ok, after) : after;
    kit.own = settings;
    own = ownTexts(look, settings);
    start = startValues(look, own, fallback);
    if (keys) {
      for (const k of keys) {
        values[k] = start[k];
        delete edits[k];
        problems.delete(k);
        refusedBy.delete(k);
      }
    } else {
      values = { ...start };
      edits = {};
      problems.clear();
      refusedBy.clear();
    }
    render();
    return { settings, ok };
  }

  /** After a dry run's refusal: the changes the zone would still make, so the owner sees what
      fixing the marked settings leaves. Nothing applies until they review again. */
  function showStillApplying(r) {
    const lines = Array.isArray(r.changes) ? zoneChangeLines(look, r.changes, unset) : [];
    if (!lines.length) return;
    review.replaceChildren();
    review.hidden = false;
    review.append(el("h6", "lk-group", "What the zone would take"),
      el("p", "hint", "Fix the settings marked above, then Save… again. These would change with them; nothing has changed yet."));
    const ul = el("ul", "lk-lines");
    for (const l of lines) {
      const li = el("li");
      li.append(el("span", "lk-what", `${l.label}: `), el("span", "lk-from", l.from), " → ", el("span", "lk-to", l.to));
      ul.append(li);
    }
    const back = button("Back", "btn btn-text");
    const ra = el("div", "acts");
    ra.append(back);
    review.append(ul, ra);
    back.addEventListener("click", () => {
      review.hidden = true;
      review.replaceChildren();
      saveB.focus?.();
    });
  }

  async function showReview(args, reset = false) {
    const my = ++reviewSeq;
    review.replaceChildren();
    review.hidden = false;
    const rh = el("h6", "lk-group", reset ? "Back to the zone's look" : "What would change");
    rh.setAttribute("tabindex", "-1");
    review.append(rh);
    if (kit.check) {
      say(msg, ASKING, "info");
      saveB.disabled = true;
      resetB.disabled = true;
      rowResetsOff(true);
      checking = my;
      const r = await kit.check(args, () => my === reviewSeq);
      if (checking === my) {
        checking = 0;
        saveB.disabled = false;
        resetB.disabled = !Object.keys(resetArgs(curRows(), own)).length;
        rowResetsOff(false);
      }
      if (my !== reviewSeq) {
        // the look changed while the zone was checking: what it said is about the old one. Said
        // only over the check's own "Asking…": a write that answered meanwhile keeps its message.
        if (!checking && msg.textContent === ASKING) say(msg, "The look changed while the zone was checking it. Save… again to check the new one.", "info");
        return;
      }
      if (!r) { say(msg, ""); review.hidden = true; return; }
      say(msg, "");
      if (r.own) {
        review.append(el("p", "hint", "This zone can't check changes before they are made, so these are checked here against the pack's rules and the zone's limits for owners. The zone checks them again when you apply."));
      } else if (!r.ok) {
        review.hidden = true;
        showRefusal(r);
        showStillApplying(r);
        return;
      } else {
        review.append(el("p", "hint", "The zone checked these and would take them. Nothing has changed yet."));
      }
    } else {
      review.append(el("p", "hint", "Checked here against the pack's rules and the zone's limits for owners. The zone checks them again when you apply."));
    }
    if (reset && Object.keys(pendingArgs()).length) review.append(el("p", "hint", "Changes you haven't applied are dropped too."));
    const ul = el("ul", "lk-lines");
    for (const l of reviewLines(look, own, start, args, unset, { baseKnown })) {
      const li = el("li");
      li.append(el("span", "lk-what", `${l.label}: `), el("span", "lk-from", l.from), " → ", el("span", "lk-to", l.to));
      ul.append(li);
    }
    const apply = button("Apply", "btn btn-primary");
    const back = button("Back", "btn btn-text");
    const ra = el("div", "acts");
    ra.append(apply, back);
    review.append(ul, ra);
    rh.focus?.();
    back.addEventListener("click", () => {
      review.hidden = true;
      review.replaceChildren();
      saveB.focus?.();
    });
    apply.addEventListener("click", async () => {
      apply.disabled = true;
      say(msg, "Applying…", "info");
      const r = await kit.save(args);
      apply.disabled = false;
      if (!r) return;
      if (!r.ok) {
        review.hidden = true;
        review.replaceChildren();
        showRefusal(r);
        return;
      }
      const { settings, ok } = afterWrite(args, r);
      say(msg, reset ? "Applied: the arena uses the zone's look again." : "Applied. Players in the arena see the new look now.", "ok");
      h.focus?.(); // the review and its Apply are gone: keep the keyboard's place in the editor
      if (kit.onSaved) kit.onSaved(settings, ok);
    });
  }

  render();
  box.replaceChildren(sec);
  h.focus?.();
  return sec;
}

/* ------------------------------------------------------------ the panel */

/** The Look panel for staff (website#548): a "Look of" picker when there is more than one target,
    and the Look editor for the picked one, every setting the staff's to set. An arena starts from
    the zone's own values where it has none. Its caller hands it the ops, so an installed feature
    (configure_feature) and a zone's own pack (configure_zone_pack, website#360) share it:
    - `targets`: "zone" or arena names, the first picked at the start (["zone"] when empty);
    - `values`: `{target: {key: text}}`, what each target has now;
    - `check(target, settings, current)` and `save(target, settings)`: the zone's preview and write;
    - `reread()`: each target's values again after a write (`{}` for none), or null to keep those it
      has;
    - `el`, `say`, `label`, `look`, `rows`, `refused` and `onClose`, as the editor takes them.
    `pickId` is the picker's id ("fx-look-target" unless given). Returns `{head, box}`. */
export function showLookPanel(panel, kit) {
  const { el, label, look, rows } = kit;
  const targets = Array.isArray(kit.targets) && kit.targets.length ? kit.targets : ["zone"];
  const pickId = kit.pickId || "fx-look-target";
  let values = kit.values;
  let target = targets[0];
  const head = el("div", "fx-step");
  const box = el("div", "fx-step");
  panel.append(head, box);
  if (targets.length > 1) {
    const lab = el("label", "fx-maplabel", "Look of");
    lab.setAttribute("for", pickId);
    const wrap = el("span", "select-wrap");
    const pick = el("select", "select");
    pick.id = pickId;
    for (const t of targets) { const o = el("option", "", t); o.value = t; pick.append(o); }
    pick.value = target;
    pick.addEventListener("change", () => { target = pick.value; build(); });
    wrap.append(pick);
    const row = el("div", "fx-maphead");
    row.append(lab, wrap);
    head.append(row);
  }
  build();
  return { head, box };

  function build() {
    const t = target; // this editor's own target: its check and save write it whatever the picker says later
    const all = values && typeof values === "object" ? values : {};
    const own = all[t] && typeof all[t] === "object" ? all[t] : {};
    const zoneOwn = t !== "zone" && all.zone && typeof all.zone === "object" ? all.zone : {};
    const button = (text, cls = "btn btn-sm") => { const b = el("button", cls, text); b.type = "button"; return b; };
    showLookEditor(box, {
      el, say: kit.say, button, label, look, rows, own, fallback: zoneOwn, baseKnown: true,
      unset: t === "zone" ? "the pack's default" : "the zone's value",
      check: (settings, current) => kit.check(t, settings, current),
      save: (settings) => kit.save(t, settings),
      refused: kit.refused,
      onSaved: async () => {
        const again = kit.reread ? await kit.reread() : null;
        // null: no fresh record, keep what it has; anything else is the record's values, none
        // when it has no object of them
        if (again !== null && again !== undefined) values = typeof again === "object" ? again : {};
      },
      onClose: kit.onClose,
    });
  }
}
