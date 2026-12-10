/* The arena's Settings editor on My zones' Owned arenas tab (zone-owner.js shows it): the owner
   settings the zone's operator lists, in panels (Teams, Scoring, Time, Ships, the operator's own
   groups, Other), each with the operator's label and help when given (zone-link 0.14.0), checked
   as typed by its type (int, text, bool, choice). Save first previews: set_arena_settings with
   dry_run answers what would change and what the zone would refuse, and only Apply writes. A zone
   older than 0.14.0 can't preview; then the editor shows its own diff. The ship wizard
   (ship-wizard.js) fills in ship settings from a role, a pace and items; every value stays
   editable. Text goes in with textContent only. */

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

/** The settings in panels, [{name, settings}], known panels first, then the operator's own groups
    in the order their first setting comes, then Other; and `missing`, the named panels with none. */
export function panels(settings) {
  const by = new Map();
  for (const s of settings) {
    const p = panelOf(s);
    if (!by.has(p)) by.set(p, []);
    by.get(p).push(s);
  }
  const order = [...PANELS.filter((p) => by.has(p)), ...[...by.keys()].filter((p) => !PANELS.includes(p) && p !== "Other"), ...(by.has("Other") ? ["Other"] : [])];
  return { panels: order.map((name) => ({ name, settings: by.get(name) })), missing: NAMED.filter((p) => !by.has(p)) };
}

/** The note for the named panels the zone lists no settings for. */
export function missingNote(missing) {
  if (!missing.length) return "";
  const words = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
  return `${words}: this zone doesn't let owners change ${missing.length === 1 ? "these settings" : "any of these settings"}, so ${missing.length === 1 ? "that panel is" : "those panels are"} hidden.`;
}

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

/** Builds the Settings editor into `sec`. ctx: { el, id, button, status, say, name (the arena),
    op (the write: set_arena_settings), ask(op, args) → the zone's answer ({ok, data}) or null,
    refused(r) → words, onSaved() }. `list`: arena_content's
    settings. Returns { set(section, key, value) } for the wizard. */
