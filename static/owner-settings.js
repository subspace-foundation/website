/* The arena's All settings editor (zone-owner.js shows it): every owner setting the zone's
   operator lists, as a dense grid of one-line rows grouped by the operator's groups (Teams,
   Spawns, Scoring, Time, Ships, the operator's own, Other) when the operator gives any, else by
   family of [Section] (Ships, Weapons, Prizes, Game rules, Flags and balls, Chat, Network, Other).
   Group chips with counts pick a group; search looks through every group (label, Section:Key and
   help); "Only changed" keeps the settings with a value of their own. A row is the operator's
   label (zone-link 0.14.0) with an (i) that shows its help, Section:Key, range and default; the
   input for its type (a number, with a slider when the range is small; a switch for bool; a select
   for choice; text); a dot when it has a value of its own; and a reset back to the arena's default.
   Edits collect into one sticky bar, "N changes · Discard · Review and apply": Review previews
   with set_arena_settings' dry_run (what would change, what the zone would refuse) in a dialog,
   and Apply writes them all at once. A zone older than 0.14.0 can't preview; then the dialog shows
   the editor's own diff. The ship wizard (ship-wizard.js) sits at the top of Ships. Text goes in
   with textContent only.
   From a settings file (settings-file.js): an arena.conf, .cfg, .ini or .set dropped or picked at
   the top fills its owner settings into the rows, with how many were filled in, already the same and
   skipped (each skipped line with its reason: one the zone locks, a pack, a value its type refuses,
   a line that isn't a setting), for the same Review and apply. More than 64 changes go in batches,
   the preview and the write both. After Apply, a zone that lets owners restart offers a restart.
   With OwnerSettings = all (zone-link 0.27.0, zone_info's arenas.owner_settings_all), every setting
   of the arena that isn't locked is an owner setting: arena_content lists the typed ones and the
   arena's others as text, "Add a setting" adds one the arena doesn't have yet, and a settings file's
   unknown lines become new settings instead of being skipped. A locked setting (Locked settings in
   zone-link) is refused here with its reason, before the zone is asked. */

import { shipWizard, shipOf } from "./ship-wizard.js";
import { spawnPlacer, spawnTeams, isSpawnSetting } from "./owner-spawns.js";
import { parse, sortOut, sizeProblem, batches, importWords } from "./settings-file.js";
import { restartOffer } from "./arena-look.js";

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/* ------------------------------------------------------------ locked settings (zone-link 0.27.0) */

/** A section or key as the zone takes it: 1–64 letters, digits, _ and -. */
export const SETTING_NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** The type of a setting only OwnerSettings = all makes an owner setting. */
export const ALL_TYPE = Object.freeze({ type: "text", max: 1024 });

const LOCKED_SECTIONS = new Map([
  ["packs", "packs change only on the Look tab"],
  ["modules", "it loads modules"],
  ["lua", "it loads modules"],
  ["npc", "it holds the zone's NPC limits"],
  ["grants", "it gives players rights"],
  ["security", "it gives players rights"],
  ["features", "it is the zone's own policy"],
  ["zonelink", "it is the zone's own policy"],
  ["arenas", "it is the zone's own policy"],
  ["ownersettingtext", "it is the operator's wording for owner settings"],
]);
const DENIED_GENERAL = new Map([
  ["map", "the map changes on the Map tab"],
  ["levelfiles", "level files change on the Files tab"],
  ["scoregroup", "it shares points with other arenas"],
  ["needcap", "it decides who may enter"],
]);

/** Why the zone never lets an owner change a setting, or "" when nothing here says so. These are
    the locked settings a site can tell from the name alone (zone-link's Locked settings); the zone
    also locks the section of any module the arena runs, and may lock more, and refuses those itself. */
export function lockedReason(section, key) {
  const sec = String(section ?? "").toLowerCase(), k = String(key ?? "").toLowerCase();
  if (LOCKED_SECTIONS.has(sec)) return LOCKED_SECTIONS.get(sec);
  if (sec === "general" && DENIED_GENERAL.has(k)) return DENIED_GENERAL.get(k);
  if (/password|passwd|secret|token/.test(k)) return "it holds a password or secret";
  return "";
}

/** A section as the zone and a settings file may both mean it, as settings-file.js matches them: a
    ship's name and Ship1…Ship8 are one ship; any other section in lower case. */
export const sectionId = (section) => { const i = shipOf(section); return i >= 0 ? `ship#${i}` : String(section).toLowerCase(); };

/** What is wrong with a section and key typed into Add a setting, or "". */
export function addProblem(section, key) {
  const sec = String(section ?? "").trim(), k = String(key ?? "").trim();
  if (!sec || !k) return "Give both a section and a key, like Misc and GreetMessage.";
  if (!SETTING_NAME.test(sec) || !SETTING_NAME.test(k)) return "A section or key is 1 to 64 letters, digits, _ and -.";
  const why = lockedReason(sec, k);
  return why ? `${sec}:${k} is locked: ${why}.` : "";
}

