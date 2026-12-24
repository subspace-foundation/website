/* The Timers tab of an arena's page on My arenas (spec zone-link 0.32.0, "Owner timers"). An arena
   keeps up to TimersMax named countdowns (8 unless the zone says otherwise, never more than 16):
   each starts, stops and restarts on things that happen in the arena, and does up to four things
   when it runs out. Players whose client holds the zone's HUD pack see a running timer drawn
   (game-hud's HUD_TIMER); everyone else hears in an arena message when one runs out.

   The tab reads get_arena_timers and saves the whole list with set_arena_timers, which takes effect
   at once: running timers stop, and those that start when the timers are saved start. The site
   checks the list as the zone does before it asks (timersProblem, tested against the spec's
   vectors), and shows the zone's own refusal on the timer and field it names.
   Who may: anyone with arena_settings in the arena (its owner, a co-mod) or the zone's staff, as
   the zone's rights say. Saving also needs `timers` among the zone's owner_writes, for staff too:
   while it isn't, the timers are only read. In the editor a timer refers to another by a key of
   its own, so renaming or removing a timer never leaves a trigger or an action pointing nowhere;
   ids are made from a new timer's name when it is first saved and kept after that.
   Text from a zone (labels, messages, banner text) is only ever set as textContent or a value. */

/* ------------------------------------------------------------ pure parts */

/** The most timers an arena may have when the zone says nothing (spec TimersMax). */
export const TIMERS_DEFAULT = 8;
/** The most timers any zone allows, and set_arena_timers takes. */
export const TIMERS_LIMIT = 16;
/** A timer's longest length, in seconds (a day). */
export const SECONDS_MAX = 86400;
export const TRIGGERS_MAX = 8;
export const ACTIONS_MAX = 4;
export const PLACE_MAX = 1000;
export const TEAM_MAX = 9999;

/** The nine places on the screen a timer panel starts from: [anchor, words]. */
export const ANCHORS = Object.freeze([
  ["tl", "Top left"], ["tc", "Top centre"], ["tr", "Top right"],
  ["ml", "Middle left"], ["mc", "Centre"], ["mr", "Middle right"],
  ["bl", "Bottom left"], ["bc", "Bottom centre"], ["br", "Bottom right"],
]);
/** The triggers that aren't another timer's end, in the spec's order: [trigger, words]. */
export const TRIGGERS = Object.freeze([
  ["set", "When the timers are saved, and when the arena starts"],
  ["occupied", "When the first player enters the empty arena"],
  ["empty", "When the last player leaves"],
  ["flag_win", "When a team wins the arena's flag game"],
  ["ball_goal", "When a goal is scored"],
]);
/** What a trigger does to a timer: [list, words]; "" for nothing. */
export const RUNS = Object.freeze([["", "Nothing"], ["start", "Starts it"], ["stop", "Stops it"], ["restart", "Restarts it"]]);
export const LISTS = Object.freeze(["start", "stop", "restart"]);
export const ACTIONS = Object.freeze([
  ["message", "Send an arena message"],
  ["banner", "Show a banner"],
  ["start", "Start a timer"],
  ["reset_flags", "Reset the flag game"],
]);
export const BANNER_STYLES = Object.freeze([["info", "Info"], ["win", "Win"], ["alert", "Alert"]]);
export const LOOKS = Object.freeze([["clock", "A clock (4:59)"], ["bar", "A bar that empties"]]);
/** A timer's members, in the spec's table order: the order bad_timer's `field` follows. */
export const FIELDS = Object.freeze(["id", "label", "seconds", "place", "look", "colour", "team", "start", "stop", "restart", "on_end"]);
const ACTION_MEMBERS = { message: ["text"], banner: ["style", "text"], start: ["timer"], reset_flags: [] };

export const NO_TIMER_OPS_NOTE = "This zone doesn't keep arena timers through the site.";
export const TIMERS_OFF_NOTE = "This zone doesn't let owners do this: its operator has not turned on timer changes from the site, so this arena's timers can only be read here.";

