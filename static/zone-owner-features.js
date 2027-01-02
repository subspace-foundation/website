/* My zones → Owned arenas → Change an arena → Features: the game modes and other features of an
   arena's own (spec zone-link 0.5.0, "Owner features"). An owner adds a feature the zone's operator
   lists for owners, changes the settings its publisher lets owners set (the bundle's [owner], within
   its limits), picks its layout when its pack offers some, and removes it. A co-moderator (0.10.0)
   changes those settings only. A feature whose pack offers the owner two or more HUD layouts gets
   them as cards (layout-picker.js) instead of a box among its settings. A feature whose pack has a
   look (pack-format "Look") gets a Look button beside Settings, which opens the Look editor
   (look-editor.js): the look settings its `[owner]` names as `look.<key>`, the rest locked.

   zone-owner.js shows it among the arena's editors. The ops are relayed by the site
   (site-service docs/api.md, "Owner features"): arena_content lists the arena's features,
   install_arena_feature, set_arena_feature_settings and remove_arena_feature change them. The
   catalogue (GET /api/me/zones/<id>/catalogue) gives each bundle's settings, `owner` and
   `pack_settings`, from the Hub's features.json. The zone checks every value again.

   Map-bound settings an owner may set (a base, a spawn, a route and its stops) are placed on the
   arena's own map (get_map), with map-place.js as the zone-wide form places them; a region may
   also be a rectangle the owner drags, sent as `rect:tx1,ty1,tx2,ty2`, and so may each name in a
   stage of staged regions (zone-link 0.13.0). Each can be typed too.
   The Bundles part (website#475) holds two parts inside it: Game modes, each with the checklist the
   map's labels say and the Add box; then Bundles running here, the arena's other bundles and the
   ones list_features says the zone runs across the whole zone, read-only — their operator, not the
   arena's owner, changes them. A zone that does not answer list_features sees only the arena's own.
   Then Zone packs (website#549, zone-link 0.41.0): the zone's own packs with a look, from
   arena_zone_packs, each with a Look editor for this arena alone, checked with set_arena_zone_pack's
   dry run and written by it; a zone or site that doesn't answer arena_zone_packs shows none.
   showArenaLooks draws the Looks part of My arenas' Look part (website#522): the running bundles
   with a look, each opening the same Look editor (openLookEditor) as the Look button here.
   Text from a zone or the catalogue is only ever set as textContent. */

import { api } from "./account.js";
import { parseSetting, defaultText, schemaFor, configureArgs, unmetWords, whereWords } from "./zone-features.js";
import {
  mapHint, clickText, regionAt, readMap, drawPlacement, listenForPlacing, pathWords, parseRect, rectWords,
  parseStaged, stagedWords, stagedAddRect, stagedNextStage, stagedNames, stagedAt, stageWhen, stageOpensAt, stopsShown, stopsStored, stopsProblem, stopsWords, endsAtLastPoint, lastPointOf,
} from "./map-place.js";
import { fromRegions, toRegions } from "./map/labels.js";
import { fromB64 } from "./map-place.js";