/** A setting's name for people: the operator's label, else "Section:Key". */
export const nameOf = (s) => (s && typeof s.label === "string" && s.label) || `${s.section}:${s.key}`;
export const idOf = (s) => `${s.section}:${s.key}`;

/** A setting's type in words: "A whole number from 0 to 5000." */
export function typeWords(type) {
  if (type && type.type === "int") return `A whole number from ${type.min} to ${type.max}.`;
  if (type && type.type === "text") return `Text, up to ${type.max} characters.`;
  if (type && type.type === "bool") return "On or off.";
  if (type && type.type === "choice" && Array.isArray(type.options)) return `One of ${type.options.join(", ")}.`;
  return "";
}

/** What is wrong with a value for a setting of `type`, or "" when the zone would take it. An empty
    value is fine: it takes the arena's own value away, so the default applies. */
export function valueProblem(type, raw) {
  const s = String(raw ?? "");
  if (s === "") return "";
  if (type && type.type === "int") {
    if (!/^-?(0|[1-9][0-9]*)$/.test(s) || s === "-0") return "Only a whole number, like 250 or -3: no spaces, + or leading zeros.";
    const v = Number(s);
    if (v < type.min || v > type.max) return `From ${type.min} to ${type.max}.`;
    return "";
  }
  if (type && type.type === "text") {
    if ([...s].length > type.max) return `At most ${type.max} characters; this is ${[...s].length}.`;
    if (CONTROL.test(s)) return "Use one line, with no special characters.";
    return "";
  }
  if (type && type.type === "bool") return s === "0" || s === "1" ? "" : "On (1) or off (0).";
  if (type && type.type === "choice" && Array.isArray(type.options)) {
    return type.options.includes(s) ? "" : `One of ${type.options.join(", ")}.`;
  }
  return "The zone did not say what this setting takes.";
}

/** The changes a form asks for: those whose value differs from what the arena has, each
    {section, key, value} with value null for an emptied one. `typed`: "Section:Key" → value. */
export function settingChanges(settings, typed) {
  const out = [];
  for (const s of settings) {
    const id = idOf(s);
    if (!(id in typed)) continue;
    const now = s.value ?? "";
    const v = typed[id];
    if (v === now) continue;
    out.push({ section: s.section, key: s.key, value: v === "" ? null : v });
  }
  return out;
}

/* ------------------------------------------------------------ panels */

/** The panels the editor knows, in order. Teams, Scoring and Time are always named: when the zone
    lists none of their settings they're left out with a note. */
export const PANELS = ["Teams", "Spawns", "Scoring", "Time", "Ships"];
const NAMED = ["Teams", "Scoring", "Time"];

/** The panel a setting goes in: Spawns for a team spawn, else the operator's group when given,
    else by its section and key. */
export function panelOf(s) {
  if (isSpawnSetting(s)) return "Spawns"; // the map placer needs them together
  if (s && typeof s.group === "string" && s.group) {
    const known = PANELS.find((p) => p.toLowerCase() === s.group.toLowerCase());
    return known || s.group;
  }
  const sec = String(s.section).toLowerCase(), key = String(s.key).toLowerCase();
  if (shipOf(s.section) >= 0) return "Ships";
  if (sec === "team") return "Teams";
  if (["kill", "periodic", "bounty"].includes(sec) || /reward|points|score/.test(key)) return "Scoring";
  if (/time|delay|timer|duration/.test(key)) return "Time";
  return "Other";
}

/** The families settings fall into when the operator gives no groups, in order: by [Section]. */
export const FAMILIES = ["Ships", "Weapons", "Prizes", "Game rules", "Spawns", "Flags and balls", "Chat", "Network", "Other"];
const WEAPONS = ["bullet", "bomb", "mine", "burst", "repel", "rocket", "brick", "decoy", "thor", "portal", "shrapnel", "prox", "missile", "warp"];
const PRIZES = ["prize", "prizeweight", "dprizeweight", "cost", "shop", "buy"];
const RULES = ["team", "kill", "periodic", "bounty", "misc", "spectator", "wormhole", "door", "toggle", "security", "arena", "general", "lives", "game"];
const FLAGS = ["flag", "soccer", "ball", "king", "turf", "base"];
const CHAT = ["chat", "message", "messages", "notify", "radar"];
const NET = ["net", "latency", "lag", "routing", "packetloss", "network", "billing"];

/** A setting's family, from its [Section] (and a greeting key in Misc, which is chat). */
export function familyOf(s) {
  if (isSpawnSetting(s)) return "Spawns";
  const sec = String(s.section).toLowerCase(), key = String(s.key).toLowerCase();
  if (shipOf(s.section) >= 0) return "Ships";
  if (WEAPONS.includes(sec)) return "Weapons";
  if (PRIZES.includes(sec)) return "Prizes";
  if (FLAGS.includes(sec)) return "Flags and balls";
  if (CHAT.includes(sec) || /greet|message/.test(key)) return "Chat";
  if (NET.includes(sec)) return "Network";
  if (RULES.includes(sec)) return "Game rules";
  return "Other";
}