/** Whether the zone knows the timer ops: its zone_info lists get_arena_timers. */
export const zoneHasTimers = (info) => !!(info && Array.isArray(info.ops) && info.ops.includes("get_arena_timers"));
/** Whether the zone lets timers be saved from the site: "timers" among zone_info's owner_writes. */
export const ownerTimers = (policy) => !!(policy && Array.isArray(policy.owner_writes) && policy.owner_writes.includes("timers"));
/** The zone's TimersMax: zone_info's timers_max, else the spec's default. */
export function timersMax(policy) {
  const n = policy ? policy.timers_max : undefined;
  return Number.isInteger(n) && n >= 0 && n <= TIMERS_LIMIT ? n : TIMERS_DEFAULT;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const bytes = (s) => new TextEncoder().encode(s).length;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const onlyHas = (o, names) => Object.keys(o).every((k) => names.includes(k));

/** A timer with every member, the spec's defaults for those left out. */
export function withDefaults(t) {
  const p = isObj(t.place) ? t.place : {};
  return {
    id: t.id, label: t.label, seconds: t.seconds,
    place: { anchor: p.anchor ?? "tc", dx: p.dx ?? 0, dy: p.dy ?? 0 },
    look: t.look ?? "clock", colour: t.colour ?? "#ffffff", team: t.team ?? null,
    start: t.start ?? ["set"], stop: t.stop ?? [], restart: t.restart ?? [], on_end: t.on_end ?? [],
  };
}

/** What isn't the shape set_arena_timers takes, as the zone answers bad_request: true for a list
    that isn't one, has more than 16, or holds a timer, place or action of the wrong shape. */
export function shapeProblem(timers) {
  if (!Array.isArray(timers) || timers.length > TIMERS_LIMIT) return true;
  const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
  for (const t of timers) {
    if (!isObj(t) || !("id" in t) || !("label" in t) || !("seconds" in t) || !onlyHas(t, FIELDS)) return true;
    if (typeof t.id !== "string" || typeof t.label !== "string" || typeof t.seconds !== "number") return true;
    if ("place" in t) {
      const p = t.place;
      if (!isObj(p) || !onlyHas(p, ["anchor", "dx", "dy"])) return true;
      if (("anchor" in p && typeof p.anchor !== "string") || ("dx" in p && typeof p.dx !== "number") || ("dy" in p && typeof p.dy !== "number")) return true;
    }
    if (("look" in t && typeof t.look !== "string") || ("colour" in t && typeof t.colour !== "string")) return true;
    if ("team" in t && t.team !== null && typeof t.team !== "number") return true;
    for (const l of LISTS) if (l in t && !strings(t[l])) return true;
    if ("on_end" in t) {
      if (!Array.isArray(t.on_end)) return true;
      for (const a of t.on_end) {
        if (!isObj(a) || typeof a.do !== "string") return true;
        const need = ACTION_MEMBERS[a.do];
        if (!need) continue; // an unknown kind is bad_timer, whatever else it holds
        if (!onlyHas(a, ["do", ...need]) || need.some((m) => !(m in a) || typeof a[m] !== "string")) return true;
      }
    }
  }
  return false;
}

/** The first rule of Timers that timer `t` (with its defaults) breaks, as the member the zone's
    bad_timer names, or "". `ids`: every id of the list; `seen`: the ids of the timers before it. */
function fieldProblem(t, ids, seen) {
  const bad = {
    id: () => !/^[a-z0-9_-]{1,32}$/.test(t.id) || seen.has(t.id),
    label: () => bytes(t.label) < 1 || bytes(t.label) > 32 || CONTROL.test(t.label),
    seconds: () => !isInt(t.seconds, 1, SECONDS_MAX),
    place: () => !ANCHORS.some(([a]) => a === t.place.anchor) || !isInt(t.place.dx, -PLACE_MAX, PLACE_MAX) || !isInt(t.place.dy, -PLACE_MAX, PLACE_MAX),
    look: () => !LOOKS.some(([l]) => l === t.look),
    colour: () => !/^#[0-9a-f]{6}$/.test(t.colour),
    team: () => t.team !== null && !isInt(t.team, 0, TEAM_MAX),
    on_end: () => t.on_end.length > ACTIONS_MAX || t.on_end.some((a) => {
      if (a.do === "message") return [...a.text].length < 1 || [...a.text].length > 200 || CONTROL.test(a.text);
      if (a.do === "banner") return !BANNER_STYLES.some(([s]) => s === a.style) || bytes(a.text) < 1 || bytes(a.text) > 64 || CONTROL.test(a.text);
      if (a.do === "start") return !ids.has(a.timer);
      return a.do !== "reset_flags";
    }),
  };
  // the trigger lists: a trigger the spec doesn't name, too many, or one met again in this list or
  // an earlier one (start, stop, restart) is the list where it comes again
  const known = (x) => TRIGGERS.some(([k]) => k === x) || (x.startsWith("end:") && ids.has(x.slice(4)));
  const met = new Set();
  const lists = {};
  for (const l of LISTS) {
    const v = t[l];
    lists[l] = v.length > TRIGGERS_MAX || v.some((x) => !known(x));
    for (const x of v) { if (met.has(x)) lists[l] = true; met.add(x); }
  }
  for (const f of FIELDS) {
    if (LISTS.includes(f) ? lists[f] : bad[f]()) return f;
  }
  return "";
}

/** What the zone would refuse in `timers`, checked in its order, or null: {shape: true} for
    bad_request, {limit: true} for limit_reached "timers" (more than `max`), {index, field} for
    bad_timer. */
export function timersProblem(timers, max = TIMERS_DEFAULT) {
  if (shapeProblem(timers)) return { shape: true };
  if (timers.length > max) return { limit: true };
  const ids = new Set(timers.map((t) => t.id));
  const seen = new Set();
  for (const [index, raw] of timers.entries()) {
    const field = fieldProblem(withDefaults(raw), ids, seen);
    if (field) return { index, field };
    seen.add(raw.id);
  }
  return null;
}

/** "5:00" for 300, "1:30:00" for 5400, "0:45" for 45. */
export function lengthText(secs) {
  if (!Number.isInteger(secs) || secs < 0) return "";
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  const p = (x) => String(x).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}
/** A length typed as seconds ("90"), m:ss ("5:00") or h:mm:ss ("1:30:00") → seconds; NaN when it
    is none of them. */
export function parseLength(text) {
  const t = String(text ?? "").trim();
  if (/^\d+$/.test(t)) return Number(t);
  let m = /^(\d+):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return NaN;
}
/** "5 minutes", "1 hour 30 minutes", "90 seconds" → for a summary line. */
export function lengthWords(secs) {
  if (!Number.isInteger(secs) || secs < 1) return "";
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  const unit = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (secs < 120 && !h) return unit(secs, "second");
  return [h && unit(h, "hour"), m && unit(m, "minute"), s && unit(s, "second")].filter(Boolean).join(" ");
}

/** What a field breaks, in words, for a timer's bad_timer. */
export const FIELD_WORDS = Object.freeze({
  id: "its short name has to be 1 to 32 lower-case letters, digits, _ or -, and no other timer may have it.",
  label: "give it a name of 1 to 32 bytes, on one line, and not only spaces.",
  seconds: "the length has to be from 1 second to 24 hours, in whole seconds.",
  place: "the nudges have to be whole numbers from −1000 to 1000.",
  look: "pick a clock or a bar.",
  colour: "pick a colour.",
  team: "the team has to be a freq from 0 to 9999, or left empty for everyone.",
  start: "what starts it can't also stop or restart it, and at most 8 things may.",
  stop: "what stops it can't also start or restart it, and at most 8 things may.",
  restart: "what restarts it can't also start or stop it, and at most 8 things may.",
  on_end: "check what it does when it runs out: at most 4 things, a message of 1 to 200 characters, a banner's text of 1 to 64 bytes (neither only spaces), and a timer to start.",
});

/** A timer op's refusal in plain words; `fallback(r)` for the rest. */
export function timerRefusal(r, policy, fallback, labels = []) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  const max = timersMax(policy);
  switch (zcode) {
    case "forbidden": return "The zone doesn't let you change this arena's timers: its operator decides whether timers can be changed from the site, and your rights in the arena whether you may.";
    case "limit_reached":
      if (d.limit === "timers") return max ? `The arena can have at most ${max} ${max === 1 ? "timer" : "timers"}.` : "This zone allows no timers in an arena.";
      if (d.limit === "per_minute") return "That is a lot of changes in a minute. Wait a moment and try again.";
      return fallback(r);
    case "bad_timer": {
      const i = Number.isInteger(d.index) ? d.index : -1;
      const who = i >= 0 ? (labels[i] ? `${labels[i]} (timer ${i + 1})` : `Timer ${i + 1}`) : "A timer";
      return `${who}: ${FIELD_WORDS[d.field] || "the zone didn't take it."}`;
    }
    case "bad_request": return "The zone didn't take the timers as sent. Reload the page and try again.";
    case "wrong_state": return "The arena is not open now, so its timers can't be changed.";
    case "not_found": return "The zone has no such arena.";
    default: return fallback(r);
  }
}

