// "Try the look" (website#559): a strip under the live stage that tries any of the pack's look
// settings on the running client, through its preview export's set_look(json), so they arrive as
// an arena's look does: on_look hears the keys that changed, oss.look() and oss.variant_path give
// the tried values. Values travel in a setting's text form (pack-format, "look values"), the client
// reports the keys it dropped (globalThis.ossPreviewLook), and the tried values are kept in this
// browser, per pack, until the author resets them. They are never written into the pack.
//
//   textForm(s, v)                  a checked value's text form, as a zone writes it
//   roundFor(s, n)                  a control's number made a value of the setting's kind
//   settingsFor(settings, role)     what the arena's owner, or a player, may set
//   lookToTry(look, tried, role)    { json, stale }: what set_look gets, and the tried keys not sent
//   droppedFor(report, packId)      the keys the client dropped for the pack
//   readTried / writeTried          the tried values kept in this browser
//   createTryLook({ ... })          the strip itself
//
// The functions above the strip are pure and tested in node.

import { lookScalar } from "./look.js";
import { TomlFloat } from "./toml.js";

const num = (v) => (v instanceof TomlFloat ? v.valueOf() : v);

export const ROLES = [
  { id: "owner", label: "As the owner", help: "The arena's owner sets every setting." },
  { id: "player", label: "As a player", help: "A player sets only the settings marked player, for readability." },
];

/** A number as the spec's writer writes it: at most `places` digits after the point, no trailing zeros. */
export function numberText(n, places) {
  return String(Number(Number(num(n)).toFixed(places)));
}

function scalarText(s, v) {
  switch (s.type) {
    case "color": return String(v).toUpperCase();
    case "int": case "volume": return String(num(v));
    case "number": return numberText(v, 6);
    case "scale": return numberText(v, 2);
    case "bool": return v ? "1" : "0";
    case "anchor": return v.dx || v.dy ? `${v.anchor},${v.dx},${v.dy}` : v.anchor;
    default: return String(v); // text, choice, variant: the text or the id
  }
}

/** A checked value's text form: a per_team value is its teams' forms joined by ";". */
export function textForm(s, v) {
  return s.per_team ? v.map((x) => scalarText(s, x)).join(";") : scalarText(s, v);
}

/**
 * A control's number made a value of the setting's kind: an int in whole steps from its min, a
 * whole volume, a number with at most 6 digits after the point and a scale with 2 (a slider's
 * 0.1 + 0.2 is 0.3). Whether it is within the range is lookScalar's to say. null if not a number.
 */
export function roundFor(s, n) {
  const x = typeof n === "string" && n.trim() === "" ? NaN : Number(n);
  if (!Number.isFinite(x)) return null;
  if (s.type === "int") {
    const min = num(s.min), step = num(s.step);
    return min + Math.round((x - min) / step) * step;
  }
  if (s.type === "volume") return Math.round(x);
  return Number(x.toFixed(s.type === "scale" ? 2 : 6));
}

/** The settings a role may set: all of them for the arena's owner, the `player` ones for a player. */
export function settingsFor(settings, role) {
  return role === "player" ? settings.filter((s) => s.player) : settings;
}

/** A tried value checked against its setting as it is now and made plain, or null. */
export function checkTried(s, variants, v) {
  if (s.per_team) {
    if (!Array.isArray(v) || v.length !== s.per_team) return null;
    const out = v.map((x) => lookScalar(s, variants, x));
    return out.includes(null) ? null : out;
  }
  return Array.isArray(v) ? null : lookScalar(s, variants, v);
}

/**
 * What the stage gets for the tried values: { json, stale }. `json` maps each key the role may set
 * to its tried value's text form; `stale` lists every tried key that isn't a value of its setting
 * now (the setting gone, retyped or narrowed), whoever may set it: it stays tried but isn't sent.
 */
export function lookToTry(look, tried, role) {
  const json = {}, stale = [];
  const allowed = new Set(settingsFor(look.settings, role).map((s) => s.key));
  for (const [key, v] of Object.entries(tried)) {
    const s = look.settings.find((x) => x.key === key);
    const plain = s ? checkTried(s, look.variants, v) : null;
    if (plain === null) stale.push(key);
    else if (allowed.has(key)) json[key] = textForm(s, plain);
  }
  return { json, stale };
}