/** Whether any setting has the operator's group (zone-link 0.14.0): then the panels are the
    operator's, else the families. */
export const byOperator = (settings) => settings.some((s) => s && typeof s.group === "string" && s.group);

/** The settings in panels, [{name, settings}]. With the operator's groups: known panels first,
    then the operator's own groups in the order their first setting comes, then Other; and
    `missing`, the named panels with none. Without: the families, in FAMILIES order. */
export function panels(settings) {
  const operator = byOperator(settings);
  const by = new Map();
  for (const s of settings) {
    const p = operator ? panelOf(s) : familyOf(s);
    if (!by.has(p)) by.set(p, []);
    by.get(p).push(s);
  }
  if (!operator) return { panels: FAMILIES.filter((p) => by.has(p)).map((name) => ({ name, settings: by.get(name) })), missing: [] };
  const order = [...PANELS.filter((p) => by.has(p)), ...[...by.keys()].filter((p) => !PANELS.includes(p) && p !== "Other"), ...(by.has("Other") ? ["Other"] : [])];
  return { panels: order.map((name) => ({ name, settings: by.get(name) })), missing: NAMED.filter((p) => !by.has(p)) };
}

/** The note for the named panels the zone lists no settings for. */
export function missingNote(missing) {
  if (!missing.length) return "";
  const words = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
  return `${words}: this zone doesn't let owners change ${missing.length === 1 ? "these settings" : "any of these settings"}, so ${missing.length === 1 ? "that panel is" : "those panels are"} hidden.`;
}

/* ------------------------------------------------------------ search */

/** What search looks through for a setting: its label, Section:Key (and "Section Key"), and help. */
export const searchText = (s) => [s.label || "", idOf(s), `${s.section} ${s.key}`, s.help || ""].join(" ").toLowerCase();

/** Whether a setting matches what was typed: every word somewhere in its search text, so
    "warbird speed" finds Warbird:InitialSpeed and a label "Warbird speed". */
export function matches(s, query) {
  const words = String(query ?? "").toLowerCase().split(/[\s:]+/).filter(Boolean);
  if (!words.length) return true;
  const t = searchText(s);
  return words.every((w) => t.includes(w));
}

/** Whether an int setting gets a slider beside its box: a range of at most 1000 steps. */
export const slides = (type) => !!type && type.type === "int" && Number.isFinite(type.min) && Number.isFinite(type.max) && type.max - type.min <= 1000 && type.max > type.min;

/** "1 change", "3 changes". */
export const changesWords = (n) => (n === 1 ? "1 change" : `${n} changes`);

/* ------------------------------------------------------------ preview */

/** A value as people read it: "(default)" for none, On/Off for a bool. */
export function valueWords(s, v) {
  if (v === null || v === undefined || v === "") return "(default)";
  if (s && s.type && s.type.type === "bool") return v === "1" ? "On" : v === "0" ? "Off" : String(v);
  return String(v);
}

/** The preview's lines: from a dry run's answer ({changes, refused}), or from the editor's own diff
    when the zone can't preview ({changes: [{section, key, from, to}]}). Each line {setting, text}. */
export function previewLines(settings, answer, all = false) {
  const find = (sec, key) => settings.find((s) => s.section.toLowerCase() === String(sec).toLowerCase() && s.key.toLowerCase() === String(key).toLowerCase());
  const lines = [];
  for (const c of (answer && answer.changes) || []) {
    const s = find(c.section, c.key) || { section: c.section, key: c.key };
    lines.push({ kind: "change", text: `${nameOf(s)}: ${valueWords(s, c.from)} → ${valueWords(s, c.to)}` });
  }
  for (const r of (answer && answer.refused) || []) {
    const s = find(r.section, r.key) || { section: r.section, key: r.key };
    const locked = lockedReason(r.section, r.key);
    const why = r.code === "bad_value" ? "the zone won't take that value"
      : r.code === "forbidden" ? (locked ? `locked: ${locked}` : all ? "the zone locks it" : "owners may not change it") : `refused (${r.code})`;
    lines.push({ kind: "refused", text: `${nameOf(s)}: ${why}` });
  }
  return lines;
}

/** The editor's own diff, as a dry run would give it. */
export function localPreview(settings, changes) {
  return {
    changes: changes.map((c) => {
      const s = settings.find((x) => x.section === c.section && x.key === c.key);
      return { section: c.section, key: c.key, from: s ? s.value ?? null : null, to: c.value };
    }),
    refused: [],
  };
}

/** Whether a refusal means the zone doesn't know dry_run (zone-link before 0.14.0). */
export const cannotPreview = (r) => !!(r && r.data && r.data.error && r.data.error.zone_code === "bad_request");

/* ------------------------------------------------------------ the editor */