/* ------------------------------------------------------------ the model */

let keys = 0;
const newKey = () => `t${++keys}`;

/** The editor's rows for the zone's timers: each with a key of its own, and its triggers and
    start actions naming other timers by key. One naming an id no timer of the list has (the zone
    may keep such a list) keeps that id, as "raw:<trigger or id>", so it is shown and never lost. */
export function toRows(timers) {
  const list = (Array.isArray(timers) ? timers : []).filter(isObj).map(withDefaults);
  const keyOf = new Map(list.map((t) => [t.id, newKey()]));
  return list.map((t) => {
    const when = new Map();
    for (const l of LISTS) {
      for (const x of Array.isArray(t[l]) ? t[l] : []) {
        const k = typeof x === "string" && x.startsWith("end:") ? (keyOf.has(x.slice(4)) ? `end:${keyOf.get(x.slice(4))}` : `raw:${x}`) : x;
        if (k && !when.has(k)) when.set(k, l);
      }
    }
    return {
      key: keyOf.get(t.id), id: t.id, label: String(t.label ?? ""), length: lengthText(t.seconds),
      anchor: t.place.anchor, dx: String(t.place.dx), dy: String(t.place.dy),
      look: t.look, colour: t.colour, team: t.team === null ? "" : String(t.team), when,
      actions: (Array.isArray(t.on_end) ? t.on_end : []).filter(isObj).map((a) => ({
        do: a.do, text: typeof a.text === "string" ? a.text : "", style: typeof a.style === "string" ? a.style : "info",
        timer: a.do === "start" ? keyOf.get(a.timer) || (typeof a.timer === "string" ? `raw:${a.timer}` : "") : "",
      })),
    };
  });
}