export function settingsEditor(sec, list, ctx) {
  const { el, id, button, status, say } = ctx;
  const rows = new Map(); // "Section:Key" → { s, get(), set(v), check() }
  const watchers = [];
  const changed = () => { for (const f of watchers) f(); };

  const field = (s) => {
    const wrap = el("div", "field os-field");
    const label = el("label", "", nameOf(s));
    const hint = el("p", "hint", typeWords(s.type));
    hint.id = id("os-hint");
    let input, get, put;
    const t = s.type && s.type.type;
    if (t === "bool" || t === "choice") {
      input = el("select", "input");
      const opts = t === "bool" ? [["", "Default"], ["1", "On"], ["0", "Off"]]
        : [["", "Default"], ...s.type.options.map((o) => [o, o])];
      for (const [v, words] of opts) { const o = el("option", "", words); o.value = v; input.append(o); }
      get = () => input.value;
      put = (v) => { input.value = v; };
      input.addEventListener("change", () => { check(); changed(); });
    } else {
      input = el("input", "input");
      input.type = "text";
      input.setAttribute("autocomplete", "off");
      // No maxlength: it counts UTF-16 units, while the zone (and valueProblem) count characters.
      get = () => input.value;
      put = (v) => { input.value = v; };
      input.addEventListener("input", () => { check(); changed(); });
    }
    input.id = id("os-s");
    input.dataset.setting = idOf(s);
    put(s.value ?? "");
    label.setAttribute("for", input.id);
    input.setAttribute("aria-describedby", hint.id);
    const parts = [label];
    if (s.label) parts.push(el("span", "os-key", idOf(s)));
    parts.push(input);
    if (typeof s.help === "string" && s.help) parts.push(el("p", "hint os-help", s.help));
    parts.push(hint);
    wrap.append(...parts);
    function check() {
      const p = valueProblem(s.type, get());
      hint.textContent = p || typeWords(s.type);
      hint.dataset.kind = p ? "err" : "";
      input.setAttribute("aria-invalid", p ? "true" : "false");
      return p;
    }
    rows.set(idOf(s), { s, get, set: (v) => { put(v); check(); }, check });
    return wrap;
  };

  sec.append(el("p", "hint", "Leave a value empty (or Default) to use the arena's default. Save shows the changes before they're made."));
  const { panels: ps, missing } = panels(list);
  const form = el("form", "ow-settings");
  form.setAttribute("novalidate", "");
  const editor = {
    set: (section, key, value) => { const r = rows.get(`${section}:${key}`); if (r) { r.set(value); changed(); } },
    get: (k) => { const r = rows.get(k); return r ? r.get() : ""; },
    watch: (f) => { watchers.push(f); },
  };
  for (const p of ps) {
    const box = el("fieldset", "os-panel");
    box.dataset.panel = p.name.toLowerCase();
    box.append(el("legend", "os-legend", p.name));
    if (p.name === "Ships") box.append(shipWizard(p.settings, { el, id, button, editor }));
    if (p.name === "Spawns" && spawnTeams(p.settings).length) box.append(spawnPlacer(p.settings, { el, id, button, editor, name: ctx.name, ask: ctx.ask }));
    for (const s of p.settings) box.append(field(s));
    form.append(box);
  }
  const note = missingNote(missing);
  if (note) sec.append(el("p", "hint os-missing", note));
  if (!spawnTeams(list).length) sec.append(el("p", "hint os-missing", "Spawns: this zone doesn't let owners move team spawns. Its operator can list Spawn:Team0-X, -Y and -Radius in OwnerSettings."));
  if (!ps.some((p) => p.name === "Ships")) sec.append(el("p", "hint os-missing", "Ships: this zone doesn't let owners change ship settings, so the ship wizard is off."));

  const save = button("Save settings", "btn btn-primary");
  save.type = "submit";
  const msg = status();
  const acts = el("div", "acts");
  acts.append(save);
  const preview = el("div", "os-preview");
  preview.hidden = true;
  form.append(acts, preview, msg);
  sec.append(form);

  let pending = null; // the changes the preview shows
  const typed = () => Object.fromEntries([...rows].map(([k, r]) => [k, r.get()]));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    preview.hidden = true; preview.replaceChildren(); pending = null;
    const bad = [...rows.values()].find((r) => r.check());
    if (bad) { say(msg, `${nameOf(bad.s)}: ${valueProblem(bad.s.type, bad.get())}`); return; }
    const changes = settingChanges(list, typed());
    if (!changes.length) { say(msg, "Nothing has changed.", "info"); return; }
    save.disabled = true;
    say(msg, "Asking the zone what would change…", "info");
    const r = await ctx.ask(ctx.op, { name: ctx.name, changes, dry_run: true });
    save.disabled = false;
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
    const head = el("p", "os-preview-head", own
      ? "This zone can't preview changes, so this is what the site will send:"
      : refused ? "The zone would refuse some of these. Fix them, then save again:" : "The zone would make these changes:");
    const ul = el("ul", "os-diff");
    for (const l of lines) { const li = el("li", l.kind === "refused" ? "os-refused" : "os-change", l.text); ul.append(li); }
    if (!lines.length) ul.append(el("li", "hint", "Nothing: every value is already what it would be."));
    const apply = button(`Apply ${changes.length === 1 ? "1 change" : `${changes.length} changes`}`, "btn btn-primary");
    const back = button("Keep editing");
    apply.disabled = refused > 0 || !lines.length;
    pending = changes;
    apply.addEventListener("click", async () => {
      if (!pending || apply.disabled) return;
      apply.disabled = true;
      say(msg, "Saving…", "info");
      const r = await ctx.ask(ctx.op, { name: ctx.name, changes: pending });
      apply.disabled = false;
      if (!r) return;
      if (!r.ok) { say(msg, ctx.refused(r)); msg.focus?.(); return; }
      for (const c of pending) {
        const s = list.find((x) => x.section === c.section && x.key === c.key);
        if (s) s.value = c.value;
      }
      const n = pending.length;
      pending = null;
      preview.hidden = true; preview.replaceChildren();
      say(msg, n === 1 ? "Saved 1 setting." : `Saved ${n} settings.`, "ok");
      if (ctx.onSaved) ctx.onSaved();
    });
    back.addEventListener("click", () => { pending = null; preview.hidden = true; preview.replaceChildren(); say(msg, "", "info"); });
    const row = el("div", "acts");
    row.append(apply, back);
    preview.replaceChildren(head, ul, row);
    preview.hidden = false;
    say(msg, "", "info");
  }

  return editor;
}