/** Builds the All settings editor into `sec`. ctx: { el, id, button, status, say, name (the arena),
    op (the write: set_arena_settings), ask(op, args) → the zone's answer ({ok, data}) or null,
    refused(r) → words, onSaved(), restart (the zone lets this player restart the arena) }. `list`:
    arena_content's settings. restartRefused(r) words a restart's refusal, onRestarted(controls)
    hears one. all: the zone's OwnerSettings begins with all (zone_info's
    arenas.owner_settings_all), so settings the arena doesn't have yet can be added. Returns
    { set(section, key, value), get(id), watch(f), importText(file, text), importFile(file),
    add(section, key) } for the wizard, the spawn placer and the settings file. */
export function settingsEditor(sec, list, ctx) {
  const { el, id, button, status, say } = ctx;
  const all = ctx.all === true;
  const rows = new Map(); // "Section:Key" → { s, row, get(), set(v), check() }
  const watchers = [];
  const changed = () => { for (const f of watchers) f(); };

  const row = (s) => {
    const name = nameOf(s);
    const wrap = el("div", "os-row");
    wrap.dataset.row = idOf(s);
    const t = s.type && s.type.type;
    const head = el("div", "os-name");
    const label = el("label", "os-label", name);
    const dot = el("span", "os-dot");
    dot.setAttribute("aria-hidden", "true");
    // The (i): help, Section:Key, the range and the default, on hover, focus and tap.
    const info = button("i", "os-info");
    info.setAttribute("aria-label", `About ${name}`);
    info.setAttribute("aria-expanded", "false");
    const tip = el("div", "os-tip");
    tip.id = id("os-tip");
    tip.setAttribute("role", "note");
    info.setAttribute("aria-controls", tip.id);
    if (typeof s.help === "string" && s.help) tip.append(el("p", "os-help", s.help));
    tip.append(el("p", "os-key", idOf(s)), el("p", "os-range", typeWords(s.type)), el("p", "os-default", "Default: the arena's own (leave it empty, or press ↺)."));
    info.addEventListener("click", () => {
      const open = info.getAttribute("aria-expanded") !== "true";
      info.setAttribute("aria-expanded", open ? "true" : "false");
    });
    head.append(label, dot, info, tip);

    let input, get, put, slider = null;
    if (t === "bool") {
      // A switch: off, on, and the arena's default (empty) until it is touched.
      input = el("button", "os-switch");
      input.type = "button";
      input.setAttribute("role", "switch");
      const words = el("span", "os-switch-words");
      get = () => input.value;
      put = (v) => {
        input.value = v;
        input.setAttribute("aria-checked", v === "1" ? "true" : "false");
        input.dataset.state = v === "1" ? "on" : v === "0" ? "off" : "default";
        words.textContent = v === "1" ? "On" : v === "0" ? "Off" : "Default";
      };
      input.addEventListener("click", () => { put(get() === "1" ? "0" : "1"); check(); changed(); });
      input.append(words);
    } else if (t === "choice") {
      input = el("select", "input os-select");
      for (const [v, words] of [["", "Default"], ...s.type.options.map((o) => [o, o])]) { const o = el("option", "", words); o.value = v; input.append(o); }
      get = () => input.value;
      put = (v) => { input.value = v; };
      input.addEventListener("change", () => { check(); changed(); });
    } else {
      input = el("input", t === "int" ? "input os-num" : "input os-text");
      input.type = "text";
      if (t === "int") input.setAttribute("inputmode", "numeric");
      input.setAttribute("autocomplete", "off");
      input.setAttribute("spellcheck", "false");
      // No maxlength: it counts UTF-16 units, while the zone (and valueProblem) count characters.
      get = () => input.value;
      put = (v) => { input.value = v; if (slider) slider.value = v === "" ? String(s.type.min) : v; };
      input.addEventListener("input", () => {
        if (slider && !valueProblem(s.type, input.value) && input.value !== "") slider.value = input.value;
        check(); changed();
      });
      if (slides(s.type)) {
        slider = el("input", "os-slider");
        slider.type = "range";
        slider.setAttribute("min", String(s.type.min));
        slider.setAttribute("max", String(s.type.max));
        slider.setAttribute("step", "1");
        slider.setAttribute("aria-label", `${name}, slider`);
        slider.dataset.slider = idOf(s);
        slider.addEventListener("input", () => { input.value = slider.value; check(); changed(); });
      }
    }
    input.id = id("os-s");
    input.dataset.setting = idOf(s);
    label.setAttribute("for", input.id);
    const err = el("p", "os-err");
    err.id = id("os-err");
    err.setAttribute("aria-live", "polite");
    input.setAttribute("aria-describedby", `${tip.id} ${err.id}`);
    const reset = button("↺", "os-reset");
    reset.setAttribute("aria-label", `Put ${name} back to the arena's default`);
    reset.title = "Back to the arena's default";
    reset.addEventListener("click", () => { put(""); check(); changed(); input.focus?.(); });
    const ctl = el("div", "os-ctl");
    if (slider) { ctl.append(slider); wrap.classList.add("os-slides"); }
    ctl.append(input, reset);
    wrap.append(head, ctl, err);
    put(s.value ?? "");
    function check() {
      const v = get();
      const p = valueProblem(s.type, v);
      err.textContent = p;
      err.dataset.kind = p ? "err" : "";
      input.setAttribute("aria-invalid", p ? "true" : "false");
      wrap.dataset.own = v === "" ? "" : "1"; // a value of its own: the dot, ↺ and Only changed
      wrap.dataset.edited = v === (s.value ?? "") ? "" : "1";
      reset.disabled = v === "";
      return p;
    }
    check();
    rows.set(idOf(s), { s, row: wrap, get, set: (v) => { put(v); check(); }, check });
    return wrap;
  };

  const { panels: ps, missing } = panels(list);
  sec.append(el("p", "hint os-lead", all
    ? "This zone lets owners change every setting of their arena except the locked ones (the map, packs, modules, rights, secrets and the zone's own policy). Below are the arena's settings; add one it doesn't have yet with Add a setting. Point at (i), or tap it, for what a setting does. Empty, or ↺, is the arena's default."
    : `The ${list.length === 1 ? "1 setting" : `${list.length} settings`} this zone lets owners change. Point at (i), or tap it, for what a setting does. Empty, or ↺, is the arena's default.`));

  // From a settings file: fills the rows, for Review and apply as any edit.
  const imp = el("div", "os-import");
  const pick = el("label", "btn btn-secondary btn-sm os-file");
  const file = el("input", "sr-only");
  file.type = "file";
  file.id = id("os-file");
  file.setAttribute("accept", ".conf,.cfg,.ini,.set,.txt");
  pick.append(el("span", "", "From a settings file…"), file);
  const impHint = el("span", "hint", "Or drop one here: an arena.conf, .cfg, .ini or .set. Its settings fill in below; nothing is applied until you review it.");
  const impMsg = status();
  const skippedBox = el("details", "os-skipped");
  skippedBox.hidden = true;
  imp.append(pick, impHint, impMsg, skippedBox);
  sec.append(imp);

  // Search, Only changed, and the group chips.
  const tools = el("div", "os-tools");
  const search = el("input", "input os-search");
  search.type = "search";
  search.id = id("os-q");
  search.setAttribute("placeholder", "Search, e.g. warbird speed");
  search.setAttribute("aria-label", "Search all settings");
  search.setAttribute("autocomplete", "off");
  search.setAttribute("spellcheck", "false");
  const onlyWrap = el("label", "switch os-only");
  const only = el("input");
  only.type = "checkbox";
  only.id = id("os-only");
  onlyWrap.append(only, el("span", "track"), el("span", "", "Only changed"));
  tools.append(search, onlyWrap);
  const chips = el("div", "os-chips");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Groups");
  const chip = (key, words, n) => {
    const b = button("", "os-chip");
    b.dataset.group = key;
    b.append(el("span", "", words), el("span", "os-count", String(n)));
    b.setAttribute("aria-pressed", key === "" ? "true" : "false");
    b.addEventListener("click", () => { group = key; for (const c of chips.children) c.setAttribute("aria-pressed", c.dataset.group === key ? "true" : "false"); filter(); });
    chips.append(b);
  };
  chip("", "All", list.length);
  const allCount = chips.children[0].children[1];
  for (const p of ps) chip(p.name.toLowerCase(), p.name, p.settings.length);
  const found = el("p", "hint os-found");
  found.setAttribute("role", "status");
  sec.append(tools, chips, found);

  const form = el("form", "ow-settings");
  form.setAttribute("novalidate", "");
  const editor = {
    set: (section, key, value) => { const r = rows.get(`${section}:${key}`); if (r) { r.set(value); changed(); } },
    get: (k) => { const r = rows.get(k); return r ? r.get() : ""; },
    watch: (f) => { watchers.push(f); },
    importText, importFile, add,
  };

  /** Fills the rows from a settings file's text; answers sortOut's { changes, same, skipped } with the
      file's unreadable lines among the skipped. */
  function importText(name, text) {
    const read = parse(text);
    // With all, a line for a setting the arena doesn't have becomes a new one, unless it's locked.
    if (all) {
      for (const e of read.entries) {
        if (e.value === "" || valueProblem(ALL_TYPE, e.value) || lockedReason(e.section, e.key)) continue;
        if (SETTING_NAME.test(e.section) && SETTING_NAME.test(e.key)) add(e.section, e.key, { quiet: true });
      }
      filter(); // shows Added here with its new rows
    }
    const now = Object.fromEntries([...rows].map(([k, r]) => [k, r.get()]));
    const out = sortOut(read.entries, list, { now, problem: valueProblem });
    const byLine = new Map(read.entries.map((e) => [`${e.line}|${e.section}:${e.key}`, e]));
    for (const k of out.skipped) {
      const [sec2, ...rest] = String(k.text).split(":");
      const why = lockedReason(sec2, rest.join(":"));
      if (why && sec2.toLowerCase() !== "packs") { k.why = `locked: ${why}`; continue; }
      // with all, a setting the arena hasn't got was skipped for its value or its name, not by the zone
      const e = all && byLine.get(`${k.line}|${k.text}`);
      if (!e || list.some((s) => sectionId(s.section) === sectionId(e.section) && s.key.toLowerCase() === e.key.toLowerCase())) continue;
      if (e.value === "") k.why = "an empty value for a setting the arena doesn't have changes nothing";
      else if (valueProblem(ALL_TYPE, e.value)) k.why = valueProblem(ALL_TYPE, e.value).replace(/\.$/, "");
      else if (!SETTING_NAME.test(e.section) || !SETTING_NAME.test(e.key)) k.why = "a section or key is 1 to 64 letters, digits, _ and -";
    }
    out.skipped = [...read.skipped, ...out.skipped].sort((a, b) => a.line - b.line);
    for (const c of out.changes) { const r = rows.get(`${c.section}:${c.key}`); if (r) r.set(c.value); }
    changed();
    const words = importWords(name, out) + (out.changes.some((c) => c.value === "") ? " An empty value puts a setting back to the arena's default." : "");
    if (!read.entries.length) say(impMsg, `${name} has no settings in it (expected [Section] and Key=Value lines).`);
    else say(impMsg, out.changes.length ? `${words} Review and apply to see what the zone would change.` : words, out.changes.length ? "ok" : "info");
    skippedBox.replaceChildren();
    skippedBox.hidden = !out.skipped.length;
    if (out.skipped.length) {
      const n = new Set(out.skipped.map((k) => k.line)).size;
      skippedBox.append(el("summary", "", n === 1 ? "1 line skipped" : `${n} lines skipped`));
      const ul = el("ul", "os-skiplist");
      for (const k of out.skipped) ul.append(el("li", "", `Line ${k.line}: ${k.text}: ${k.why}.`));
      skippedBox.append(ul);
    }
    return out;
  }
  /** importText for a File (or { name, size, text() }), refusing one over the size limit unread. */
  async function importFile(f) {
    if (!f) return null;
    const big = sizeProblem(f.size);
    if (big) { say(impMsg, big); skippedBox.hidden = true; return null; }
    let text;
    try { text = await f.text(); } catch { say(impMsg, `${f.name} couldn't be read.`); return null; }
    return importText(f.name, text);
  }
  file.addEventListener("change", () => { const f = file.files && file.files[0]; file.value = ""; importFile(f); });
  const files = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));
  imp.addEventListener("dragover", (e) => { if (!files(e)) return; e.preventDefault(); imp.classList.add("os-over"); });
  imp.addEventListener("dragleave", (e) => { if (!(e.relatedTarget && imp.contains && imp.contains(e.relatedTarget))) imp.classList.remove("os-over"); });
  imp.addEventListener("drop", (e) => { e.preventDefault(); imp.classList.remove("os-over"); importFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });
  const boxes = [];
  for (const p of ps) {
    const box = el("fieldset", "os-panel");
    box.dataset.panel = p.name.toLowerCase();
    box.append(el("legend", "os-legend", p.name));
    if (p.name === "Ships") box.append(shipWizard(p.settings, { el, id, button, editor }));
    if (p.name === "Spawns" && spawnTeams(p.settings).length) box.append(spawnPlacer(p.settings, { el, id, button, editor, name: ctx.name, ask: ctx.ask }));
    const grid = el("div", "os-grid");
    for (const s of p.settings) grid.append(row(s));
    box.append(grid);
    form.append(box);
    boxes.push({ box, settings: p.settings, name: p.name.toLowerCase() });
  }
  // With all: Add a setting, for one the arena doesn't have yet. New ones gather in a panel of their
  // own, after the others, hidden while it has none.
  let added = null;
  if (all) {
    const box = el("fieldset", "os-panel os-added");
    box.dataset.added = "1"; // no data-panel: an operator's group may be called anything
    box.hidden = true;
    box.append(el("legend", "os-legend", "Added here"));
    const grid = el("div", "os-grid");
    box.append(grid);
    form.append(box);
    added = { box, grid, settings: [], name: null, added: true };
    boxes.push(added);
  }
  /** Adds the setting Section:Key as a new text row (with all), or finds the row the arena has.
      Answers the row's id, or "" when it can't be added. */
  function add(section, key, { quiet = false } = {}) {
    const sec2 = String(section).trim(), k = String(key).trim();
    const have = list.find((s) => sectionId(s.section) === sectionId(sec2) && s.key.toLowerCase() === k.toLowerCase());
    if (have) return idOf(have);
    if (!all || addProblem(sec2, k)) return "";
    const s = { section: sec2, key: k, type: ALL_TYPE, value: null, added: true };
    list.push(s);
    added.settings.push(s);
    added.grid.append(row(s));
    allCount.textContent = String(list.length);
    if (!quiet) { filter(); changed(); }
    return idOf(s);
  }
  if (all) {
    const addWrap = el("div", "os-add");
    addWrap.append(el("h4", "os-add-title", "Add a setting"));
    const secIn = el("input", "input os-add-section");
    secIn.type = "text"; secIn.id = id("os-add-sec");
    secIn.setAttribute("placeholder", "Section, e.g. Misc");
    secIn.setAttribute("aria-label", "Section");
    secIn.setAttribute("autocomplete", "off"); secIn.setAttribute("spellcheck", "false");
    const keyIn = el("input", "input os-add-key");
    keyIn.type = "text"; keyIn.id = id("os-add-key");
    keyIn.setAttribute("placeholder", "Key, e.g. GreetMessage");
    keyIn.setAttribute("aria-label", "Key");
    keyIn.setAttribute("autocomplete", "off"); keyIn.setAttribute("spellcheck", "false");
    const go = button("Add", "btn btn-secondary btn-sm os-add-go");
    const addMsg = status();
    addWrap.append(secIn, keyIn, go, addMsg,
      el("p", "hint", "Any setting of the arena that isn't locked, as text of up to 1024 characters. The zone checks the value when you review."));
    for (const box of [secIn, keyIn]) box.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go.click(); } });
    go.addEventListener("click", () => {
      const p = addProblem(secIn.value, keyIn.value);
      if (p) { say(addMsg, p); return; }
      const rid = add(secIn.value, keyIn.value);
      const r = rows.get(rid);
      say(addMsg, r && r.s.added ? `${rid} added below, under Added here. Give it a value, then review.` : `${rid} is already one of the arena's settings.`, "ok");
      if (r) { search.value = ""; filter(); r.row.querySelector?.("[data-setting]")?.focus?.(); }
      secIn.value = ""; keyIn.value = "";
    });
    sec.append(addWrap);
  }

  const note = all ? "" : missingNote(missing);
  if (note) sec.append(el("p", "hint os-missing", note));
  if (!all && !spawnTeams(list).length) sec.append(el("p", "hint os-missing", "Spawns: this zone doesn't let owners move team spawns. Its operator can list Spawn:Team0-X, -Y and -Radius in OwnerSettings."));
  if (!all && !ps.some((p) => p.name === "Ships")) sec.append(el("p", "hint os-missing", "Ships: this zone doesn't let owners change ship settings, so the ship wizard is off."));

  // The sticky bar: N changes · Discard · Review and apply.
  const bar = el("div", "os-bar");
  bar.hidden = true;
  const count = el("span", "os-bar-count");
  count.setAttribute("role", "status");
  const discard = button("Discard", "btn btn-secondary btn-sm os-discard");
  const review = button("Review and apply", "btn btn-primary btn-sm os-review");
  review.type = "submit";
  bar.append(count, discard, review);
  const msg = status();
  // After Apply: most settings apply at once, some once the arena restarts (zone-link has no flag for
  // which), so a zone that lets this player restart offers it.
  const again = restartOffer({ el, button, status, say, name: ctx.name, note: "Most settings apply at once; some only once the arena restarts.",
    restart: async () => {
      const r = await ctx.ask("restart_arena", { name: ctx.name });
      if (!r) return null;
      if (!r.ok) return { ok: false, words: (ctx.restartRefused || ctx.refused)(r) };
      if (ctx.onRestarted) ctx.onRestarted(r.data && r.data.ok);
      return { ok: true };
    } });
  // The preview: a dialog with the zone's diff (or the editor's own) and Apply.
  const preview = el("dialog", "os-preview");
  preview.hidden = true;
  preview.setAttribute("aria-label", "Review the changes");
  form.append(bar, msg, again.box);
  sec.append(form, preview);

  let pending = null; // the changes the preview shows
  let group = "";
  const typed = () => Object.fromEntries([...rows].map(([k, r]) => [k, r.get()]));

  function filter() {
    const q = search.value.trim();
    let shown = 0;
    for (const { box, settings, name, added: extra } of boxes) {
      let n = 0;
      for (const s of settings) {
        const r = rows.get(idOf(s));
        const ok = matches(s, q) && (!only.checked || r.row.dataset.own === "1" || r.row.dataset.edited === "1");
        r.row.hidden = !ok;
        if (ok) n++;
      }
      // Search looks through every group; the chip only narrows when nothing is typed.
      box.hidden = !n || (!q && group !== "" && !extra && name !== group);
      if (!box.hidden) shown += n;
    }
    found.textContent = q || only.checked ? (shown ? `${shown === 1 ? "1 setting" : `${shown} settings`} shown.` : "No setting matches.") : "";
  }
  search.addEventListener("input", filter);
  only.addEventListener("change", filter);

  function tally() {
    const n = settingChanges(list, typed()).length;
    count.textContent = changesWords(n);
    bar.hidden = n === 0;
    if (only.checked) filter();
  }
  watchers.push(tally);
  tally();

  discard.addEventListener("click", () => {
    for (const r of rows.values()) r.set(r.s.value ?? "");
    changed();
    say(msg, "", "info");
  });

  const closePreview = () => {
    pending = null;
    if (preview.open && preview.close) preview.close();
    preview.hidden = true;
    preview.replaceChildren();
  };
  preview.addEventListener("close", () => { pending = null; preview.hidden = true; });
  // while Apply writes (in batches), the preview stays: Escape doesn't close it under a running save
  let saving = false;
  preview.addEventListener("cancel", (e) => { if (saving) e.preventDefault(); });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    closePreview();
    const bad = [...rows.values()].find((r) => r.check());
    if (bad) { say(msg, `${nameOf(bad.s)}: ${valueProblem(bad.s.type, bad.get())}`); return; }
    const changes = settingChanges(list, typed());
    if (!changes.length) { say(msg, "Nothing has changed.", "info"); return; }
    review.disabled = true;
    say(msg, "Asking the zone what would change…", "info");
    // set_arena_settings takes at most 64 changes a call: a longer list is previewed in batches
    let answer = { changes: [], refused: [] }, own = false, first = true;
    for (const part of batches(changes)) {
      const r = await ctx.ask(ctx.op, { name: ctx.name, changes: part, dry_run: true });
      if (!r) { review.disabled = false; return; }
      if (r.ok) {
        const a = r.data && r.data.ok ? r.data.ok : {};
        answer.changes.push(...(a.changes || []));
        answer.refused.push(...(a.refused || []));
      } else if (first && cannotPreview(r)) { answer = localPreview(list, changes); own = true; break; }
      else { review.disabled = false; say(msg, ctx.refused(r)); return; }
      first = false;
    }
    review.disabled = false;
    showPreview(changes, answer, own);
  });

  function showPreview(changes, answer, own) {
    const lines = previewLines(list, answer, all);
    const refused = (answer.refused || []).length;
    const title = el("h3", "os-preview-title", "Review and apply");
    const head = el("p", "os-preview-head", own
      ? "This zone can't preview changes, so this is what the site will send:"
      : refused ? "The zone would refuse some of these. Fix them, then review again:" : "The zone would make these changes:");
    const ul = el("ul", "os-diff");
    for (const l of lines) { const li = el("li", l.kind === "refused" ? "os-refused" : "os-change", l.text); ul.append(li); }
    if (!lines.length) ul.append(el("li", "hint", "Nothing: every value is already what it would be."));
    const apply = button(`Apply ${changesWords(changes.length)}`, "btn btn-primary");
    const back = button("Keep editing", "btn btn-secondary");
    const pmsg = status();
    apply.disabled = refused > 0 || !lines.length;
    pending = changes;
    apply.addEventListener("click", async () => {
      if (!pending || apply.disabled) return;
      apply.disabled = true;
      saving = true; back.disabled = true;
      say(pmsg, "Saving…", "info");
      const sending = pending;
      // in batches of at most 64, in order; a refused batch stops there, and what was saved stays saved
      let saved = 0, refusal = null;
      for (const part of batches(sending)) {
        const r = await ctx.ask(ctx.op, { name: ctx.name, changes: part });
        if (!r) { refusal = ""; break; }
        if (!r.ok) { refusal = ctx.refused(r); break; }
        for (const c of part) {
          const s = list.find((x) => x.section === c.section && x.key === c.key);
          if (s) s.value = c.value;
        }
        saved += part.length;
      }
      apply.disabled = false;
      saving = false; back.disabled = false;
      if (refusal !== null && !saved) {
        // said in the page too: the preview may have been closed while the zone answered
        if (refusal) { say(pmsg, refusal); say(msg, `Nothing was saved: ${refusal}`); (preview.hidden ? msg : pmsg).focus?.(); }
        return;
      }
      for (const r2 of rows.values()) r2.check();
      closePreview();
      changed();
      if (refusal !== null) { say(msg, `Saved ${saved} of ${sending.length} settings; the rest weren't${refusal ? `: ${refusal}` : "."}`); msg.focus?.(); }
      else say(msg, sending.length === 1 ? "Saved 1 setting." : `Saved ${sending.length} settings.`, "ok");
      if (ctx.restart) again.show();
      if (ctx.onSaved) ctx.onSaved();
    });
    back.addEventListener("click", () => { closePreview(); say(msg, "", "info"); review.focus?.(); });
    const acts = el("div", "acts");
    acts.append(apply, back);
    preview.replaceChildren(title, head, ul, acts, pmsg);
    preview.hidden = false;
    if (preview.showModal && !preview.open) preview.showModal();
    say(msg, "", "info");
    apply.focus?.();
  }

  filter();
  return editor;
}