/** A setting's value now: its tried value if that is still one of it, else its default. */
export function valueNow(s, variants, tried) {
  const v = Object.hasOwn(tried, s.key) ? checkTried(s, variants, tried[s.key]) : null;
  return v ?? s.default;
}

/** Whether a setting shows, by its show_if (pack-format: hidden while the other isn't `equals`). */
export function shows(s, look, tried) {
  if (!s.show_if) return true;
  const other = look.settings.find((x) => x.key === s.show_if.key);
  return !other || valueNow(other, look.variants, tried) === s.show_if.equals;
}

/** The keys the client dropped for the pack, from an ossPreviewLook report, or null if it doesn't say. */
export function droppedFor(report, packId) {
  const r = Array.isArray(report) ? report.find((x) => x && x.pack_id === packId) : null;
  return r && Array.isArray(r.dropped) ? r.dropped.filter((k) => typeof k === "string") : null;
}

export const TRIED_PREFIX = "foundation-pack-creator:tried:";

/** The tried values kept for a pack: { role, values }; none kept, or unreadable, is the defaults as the owner. */
export function readTried(storage, packId) {
  try {
    const r = JSON.parse(storage?.getItem(TRIED_PREFIX + packId) ?? "null");
    if (r && typeof r.values === "object" && r.values !== null && !Array.isArray(r.values)) {
      return { role: r.role === "player" ? "player" : "owner", values: r.values };
    }
  } catch { /* unreadable: start from the defaults */ }
  return { role: "owner", values: {} };
}

/** Keeps a pack's tried values; the defaults as the owner keep nothing. A browser that won't keep them is left alone. */
export function writeTried(storage, packId, { role, values }) {
  try {
    if (role === "owner" && !Object.keys(values).length) storage?.removeItem(TRIED_PREFIX + packId);
    else storage?.setItem(TRIED_PREFIX + packId, JSON.stringify({ role, values }));
  } catch { /* private window or full: the values last until the page closes */ }
}

// ---- the strip ----------------------------------------------------------------------------------

// A setting's controls' ids: their own prefix, so a key such as "title" or "reset" can't take the
// id of the strip's own heading, status line or buttons (e-try-title, e-try-status, e-try-reset).
export const SETTING_ID = "e-try-s-";

const ANCHORS = [["tl", "top left"], ["tc", "top centre"], ["tr", "top right"], ["ml", "middle left"],
  ["mc", "middle"], ["mr", "middle right"], ["bl", "bottom left"], ["bc", "bottom centre"], ["br", "bottom right"]];

/**
 * The strip in `host`. `look()` is the look as look.js loads it now, `packId()` the pack's id,
 * `send(json)` puts the values on the stage and returns "sent", "unsupported" (a client without
 * set_look), "refused" (the client threw), "other" (the client runs another pack) or null (it
 * isn't running). `storage` keeps the tried values (localStorage).
 *
 * A change updates its row where it is: the strip is rebuilt only when the rows it shows change
 * (the role, Reset, a setting's default back, a show_if), never under a press (the change event
 * of the box being left comes on the press, and a rebuild would lose the click), and the control
 * that had the focus has it again after.
 */
