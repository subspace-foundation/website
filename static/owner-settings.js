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
   with textContent only. */

import { shipWizard, shipOf } from "./ship-wizard.js";
import { spawnPlacer, spawnTeams, isSpawnSetting } from "./owner-spawns.js";

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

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
export function previewLines(settings, answer) {
  const find = (sec, key) => settings.find((s) => s.section.toLowerCase() === String(sec).toLowerCase() && s.key.toLowerCase() === String(key).toLowerCase());
  const lines = [];
  for (const c of (answer && answer.changes) || []) {
    const s = find(c.section, c.key) || { section: c.section, key: c.key };
    lines.push({ kind: "change", text: `${nameOf(s)}: ${valueWords(s, c.from)} → ${valueWords(s, c.to)}` });
  }
  for (const r of (answer && answer.refused) || []) {
    const s = find(r.section, r.key) || { section: r.section, key: r.key };
    const why = r.code === "bad_value" ? "the zone won't take that value" : r.code === "forbidden" ? "owners may not change it" : `refused (${r.code})`;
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
    refused(r) → words, onSaved() }. `list`: arena_content's settings. Returns
    { set(section, key, value), get(id), watch(f) } for the wizard and the spawn placer. */
export function settingsEditor(sec, list, ctx) {
  const { el, id, button, status, say } = ctx;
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
  sec.append(el("p", "hint os-lead", `The ${list.length === 1 ? "1 setting" : `${list.length} settings`} this zone lets owners change. Point at (i), or tap it, for what a setting does. Empty, or ↺, is the arena's default.`));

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
  };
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
  const note = missingNote(missing);
  if (note) sec.append(el("p", "hint os-missing", note));
  if (!spawnTeams(list).length) sec.append(el("p", "hint os-missing", "Spawns: this zone doesn't let owners move team spawns. Its operator can list Spawn:Team0-X, -Y and -Radius in OwnerSettings."));
  if (!ps.some((p) => p.name === "Ships")) sec.append(el("p", "hint os-missing", "Ships: this zone doesn't let owners change ship settings, so the ship wizard is off."));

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
  // The preview: a dialog with the zone's diff (or the editor's own) and Apply.
  const preview = el("dialog", "os-preview");
  preview.hidden = true;
  preview.setAttribute("aria-label", "Review the changes");
  form.append(bar, msg);
  sec.append(form, preview);

  let pending = null; // the changes the preview shows
  let group = "";
  const typed = () => Object.fromEntries([...rows].map(([k, r]) => [k, r.get()]));

  function filter() {
    const q = search.value.trim();
    let shown = 0;
    for (const { box, settings, name } of boxes) {
      let n = 0;
      for (const s of settings) {
        const r = rows.get(idOf(s));
        const ok = matches(s, q) && (!only.checked || r.row.dataset.own === "1" || r.row.dataset.edited === "1");
        r.row.hidden = !ok;
        if (ok) n++;
      }
      // Search looks through every group; the chip only narrows when nothing is typed.
      box.hidden = !n || (!q && group !== "" && name !== group);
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

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    closePreview();
    const bad = [...rows.values()].find((r) => r.check());
    if (bad) { say(msg, `${nameOf(bad.s)}: ${valueProblem(bad.s.type, bad.get())}`); return; }
    const changes = settingChanges(list, typed());
    if (!changes.length) { say(msg, "Nothing has changed.", "info"); return; }
    review.disabled = true;
    say(msg, "Asking the zone what would change…", "info");
    const r = await ctx.ask(ctx.op, { name: ctx.name, changes, dry_run: true });
    review.disabled = false;
    if (!r) return;
    let answer, own = false;
    if (r.ok) answer = r.data && r.data.ok ? r.data.ok : { changes: [], refused: [] };
    else if (cannotPreview(r)) { answer = localPreview(list, changes); own = true; }
    else { say(msg, ctx.refused(r)); return; }
    showPreview(changes, answer, own);
  });

  function showPreview(changes, answer, own) {
    const lines = previewLines(list, answer);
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
      say(pmsg, "Saving…", "info");
      const sending = pending;
      const r = await ctx.ask(ctx.op, { name: ctx.name, changes: sending });
      apply.disabled = false;
      if (!r) return;
      if (!r.ok) { say(pmsg, ctx.refused(r)); pmsg.focus?.(); return; }
      for (const c of sending) {
        const s = list.find((x) => x.section === c.section && x.key === c.key);
        if (s) s.value = c.value;
      }
      for (const r2 of rows.values()) r2.check();
      closePreview();
      changed();
      say(msg, sending.length === 1 ? "Saved 1 setting." : `Saved ${sending.length} settings.`, "ok");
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