/** The SHA-256 of `bytes` in hex, or "" for none (or no WebCrypto). */
async function hexSha(bytes) {
  if (!bytes || !globalThis.crypto?.subtle) return "";
  const d = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
import { showModeWizard, labelTexts, modeText } from "./mode-wizard.js";
import { showGameModeEditor } from "./gamemode-editor.js";
import { classicEntries, classicFields, classicChanges, settingsAfter, classicRefusal } from "./classic-modes.js";
import { editorHref } from "./map/library.js";
import { armory, foundry } from "./armory-api.js";
import { isLayoutField, layoutOptions, showLayoutPicker } from "./layout-picker.js";
import { dryRunAnswer, lookOf, lookRows, pacer, showLookEditor } from "./look-editor.js";
import { modeChecklist, modesTheMapFits, showChecklist, isGameMode, readsLabels } from "./arena-builder/modes.js";

/* ------------------------------------------------------------ pure parts */

/** The owner feature ops, as zone_info's `ops` lists them when the zone has them. */
export const OWNER_FEATURE_OPS = ["install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"];
/** The zone link's default for `features_max` (spec zone-link, "FeaturesMax"). */
export const FEATURES_DEFAULT = 5;
/** The setting types this editor takes as typed text or a list. */
const EDITABLE = new Set(["int", "number", "choice", "text", "bool", "freq"]);
/** The map-bound types an owner places on the arena's map. Staged regions since zone-link 0.13.0,
    with rectangles in their stages: a bundle names them in `[owner]` only from feature-bundle
    0.6.0, for zones that take them. */
export const OWNER_MAP = new Set(["region", "regions", "staged_regions", "point", "path", "stops"]);
const lower = (s) => String(s).toLowerCase();
/** The value of the option a choice box shows the arena's own value by, when the owner may not pick it. */
const KEPT = "\u0000kept";

/** What the zone link can't say about a mode's map settings, for the modes the site knows: how
    fast its path is pushed (setting keys of the speed in pixels a second, the share each extra
    pusher adds, and how many count), and after how many checkpoints each staged setting moves on
    to its next stage (a number, or the key of the setting that says). Escort's, as its module
    runs them (oss-server examples/lua/escort: attackers move on every AttackerAdvance
    checkpoints, defenders at every one). */
const MODE_MAP = {
  "foundation.escort": {
    pace: { path: "Route", speed: "Speed", bonus: "PusherBonus", most: "MaxPushers" },
    stages: { AttackerSpawns: "AttackerAdvance", DefenderSpawns: 1 },
  },
};

/** A number a field's helper names: a number itself, or a setting (its schema entry) read from the
    form's texts, else the arena's own settings `now`, else its default. NaN when none says. */
export function settingNumber(spec, texts = {}, now = {}) {
  if (typeof spec === "number") return spec;
  if (!spec || typeof spec.key !== "string") return NaN;
  const pick = (o) => {
    const e = Object.entries(o && typeof o === "object" ? o : {}).find(([k]) => lower(k) === lower(spec.key));
    const t = e && e[1] !== null && e[1] !== undefined ? String(e[1]).trim() : "";
    return t;
  };
  const t = pick(texts) || pick(now) || defaultText(spec);
  return t === "" ? NaN : Number(t);
}

/** The pace of a path field (`f.pace`) read: { speed, bonus, most }, or null. */
export function paceOf(f, texts = {}, now = {}) {
  if (!f || !f.pace) return null;
  const speed = settingNumber(f.pace.speed, texts, now);
  if (!(speed > 0)) return null;
  const bonus = settingNumber(f.pace.bonus, texts, now), most = settingNumber(f.pace.most, texts, now);
  return { speed, bonus: bonus > 0 ? bonus : 0, most: Number.isInteger(most) && most > 0 ? most : 1 };
}

/** The checkpoints between a staged field's stages (`f.stageStep`) read, or 0 when not known.
    A step of 0 (Escort's AttackerAdvance 0) keeps the side at its first stage: said as 0 too. */
export function stageStepOf(f, texts = {}, now = {}) {
  if (!f || f.stageStep === undefined) return 0;
  const n = settingNumber(f.stageStep, texts, now);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** How many checkpoints a round has, the end of the route included, from the form's placed
    values: the stops listed and, when the mode ends at the path's last point, that one. 0 when
    the fields have no stops setting or its path is not placed. */
export function checkpointCount(fields, values) {
  const f = (fields || []).find((x) => x && x.type === "stops");
  const path = f && values ? values[f.path] : null;
  if (!f || !Array.isArray(path)) return 0;
  const set = new Set((Array.isArray(values[f.key]) ? values[f.key] : []).filter((i) => Number.isInteger(i) && i < path.length));
  const last = lastPointOf(f, values);
  if (last) set.add(last - 1);
  return set.size;
}

/** Stages of a staged field that open too late to be used: those opening at or after the
    checkpoint that ends the round. [{ stage (from 1), at }]; [] when the step or count is not known. */
export function lateStages(stages, step, count) {
  if (!Array.isArray(stages) || !(step > 0) || !(count > 0)) return [];
  return stages.map((_, i) => ({ stage: i + 1, at: stageOpensAt(i, step) })).filter((s) => s.at >= count);
}

/** The extras a placed field's words need, from the form: { pace } for a path, { step, count }
    for staged regions. */
export function placeExtras(f, fields, texts, now, values) {
  if (!f) return {};
  if (f.type === "path") return { pace: paceOf(f, texts, now) };
  if (f.type === "staged_regions") return { step: stageStepOf(f, texts, now), count: checkpointCount(fields, values) };
  return {};
}

/** Whether the zone has the owner feature ops (zone_info `ops`). */
export function zoneHasOwnerFeatures(info) {
  const ops = info && Array.isArray(info.ops) ? info.ops : [];
  return OWNER_FEATURE_OPS.every((op) => ops.includes(op));
}

/** The most owner features one arena may have here (zone_info `arenas.features_max`). */
export function featuresMax(policy) {
  const v = policy ? policy.features_max : undefined;
  return Number.isInteger(v) && v >= 0 ? v : FEATURES_DEFAULT;
}

/** The ids the zone's operator lets owners install (`owner_may` "listed" and `owner_list`), as a Set;
    empty when owners may install none. */
export function ownerList(policy) {
  if (!policy || policy.owner_may !== "listed" || !Array.isArray(policy.owner_list)) return new Set();
  return new Set(policy.owner_list.filter((x) => typeof x === "string"));
}

/** The `[owner]` of one version of a catalogue entry: {settings: {key: limits}}, or null when that
    version has none (a feature only staff install) or the catalogue does not have it. */
export function ownerOf(entry, version) {
  if (!entry) return null;
  const own = entry.version === version;
  const v = own ? entry : entry.versions && typeof entry.versions === "object" ? entry.versions[version] : undefined;
  const o = v ? v.owner : undefined;
  return o && typeof o === "object" && o.settings && typeof o.settings === "object" ? o : null;
}

/** The fields an owner may set for one version of a catalogue entry: each setting its `[owner]`
    names, the module's (or the pack choice's) own, narrowed to the owner's limits. `fields` are
    settings this page can show, map-bound ones (`map: true`) placed on the arena's map; a stops
    field whose path the owner may not set carries that path's setting as `pathSetting`.
    `elsewhere` the labels of those it can't, which are set on the zone. Null when
    the version has no `[owner]` or the catalogue lacks it. */
export function ownerFields(entry, version) {
  const owner = ownerOf(entry, version);
  const schema = schemaFor(entry, version);
  if (!owner || !schema) return null;
  const fields = [], elsewhere = [];
  const limits = new Map(Object.entries(owner.settings).map(([k, v]) => [lower(k), v && typeof v === "object" ? v : {}]));
  for (const s of schema) {
    const lim = limits.get(lower(s.key));
    if (!lim) continue;
    if (!EDITABLE.has(s.type) && !OWNER_MAP.has(s.type)) { elsewhere.push(s.label || s.key); continue; }
    const f = { ...s };
    if (OWNER_MAP.has(s.type)) f.map = true;
    if (typeof lim.min === "number") f.min = typeof s.min === "number" ? Math.max(s.min, lim.min) : lim.min;
    if (typeof lim.max === "number") f.max = typeof s.max === "number" ? Math.min(s.max, lim.max) : lim.max;
    if (s.type === "choice" && Array.isArray(lim.choices)) {
      const own = Array.isArray(s.choices) ? s.choices : [];
      f.choices = own.filter((c) => lim.choices.some((x) => lower(x) === lower(c)));
    }
    fields.push(f);
  }
  for (const f of fields) {
    if (f.type !== "stops" || fields.some((x) => x.key === f.path)) continue;
    const p = schema.find((x) => x.key === f.path);
    if (p) f.pathSetting = p;
  }
  // what the site knows of the mode's map: a path's pace, each stage's checkpoint
  const known = MODE_MAP[entry.id];
  const spec = (k) => schema.find((x) => lower(x.key) === lower(k)) || null;
  if (known) {
    for (const f of fields) {
      if (f.type === "path" && known.pace && lower(known.pace.path) === lower(f.key) && spec(known.pace.speed)) {
        f.pace = { speed: spec(known.pace.speed), bonus: spec(known.pace.bonus), most: spec(known.pace.most) };
      }
      const st = f.type === "staged_regions" && known.stages ? Object.entries(known.stages).find(([k]) => lower(k) === lower(f.key)) : null;
      if (st) {
        const step = typeof st[1] === "number" ? st[1] : spec(st[1]);
        if (step !== null) f.stageStep = step;
      }
    }
  }
  return { fields, elsewhere };
}

/** The catalogue entries an owner may add to an arena here: on the operator's list, with an
    `[owner]`, and not in the arena already. */
export function installable(entries, policy, installedIds = []) {
  const listed = ownerList(policy);
  const have = new Set(installedIds);
  return (Array.isArray(entries) ? entries : []).filter((e) =>
    e && typeof e.id === "string" && listed.has(e.id) && !have.has(e.id) && ownerOf(e, e.version));
}

/** A field's value text in words: its choice's name, "yes"/"no", or the text with its unit. For
    stops, `values` (placedValues) gives the path, to name the point where the round ends. */
export function valueWords(f, text, values = null) {
  if (text === null || text === undefined || text === "") return "its default";
  const t = String(text);
  const r = f && f.type === "region" ? parseRect(t) : null;
  if (r) return `a rectangle, ${rectWords(r)}`;
  if (f && f.type === "staged_regions") {
    const st = parseStaged(f, t).value;
    if (st) return stagedWords(st);
  }
  // stored stops (from 0), said numbered from 1
  if (f && f.type === "stops" && /^\d+(\s*,\s*\d+)*$/.test(t.trim())) return stopsWords(t.split(",").map(Number), { last: lastPointOf(f, values) });
  if (f && f.choice_names && typeof f.choice_names[t] === "string") return f.choice_names[t];
  return f && f.unit ? `${t} ${f.unit}` : t;
}

/** Whether field `f` is a map-bound one with no default, which a feature needs to run. */
export const needsPlacing = (f) => Boolean(f && f.map && f.type !== "stops" && !f.pack_choice && defaultText(f) === "");

/** What is wrong with `raw` for field `f`, or "": an empty box is the default and fine, except for
    a map-bound field with no default when `required`. `ctx` as parseSetting's (regions, values);
    a region may be a rectangle. A stops box is numbered from 1, as the owner sees it (stopsShown). */
export function fieldProblem(f, raw, ctx = {}, { required = false } = {}) {
  const t = String(raw ?? "").trim();
  if (!t) return required && needsPlacing(f) ? "Place this on the map, or type it." : "";
  // a field's own check, where it takes more than its type does (classic-modes.js: a range of flags)
  if (typeof f.problem === "function") return f.problem(t);
  if (f.type === "staged_regions") return parseStaged(f, t, ctx).error || "";
  if (f.type === "stops") return stopsProblem(f, t, ctx.values ? ctx.values[f.path] : undefined);
  return parseSetting(f, t, { ...ctx, rect: true }).error || "";
}

/** The read values of `fields` from their texts (an empty one its default), for drawing and for a
    stops field's path: { key: value }. A stops field's path the owner may not set is read from
    the arena's own settings `now`, else its default. */
export function placedValues(fields, texts, now = {}) {
  const out = {};
  const own = (k) => {
    const e = Object.entries(now || {}).find(([x]) => lower(x) === lower(k));
    return e && e[1] !== null && e[1] !== undefined ? String(e[1]) : "";
  };
  const read = (s, text) => {
    const t = String(text ?? "").trim() || defaultText(s);
    if (t && s.type === "staged_regions") return parseStaged(s, t).value;
    return t ? parseSetting(s, t, { rect: true, values: out }).value : undefined;
  };
  for (const f of fields) if (f.type === "stops" && f.pathSetting) out[f.path] = read(f.pathSetting, own(f.path));
  for (const f of fields) if (f.type !== "stops") out[f.key] = read(f, texts[f.key]);
  for (const f of fields) if (f.type === "stops") out[f.key] = read(f, texts[f.key]);
  return out;
}

/** What a placed field holds, in words, for under its box: a rectangle's tiles, a path's length
    and the walls under it. `walls` the map's wall tiles, or null. */
export function placedWords(f, value, walls = null, extra = {}) {
  if (f.type === "region" && Array.isArray(value)) return `A rectangle: ${rectWords(value)}.`;
  if (f.type === "path" && Array.isArray(value)) return pathWords(value, walls, { pace: extra.pace || null });
  if (f.type === "staged_regions" && Array.isArray(value) && value.length) {
    const w = stagedWords(value, extra.step);
    let s = `${w[0].toUpperCase()}${w.slice(1)}.`;
    const late = lateStages(value, extra.step, extra.count);
    if (late.length) s += ` ${lateWords(late, extra.count)}`;
    return s;
  }
  return "";
}

/** Stages that open too late (lateStages) in words. */
export function lateWords(late, count) {
  const first = late[0];
  return late.length === 1
    ? `Stage ${first.stage} opens at checkpoint ${first.at}, but the round ends at checkpoint ${count}: it is never used.`
    : `Stages ${late.map((x) => x.stage).join(", ")} open at or after checkpoint ${count}, where the round ends: they are never used.`;
}

/** The typed form of a value for the zone: a choice as the choice spells it, the rest trimmed. */
function sendText(f, raw) {
  const t = String(raw ?? "").trim();
  if (!t) return "";
  const p = parseSetting(f, t);
  if (f.type === "choice" && typeof p.value === "string") return p.value;
  if (f.type === "bool" && typeof p.value === "boolean") return p.value ? "yes" : "no";
  return t;
}

/** set_arena_feature_settings's `settings`: each field whose text changed from the arena's own (a
    field emptied that was set is null, back to the default), only of `fields`. */
export function settingsArgs(now, typed, fields) {
  const keys = new Map(fields.map((f) => [lower(f.key), f]));
  const before = {};
  for (const [k, v] of Object.entries(now && typeof now === "object" ? now : {})) {
    const f = keys.get(lower(k));
    if (f) before[f.key] = v;
  }
  const texts = {};
  for (const f of fields) if (typed && f.key in typed) texts[f.key] = sendText(f, typed[f.key]);
  return configureArgs(before, texts, fields);
}

/** An install's `settings`: the fields typed that differ from their default; no nulls. */
export function installArgs(typed, fields) {
  const out = {};
  for (const f of fields) {
    const t = sendText(f, typed ? typed[f.key] : "");
    if (t && t !== defaultText(f)) out[f.key] = t;
  }
  return out;
}

/** An owner feature's state in words. */
export function stateWords(entry) {
  switch (entry && entry.state) {
    case "running": return "Running";
    case "stopped": return "Stopped: the arena is not running";
    case "failed": return entry.error ? `Failed: ${entry.error}` : "Failed";
    default: return "";
  }
}

/** The zone's own packs with a look from an arena_zone_packs answer (zone-link 0.41.0): [{pack_id,
    version, required, feature, zone, arena, look}], each look as the Look editor takes it and each
    values map `{key: text}`. None for a refusal (packsUnknown says which ones hide the part) or a
    pack whose look the editor can't read. */
export function zonePacksOf(r) {
  const ok = r && r.ok && r.data && r.data.ok && typeof r.data.ok === "object" ? r.data.ok : null;
  const texts = (m) => (m && typeof m === "object" && !Array.isArray(m)
    ? Object.fromEntries(Object.entries(m).filter(([k, v]) => typeof k === "string" && typeof v === "string")) : {});
  return (ok && Array.isArray(ok.packs) ? ok.packs : []).flatMap((p) => {
    if (!p || typeof p.pack_id !== "string" || !p.pack_id) return [];
    const look = lookOf(null, null, p.look);
    if (!look) return [];
    return [{
      pack_id: p.pack_id, version: typeof p.version === "string" ? p.version : "",
      required: p.required === true, feature: p.feature === true, zone: texts(p.zone), arena: texts(p.arena), look,
    }];
  });
}

/** Whether an arena_zone_packs refusal says the op isn't known: the site doesn't relay it
    (unknown_op), or the zone is older than 0.41.0 (zone_error unknown_op). Only these hide the Zone
    packs part; any other refusal (busy, a timeout, forbidden, no answer) is shown in it in words. */
export function packsUnknown(r) {
  if (!r || r.ok || !r.error) return false;
  if (r.error.code === "unknown_op") return true;
  return r.error.code === "zone_error" && Boolean(r.data && r.data.error && r.data.error.zone_code === "unknown_op");
}

/** The sentence for a refused arena_zone_packs or set_arena_zone_pack: forbidden in a zone pack's
    words, the rest as featureRefusal says them. With `read` (arena_zone_packs, which OwnerWrites
    doesn't gate) forbidden is the player's rights; else OwnerWrites without `look`. */
export function zonePackRefusal(r, zoneMessage, labels = {}, { read = false } = {}) {
  const zcode = r && r.error && r.error.code === "zone_error" && r.data && r.data.error ? r.data.error.zone_code : "";
  // arena_zone_packs is a read, allowed whatever OwnerWrites says: its forbidden is the player's rights
  if (zcode === "forbidden" && read) return "Your rights in this zone don't let you see this arena's zone packs.";
  if (zcode === "forbidden") return "The zone doesn't let you change zone pack looks here. Its operator decides whether owners may.";
  return featureRefusal(r, zoneMessage, labels);
}

/** The sentence for a refused owner feature op: each of the zone's refusals in plain words, the
    rest as `zoneMessage` says them. `labels` maps a setting key to its label, for bad_settings. */
export function featureRefusal(r, zoneMessage, labels = {}) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  if (r && r.error && r.error.code === "not_official") return "That bundle is not in the Foundation's catalogue, so the site does not send it.";
  switch (zcode) {
    case "forbidden": return "The zone doesn't let you do this. Its operator lists which bundles owners may add and change.";
    case "not_for_owners": return "This bundle's publisher has not made it for arena owners, so only the zone's staff can add it.";
    case "already_installed": return "The arena has this bundle already, or the zone runs it everywhere.";
    case "not_installed": return "The arena does not have this bundle. The list has been brought up to date.";
    case "wrong_version": return "The zone runs another version of this bundle. Its staff update it; try again once they have.";
    case "wrong_state": return "The arena is not open now, so its bundles can't be changed.";
    case "in_use": return "Another bundle the zone runs needs this one, so it can't be removed.";
    case "blocked": return "The zone is in the middle of putting a failed change right. Try again in a while.";
    case "unmet": {
      // The zone's reasons, in the words staff see (zone-features.js unmetWords).
      const list = Array.isArray(d.unmet) ? d.unmet.filter((u) => u && typeof u === "object") : [];
      const head = "The zone does not have what this bundle needs. Its staff can fix this; tell them:";
      return list.length ? [head, ...list.map(unmetWords)].join(" ") : "The zone does not have what this bundle needs. Its staff can tell you why.";
    }
    case "limit_reached":
      if (d.limit === "per_minute") return "That is a lot of changes in a minute. Wait a moment and try again.";
      if (d.limit === "features") return "The arena has as many bundles as the zone allows. Remove one first.";
      if (d.limit === "arenas") return "This bundle runs in as many arenas as a zone allows.";
      return "The zone has reached one of its limits for this.";
    case "bad_settings": {
      const list = Array.isArray(d.settings) ? d.settings : [];
      const names = list.filter((p) => p && typeof p.key === "string").map((p) => labels[lower(p.key)] || p.key);
      return names.length
        ? `The zone did not take ${names.length === 1 ? "the value" : "the values"} for ${names.join(", ")}. Check ${names.length === 1 ? "it" : "them"} against what it takes.`
        : "The zone did not take those settings.";
    }
    case "start_failed": case "load_failed": return `The bundle did not start, so the zone put the arena back as it was.${err.message ? ` It said: ${err.message}` : ""}`;
    case "scope_denied": return "This zone does not take arena changes through the site.";
    case "not_found": return "The zone has no such arena.";
    case "name_refused": return "Zone pack looks can't be set in a numbered arena.";
    case "no_such_pack": return "The zone no longer has that pack. Open the arena again to see its packs now.";
    default: return zoneMessage(r);
  }
}

/* ------------------------------------------------------------ the part */

/** The Game modes intro's second sentence. Only the modes whose spots the site reads from the map's
    labels (arena-builder/modes.js readsLabels) get a checklist; Base duel and Time Trial don't yet,
    so the intro doesn't promise one for every mode. */
export const SPOTS_NOTE = "Where the site can read a mode's spots from the map, its line lists them: ✓ placed; ◐ on the map but not in use yet, or set to another spot than the map's; ● still to place, or set to a spot that isn't on this map.";

/** The shortest time between two of an owner's Look dry runs, in ms (website#508). */
export const DRY_RUN_GAP = 2000;
const dryRunPacers = new Map(); // zone id and arena → pacer

/** The dry-run pacer of arena `name` in zone `zid`, shared by every Look editor of it on the page
    (the Bundles part's and the Look part's), so a redraw or a second part doesn't start it afresh. */
function pacerFor(zid, name) {
  const key = `${zid}\n${name}`;
  if (!dryRunPacers.has(key)) dryRunPacers.set(key, pacer(DRY_RUN_GAP));
  return dryRunPacers.get(key);
}

/** The Look editor of installed bundle `f` (with look `look`) in `editor`: the look settings its
    `[owner]` names, the zone's OwnerLookText (zone_info, when the zone says it) locking text,
    checked with set_arena_feature_settings' dry run and written by it with `look.<key>` values.
    `env`: { el, say, ask, zid, name, policy, left, button, paceDryRuns, entry (its catalogue entry),
    refused(r, fields) → words, reread(r) after a refusal, onSaved(feature) }. The Bundles part's
    Look button and the Look part (showArenaLooks) both open it. */
function openLookEditor(editor, f, look, env) {
  const { el, say, ask, zid, name, policy, left, button, paceDryRuns } = env;
  const label = f.name || f.id;
  const rows = lookRows(look, { owner: ownerOf(env.entry, f.version), ownerLookText: policy && policy.owner_look_text ? policy.owner_look_text : "on" });
  // a zone that answered bad_request to a dry run is older than 0.30.0: it isn't asked again here
  let ownChecks = false;
  showLookEditor(editor, {
    el, say, label, look, rows, own: f.settings || {}, unset: "the zone's look",
    button: (text, cls) => button(text, cls),
    check: async (settings, current = () => true) => {
      if (ownChecks) return { own: true };
      // overtaken before its turn or while it waited: not sent, and its slot isn't taken
      if (!(await paceDryRuns(() => !left() && current()))) return null;
      const a = dryRunAnswer(await ask(zid, "set_arena_feature_settings", { name, id: f.id, settings, dry_run: true }));
      if (!a || left()) return null;
      if (a.own) ownChecks = true;
      return a;
    },
    save: async (settings) => {
      const r = await ask(zid, "set_arena_feature_settings", { name, id: f.id, settings });
      if (!r || left()) return null;
      if (!r.ok) await env.reread(r);
      return r;
    },
    refused: (r) => env.refused(r, look.settings.map((s) => ({ key: `look.${s.key}`, label: s.name || s.key }))),
    settingsAfter: (ok, guess) => (ok.feature && ok.feature.id === f.id && ok.feature.settings ? ok.feature.settings : guess),
    onSaved: (settings, ok) => {
      const feature = ok.feature && ok.feature.id === f.id ? ok.feature : { ...f, settings };
      Object.assign(f, feature);
      env.onSaved(feature);
    },
    onClose: () => editor.replaceChildren(),
  });
}

/** Appends the arena's Looks part to `box` (My arenas' Look part, website#522): each bundle running
    in arena `name` whose pack has a look, while the zone's operator lists it for owners, with a Look
    button that opens its Look editor in the part, as the Look button on Map and modes does (the same
    writes, refusals and reread). `ctx`: { el, say, ask, zoneMessage, left, policy, fetchImpl, zid,
    rights, packStaff, content, part(title, key), button, onChanged }; `content`, when given, is
    the page's arena_content answer (or a promise of it), used instead of asking again. Without
    arena_settings in `rights.bundles` (where the zone says the player's rights) the part says why
    instead. The part is in `box` before the first wait, so a caller may go on drawing the parts
    below it meanwhile. Answers the part. */
export async function showArenaLooks(name, box, ctx) {
  const { el, say, ask, zoneMessage, left, policy, fetchImpl, zid, part, button } = ctx;
  const sec = part("Looks", "looks");
  box.append(sec);
  const lead = el("p", "hint", "How the bundles running here look in this arena, where their publisher lets owners change it. A row left on the zone's look follows the zone.");
  sec.append(lead);
  // a look is the bundle's settings too: set_arena_feature_settings takes arena_settings here
  const setsOk = !ctx.rights || !ctx.rights.bundles || ctx.rights.bundles.has("arena_settings");
  if (!setsOk) {
    const why = el("p", "hint lp-off", "Your rights in this arena don't include its bundles' settings, so their looks aren't changed from here. The zone's staff list decides that.");
    sec.append(why);
    // zone-wide staff here only for the zone packs (my-arenas.js packStaff): where the arena has a
    // zone pack with a look of the zone's own (not a bundle's) and owners may change looks, those
    // looks are theirs on Map and modes, as its Zone packs part offers them
    const writes = Array.isArray(policy && policy.owner_writes) && policy.owner_writes.includes("look");
    if (ctx.packStaff && writes) {
      const r = await ask(zid, "arena_zone_packs", { name });
      if (left()) return sec;
      if (zonePacksOf(r).some((p) => !p.feature)) {
        why.textContent = "As the zone's staff you can change this arena's zone packs' looks on Map and modes (Zone packs), not its bundles' looks.";
      }
    }
    return sec;
  }
  const loading = el("p", "hint", "Reading the arena's bundles…");
  sec.append(loading);
  const [cat, read] = await Promise.all([
    api(`/api/me/zones/${encodeURIComponent(zid)}/catalogue`, {}, fetchImpl),
    ctx.content ? ctx.content : ask(zid, "arena_content", { name }),
  ]);
  if (left()) return sec;
  if (!read || !read.ok) {
    loading.className = "formmsg";
    loading.textContent = read ? featureRefusal(read, zoneMessage) : "The zone did not answer.";
    return sec;
  }
  loading.remove();
  const entries = cat && cat.ok && cat.data && Array.isArray(cat.data.features) ? cat.data.features : [];
  const byId = new Map(entries.filter((e) => e && typeof e.id === "string").map((e) => [e.id, e]));
  const listed = ownerList(policy);
  const featuresIn = (c) => (Array.isArray(c && c.features) ? c.features.filter((f) => f && typeof f.id === "string") : []);
  let features = featuresIn(read.data && read.data.ok);
  const ul = el("ul", "ow-list of-list lp-list");
  const editor = el("div", "of-editor");
  sec.append(ul, editor);
  const labelsOf = (fields) => Object.fromEntries((fields || []).map((f) => [lower(f.key), f.label || f.key]));
  const lookFor = (f) => (listed.has(f.id) ? lookOf(byId.get(f.id), f.version, f.look) : null);

  function showList() {
    ul.replaceChildren();
    const withLook = features.map((f) => [f, lookFor(f)]).filter(([, look]) => look);
    if (!withLook.length) {
      ul.append(el("li", "hint lp-none", "None of the bundles running here has a look owners can change."));
      return;
    }
    for (const [f, look] of withLook) {
      const li = el("li", "ow-row");
      li.dataset.featureId = f.id;
      const b = button("Look");
      b.setAttribute("aria-label", `Look of ${f.name || f.id}`);
      b.addEventListener("click", () => openLookEditor(editor, f, look, {
        el, say, ask, zid, name, policy, left, button, paceDryRuns: pacerFor(zid, name), entry: byId.get(f.id),
        refused: (r, fields) => featureRefusal(r, zoneMessage, labelsOf(fields)),
        reread,
        onSaved: (feature) => {
          features = features.map((x) => (x.id === f.id ? feature : x));
          if (ctx.onChanged) ctx.onChanged();
        },
      }));
      const acts = el("span", "of-acts");
      acts.append(b);
      li.append(el("span", "grow", `${f.name || f.id} ${f.version || ""}`.trim()), acts);
      ul.append(li);
    }
  }

  /** After a refusal that says the arena is not as this page thought, reads it again. */
  async function reread(r) {
    const code = r && r.data && r.data.error ? r.data.error.zone_code : "";
    if (!["not_installed", "already_installed", "wrong_state"].includes(code)) return;
    const again = await ask(zid, "arena_content", { name });
    if (!again || left() || !again.ok) return;
    features = featuresIn(again.data && again.data.ok);
    showList();
  }

  showList();
  return sec;
}

/** Appends the arena's Bundles part to `box`: its game modes, then the other bundles running here.
    `content` is the arena's arena_content; `ctx` as showOwnerEditors's, with `part`, `button` and
    `status` from it. */
export async function showOwnerFeatures(name, box, content, ctx) {
  const { el, say, ask, zoneMessage, left, policy, fetchImpl, zid, part, button, status } = ctx;
  const comod = !!ctx.comod;
  // A bundle's settings, where the zone says the player's rights (website#501): set_arena_feature_settings
  // takes arena_settings for the arena or the zone-wide zonelink_features (zone-rights.js `bundles`)
  const setsOk = !ctx.rights || !ctx.rights.bundles || ctx.rights.bundles.has("arena_settings");
  // The Look editors' dry runs, spaced out (website#508): the link limits them only by `busy`. One
  // pacer per zone and arena for the page's life, so a redraw of the part doesn't start it afresh.
  const paceDryRuns = pacerFor(zid, name);
  // The builder's map (arena-builder/place.js builderMap, website#476): { place(id, row) → whether it
  // places the spot, labels() → its draft of the map's labels or null, watch(fn), usable() → whether
  // the checklists read the arena's own map (Use it), settles(fn): fn(labels) is called after a Put
  // on the arena plays at once }. Absent: none.
  const placer = ctx.placer || null;
  // The Bundles part keeps its title and its key "features", which the tab, the Edit links and
  // openOwnerPart use. Inside it (website#475) two parts: the game modes, each with the checklist the
  // map's labels say and the Add box; then the other bundles running here, the arena's own and the
  // zone's. Each draws its own list and opens its editors in its own.
  const sec = part("Bundles", "features");
  box.append(sec);
  const listed = ownerList(policy);
  const max = featuresMax(policy);
  // staff here only for the zone packs' looks (ctx.packStaff, without arena_settings): not a
  // co-moderator's way with the bundles' settings
  const packsOnly = comod && !setsOk && Boolean(ctx.packStaff);
  sec.append(el("p", "hint", packsOnly
    ? "The game modes and other bundles the arena's owner added. As the zone's staff you can change its zone packs' looks here, not its bundles."
    : comod
    ? "The game modes and other bundles the arena's owner added. You can change the settings their publishers let owners change."
    : "Game modes and other bundles for your arena, from those the zone's operator lists for owners. Each one's publisher says which of its settings you can change."));
  const loading = el("p", "hint", "Reading the catalogue…");
  sec.append(loading);
  // The zone's own bundles are read with the catalogue: a zone that does not answer list_features, or
  // a player it will not ask, simply sees the arena's own, and is told nothing of the asking.
  // The zone's own packs with a look, and this arena's values for them (zone-link 0.41.0,
  // website#549): a zone that doesn't answer arena_zone_packs (older, or a site that doesn't relay
  // it yet) shows no Zone packs part, and is told nothing of the asking.
  const [cat, zoneR, packsR] = await Promise.all([
    api(`/api/me/zones/${encodeURIComponent(zid)}/catalogue`, {}, fetchImpl),
    ask(zid, "list_features"),
    ask(zid, "arena_zone_packs", { name }),
  ]);
  if (left()) return;
  loading.remove();
  const entries = cat && cat.ok && cat.data && Array.isArray(cat.data.features) ? cat.data.features : [];
  const byId = new Map(entries.filter((e) => e && typeof e.id === "string").map((e) => [e.id, e]));
  let features = Array.isArray(content.features) ? content.features.filter((f) => f && typeof f.id === "string") : [];
  // The arena's owner settings (arena_content's), for the classic modes the wizard sets up from them
  // (classic-modes.js, website#436): soccer and flag games. Read again before each setup.
  let ownerSettings = Array.isArray(content.settings) ? content.settings : [];
  const allSettings = Boolean(policy && policy.owner_settings_all === true);
  // A classic mode is set with set_arena_settings, so as the arena's All settings: where the zone
  // lets owners write settings from the site (zone-owner.js ownerKinds' "settings"), and, where the
  // zone says the player's rights, with arena_settings itself (zonelink_features alone doesn't give
  // this op).
  const classicOk = Array.isArray(policy && policy.owner_writes) && policy.owner_writes.includes("settings")
    && (!ctx.rights || Boolean(ctx.rights.caps && ctx.rights.caps.has("arena_settings")));
  const zoneWide = (zoneR && zoneR.ok && zoneR.data && zoneR.data.ok && Array.isArray(zoneR.data.ok.features)
    ? zoneR.data.ok.features : []).filter((f) => f && typeof f.id === "string" && f.scope === "zone");

  const count = el("p", "hint");
  const addBox = el("div", "of-add");
  const modeKit = { ul: el("ul", "ow-list of-list"), editor: el("div", "of-editor"), msg: status() };
  const otherKit = { ul: el("ul", "ow-list of-list"), editor: el("div", "of-editor"), msg: status() };
  const addMsg = status();
  const zoneBox = el("div", "of-zone");
  const modes = part("Game modes");
  const here = part("Bundles running here");
  modes.append(el("p", "hint", comod
    ? `The game modes the arena's owner added. ${SPOTS_NOTE}`
    : `The game modes for your arena. ${SPOTS_NOTE}`),
  modeKit.ul, modeKit.editor, modeKit.msg);
  // A co-moderator adds nothing, so the Add box and what it says are not theirs.
  if (!comod) modes.append(addBox, addMsg);
  // The zone-wide bundles are spoken of only when list_features showed some to this player.
  here.append(el("p", "hint", comod
    ? `The other bundles the arena's owner added${zoneWide.length ? ", and the ones the zone runs across the whole zone" : ""}.`
    : `The other bundles for your arena${zoneWide.length ? ", and the ones the zone's operator runs across the whole zone" : ""}.`),
  count, otherKit.ul, zoneBox, otherKit.editor, otherKit.msg);
  sec.append(modes, here);
  // the Zone packs part: hidden only where the op isn't known; any other refusal is said in it
  if (packsR && packsR.ok) {
    const packs = zonePacksOf(packsR);
    if (packs.length) sec.append(zonePacksPart(packs));
  } else if (!packsUnknown(packsR)) {
    const zp = part("Zone packs");
    const why = el("p", "hint of-packs-refused", packsR ? zonePackRefusal(packsR, zoneMessage, {}, { read: true }) : "The zone did not answer.");
    zp.append(el("p", "hint", "Packs the zone's operator gives every arena, such as a HUD."), why);
    sec.append(zp);
  }
  /** Which part a bundle is drawn in: the game modes (arena-builder/modes.js isGameMode), with or
      without a checklist, and every other bundle running here. */
  const kitOf = (f) => (isGameMode(f.id) ? modeKit : otherKit);

  const labelsOf = (fields) => Object.fromEntries((fields || []).map((f) => [lower(f.key), f.label || f.key]));
  const refused = (r, fields) => featureRefusal(r, zoneMessage, labelsOf(fields));
  const after = () => { if (ctx.onChanged) ctx.onChanged(); };

  /** The fields an owner may set for installed feature `f`, and its HUD layouts when the picker
      shows them: { of (ownerFields, without the layout then), layouts (layoutOptions) }. */
  function fieldsOf(f) {
    const entry = byId.get(f.id);
    const of = ownerFields(entry, f.version);
    if (!of || !listed.has(f.id)) return { of, layouts: null };
    const layouts = layoutOptions(entry, f.version, of.fields.find(isLayoutField));
    return { of: layouts ? { ...of, fields: of.fields.filter((x) => !isLayoutField(x)) } : of, layouts };
  }

  /** The look of installed feature `f` when the operator still lists it for owners: the zone's
      (the installed pack's), else the catalogue's for its version. Null without one. */
  function lookFor(f) {
    return listed.has(f.id) ? lookOf(byId.get(f.id), f.version, f.look) : null;
  }

  /** The Look editor for `f` in the kit's editor box: the look settings `[owner]` names, the zone's
      OwnerLookText (zone_info, when the zone says it) locking text, written by
      set_arena_feature_settings with `look.<key>` values. */
  function openLook(f, look, kit) {
    openLookEditor(kit.editor, f, look, {
      el, say, ask, zid, name, policy, left, button, paceDryRuns, entry: byId.get(f.id),
      refused: (r, fields) => refused(r, fields),
      reread,
      onSaved: (feature) => {
        features = features.map((x) => (x.id === f.id ? feature : x));
        after();
      },
    });
  }

  /** The Zone packs part (website#549): the zone's own packs with a look, each with Look when the
      owner may set it here. One that a bundle running here also carries shows its look comes from
      that bundle, as the zone keeps these values without writing them there. */
  function zonePacksPart(list) {
    const zp = part("Zone packs");
    // set_arena_zone_pack is allowed only when OwnerWrites names `look`; where the zone says the
    // player's rights, it takes arena_settings (as set_arena_feature_settings, website#501), or the
    // zone-wide zonelink_arenas in an arena with an owner's record (`ctx.packStaff`, my-arenas.js)
    const writes = Array.isArray(policy && policy.owner_writes) && policy.owner_writes.includes("look");
    const ul = el("ul", "ow-list of-list of-packs");
    const editor = el("div", "of-editor");
    const msg = status();
    zp.append(el("p", "hint", "Packs the zone's operator gives every arena, such as a HUD. You can change how they look in this arena."), ul, editor, msg);
    for (const pack of list) {
      const li = el("li", "ow-row");
      li.dataset.packId = pack.pack_id;
      li.append(el("span", "grow", `${pack.pack_id} ${pack.version}`), el("span", "faint", pack.required ? "Required" : "Optional"));
      if (pack.feature) li.append(el("span", "hint", "A bundle running here carries this pack: its look comes from that bundle's Look."));
      else if (!writes) li.append(el("span", "hint", "The zone's operator doesn't let owners change looks."));
      else if (!setsOk && !ctx.packStaff) li.append(el("span", "hint", "Your rights in this arena don't include its looks."));
      else {
        const b = button("Look", "btn btn-text btn-sm");
        b.setAttribute("aria-label", `Look of ${pack.pack_id}`);
        b.addEventListener("click", () => openPackLook(pack, { editor, msg }));
        li.append(b);
      }
      ul.append(li);
    }
    return zp;
  }

  /** The Look editor for zone pack `pack`, this arena only: every look setting, the zone's
      OwnerLookText locking text unless the player's global group has zonelink_arenas or
      zonelink_features, checked with set_arena_zone_pack's dry_run and written by it. Unset values
      fall back to the zone's. */
  function openPackLook(pack, { editor }) {
    const look = pack.look;
    const textOff = lower(policy && policy.owner_look_text ? policy.owner_look_text : "on") === "off";
    const caps = ctx.rights && ctx.rights.caps instanceof Set ? ctx.rights.caps : null;
    const staffText = Boolean(caps && (caps.has("zonelink_arenas") || caps.has("zonelink_features")));
    const rows = lookRows(look, { staff: true }).map((r) => (textOff && !staffText && r.s.type === "text"
      ? { ...r, locked: true, reason: "The zone's operator doesn't let owners change text." }
      : r));
    const labels = Object.fromEntries(look.settings.map((s) => [lower(`look.${s.key}`), s.name || s.key]));
    let ownChecks = false;
    showLookEditor(editor, {
      el, say, label: pack.pack_id, look, rows, own: pack.arena, fallback: pack.zone, baseKnown: true, unset: "the zone's value",
      button: (text, cls) => button(text, cls),
      check: async (settings, current = () => true) => {
        if (ownChecks) return { own: true };
        if (!(await paceDryRuns(() => !left() && current()))) return null;
        const a = dryRunAnswer(await ask(zid, "set_arena_zone_pack", { name, pack_id: pack.pack_id, settings, dry_run: true }));
        if (!a || left()) return null;
        if (a.own) ownChecks = true;
        return a;
      },
      save: async (settings) => {
        const r = await ask(zid, "set_arena_zone_pack", { name, pack_id: pack.pack_id, settings });
        return !r || left() ? null : r;
      },
      refused: (r) => zonePackRefusal(r, zoneMessage, labels),
      settingsAfter: (ok, guess) => (ok.pack && ok.pack.pack_id === pack.pack_id && ok.pack.arena && typeof ok.pack.arena === "object" ? ok.pack.arena : guess),
      onSaved: (settings, ok) => {
        const fresh = ok.pack && ok.pack.pack_id === pack.pack_id ? zonePacksOf({ ok: true, data: { ok: { packs: [ok.pack] } } })[0] : null;
        if (fresh) Object.assign(pack, fresh);
        else pack.arena = settings;
      },
      onClose: () => editor.replaceChildren(),
    });
  }

  /** Bumped on each redraw of the list and of the Add box, so a checklist or an ordering read from
      the map is drawn into the part that is on the page when it arrives (website#475). */
  let listGen = 0, addGen = 0;

  /** A bundle's checklist under its line: the map-bound spots its mode needs, read from the map's
      labels (the builder's draft of them while one is placed, website#476). Place it places the spot
      on the builder's map in place; where there is none (My zones' Change, or a player who can't put
      a map on the arena), it opens the bundle's settings, whose map form places it. */
  const checklists = new Set();
  function drawChecklist(li, f, fields, gen, kit) {
    const box = el("div", "of-need");
    li.append(box);
    // seq: each fill asked for is numbered, and only the latest draws, so a fill that answers late
    // (the arena's map read) can't draw the arena's labels and hash over a draft's drawn since
    const one = { box, f, fields, gen, kit, seq: 0 };
    checklists.add(one);
    const n = ++one.seq;
    void Promise.all([mapLabels(), arenaMap(), linesSha()]).then(([labels, read, sha]) => {
      readMapNow = read.map;
      if (n === one.seq) fillChecklist(one, labels, sha);
    });
  }
  // the arena's map as read (arenaMap), for the checklists' rock check where no builder draws one
  let readMapNow = null;
  // the map the checklists' labels are of: the builder's tiles (the arena's, or a new one on show)
  // with the regions its labels make, as Put on writes them (a new map's bytes carry none of its
  // labels yet; a placed label is a region by its name), else the arena's as read
  const checkMap = (labels) => {
    const shown = placer && typeof placer.shown === "function" ? placer.shown() : null;
    if (!shown) return readMapNow;
    let regions = shown.regions || [];
    try { regions = toRegions(Array.isArray(labels) ? labels : []); } catch { /* the map's own, then */ }
    return { ...shown, regions };
  };
  /** Draws one checklist from `labels`, read from the map whose SHA-256 is `sha`: each line carries
      it (row.sha), and Use it writes only while the arena still plays that map. */
  function fillChecklist({ box, f, fields, gen, kit }, labels, sha) {
    if (left() || gen !== listGen || labels === null) return;
    const rows = modeChecklist(fields, labels, f.id, f.settings, checkMap(labels)).map((r) => ({ ...r, sha }));
    box.replaceChildren();
    showChecklist(box, rows, {
      el, button, name: f.name || f.id,
      // My zones (no builder): the map read is the arena's, with another one pending to replace it
      pending: !placer && content.pending_map ? content.pending_map.name || "a new map" : "",
      // Place it ends in the bundle's settings (Save, or Use it after a Put on): not without them
      place: listed.has(f.id) && setsOk ? (row) => placeSpot(f, row, kit) : null,
      use: listed.has(f.id) && setsOk && mayUse() ? (row, b) => useSpot(f, row, b, kit) : null,
    });
  }
  // The builder's draft changed: each checklist reads it at once, without drawing the list again.
  if (placer && typeof placer.watch === "function") {
    placer.watch((labels) => {
      // the hash of the map these labels are of, taken now: the builder's bytes as they are
      const sha = linesSha();
      for (const c of checklists) {
        if (c.gen !== listGen) { checklists.delete(c); continue; }
        const n = ++c.seq;
        void sha.then((x) => { if (n === c.seq) fillChecklist(c, labels, x); });
      }
    });
  }

  /** The arena's bundles as the zone has them now (arena_content read anew), kept as `features`:
      before any write that fills an unset setting, so a value set since this page read the arena
      (in another tab, on My zones, in game) is never overwritten, and a bundle removed meanwhile is
      left alone. { ok: true } or { error } in words; null when the page was left. */
  const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== "";
  async function freshFeatures() {
    const r = await ask(zid, "arena_content", { name });
    if (!r || left()) return null;
    if (!r.ok) return { error: zoneMessage(r) };
    const c = r.data && r.data.ok ? r.data.ok : {};
    features = Array.isArray(c.features) ? c.features.filter((f) => f && typeof f.id === "string") : [];
    // the map the arena plays (its SHA-256, or "" for none of its own) and one pending, for Use it
    const sha = c.map && typeof c.map.sha256 === "string" ? c.map.sha256.toLowerCase() : "";
    return { ok: true, sha, pending: c.pending_map || null };
  }
  /** The SHA-256 of the map the checklists read their lines from: the builder's (the arena's map as
      the page has it), else the arena's as read here. "" when it isn't known. */
  const linesSha = async () => (placer && typeof placer.sha === "function" ? placer.sha() : (await arenaMap()).sha);
  /** Words when `fresh` (freshFeatures) says the arena's map is no longer `was`, the SHA-256 of the
      map a line was drawn from (changed elsewhere: staff, a co-mod, another tab, another device), or
      one is pending; "" when it is that map. The checklists then read the map again. */
  function mapMovedWords(fresh, was) {
    if (fresh.pending) return `A map is pending for ${name}, so its spots aren't this map's for long: nothing was set. Use it once it's in.`;
    if (fresh.sha && was && fresh.sha === was) return "";
    // Neither has a hash: arena_content names no map of the arena's own and the line's map had
    // none either. Anything else fails closed: arena_content saying map: null while the line was
    // drawn from bytes get_map served (so it has their hash) sets nothing.
    if (!fresh.sha && !was) return "";
    return `${name}'s map has changed since this page read it: nothing was set. The lines below are read again from the map it plays now.`;
  }
  /** After a refusal for a changed map: the builder or the checklists read the arena's map again.
      Meanwhile the lines say so and offer nothing to press: none can write the old map's spot. */
  function readMapAgain() {
    for (const c of checklists) {
      if (c.gen !== listGen) { checklists.delete(c); continue; }
      c.box.replaceChildren(el("p", "hint", `Reading ${name}'s map again…`));
    }
    const read = placer && typeof placer.resync === "function" ? Promise.resolve(placer.resync()) : arenaMap(true);
    // My zones: a read that failed says so where the lines were, rather than leave them empty
    const failed = (note) => {
      for (const c of checklists) {
        if (c.gen !== listGen) { checklists.delete(c); continue; }
        c.seq += 1; // a fill still under way draws nothing over this
        c.box.replaceChildren(el("p", "formmsg", `${name}'s map could not be read again, so its spots aren't listed here.${note ? ` ${note}` : ""} Open this part again to try once more.`));
      }
    };
    void read.then((m) => {
      if (left()) return;
      if (!placer && !(m && m.map)) failed(m && m.note ? m.note : "");
      else showList();
    }, () => { if (!left()) failed(""); });
  }
  const ownOf = (f) => new Map(Object.entries((f && f.settings) || {}).map(([k, v]) => [lower(k), v]));
  /** Sets `typed` (field key → text) in bundle `f`: the words for what happened, or null when the
      page was left. */
  async function setSpots(f, typed, fields) {
    const settings = settingsArgs(f.settings, typed, fields);
    if (!Object.keys(settings).length) return "";
    // Put on waits while a settings write runs, so an old map's write can't land after a new map's
    const done = placer && typeof placer.writing === "function" ? placer.writing() : () => {};
    let r;
    try { r = await ask(zid, "set_arena_feature_settings", { name, id: f.id, settings }); } finally { done(); }
    if (!r || left()) return null;
    const label = f.name || f.id;
    const which = fields.filter((x) => x.key in settings).map((x) => x.label || x.key).join(", ");
    if (!r.ok) return `${label} isn't using ${which}: ${refused(r, fields)}`;
    const ok = r.data && r.data.ok ? r.data.ok : {};
    const now = ok.feature && ok.feature.id === f.id ? ok.feature : { ...f, settings: { ...(f.settings || {}), ...settings } };
    features = features.map((x) => (x.id === f.id ? now : x));
    return `${label} now uses ${which} from the map.`;
  }

  /** After a Put on the arena plays: each game mode here whose spots #472's mapping reads gets the
      map-bound settings the new map's labels fill and the arena's settings don't hold, as the mode
      wizard writes them on an install (labelTexts), so a spot placed on the map is the one the
      bundle runs with. The arena is read anew first: a setting it holds is the owner's, and stays,
      except on a whole new map (`replace`, a random map): its spots were the old map's, so every
      one the new labels fill is set from them. Answers the words for what was set. */
  async function settleFromLabels(labels, { replace = false } = {}) {
    const fresh = await freshFeatures();
    if (!fresh) return [];
    if (fresh.error) return [`The game modes' spots weren't set, as the arena couldn't be read: ${fresh.error}`];
    const words = [];
    for (const f of features.filter((x) => listed.has(x.id) && readsLabels(x.id))) {
      const { of } = fieldsOf(f);
      const mapFields = of ? of.fields.filter((x) => x.map) : [];
      if (!mapFields.length) continue;
      const own = ownOf(f);
      const texts = labelTexts(f.id, mapFields, labels);
      const typed = {};
      for (const x of mapFields) {
        const text = String(texts[x.key] ?? "").trim();
        if (text && (replace || !isSet(own.get(lower(x.key)))) && String(own.get(lower(x.key)) ?? "").trim() !== text) typed[x.key] = texts[x.key];
      }
      if (!Object.keys(typed).length) continue;
      const w = await setSpots(f, typed, mapFields);
      if (w === null) return words;
      if (w) words.push(w);
    }
    showList();
    return words;
  }

  /** Use it on a checklist line: a spot on the arena's map that bundle `f`'s settings don't hold
      yet, set as that one setting, after reading the arena anew (set meanwhile: it stays). */
  async function useSpot(f, row, b, kit) {
    b.disabled = true;
    say(kit.msg, "Reading the arena first…", "info");
    const fresh = await freshFeatures();
    if (!fresh) return;
    b.disabled = false;
    if (fresh.error) { say(kit.msg, `Nothing was set, as the arena couldn't be read: ${fresh.error}`); return; }
    const now = features.find((x) => x.id === f.id);
    const label = f.name || f.id;
    if (!now) { say(kit.msg, `${label} isn't in the arena any more: nothing was set.`, "info"); showList(); return; }
    // the line's spot is from the map it was drawn from: written only onto that map
    const moved = mapMovedWords(fresh, row.sha);
    if (left()) return;
    if (moved) { say(kit.msg, moved, "info"); readMapAgain(); return; }
    // a spot held that isn't the map's (row.held) is replaced, if it is still the one the line said
    const held = ownOf(now).get(lower(row.key));
    const heldNow = () => { const x = fieldsOf(now).of?.fields.find((y) => y.key === row.key); return (x && modeText(x, held).trim()) || String(held ?? "").trim(); };
    if (isSet(held) && (!row.held || heldNow() !== row.was)) {
      say(kit.msg, `${row.label} was set in ${label}'s settings meanwhile: it keeps that.`, "info");
      showList();
      return;
    }
    const { of } = fieldsOf(now);
    const fields = of ? of.fields.filter((x) => x.map && x.key === row.key) : [];
    if (!fields.length) { say(kit.msg, `${label} has no ${row.label} to set here.`, "info"); return; }
    const w = await setSpots(now, { [row.key]: row.use }, fields);
    if (w === null) return;
    showList();
    say(kit.msg, w, w.includes(" now uses ") ? "ok" : "error");
  }
  /** Whether Use it may set spots now: the map the checklists read is the arena's (no draft over
      it, and no map pending to replace it). */
  const mayUse = () => (placer && typeof placer.usable === "function" ? placer.usable() : !content.pending_map);
  if (setsOk && placer && typeof placer.settles === "function") placer.settles(settleFromLabels);
  // a new Put on: what an earlier Use it said is old news
  if (placer && typeof placer.puts === "function") placer.puts(() => { say(modeKit.msg, ""); say(otherKit.msg, ""); });

  /** Place it: on the builder's map in place (ctx.placer), or the bundle's settings, whose map form
      places it and whose Save sends it. */
  function placeSpot(f, row, kit) {
    if (placer && placer.place(f.id, row)) return;
    openSettings(f, kit);
    say(kit.msg, `Settings of ${f.name || f.id} is open: place ${row.label} on the map, then Save settings.`, "info");
  }

  /** The zone's bundles, read-only: which arenas run them is the zone's operator's, not this
      arena's owner's. Shown only when list_features answered. */
  function showZone() {
    zoneBox.replaceChildren();
    zoneBox.hidden = !zoneWide.length;
    if (!zoneWide.length) return;
    zoneBox.append(el("p", "hint", "The zone runs these across the whole zone, in every arena:"));
    const ul = el("ul", "ow-list of-list");
    for (const f of zoneWide) {
      const li = el("li", "of-item");
      li.append(el("span", "of-name", `${f.name || f.id} ${f.version || ""}`.trim()),
        el("span", `of-state of-${f.state || "unknown"}`, stateWords(f)));
      li.append(el("p", "hint", `${whereWords(f)}: only the zone's operator changes it, not here.`));
      ul.append(li);
    }
    zoneBox.append(ul);
  }

  function showList() {
    const gen = ++listGen;
    for (const kit of [modeKit, otherKit]) kit.ul.replaceChildren();
    const modes = features.filter((f) => isGameMode(f.id));
    const others = features.filter((f) => !isGameMode(f.id));
    // The count under Bundles running here is of the bundles listed there; the zone's limit counts
    // the game modes above too, so it is said as one for the whole arena.
    const n = others.length, all = features.length;
    count.textContent = comod ? "" : `${n} other ${n === 1 ? "bundle" : "bundles"} here. With the game modes above, ${all} of the ${max} the zone allows in one arena.`;
    count.hidden = comod;
    if (!modes.length) modeKit.ul.append(el("li", "hint", comod ? "The arena has no game modes of its owner's." : "No game modes in your arena yet."));
    if (!others.length) otherKit.ul.append(el("li", "hint", comod ? "The arena has no bundles of its owner's." : "No bundles in your arena yet."));
    for (const f of features) {
      const kit = kitOf(f);
      const { ul } = kit;
      const li = el("li", "of-item");
      const title = el("span", "of-name", `${f.name || f.id} ${f.version || ""}`.trim());
      const state = el("span", `of-state of-${f.state || "unknown"}`, stateWords(f));
      li.append(title, state);
      const { of: fields, layouts } = fieldsOf(f);
      const acts = el("span", "of-acts");
      if (listed.has(f.id) && fields && (fields.fields.length || fields.elsewhere.length) && !setsOk) {
        li.append(el("p", "hint", "Your rights in this arena don't include its bundles' settings. The zone's staff list decides that."));
      } else if (listed.has(f.id) && fields && (fields.fields.length || fields.elsewhere.length)) {
        const b = button(`Settings of ${f.name || f.id}`);
        b.addEventListener("click", () => openSettings(f, kit));
        acts.append(b);
      } else if (!listed.has(f.id)) {
        li.append(el("p", "hint", comod
          ? "The zone's operator no longer lists it for owners, so its settings are not changed from here."
          : "The zone's operator no longer lists it for owners: it keeps running, and you can still remove it."));
      } else if (!fields) {
        li.append(el("p", "hint", "The catalogue does not say which of this version's settings owners may change."));
      }
      const look = setsOk ? lookFor(f) : null; // a look is the bundle's settings too
      if (look) {
        const b = button("Look");
        b.setAttribute("aria-label", `Look of ${f.name || f.id}`);
        b.addEventListener("click", () => openLook(f, look, kit));
        acts.append(b);
      }
      if (!comod) acts.append(removeButton(f, kit));
      li.append(acts);
      if (fields && fields.fields.some((x) => x && x.map)) drawChecklist(li, f, fields.fields, gen, kit);
      if (layouts && setsOk) {
        showLayoutPicker(li, f, {
          el, button, say, opts: layouts, label: f.name || f.id,
          save: async (settings) => {
            const r = await ask(zid, "set_arena_feature_settings", { name, id: f.id, settings });
            if (!r || left()) return null;
            if (!r.ok) await reread(r);
            return r;
          },
          refused: (r) => refused(r, [{ key: layouts.key, label: "the HUD layout" }]),
          onSaved: (feature) => {
            features = features.map((x) => (x.id === f.id ? feature : x));
            Object.assign(f, feature);
            after();
          },
        });
      }
      ul.append(li);
    }
  }

  function removeButton(f, kit) {
    const { editor, msg } = kit;
    const label = f.name || f.id;
    const rm = button("Remove");
    rm.setAttribute("aria-label", `Remove ${label}`);
    rm.addEventListener("click", () => {
      const ask2 = el("div", "of-ask");
      ask2.append(el("p", "", `Remove ${label} from ${name}? Its settings here go with it.`));
      const yes = button(`Remove ${label}`, "btn btn-primary btn-sm");
      const no = button("Cancel", "btn btn-text");
      ask2.append(yes, no);
      editor.replaceChildren(ask2);
      yes.focus?.();
      no.addEventListener("click", () => { editor.replaceChildren(); rm.focus?.(); });
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        say(msg, `Removing ${label}…`, "info");
        const r = await ask(zid, "remove_arena_feature", { name, id: f.id });
        if (!r || left()) return;
        editor.replaceChildren();
        if (!r.ok) { say(msg, refused(r)); await reread(r); return; }
        features = features.filter((x) => x.id !== f.id);
        showList();
        showAdd();
        say(msg, `Removed ${label} from ${name}.`, "ok");
        after();
      });
    });
    return rm;
  }

  /** After a refusal that says the arena is not as this page thought, reads it again. */
  async function reread(r) {
    const code = r && r.data && r.data.error ? r.data.error.zone_code : "";
    if (!["not_installed", "already_installed", "wrong_state"].includes(code)) return;
    const again = await ask(zid, "arena_content", { name });
    if (!again || left() || !again.ok) return;
    const c = again.data && again.data.ok ? again.data.ok : {};
    features = Array.isArray(c.features) ? c.features.filter((f) => f && typeof f.id === "string") : [];
    showList();
    showAdd();
  }

  /** The arena's map, read once for this part: { map, note } (map null when it can't be read). With
      `again`, read anew (the owner may have changed it in the map editor, website#240): each form's
      map follows (mapWatchers). */
  let mapRead = null;
  const mapWatchers = new Set();
  // The page's own read of the map (ctx.mapAnswer, the get_map answer the Map and modes tab draws
  // its map from), taken for the first read here so the tab asks get_map once on load.
  let firstMap = ctx.mapAnswer || null;
  const askMap = (op, args) => {
    if (op === "get_map" && firstMap) { const p = firstMap; firstMap = null; return p; }
    return ask(zid, op, args);
  };
  /** readMap's answer with the map file's SHA-256 (get_map), which a mode saved to the Armory keeps
      with its placed values; where get_map gives none, that of the bytes read (Use it and Save check
      the arena still plays them): { map, sha, note }. */
  async function hashedMap({ map, r }) {
    const m = map && r && r.ok && r.data && r.data.ok ? r.data.ok.map : null;
    let sha = m ? String(m.sha256 || "").toLowerCase() : "";
    if (m && !/^[0-9a-f]{64}$/.test(sha)) sha = await hexSha(fromB64(m.data));
    return {
      map,
      sha: /^[0-9a-f]{64}$/.test(sha) ? sha : "",
      note: map ? "" : r && !r.ok ? zoneMessage(r) : "The arena's map could not be read. Type the values; the zone checks them against the map.",
    };
  }
  /** The map the zone serves for the arena now, read for a check only: no form or line follows it. */
  const servedMap = () => readMap((op, args) => ask(zid, op, args), name).then(hashedMap, () => ({ map: null, sha: "", note: "" }));
  const arenaMap = (again = false) => {
    if (mapRead && !again) return mapRead;
    if (again) firstMap = null;
    mapRead = readMap(askMap, name).then(hashedMap);
    if (again) { const read = mapRead; read.then((m) => { if (read === mapRead) for (const w of mapWatchers) w(m); }); }
    return mapRead;
  };

  /** The map's labels (labels.js fromRegions), which a mode's spots are read from (website#475).
      null while the map can't be read: no checklist and no ordering is drawn then, rather than
      saying every spot a mode needs is missing. */
  const mapLabels = () => arenaMap().then(({ map }) => {
    const draft = placer && typeof placer.labels === "function" ? placer.labels() : null;
    if (draft) return draft;
    if (!map) return null;
    try { return fromRegions(map.regions || []); } catch { return null; }
  });

  /** The account's Armory, for the wizard: read a saved mode, save one, and the pilot names a mode
      may be credited to (null without an account session: then the wizard offers no Save). */
  const saved = armory(fetchImpl);
  let namesRead = null;
  const armoryCtx = {
    load: (id) => saved.get(id),
    save: (mode) => saved.save(mode),
    share: (id) => saved.share(id),
    // the game mode editor's too (website#576): its modes listed, and saved again
    list: () => saved.list(),
    replace: (id, mode) => saved.replace(id, mode),
    names: () => {
      namesRead ||= api("/api/me", {}, fetchImpl).then((r) => {
        const a = r && r.ok && r.data ? r.data.account || r.data : null;
        const list = a && Array.isArray(a.names) ? a.names.map((n) => n && n.name).filter((n) => typeof n === "string" && n) : [];
        return list.length ? list : null;
      });
      return namesRead;
    },
  };

  /** Where the wizard's Graphics step finds pictures: the account's Armory (null without an
      account session) and the Foundry. */
  const graphicsSources = {
    mine: () => armoryCtx.names().then((n) => (n ? saved.listAll() : null)),
    foundry: (kind, page) => foundry(fetchImpl).list({ kind, page }),
  };

  /** A form of `fields`, filled from `now` (the arena's own texts; a field it has none of shows its
      default). Map-bound fields are placed on the arena's map, one map for them all. `required`:
      a map-bound field with no default must be set (an install). Returns { form, read() → { typed,
      bad }, inputOf(key) → the field's box }. */
  function fieldsForm(fields, now, idp, { required = false } = {}) {
    const form = el("form", "acct-form of-form");
    form.setAttribute("novalidate", "");
    const boxes = [];
    const mapFields = fields.filter((f) => f.map);
    // `stage`: for each staged field, the stage (from 0) clicks go into; -1 or none, the last
    // sha: the SHA-256 of the map drawn here, which the map-placed values are placed on ("" for none)
    const place = { map: null, sha: "", active: mapFields[0] || null, drag: null, stage: {} };
    // A stops box shows route points numbered from 1; the rest of the page, and the zone, get
    // the stored text, numbered from 0.
    // A choice box whose arena value isn't one of its options (one the owner may no longer pick)
    // shows it as an option of its own, KEPT, until the player picks another: it is what the box
    // stands for, so a Save leaves it alone, and Default is a pick of its own (setChoice).
    const stored = (b) => (b.input.value === KEPT ? b.input.kept : b.f.type === "stops" ? stopsStored(b.input.value) : b.input.value);
    // The KEPT option for the arena's value `text`, when no other option is it; none otherwise.
    // Answers whether there is one. Leaves the box's pick to the caller.
    const keepOption = (input, f, text) => {
      for (const o of [...input.children]) if (o.value === KEPT) o.remove();
      input.kept = null;
      const want = text ? sendText(f, text) : "";
      if (!want || [...input.children].some((o) => o.value === want)) return false;
      const k = el("option", "", `${valueWords(f, text)} (the arena's now; you can't pick it)`);
      k.value = KEPT;
      const [def, ...rest] = [...input.children];
      input.replaceChildren(def, k, ...rest);
      input.kept = text;
      return true;
    };
    const setChoice = (input, f, text) => {
      input.value = keepOption(input, f, text) ? KEPT : text ? sendText(f, text) : "";
    };
    const texts = () => Object.fromEntries(boxes.map((b) => [b.f.key, stored(b)]));
    const ctxNow = () => ({ regions: place.map ? new Set(place.map.regions.map((r) => r.name)) : null, values: placedValues(fields, texts(), now) });
    for (const f of fields) {
      const wrap = el("div", "field");
      const id = `${idp}-${f.key}`;
      const l = el("label", "", f.label || f.key);
      l.setAttribute("for", id);
      const own = Object.entries(now || {}).find(([k]) => lower(k) === lower(f.key));
      const text = own && own[1] !== null && own[1] !== undefined ? String(own[1]) : "";
      let input;
      if (f.type === "choice" || f.type === "bool") {
        input = el("select", "select");
        const d = defaultText(f);
        const def = el("option", "", d ? `Default (${valueWords(f, d)})` : "Default");
        def.value = "";
        input.append(def);
        const opts = f.type === "bool" ? ["yes", "no"] : f.choices || [];
        for (const c of opts) {
          const o = el("option", "", valueWords(f, c));
          o.value = String(c);
          input.append(o);
        }
        // the arena's own value, as one of the options, or as one of its own (setChoice)
        setChoice(input, f, text);
        const sw = el("span", "select-wrap");
        sw.append(input);
        wrap.append(l, sw);
      } else {
        // Lists (regions, paths, stops) wrap, so the whole value shows.
        const long = ["regions", "staged_regions", "path", "stops"].includes(f.type);
        input = el(long ? "textarea" : "input", "input");
        if (long) input.setAttribute("rows", "2"); else input.type = "text";
        input.setAttribute("autocomplete", "off");
        if (f.map) input.setAttribute("spellcheck", "false");
        input.value = f.type === "stops" ? stopsShown(text) : text;
        const d = defaultText(f);
        input.placeholder = d ? `Default: ${valueWords(f, d)}` : f.map ? "Not set" : "Default";
        wrap.append(l, input);
      }
      input.id = id;
      const words = [rangeHint(f), f.map ? mapHint(f, { rect: true }) : ""].filter(Boolean).join(" ");
      const hint = el("p", "hint", words);
      hint.id = `${id}-hint`;
      const placed = el("p", "hint of-placed");
      placed.hidden = !f.map;
      input.setAttribute("aria-describedby", `${hint.id} ${id}-placed`);
      placed.id = `${id}-placed`;
      const check = () => {
        const p = fieldProblem(f, input.value === KEPT ? "" : input.value, ctxNow(), { required });
        hint.textContent = p || words;
        hint.dataset.kind = p ? "err" : "";
        input.setAttribute("aria-invalid", p ? "true" : "false");
        return p;
      };
      const changed = () => { check(); redraw(); };
      input.addEventListener("input", changed);
      input.addEventListener("change", changed);
      if (f.map) input.addEventListener("focus", () => { place.active = f; redraw(); });
      wrap.append(hint, placed);
      let stagePick = null;
      if (f.type === "staged_regions") {
        // which stage the next clicks and drags go into, said by the checkpoint it opens at
        const row = el("div", "of-stage-row");
        const sl = el("label", "hint", "Clicks add to ");
        sl.setAttribute("for", `${id}-stage`);
        stagePick = el("select", "select of-stage");
        stagePick.id = `${id}-stage`;
        const sw = el("span", "select-wrap");
        sw.append(stagePick);
        stagePick.addEventListener("change", () => {
          const i = Number(stagePick.value);
          place.active = f;
          place.stage[f.key] = i;
          setText(f, stagedAt(input.value, i));
          redraw();
        });
        // the next clicks and drags go into a new stage
        const next = el("button", "btn btn-sm of-next-stage", "Next stage");
        next.type = "button";
        next.addEventListener("click", () => {
          place.active = f;
          place.stage[f.key] = -1;
          if (place.say) place.say();
          setText(f, stagedNextStage(input.value));
          redraw();
        });
        row.append(sl, sw, next);
        wrap.append(row);
      }
      form.append(wrap);
      boxes.push({ f, input, check, placed, stagePick });
    }

    // The map: one canvas for every map-bound field, the arena's own map.
    const canvas = el("canvas", "fx-canvas of-canvas");
    const mapNote = el("p", "hint fx-mapnote");
    const regionList = el("p", "hint fx-regions");
    if (mapFields.length) {
      const box = el("div", "fx-mapbox of-mapbox");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `The map of ${name}, with the settings drawn on it`);
      const active = el("p", "hint of-active");
      box.append(el("p", "fx-maplabel", `On the map of ${name}`), canvas, active, mapNote, regionList);
      form.append(box);
      place.say = () => { active.textContent = place.active ? `Clicks set: ${place.active.label || place.active.key}. Pick another box to place it instead.` : ""; };
      mapNote.textContent = "Reading the arena's map…";
      listenForPlacing(canvas, {
        canDrag: () => Boolean(place.map && place.active && ["region", "staged_regions"].includes(place.active.type)),
        onDrag: (r) => { place.drag = r; redraw(); },
        onRect: (t) => {
          if (place.active.type !== "staged_regions") { setText(place.active, t); return; }
          const b = boxes.find((x2) => x2.f === place.active);
          if (b) setText(place.active, stagedAddRect(b.input.value, t, stageOf(place.active)));
        },
        onTile: (x, y) => {
          if (!place.map || !place.active) return;
          const b = boxes.find((x2) => x2.f === place.active);
          if (!b) return;
          const t = clickText(place.active, stored(b), x, y, { regionAt: (tx, ty) => regionAt(place.map, tx, ty), values: ctxNow().values, stage: stageOf(place.active) });
          setText(place.active, place.active.type === "stops" ? stopsShown(t) : t);
        },
      });
      const showMap = ({ map, note, sha }) => {
        if (left()) { mapWatchers.delete(showMap); return; }
        place.map = map;
        // a read that failed keeps the hash of the map last drawn: the spots in the boxes are its
        if (map) place.sha = sha || "";
        mapNote.textContent = map ? `Region names are checked against the map of ${name}.` : note;
        canvas.hidden = !map;
        regionList.textContent = map && map.regions.length ? `Regions on this map: ${map.regions.map((r) => r.name).join(", ")}` : (map ? "This map has no regions of its own: drag a rectangle to mark a base." : "");
        for (const b of boxes) b.check();
        redraw();
      };
      mapWatchers.add(showMap);
      arenaMap().then(showMap);
    }
    function setText(f, t) {
      const b = boxes.find((x) => x.f === f);
      if (!b || t === b.input.value) return;
      b.input.value = t;
      b.check();
      redraw();
    }
    function stageOf(f) {
      const i = place.stage[f.key];
      return Number.isInteger(i) ? i : -1;
    }
    /** A staged field's stage list: a choice for each stage there is, said by when it opens, and
        for each new one that can still open before the round ends (one when that isn't known). */
    function stageOptions(b, values) {
      const all = texts();
      const step = stageStepOf(b.f, all, now), count = checkpointCount(fields, values);
      const n = stagedNames(stored(b)).length;
      const at = stageOf(b.f) >= 0 && stageOf(b.f) < n ? stageOf(b.f) : Math.max(0, n - 1);
      const opts = [];
      for (let i = 0; i < n; i++) opts.push([i, stageWhen(i, step)]);
      const fresh = (i) => {
        const w = stageWhen(i, step);
        const label = `A new stage${w.includes(",") ? `, ${w.split(", ")[1]}` : ""}`;
        if (i <= n) return label; // stages n+1 to i (from 1) are copies
        return `${label} (${i === n + 1 ? `stage ${i} keeps` : `stages ${n + 1} to ${i} keep`} the last one's spawns)`;
      };
      if (n === 0) opts.push([0, stageWhen(0, step)]);
      else if (step && count) for (let i = n; stageOpensAt(i, step) < count && i < 16; i++) opts.push([i, fresh(i)]);
      else opts.push([n, fresh(n)]);
      const key = JSON.stringify(opts);
      if (b.stagePick.dataset.opts !== key) {
        b.stagePick.dataset.opts = key;
        b.stagePick.replaceChildren(...opts.map(([i, w]) => { const o = el("option", "", w); o.value = String(i); return o; }));
      }
      b.stagePick.value = String(at);
    }
    function redraw() {
      if (!mapFields.length) return;
      const all = texts();
      const values = placedValues(fields, all, now);
      for (const b of boxes) {
        if (!b.f.map) continue;
        b.placed.textContent = placedWords(b.f, values[b.f.key], place.map ? place.map.walls : null, placeExtras(b.f, fields, all, now, values));
        if (b.stagePick) stageOptions(b, values);
      }
      if (place.say) place.say();
      drawPlacement(canvas, place.map, mapFields, values, { active: place.active ? place.active.key : "", drag: place.drag });
    }
    redraw();

    const read = () => {
      const bad = boxes.find((b) => b.check());
      const typed = texts();
      return { typed, bad: bad ? `${bad.f.label || bad.f.key}: ${fieldProblem(bad.f, bad.input.value, ctxNow(), { required })}` : "" };
    };
    const inputOf = (key) => { const b = boxes.find((x) => x.f.key === key); return b ? b.input : null; };
    /** The text box `b` shows for the settings `own`, as the form first fills it. */
    const shownFor = (b, own) => {
      const o = Object.entries(own || {}).find(([k]) => lower(k) === lower(b.f.key));
      const text = o && o[1] !== null && o[1] !== undefined ? String(o[1]) : "";
      if (b.input.tagName === "SELECT") return text ? sendText(b.f, text) : "";
      return b.f.type === "stops" ? stopsShown(text) : text;
    };
    /** The form's baseline moves from `was` to `own` (the arena's settings now): each box still
        showing its `was` value shows its `own` one, so a later Save sends no value changed elsewhere
        meanwhile; a box the player edited keeps their text. */
    const follow = (was, own) => {
      for (const b of boxes) {
        // a box still showing the arena's unpickable value shows its `was` one too
        const showing = b.input.value === KEPT ? sendText(b.f, b.input.kept) : b.input.value;
        const o = Object.entries(own || {}).find(([k]) => lower(k) === lower(b.f.key));
        const ownText = o && o[1] !== null && o[1] !== undefined ? String(o[1]) : "";
        if (showing !== shownFor(b, was)) {
          // the player's pick stays; the option for the arena's own value follows the arena, so
          // the value it moved from, unpickable, is offered no more (nor sent, picked again)
          if (b.input.tagName === "SELECT" && shownFor(b, was) !== shownFor(b, own)) {
            const pick = b.input.value;
            keepOption(b.input, b.f, ownText);
            b.input.value = pick;
          }
          continue;
        }
        if (b.input.tagName === "SELECT") setChoice(b.input, b.f, ownText);
        else b.input.value = shownFor(b, own);
        b.check();
      }
      redraw();
    };
    /** The map-placed boxes of `keys` back to the arena's values `own` (its settings now): a spot
        placed on a map the arena no longer plays is never sent by a plain Save again; placing it
        anew (a click on the map, or typing) is. */
    const hold = (keys, own) => {
      const want = new Set(keys.map(lower));
      for (const b of boxes) {
        if (!b.f.map || !want.has(lower(b.f.key))) continue;
        const o = Object.entries(own || {}).find(([k]) => lower(k) === lower(b.f.key));
        const text = o && o[1] !== null && o[1] !== undefined ? String(o[1]) : "";
        b.input.value = b.f.type === "stops" ? stopsShown(text) : text;
        b.check();
      }
      redraw();
    };
    return { form, read, inputOf, mapSha: () => place.sha, hold, follow };
  }

  function rangeHint(f) {
    // A module's help for stops speaks of its stored numbering, from 0; owners number from 1.
    if (f.type === "stops") {
      const most = Number.isInteger(f.max) ? ` At most ${f.max}.` : "";
      const end = endsAtLastPoint(f) ? " The last point always ends the round, listed or not." : "";
      return `The route points that are ${String(f.label || f.key).toLowerCase()}, numbered from 1 along the route, start to end.${end}${most}`;
    }
    const help = f.help ? `${f.help} ` : "";
    const unit = f.unit ? ` ${f.unit}` : "";
    if (f.type === "int" || f.type === "number") {
      const lo = typeof f.min === "number" ? f.min : null, hi = typeof f.max === "number" ? f.max : null;
      const kind = f.type === "int" ? "A whole number" : "A number";
      if (lo !== null && hi !== null) return `${help}${kind} from ${lo} to ${hi}${unit}.`;
      if (lo !== null) return `${help}${kind}, at least ${lo}${unit}.`;
      if (hi !== null) return `${help}${kind}, at most ${hi}${unit}.`;
      return `${help}${kind}.`;
    }
    if (f.type === "text") return `${help}Text, up to ${typeof f.max === "number" ? f.max : 64} bytes.`;
    if (f.type === "freq") return `${help}A team number from 0 to 9999.`;
    return help.trim();
  }

  function openSettings(f, kit) {
    const { editor, msg } = kit;
    const { of } = fieldsOf(f);
    if (!of) return;
    const label = f.name || f.id;
    const wrap = el("div", "of-settings");
    const h = el("h5", "h3", `Settings of ${label}`);
    h.setAttribute("tabindex", "-1");
    wrap.append(h);
    if (of.elsewhere.length) wrap.append(el("p", "hint", `Set on the zone, not here: ${of.elsewhere.join(", ")}.`));
    if (!of.fields.length) { editor.replaceChildren(wrap); h.focus?.(); return; }
    wrap.append(el("p", "hint", "Leave a box at its default to use the bundle's own value."));
    const { form, read, mapSha, hold, follow } = fieldsForm(of.fields, f.settings, `of-${f.id}`);
    // The form's baseline becomes `now` (the feature as the zone has it), as Look and the layouts
    // keep theirs: the boxes the player didn't edit follow it, and a later Save sends what differs.
    const rebase = (now) => {
      if (!now) return;
      follow(f.settings, now.settings);
      Object.assign(f, now);
    };
    const save = button("Save settings", "btn btn-primary");
    save.type = "submit";
    const cancel = button("Close", "btn btn-text");
    const acts = el("div", "acts");
    acts.append(save, cancel);
    form.append(acts);
    wrap.append(form);
    editor.replaceChildren(wrap);
    h.focus?.();
    cancel.addEventListener("click", () => editor.replaceChildren());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { typed, bad } = read();
      if (bad) { say(msg, bad); return; }
      const settings = settingsArgs(f.settings, typed, of.fields);
      if (!Object.keys(settings).length) { say(msg, "Nothing has changed.", "info"); return; }
      save.disabled = true;
      // website#506: a map-placed value (a base's region, a spawn's spot) is written only while the
      // arena still plays the map it was placed on, as Use it does: the map may have been replaced
      // elsewhere since this form read it, or one may be pending. The other settings still save.
      const held = await holdPlaced(settings, of.fields, mapSha());
      if (held === null) { save.disabled = false; return; }
      if (held.error) { save.disabled = false; say(msg, held.error); return; }
      // (the arena's values as just read)
      if (held.keys.length) hold(held.keys, (features.find((x) => x.id === f.id) || f).settings);
      if (!Object.keys(settings).length) {
        rebase(features.find((x) => x.id === f.id));
        save.disabled = false;
        say(msg, held.words);
        return;
      }
      say(msg, "Asking the zone… It restarts the bundle in the arena with the new settings.", "info");
      const r = await ask(zid, "set_arena_feature_settings", { name, id: f.id, settings });
      save.disabled = false;
      if (!r || left()) return;
      if (!r.ok) { say(msg, refused(r, of.fields)); await reread(r); return; }
      const ok = r.data && r.data.ok ? r.data.ok : {};
      if (ok.feature && ok.feature.id === f.id) {
        features = features.map((x) => (x.id === f.id ? ok.feature : x));
      } else {
        // A zone that answers without the feature: what was sent is what it now runs with, so the
        // checklist's "set in this arena's settings" follows the save.
        const now = { ...(f.settings || {}) };
        for (const [k, v] of Object.entries(settings)) { if (v === null) delete now[k]; else now[k] = v; }
        features = features.map((x) => (x.id === f.id ? { ...x, settings: now } : x));
      }
      const changes = Array.isArray(ok.changes) ? ok.changes : [];
      const byKey = new Map(of.fields.map((x) => [lower(x.key), x]));
      const values = placedValues(of.fields, typed, f.settings);
      const lines = changes.filter((c) => c && typeof c.key === "string").map((c) => {
        const fl = byKey.get(lower(c.key));
        return `${fl ? fl.label || fl.key : c.key}: ${valueWords(fl, c.new, values)}`;
      });
      // a later Save in this form sends what differs from what the arena now runs with
      rebase(features.find((x) => x.id === f.id));
      // what was held back stays in the form, on the map read again, to place and save again
      if (!held.words) editor.replaceChildren();
      showList();
      const saved = lines.length ? `Saved. ${lines.join("; ")}.` : "Saved: nothing needed to change.";
      say(msg, held.words ? `${saved} ${held.words}` : saved, held.words ? "info" : "ok");
      after();
    });
  }

  /** Before a Settings form's Save (website#506): where `settings` (key → value, as sent) holds a
      map-placed field of `fields`, reads the arena anew (arena_content) and, when a map is pending
      or the arena's map isn't `was` (the SHA-256 of the map the form drew, "" for none), takes those
      fields out of `settings` and reads the map again. Answers { words } (words "" when nothing was
      held back), { error } when the arena couldn't be read (nothing is saved then), or null when the
      page was left. The check and the write are two requests: the zone has no compare-and-set. */
  async function holdPlaced(settings, fields, was) {
    const placed = new Map(fields.filter((x) => x && x.map).map((x) => [lower(x.key), x]));
    const keys = Object.keys(settings).filter((k) => placed.has(lower(k)));
    if (!keys.length) return { words: "", keys: [] };
    const fresh = await freshFeatures();
    if (!fresh) return null;
    if (fresh.error) return { error: `Nothing was saved, as the arena couldn't be read to check its map: ${fresh.error}` };
    // arena_content names no map for an arena without a folder of its own (the zone's), while
    // get_map serves the one it plays: that one is read and hashed instead
    let sha = fresh.sha, unread = "";
    if (!fresh.pending && was && !sha) {
      const served = await servedMap();
      if (left()) return null;
      sha = served.sha;
      unread = served.sha ? "" : served.note || "The zone didn't send it.";
    }
    // the form drew no map (it couldn't be read): its values were typed, and the zone checks them
    const moved = fresh.pending || (was && sha !== was);
    if (!moved) return { words: "", keys: [] };
    for (const k of keys) delete settings[k];
    const which = keys.map((k) => placed.get(lower(k)).label || placed.get(lower(k)).key).join(", ");
    readMapAgain();
    if (placer) void arenaMap(true);
    const one = keys.length === 1;
    if (unread) {
      return { keys, words: `${name}'s map couldn't be read to check it is still the one this form drew, so ${which} ${one ? "wasn't" : "weren't"} saved: ${unread} Place ${one ? "it" : "them"} again once it can be read.` };
    }
    return {
      keys,
      words: fresh.pending
        ? `A map is pending for ${name}, so ${which} ${keys.length === 1 ? "wasn't" : "weren't"} saved: the spots placed here may not be on it. Place ${keys.length === 1 ? "it" : "them"} again once it's in.`
        : `${name}'s map has changed since this form read it, so ${which} ${keys.length === 1 ? "wasn't" : "weren't"} saved. The map here is read again: place ${keys.length === 1 ? "it" : "them"} on it, then save again.`,
    };
  }

  /** "Find more on Bundles": a link to the Bundles list, where any bundle can be added (website#328). */
  function findMore() {
    const p = el("p", "hint of-more");
    const a = el("a", "link", "Bundles");
    a.href = "/bundles/";
    p.append("Find more on ", a, ".");
    return p;
  }

  function showAdd() {
    const gen = ++addGen;
    addBox.replaceChildren();
    addBox.wizard = null;
    // The classic modes the arena's own settings make (soccer, flag games), where the zone lets its
    // owner set them: offered beside the bundles, whatever the zone's bundle list (website#436).
    const classic = comod || !classicOk ? [] : classicEntries(ownerSettings, allSettings);
    // what the wizard's forms start from: Set up writes only what the owner changed from it
    const begun = ownerSettings;
    if (comod || (!listed.size && !classic.length)) {
      if (!comod && !listed.size) addBox.append(el("p", "hint", "The zone's operator lists no bundles for owners, so none can be added from here."), findMore());
      return;
    }
    const full = features.length >= max;
    const can = !listed.size || full ? [] : installable(entries, policy, features.map((f) => f.id));
    const h = el("h5", "h3", classic.length ? "Add a game mode or bundle" : "Add a bundle");
    addBox.append(h, findMore());
    const none = !listed.size ? "The zone's operator lists no bundles for owners."
      : full ? `${name} has as many bundles as the zone allows: ${max}. Remove one to add another.`
      : can.length ? ""
      : cat && cat.ok ? "Every bundle the zone lists for owners is in the arena already, or the catalogue has none of them."
      : `The catalogue could not be read, so ${classic.length ? "no bundle" : "nothing"} can be added now.`;
    if (none) addBox.append(el("p", "hint", none));
    if (!can.length && !classic.length) return;
    // What the zone lets owners add, each with its own Add, which starts the wizard on it (website#328).
    const offer = el("ul", "of-offer");
    offer.setAttribute("aria-label", `${classic.length ? "Game modes and bundles" : "Bundles"} you can add to ${name}`);
    const rows = new Map();
    for (const e of [...can, ...classic]) {
      const li = el("li", "of-offer-row");
      rows.set(e.id, li);
      const main = el("div", "of-offer-main");
      main.append(el("span", "of-offer-name", e.name || e.id));
      if (e.summary) main.append(el("span", "hint", e.summary));
      const go = button("Add", "btn btn-secondary btn-sm");
      go.setAttribute("aria-label", `Add ${e.name || e.id}`);
      go.addEventListener("click", () => {
        if (!addBox.wizard) return;
        addBox.wizard.pick(e.id);
        addBox.querySelector(".mw h5")?.focus?.();
      });
      li.append(main, go);
      offer.append(li);
    }
    const note = el("p", "hint of-offer-note", "Modes the map already fits come first, and each says what the map still needs. Adding one asks only for what the map lacks, then its settings.");
    note.hidden = true;
    addBox.append(el("p", "hint of-offer-head", "This zone lets you add:"), offer, note);
    // The order the map's labels suit: the modes it already fits first, then the fewest spots to
    // place, each with what it still needs said beside it (website#475). The catalogue's own order
    // stays when the map cannot be read or the list would lose a bundle.
    void mapLabels().then((labels) => {
      if (left() || gen !== addGen) return;
      const fits = can.length ? modesTheMapFits(can, labels) : null;
      if (!fits) return;
      // the classic modes stay after the bundles: the map's labels don't say what they need
      const ordered = [...fits.map((x) => rows.get(x.entry.id)).filter(Boolean), ...classic.map((e) => rows.get(e.id))];
      for (const fit of fits) {
        const li = rows.get(fit.entry.id);
        if (li && fit.needs) li.children[0].append(el("span", "hint of-offer-need", fit.needs));
      }
      if (ordered.length === offer.children.length) { offer.replaceChildren(...ordered); note.hidden = false; }
    });
    // openOwnerPart (zone-owner.js) finds the wizard here, for an Armory link's saved mode.
    addBox.wizard = showModeWizard(addBox, {
      el, button, say, msg: addMsg, arena: name, entries: [...can, ...classic],
      fieldsOf: (e) => (e.classic ? classicFields(e.id, begun, allSettings) : ownerFields(e, e.version)),
      fieldsForm, arenaMap,
      install: (e, typed, fields, go) => (e.classic
        ? setUpClassic(e, typed, fields, go, classicFields(e.id, begun, allSettings))
        : installFeature(e, typed, fields, go)),
      // the map editor on this arena's map, and back to this mode's wizard on My arenas (website#240)
      mapEditor: (featureId) => editorHref(zid, name, `/my-arenas/#${new URLSearchParams({ zone: zid, arena: name, add: featureId })}`),
      // the full form lists bundles; a classic mode's full form is the arena's All settings
      full: (into, pre) => {
        if (classic.length) into.append(el("p", "hint", "Soccer and flag games are set up a step at a time, or setting by setting in the arena's All settings."));
        if (can.length) fullForm(into, can, pre);
      },
      armory: armoryCtx,
      graphicsSources,
      // Make your own: the game mode editor in the wizard's place (gamemode-editor.js, website#339),
      // where the zone lets owners write settings (as the classic modes). `openArmory`: an editor
      // mode's Armory id, from an Armory link the wizard passes on with the item it read (website#576).
      makeOwn: !classicOk ? undefined : (openArmory, openItem) => {
        addBox.replaceChildren();
        addBox.wizard = null;
        showGameModeEditor(addBox, {
          arena: name, settings: () => ownerSettings, all: allSettings, writesPerMinute: policy && policy.writes_per_minute,
          ask: async (op, args) => { const r = await ask(zid, op, args); return left() ? null : r; },
          timersHref: `/my-arenas/#${new URLSearchParams({ zone: zid, arena: name, tab: "timers" })}`,
          // the map checks: the map's tiles and Game labels, as the wizard reads them
          map: () => Promise.all([arenaMap(), mapLabels()]).then(([{ map }, labels]) => (map ? { tiles: map.tiles, labels: labels || [] } : null)),
          mapHref: editorHref(zid, name, `/my-arenas/#${new URLSearchParams({ zone: zid, arena: name, tab: "mode" })}`),
          bundles: () => showAdd(),
          onApplied: (done) => { ownerSettings = settingsAfter(ownerSettings, done); after(); },
          armory: armoryCtx,
          openArmory: typeof openArmory === "string" ? openArmory : "",
          openItem: typeof openArmory === "string" ? openItem : undefined,
        });
      },
    });
  }

  /** Sets up classic mode `e` (classic-modes.js) in the arena: reads the arena's settings anew and
      writes with set_arena_settings what the owner changed from `start` (classicFields' answer the
      form began with), and what the arena still has no value for (classicChanges), then says how
      it went. Nothing is installed. `go` is the button, kept disabled while the zone is asked. */
  async function setUpClassic(e, typed, fields, go, start) {
    go.disabled = true;
    say(addMsg, "Asking the zone…", "info");
    const c = await ask(zid, "arena_content", { name });
    if (!c || left()) { go.disabled = false; return; }
    if (c.ok && c.data && c.data.ok && Array.isArray(c.data.ok.settings)) ownerSettings = c.data.ok.settings;
    const changes = classicChanges(fields || [], typed, ownerSettings, start);
    if (!changes.length) {
      go.disabled = false;
      // The arena as read just now: where a setting the owner left untouched was changed
      // elsewhere meanwhile, the form showed what it no longer holds. Start the wizard again from
      // the arena's values, and say so, rather than that it has what the form showed.
      const fresh = classicFields(e.id, ownerSettings, allSettings);
      // a field the fresh read no longer asks (now undefined: retyped meanwhile) counts too
      const moved = fresh && (fields || []).some((f) => fresh.now[f.key]
        !== (start && start.now ? start.now[f.key] : undefined));
      showAdd();
      say(addMsg, moved
        ? `Nothing to change: some of these settings were changed elsewhere since you opened ${e.name}, and stay as they are. The wizard now starts from ${name}'s settings as they are.`
        : `${name} has these settings already: nothing to change.`, "ok");
      return;
    }
    const r = await ask(zid, "set_arena_settings", { name, changes });
    go.disabled = false;
    if (!r || left()) return;
    if (!r.ok) { say(addMsg, classicRefusal(r, fields || [], (x) => refused(x, fields || []))); return; }
    const ok = r.data && r.data.ok ? r.data.ok : {};
    ownerSettings = settingsAfter(ownerSettings, Array.isArray(ok.settings) ? ok.settings : changes);
    showAdd();
    say(addMsg, `Set up ${e.name} in ${name}.${e.note ? ` ${e.note}` : ""}`, "ok");
    after();
  }

  /** Asks the zone to install `e` in the arena with the typed settings, says how it went, and on
      success shows it in the list. `go` is the button, kept disabled while the zone is asked. */
  async function installFeature(e, typed, fields, go) {
    const settings = installArgs(typed, fields || []);
    go.disabled = true;
    say(addMsg, "Asking the zone… It fetches the bundle, checks it and starts it in the arena, which can take a minute.", "info");
    const args = { name, id: e.id, version: e.version };
    if (Object.keys(settings).length) args.settings = settings;
    const r = await ask(zid, "install_arena_feature", args);
    go.disabled = false;
    if (!r || left()) return;
    if (!r.ok) { say(addMsg, refused(r, fields || [])); await reread(r); return; }
    const ok = r.data && r.data.ok ? r.data.ok : {};
    if (ok.feature && typeof ok.feature.id === "string") features = [...features.filter((x) => x.id !== ok.feature.id), ok.feature];
    showList();
    showAdd();
    say(addMsg, `Added ${e.name || e.id} to ${name}.`, "ok");
    after();
  }

  /** The full form ("I know what I'm doing"): a feature picked from a list, every setting at once.
      `pre` the id to start on. */
  function fullForm(into, can, pre = "") {
    const pickId = "of-pick";
    const l = el("label", "", "Bundle");
    l.setAttribute("for", pickId);
    const pick = el("select", "select");
    pick.id = pickId;
    for (const e of can) {
      const o = el("option", "", `${e.name || e.id} ${e.version}`);
      o.value = e.id;
      pick.append(o);
    }
    pick.value = can.some((x) => x.id === pre) ? pre : can[0].id;
    const sw = el("span", "select-wrap");
    sw.append(pick);
    const row = el("div", "field");
    row.append(l, sw);
    const about = el("p", "hint");
    const formBox = el("div");
    into.append(row, about, formBox);
    let reader = null;
    const build = () => {
      const e = can.find((x) => x.id === pick.value) || can[0];
      about.textContent = e && e.summary ? e.summary : "";
      const of = ownerFields(e, e.version);
      formBox.replaceChildren();
      reader = null;
      if (of && of.fields.length) {
        formBox.append(el("p", "hint", of.fields.some(needsPlacing)
          ? "Place what the bundle needs on the arena's map; the rest you can set now or later, each starting at the bundle's own value."
          : "You can set these now or later; each starts at the bundle's own value."));
        const { form, read } = fieldsForm(of.fields, {}, `of-add-${e.id}`, { required: true });
        reader = read;
        formBox.append(form);
      }
      const go = button(`Add ${e.name || e.id} to ${name}`, "btn btn-primary");
      const acts = el("div", "acts");
      acts.append(go);
      formBox.append(acts);
      go.addEventListener("click", async () => {
        const got = reader ? reader() : { typed: {}, bad: "" };
        if (got.bad) { say(addMsg, got.bad); return; }
        await installFeature(e, got.typed, of ? of.fields : [], go);
      });
    };
    pick.addEventListener("change", build);
    build();
  }

  showZone();
  showList();
  showAdd();
}