export function createTryLook({ host, el, look, packId, send, storage = null }) {
  let tried = { role: "owner", values: {} };
  let forPack = null;
  let lastSent = null; // the JSON text the stage has, or null when unknown
  let dropped = null; // the keys the client dropped from the last values sent
  let how = null; // what the last send said
  let rows = new Map(); // key -> { row, back }, the rows shown
  let shown = ""; // the keys shown, in order, joined: a change to them rebuilds the strip
  let reset = null;
  let pressing = false;
  let pending = null; // a rebuild waiting for the press to end: { focus }
  globalThis.addEventListener?.("pointerdown", () => { pressing = true; }, true);
  const release = () => {
    pressing = false;
    if (!pending) return;
    const p = pending;
    pending = null;
    // After the click the press makes, which lands on what was pressed.
    setTimeout(() => redraw(p), 0);
  };
  globalThis.addEventListener?.("pointerup", release, true);
  globalThis.addEventListener?.("pointercancel", release, true);
  // A list's menu may keep the release from the page; a choice made in it ends the press. This
  // listens on the way down, so the choice's own rebuild isn't held up.
  host.addEventListener?.("change", (e) => { if (e.target?.tagName === "SELECT") release(); }, true);

  function load() {
    const id = packId();
    if (id !== forPack) {
      forPack = id;
      tried = id ? readTried(storage, id) : { role: "owner", values: {} };
      lastSent = null;
      dropped = null;
    }
  }

  function keep() { if (forPack) writeTried(storage, forPack, tried); }

  /** Puts the tried values on the stage if they changed since the last time, or always with `force`. */
  function apply({ force = false } = {}) {
    load();
    const { json } = lookToTry(look(), tried.values, tried.role);
    const text = JSON.stringify(json);
    if (!force && text === lastSent) return;
    how = send(json);
    if (how === "sent") {
      if (text !== lastSent) dropped = null;
      lastSent = text;
    }
    renderStatus();
  }

  // The values a role sends, which are what its rows' show_if follow.
  function sentValues(l) {
    const allowed = new Set(settingsFor(l.settings, tried.role).map((x) => x.key));
    return Object.fromEntries(Object.entries(tried.values).filter(([k]) => allowed.has(k)));
  }

  function visible(l) {
    const values = sentValues(l);
    return settingsFor(l.settings, tried.role).filter((x) => shows(x, l, values));
  }

  const find = (id) => (host.querySelector ? host.querySelector(`[id="${id}"]`) : host.all?.().find((e) => e.id === id)) ?? null;

  /** Rebuilds the strip, after the press if one is on, and gives the focus back (or to `focus`). */
  function redraw({ focus = null } = {}) {
    if (pressing) { pending = { focus: focus ?? pending?.focus ?? null }; return; }
    const had = globalThis.document?.activeElement?.id || null;
    render();
    const to = find(focus ?? had ?? "");
    to?.focus?.();
  }

  function set(key, value) {
    tried.values = { ...tried.values, [key]: value };
    keep();
    apply();
    const r = rows.get(key);
    if (r) {
      r.row.className = "c2-tryrow c2-tried";
      r.back.hidden = false;
    }
    if (reset) reset.disabled = false;
    const l = look();
    if (visible(l).map((x) => x.key).join(" ") !== shown) redraw();
  }

  function unset(key) {
    const { [key]: _, ...rest } = tried.values;
    tried.values = rest;
    keep();
    apply();
    // The row's controls show the default again; the focus goes to its first.
    const s = look().settings.find((x) => x.key === key);
    redraw({ focus: s?.per_team ? `${SETTING_ID}${key}-0` : `${SETTING_ID}${key}` });
  }

  // One control for a value of `s`; `put(v)` sets it, null being no value of it. A slider or colour
  // picker sends as it moves.
  function control(s, variants, v, put, label, id) {
    const t = s.type;
    if (t === "bool") {
      const box = el("input", { type: "checkbox", id, checked: !!v, "aria-label": label });
      box.addEventListener("change", () => put(!!box.checked));
      return box;
    }
    if (t === "choice" || t === "variant" || (t === "color" && s.palette)) {
      const opts = t === "choice" ? s.choices.map((c) => [c.id, c.name])
        : t === "variant" ? variants.filter((x) => x.set === s.from).map((x) => [x.id, x.name])
        : s.palette.map((c) => [String(c).toUpperCase(), String(c).toUpperCase()]);
      const sel = el("select", { class: "c2-in", id, "aria-label": label },
        ...opts.map(([value, text]) => el("option", { value, textContent: text, selected: value === v })));
      sel.value = String(v);
      sel.addEventListener("change", () => put(sel.value));
      return sel;
    }
    if (t === "color") {
      // A colour input takes #rrggbb; a default with alpha keeps its alpha.
      const alpha = String(v).length === 9 ? String(v).slice(7) : "";
      const pick = el("input", { type: "color", class: "c2-lkpick", id, value: String(v).slice(0, 7).toLowerCase(), "aria-label": label });
      pick.addEventListener("input", () => put(`${pick.value}${alpha}`.toUpperCase()));
      pick.addEventListener("change", () => put(`${pick.value}${alpha}`.toUpperCase()));
      return pick;
    }
    if (t === "text") {
      const box = el("input", { class: "c2-in", id, value: String(v), "aria-label": label, spellcheck: false });
      box.addEventListener("change", () => put(box.value));
      return box;
    }
    if (t === "anchor") {
      const a = el("select", { class: "c2-in", id, "aria-label": label },
        ...ANCHORS.map(([value, text]) => el("option", { value, textContent: text, selected: value === v.anchor })));
      a.value = v.anchor;
      const offset = (k, what) => {
        const box = el("input", { type: "number", class: "c2-in c2-num", id: `${id}-${k}`, min: -200, max: 200, step: 1, inputMode: "numeric", "aria-label": `${label}: ${what}` });
        box.value = String(v[k]);
        return box;
      };
      const dx = offset("dx", "across"), dy = offset("dy", "down");
      // The place and both offsets as the boxes have them now.
      const take = () => {
        const x = roundFor({ type: "volume" }, dx.value), y = roundFor({ type: "volume" }, dy.value);
        put(x === null || y === null ? null : { anchor: a.value, dx: x, dy: y });
      };
      for (const c of [a, dx, dy]) c.addEventListener("change", take);
      return el("span", { class: "c2-seg" }, a, dx, dy);
    }
    // int, number, scale, volume: a slider for a scale or volume, a number box otherwise.
    const slider = t === "scale" || t === "volume";
    const range = t === "volume" ? { min: 0, max: 100, step: 1 }
      : { min: num(s.min), max: num(s.max), step: t === "int" ? num(s.step) : t === "scale" ? 0.01 : num(s.step ?? "any") };
    const box = el("input", { type: slider ? "range" : "number", class: slider ? "c2-tryrange" : "c2-in c2-num", id,
      min: range.min, max: range.max, step: range.step, "aria-label": label, ...(slider ? {} : { inputMode: "decimal" }) });
    // The value after the range: a browser fits a slider's value to the min and step it has then.
    box.value = String(num(v));
    const out = slider ? el("output", { class: "c2-tryout", htmlFor: id, textContent: textForm({ type: t }, num(v)) }) : null;
    const take = () => {
      const n = roundFor(s, box.value);
      if (n !== null) {
        if (out) out.textContent = textForm({ type: t }, n);
        // The box shows the rounded value that goes, a slider's once it is let go.
        else box.value = String(n);
      }
      put(n);
    };
    if (slider) box.addEventListener("input", take);
    box.addEventListener("change", take);
    const unit = s.unit ? el("span", { class: "c2-toollabel", textContent: s.unit }) : null;
    return out || unit ? el("span", { class: "c2-seg" }, box, out, unit) : box;
  }

  function row(s, l) {
    const v = valueNow(s, l.variants, tried.values);
    const isTried = Object.hasOwn(tried.values, s.key);
    const bad = el("span", { class: "c2-trybad", role: "status" });
    let now = v; // the row's value as set so far: the row stays as changes come
    const put = (team) => (x) => {
      const one = x === null ? null : lookScalar(s, l.variants, x);
      if (one === null) { bad.textContent = "Not a value of this setting, so the stage keeps the last one."; return; }
      bad.textContent = "";
      now = s.per_team ? now.map((old, i) => (i === team ? one : old)) : one;
      set(s.key, now);
    };
    const id = `${SETTING_ID}${s.key}`;
    const help = s.help ? el("span", { class: "c2-tryhelp", id: `${id}-help`, textContent: s.help }) : null;
    const controls = s.per_team
      ? v.map((x, i) => el("label", { class: "c2-tryteam" }, `${i}`, control(s, l.variants, x, put(i), `${s.name}, team ${i}`, `${id}-${i}`)))
      : [control(s, l.variants, v, put(0), s.name, id)];
    if (help) for (const c of controls.flatMap((x) => x.all?.() ?? [...(x.querySelectorAll?.("input, select") ?? []), x])) {
      if (/^(INPUT|SELECT)$/.test(c.tagName)) c.setAttribute("aria-describedby", help.id);
    }
    const back = el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Default", id: `${id}-default`,
      "aria-label": `${s.name}: back to the default`, hidden: !isTried, onclick: () => unset(s.key) });
    const r = el("div", { class: isTried ? "c2-tryrow c2-tried" : "c2-tryrow" },
      el("span", { class: "c2-tryname" }, el("span", { textContent: s.name }), help),
      el("span", { class: "c2-tryctl" }, ...controls),
      el("span", { class: "c2-tryback" }, back),
      bad);
    rows.set(s.key, { row: r, back });
    return r;
  }

  const status = el("p", { class: "c2-msg", role: "status", id: "e-try-status" });

  function renderStatus() {
    load();
    const l = look();
    const { stale } = lookToTry(l, tried.values, tried.role);
    const lines = [];
    if (how === "unsupported") lines.push("This build of the client can't try looks: it has no set_look.");
    else if (how === "refused") lines.push("The client didn't take these values.");
    else if (how === "other") lines.push("The stage runs another pack, so these values wait until it runs this one.");
    if (dropped?.length) lines.push(`The client dropped ${dropped.join(", ")}: ${dropped.length === 1 ? "it draws its" : "they draw their"} default.`);
    // A look with a problem has lost its settings for now: the problem is what to fix.
    if (stale.length && !l.problems.length) lines.push(`Not sent, as the look has changed: ${stale.join(", ")}. Reset or set ${stale.length === 1 ? "it" : "them"} again.`);
    status.textContent = lines.join(" ");
    status.classList?.toggle?.("c2-warn", lines.length > 0);
  }

  function render() {
    load();
    const l = look();
    const mine = settingsFor(l.settings, tried.role);
    const roles = el("span", { class: "c2-seg", role: "group", "aria-label": "Try it as" },
      ...ROLES.map((r) => el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: r.label, title: r.help,
        id: `e-try-as-${r.id}`, "aria-pressed": tried.role === r.id ? "true" : "false",
        onclick: () => { tried.role = r.id; keep(); apply(); redraw({ focus: `e-try-as-${r.id}` }); } })));
    reset = el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Reset to the defaults", id: "e-try-reset",
      disabled: !Object.keys(tried.values).length,
      onclick: () => { tried.values = {}; keep(); apply({ force: true }); redraw({ focus: "e-try-as-owner" }); } });
    const empty = l.problems.length ? "The Look tab has a problem, so the look's settings can't be tried until it is fixed."
      : !l.settings.length ? "The pack has no look settings: add them in the Look tab."
      : !mine.length ? "None of the pack's settings is a player's: mark one player in the Look tab to try it here." : "";
    const hasPlayer = l.settings.some((x) => x.player);
    rows = new Map();
    const list = visible(l);
    shown = list.map((x) => x.key).join(" ");
    host.replaceChildren(
      el("div", { class: "c2-tryhead" },
        el("h3", { class: "c2-sub c2-first", id: "e-try-title", textContent: "Try the look" }), roles, reset),
      el("p", { class: "c2-note", textContent: "Values tried here reach the stage as an arena's look does, so on_look runs. They stay in this browser, not in the pack."
        + (hasPlayer ? " For a player setting, a value set in the client's own Look page wins over one tried here." : "") }),
      ...(empty ? [el("p", { class: "c2-note", textContent: empty })] : []),
      el("div", { class: "c2-trygrid" }, ...list.map((x) => row(x, l))),
      status);
    renderStatus();
  }

  return {
    render,
    apply,
    /** The client's ossPreviewLook report for the values last sent. */
    report(list) {
      dropped = droppedFor(list, forPack);
      renderStatus();
    },
    /** A newly started client, at the pack's defaults: the tried values go to it, if there are any. */
    restarted() { load(); lastSent = "{}"; apply(); },
    /** The pack's id changed (the Details panel): its tried values move with it. */
    moved(from, to) {
      if (from === to) return;
      // Kept under the old id even when the strip hasn't shown this pack yet (the stage in Sketch).
      const values = forPack === from ? tried : readTried(storage, from);
      writeTried(storage, from, { role: "owner", values: {} });
      writeTried(storage, to, values);
      if (forPack === from) forPack = to;
    },
    get tried() { load(); return tried; },
  };
}