/** A new timer's row: starting when the timers are saved, as the spec's default. */
export function newRow() {
  return { key: newKey(), id: "", label: "", length: "5:00", anchor: "tc", dx: "0", dy: "0", look: "clock", colour: "#ffffff", team: "", when: new Map([["set", "start"]]), actions: [] };
}

/** An id made from `label`, not among `taken`: lower case, a-z 0-9 _ -, at most 32. */
export function idFor(label, taken) {
  const base = String(label ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "") || "timer";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 32 - String(n).length - 1)}-${n}`;
  return id;
}

/** A box's whole number, or NaN for any other text (which the check then refuses): "4e", "1e2"
    or "0x10" too, which Number() would read. */
const num = (s) => (/^\s*-?\d+\s*$/.test(String(s ?? "")) ? Number(s) : NaN);

/** The list set_arena_timers takes for `rows`: a row with no id yet gets one from its name. */
export function toTimers(rows) {
  const taken = new Set(rows.map((r) => r.id).filter(Boolean));
  // nor one a reference to a timer the list lacks names: a new timer would answer to it unasked
  for (const r of rows) {
    for (const k of r.when.keys()) if (k.startsWith("raw:end:")) taken.add(k.slice(8));
    for (const a of r.actions) if (String(a.timer || "").startsWith("raw:")) taken.add(a.timer.slice(4));
  }
  const idOf = new Map();
  for (const r of rows) {
    let id = r.id;
    if (!id) { id = idFor(r.label, taken); taken.add(id); }
    idOf.set(r.key, id);
  }
  const order = [...TRIGGERS.map(([k]) => k), ...rows.map((r) => `end:${r.key}`)];
  const idOfKey = (k) => (k.startsWith("raw:") ? k.slice(4) : idOf.get(k) || "");
  return rows.map((r) => {
    const t = {
      id: idOf.get(r.key), label: r.label.trim(), seconds: parseLength(r.length),
      place: { anchor: r.anchor, dx: num(r.dx), dy: num(r.dy) }, look: r.look, colour: String(r.colour).toLowerCase(),
      team: String(r.team).trim() === "" ? null : num(r.team),
      start: [], stop: [], restart: [], on_end: [],
    };
    // a trigger naming no timer of the list keeps its place after the others
    for (const k of [...order, ...[...r.when.keys()].filter((x) => x.startsWith("raw:"))]) {
      const l = r.when.get(k);
      if (!l) continue;
      t[l].push(k.startsWith("raw:") ? k.slice(4) : k.startsWith("end:") ? `end:${idOf.get(k.slice(4))}` : k);
    }
    t.on_end = r.actions.map((a) => {
      if (a.do === "message") return { do: "message", text: a.text.trim() };
      if (a.do === "banner") return { do: "banner", style: a.style, text: a.text.trim() };
      if (a.do === "start") return { do: "start", timer: idOfKey(a.timer || "") };
      return { do: "reset_flags" };
    });
    return t;
  });
}

/** Takes timer `key` out of `rows`: with it go the triggers and actions of the others that name
    it. Answers how many of those went. */
export function removeRow(rows, key) {
  const i = rows.findIndex((r) => r.key === key);
  if (i < 0) return 0;
  rows.splice(i, 1);
  let gone = 0;
  for (const r of rows) {
    if (r.when.delete(`end:${key}`)) gone++;
    const n = r.actions.length;
    r.actions = r.actions.filter((a) => !(a.do === "start" && a.timer === key));
    gone += n - r.actions.length;
  }
  return gone;
}

/* ------------------------------------------------------------ the part */

/** Fills `sec` with the Timers part for arena `name`. ctx: { el, id, button, status, say, ask(op,
    args) → the site's answer, or null once the page has moved on, policy (zone_info's `arenas`),
    refused(r) → words, write (whether this player may save timers here: the zone's switch and
    their rights), offNote (said when `write` is false), register(handle) (called at once, before
    any await) }. Returns that handle, { dirty(), what }. */
export async function showTimers(sec, name, ctx) {
  const { el, id, button, status, say, ask, policy } = ctx;
  const write = !!ctx.write;
  const max = timersMax(policy);
  const handle = { dirty: () => false, what: "The timers" };
  if (ctx.register) ctx.register(handle);
  sec.append(el("p", "hint", "Countdowns for the arena: each starts, stops or restarts when something happens there, and does what you pick when it runs out. Players whose game has the zone's HUD see a running timer on their screen; everyone else is told in an arena message when one runs out. Saving puts the timers in place at once."));
  if (!write) sec.append(el("p", "hint ow-off", ctx.offNote || TIMERS_OFF_NOTE));
  const loading = el("p", "hint", "Reading the arena's timers…");
  sec.append(loading);
  const read = await ask("get_arena_timers", { name });
  if (!read) return handle;
  const words = (r) => timerRefusal(r, policy, ctx.refused, rows.map((x) => x.label.trim()));
  let rows = [];
  if (!read.ok) { loading.textContent = words(read); loading.className = "formmsg"; return handle; }
  loading.remove();
  rows = toRows(read.data && read.data.ok ? read.data.ok.timers : []);
  // what the list sends, and the number boxes' text as typed: text that isn't a number sends
  // NaN, which JSON writes as null, as for an empty box, and is unsaved all the same
  const snapshot = () => JSON.stringify([toTimers(rows), rows.map((r) => [r.dx, r.dy, r.team])]);
  let saved = snapshot();
  handle.dirty = () => write && snapshot() !== saved;
  let bad = null; // {key, field}: the timer and field the last check or refusal named
  let open = new Set(); // the keys of the cards shown open

  const count = el("p", "hint tm-count");
  const list = el("ol", "tm-list");
  const add = button("Add a timer");
  const save = button("Save the timers", "btn btn-primary btn-sm");
  const msg = status();
  // the spots that show a timer's name elsewhere (its summary, other timers' triggers and actions)
  let names = [];
  const nameOf = (r, i) => r.label.trim() || `Timer ${i + 1}`;
  const showNames = () => {
    for (const { key, node, self } of names) {
      const i = rows.findIndex((r) => r.key === key);
      if (i >= 0) node.textContent = self ? "this timer" : nameOf(rows[i], i);
    }
  };

  // `shown`: what the field holds, when the control sits in a wrapper (a select's)
  const field = (label, control, hintText = "", shown = control) => {
    const f = el("div", "field");
    control.id = id("tm-f");
    const l = el("label", "", label);
    l.setAttribute("for", control.id);
    f.append(l, shown);
    if (hintText) {
      const h = el("p", "hint", hintText);
      h.id = id("tm-hint");
      control.setAttribute("aria-describedby", h.id);
      f.append(h);
    }
    return f;
  };
  // The numbers (the nudges, the team) are text boxes, read by num(): a browser's number box
  // reads "" for text that isn't a number, as for an empty one, so a slip would save as empty
  // (the team as everyone); a text box keeps what was typed, shown again after a redraw.
  const input = (value, onInput, type = "text") => {
    const i = el("input", "input");
    i.type = type;
    i.value = value;
    i.disabled = !write;
    i.setAttribute("autocomplete", "off");
    i.addEventListener("input", () => onInput(i.value));
    return i;
  };
  const select = (options, value, onChange) => {
    const s = el("select", "select");
    for (const [v, w] of options) {
      const o = el("option", "", w);
      o.value = v;
      s.append(o);
    }
    s.value = value;
    s.disabled = !write;
    s.addEventListener("change", () => onChange(s.value));
    const wrap = el("span", "select-wrap");
    wrap.append(s);
    return { s, wrap };
  };

  function card(r, i) {
    const li = el("li", bad && bad.key === r.key ? "tm-card tm-bad" : "tm-card");
    li.dataset.timer = r.key;
    // each control by a name of its own, which a redraw finds the focus by (refocus)
    const ctl = {};
    const at = (f, node) => { node.tmAt = { key: r.key, f }; ctl[f] = node; return node; };
    li.ctl = ctl;
    const box = el("details", "tm-box");
    box.open = open.has(r.key) || !!(bad && bad.key === r.key);
    box.addEventListener("toggle", () => { if (box.open) open.add(r.key); else open.delete(r.key); });
    const sum = at("sum", el("summary", "tm-sum"));
    const sname = el("strong", "tm-name");
    names.push({ key: r.key, node: sname });
    const slen = el("span", "hint tm-len");
    const showLen = () => { slen.textContent = ` · ${lengthWords(parseLength(r.length)) || "no length yet"} · ${r.look === "bar" ? "bar" : "clock"}`; };
    showLen();
    sum.append(sname, slen);
    box.append(sum);
    const marks = {}; // field → the control to focus for it
    const why = (f) => (bad && bad.key === r.key && bad.field === f ? el("p", "ac-why", FIELD_WORDS[f].replace(/^./, (c) => c.toUpperCase())) : null);
    const put = (f, node) => { box.append(node); const w = why(f); if (w) box.append(w); };

    // name and length
    const lab = at("label", input(r.label, (v) => { r.label = v; showNames(); }));
    lab.setAttribute("maxlength", "32");
    marks.label = marks.id = lab;
    put("label", field("Name", lab, "What players see on the timer, such as Next wave. At most 32 bytes."));
    const len = at("length", input(r.length, (v) => { r.length = v; showLen(); }));
    len.setAttribute("inputmode", "numeric");
    marks.seconds = len;
    put("seconds", field("Length", len, "Minutes and seconds, such as 5:00, or with hours, such as 1:30:00. From 1 second to 24 hours."));

    // how it looks
    const look = select(LOOKS, r.look, (v) => { r.look = v; showLen(); });
    at("look", look.s);
    marks.look = look.s;
    put("look", field("Looks", look.s, "", look.wrap));
    const col = at("colour", input(r.colour, (v) => { r.colour = v; }, "color"));
    marks.colour = col;
    put("colour", field("Colour", col));
    const anchor = select(ANCHORS, r.anchor, (v) => { r.anchor = v; });
    at("anchor", anchor.s);
    const dx = at("dx", input(r.dx, (v) => { r.dx = v; }));
    const dy = at("dy", input(r.dy, (v) => { r.dy = v; }));
    for (const n of [dx, dy]) n.classList.add("tm-num");
    marks.place = dx;
    const where = el("div", "tm-where");
    where.append(field("Where on the screen", anchor.s, "", anchor.wrap), field("Nudge right", dx), field("Nudge down", dy));
    put("place", where);
    box.append(el("p", "hint", "Nudges are in pixels from that place; negative ones move it left or up."));
    // who sees it
    const team = at("team", input(r.team, (v) => { r.team = v; }));
    team.classList.add("tm-num");
    team.setAttribute("inputmode", "numeric");
    team.setAttribute("placeholder", "Everyone");
    marks.team = team;
    put("team", field("Only for team", team, "A team's freq, from 0 to 9999, to show it to that team alone. Empty: everyone in the arena."));

    // what runs it: one choice per trigger, so no trigger is in two lists
    const runs = el("fieldset", "tm-runs");
    runs.append(el("legend", "", "What runs it"));
    const trig = [
      ...TRIGGERS, ...rows.map((o) => [`end:${o.key}`, null, o.key]),
      ...[...r.when.keys()].filter((k) => k.startsWith("raw:")).map((k) => [k, `When ${k.slice(8)} runs out (no timer here has that id)`]),
    ];
    let firstRun = null;
    for (const [k, w, other] of trig) {
      const row = el("div", "tm-run");
      const sel = select(RUNS, r.when.get(k) || "", (v) => { if (v) r.when.set(k, v); else r.when.delete(k); });
      sel.s.id = id("tm-run");
      at(`run-${k}`, sel.s);
      firstRun = firstRun || sel.s;
      const l = el("label", "tm-run-words");
      l.setAttribute("for", sel.s.id);
      if (w) l.append(w);
      else {
        const n = el("span", "tm-endname");
        names.push({ key: other, node: n, self: other === r.key });
        l.append("When ", n, " runs out");
      }
      row.append(l, sel.wrap);
      runs.append(row);
    }
    for (const l of LISTS) marks[l] = firstRun;
    put(bad && LISTS.includes(bad.field) ? bad.field : "start", runs);

    // what it does when it runs out
    const ends = el("fieldset", "tm-ends");
    ends.append(el("legend", "", "When it runs out"));
    if (!r.actions.length) ends.append(el("p", "hint", "Nothing but stop."));
    r.actions.forEach((a, ai) => {
      const row = el("div", "tm-act");
      const kind = select(ACTIONS, a.do, (v) => { a.do = v; if (v === "start" && !a.timer) a.timer = r.key; showList(); });
      kind.s.setAttribute("aria-label", `What happens, step ${ai + 1}`);
      at(`kind-${ai}`, kind.s);
      if (ai === 0) marks.on_end = kind.s;
      row.append(kind.wrap);
      if (a.do === "message" || a.do === "banner") {
        if (a.do === "banner") {
          const st = select(BANNER_STYLES, a.style, (v) => { a.style = v; });
          st.s.setAttribute("aria-label", `Banner style, step ${ai + 1}`);
          at(`style-${ai}`, st.s);
          row.append(st.wrap);
        }
        const t = input(a.text, (v) => { a.text = v; });
        t.setAttribute("maxlength", a.do === "banner" ? "64" : "200");
        t.setAttribute("aria-label", a.do === "banner" ? `Banner text, step ${ai + 1}` : `Message, step ${ai + 1}`);
        t.className = "input tm-text";
        at(`text-${ai}`, t);
        row.append(t);
      } else if (a.do === "start") {
        const opts = rows.map((o, oi) => [o.key, o.key === r.key ? "This timer again" : nameOf(o, oi)]);
        if (String(a.timer).startsWith("raw:")) opts.push([a.timer, `${a.timer.slice(4)} (no timer here has that id)`]);
        const pick = select(opts, a.timer, (v) => { a.timer = v; });
        pick.s.setAttribute("aria-label", `Timer to start, step ${ai + 1}`);
        at(`timer-${ai}`, pick.s);
        for (const o of pick.s.children) if (o.value !== r.key && !String(o.value).startsWith("raw:")) names.push({ key: o.value, node: o });
        row.append(pick.wrap);
      }
      if (write) {
        const rm = button("Remove", "btn btn-text btn-sm");
        rm.setAttribute("aria-label", `Remove step ${ai + 1}`);
        at(`rm-${ai}`, rm);
        rm.addEventListener("click", () => { r.actions.splice(ai, 1); showList(); });
        row.append(rm);
      }
      ends.append(row);
    });
    if (write) {
      const more = at("more", button("Add a step", "btn btn-secondary btn-sm"));
      more.disabled = r.actions.length >= ACTIONS_MAX;
      more.addEventListener("click", () => {
        r.actions.push({ do: "message", text: "", style: "info", timer: "" });
        open.add(r.key);
        showList({ key: r.key, f: `kind-${r.actions.length - 1}` }); // on to the new step
      });
      ends.append(more);
    }
    put("on_end", ends);

    // order and remove
    if (write) {
      const acts = el("div", "acts tm-acts");
      const up = at("up", button("Move up", "btn btn-text btn-sm"));
      const down = at("down", button("Move down", "btn btn-text btn-sm"));
      const rm = at("rm", button("Remove the timer", "btn btn-text btn-sm"));
      up.disabled = i === 0;
      down.disabled = i === rows.length - 1;
      const move = (to) => { const [x] = rows.splice(i, 1); rows.splice(to, 0, x); showList(); };
      up.addEventListener("click", () => move(i - 1));
      down.addEventListener("click", () => move(i + 1));
      rm.addEventListener("click", () => {
        const label = nameOf(r, i);
        const near = rows[i + 1] || rows[i - 1];
        const gone = removeRow(rows, r.key);
        if (bad && bad.key === r.key) bad = null;
        showList({ key: near ? near.key : "", f: "sum" }); // the focus on the timer next to it
        say(msg, `${label} is taken out${gone ? `, with ${gone} ${gone === 1 ? "trigger or step" : "triggers or steps"} of other timers that named it` : ""}. Save to put this into effect.`, "info");
      });
      acts.append(up, down, rm);
      box.append(acts);
    }
    li.append(box);
    li.marks = marks;
    return li;
  }

  /** Redraws the cards. The focus stays on the control it was on (`keep`, else the one that has
      it now), as rebuilt; failing that, on the nearest that is (refocus). */
  function showList(keep) {
    const doc = sec.ownerDocument;
    const now = doc && doc.activeElement;
    const back = keep || (now && now.tmAt) || null;
    names = [];
    count.textContent = max
      ? `${rows.length} of the ${max} ${max === 1 ? "timer" : "timers"} the zone allows in an arena.`
      : "This zone allows no timers in an arena.";
    list.replaceChildren(...rows.map(card));
    if (!rows.length) list.append(el("li", "hint", "The arena has no timers."));
    add.disabled = rows.length >= max;
    showNames();
    if (back) refocus(back);
  }

  /** Focuses control `f` of timer `key`'s card; a step's gone, the step before it, then Add a
      step; a move button that can't move, the other; then the card's summary. With the card gone,
      Add a timer, or the status line. */
  function refocus({ key, f }) {
    const li = [...list.children].find((c) => c.dataset && c.dataset.timer === key);
    const ctl = li && li.ctl;
    const tries = [f];
    const step = /^(.+)-(\d+)$/.exec(f);
    if (step && !f.startsWith("run-")) {
      for (let n = Number(step[2]) - 1; n >= 0; n--) tries.push(`${step[1]}-${n}`);
      tries.push(`kind-${Number(step[2]) - 1}`, "more");
    }
    if (f === "up") tries.push("down");
    if (f === "down") tries.push("up");
    tries.push("sum");
    const t = ctl ? tries.map((x) => ctl[x]).find((c) => c && !c.disabled) : null;
    (t || (write && !add.disabled ? add : msg)).focus?.();
  }

  /** Disables every control of the editor that isn't already; answers the function that enables
      them again. While a Save is asked, so no edit is made that its answer would drop. */
  function lock() {
    const on = ["input", "select", "button"].flatMap((t) => [...sec.querySelectorAll(t)]).filter((c) => !c.disabled);
    for (const c of on) c.disabled = true;
    return () => { for (const c of on) c.disabled = false; };
  }

  /** Marks timer `index`'s `field` and focuses it. */
  function mark(index, field) {
    const r = rows[index];
    bad = r ? { key: r.key, field } : null;
    showList();
    const li = r ? [...list.children].find((c) => c.dataset && c.dataset.timer === r.key) : null;
    const target = li && li.marks ? li.marks[field] : null;
    target?.focus?.();
  }

  add.addEventListener("click", () => {
    if (rows.length >= max) return;
    const r = newRow();
    rows.push(r);
    open.add(r.key);
    showList();
    const li = [...list.children].find((c) => c.dataset && c.dataset.timer === r.key);
    li?.marks?.label?.focus?.();
  });
  save.addEventListener("click", async () => {
    const timers = toTimers(rows);
    const p = timersProblem(timers, max);
    if (p && p.limit) { say(msg, `The arena can have at most ${max} ${max === 1 ? "timer" : "timers"}. Remove one first.`); return; }
    if (p && p.shape) { say(msg, "Check the timers: something in them can't be sent."); return; }
    if (p) { mark(p.index, p.field); say(msg, `${nameOf(rows[p.index], p.index)}: ${FIELD_WORDS[p.field]}`); return; }
    const unlock = lock();
    say(msg, "Asking the zone…", "info");
    const r = await ask("set_arena_timers", { name, timers });
    unlock();
    save.focus?.(); // back where it was; a refusal naming a field moves it on
    if (!r) return;
    if (!r.ok) {
      const d = r.data && r.data.error ? r.data.error.detail || {} : {};
      const text = words(r);
      // a refusal naming a timer's field marks it and moves the focus there; any other, to the words
      const named = r.data && r.data.error && r.data.error.zone_code === "bad_timer" && Number.isInteger(d.index) && rows[d.index];
      say(msg, text);
      if (named) mark(d.index, d.field);
      else msg.focus?.();
      return;
    }
    bad = null;
    const got = r.data && r.data.ok && Array.isArray(r.data.ok.timers) ? r.data.ok.timers : timers;
    // the zone's answer is what the arena has now: the cards follow it, the open ones staying open
    const wasOpen = rows.map((x) => open.has(x.key));
    rows = toRows(got);
    open = new Set(rows.filter((x, i) => wasOpen[i]).map((x) => x.key));
    saved = snapshot();
    showList();
    const n = rows.length;
    say(msg, n ? `Saved: ${n} ${n === 1 ? "timer" : "timers"}, in place now.` : "Saved: the arena has no timers now.", "ok");
  });

  showList();
  sec.append(count, list);
  if (write) {
    const acts = el("div", "acts");
    acts.append(add, save);
    sec.append(acts);
  }
  sec.append(msg);
  return handle;
}
