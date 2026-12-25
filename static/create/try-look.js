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
 * to its tried value's text form; `stale` lists the tried keys that aren't a value of their setting
 * now (the setting gone, retyped or narrowed), which stay tried but aren't sent. A key the role
 * may not set is neither.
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

const ANCHORS = [["tl", "top left"], ["tc", "top centre"], ["tr", "top right"], ["ml", "middle left"],
  ["mc", "middle"], ["mr", "middle right"], ["bl", "bottom left"], ["bc", "bottom centre"], ["br", "bottom right"]];

/**
 * The strip in `host`. `look()` is the look as look.js loads it now, `packId()` the pack's id,
 * `send(json)` puts the values on the stage and returns "sent", "unsupported" (a client without
 * set_look) or null (the stage isn't running). `storage` keeps the tried values (localStorage).
 */
export function createTryLook({ host, el, look, packId, send, storage = null }) {
  let tried = { role: "owner", values: {} };
  let forPack = null;
  let lastSent = null; // the JSON text the stage has, or null for none sent yet
  let dropped = null; // the keys the client dropped from the last values sent
  let unsupported = false;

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
    const how = send(json);
    unsupported = how === "unsupported";
    if (how === "sent") {
      if (text !== lastSent) dropped = null;
      lastSent = text;
    }
    renderStatus();
  }

  // `done`: false while a slider or colour picker is still moving, which rebuilding would stop.
  function set(key, value, done = true) {
    tried.values = { ...tried.values, [key]: value };
    keep();
    apply();
    if (done) render();
  }

  function unset(key) {
    const { [key]: _, ...rest } = tried.values;
    tried.values = rest;
    keep();
    apply();
    render();
  }

  // One control for a value of `s`; `put(v, done)` sets it, null being no value of it.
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
      pick.addEventListener("input", () => put(`${pick.value}${alpha}`.toUpperCase(), false));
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
        box.addEventListener("change", () => { const n = roundFor({ type: "volume" }, box.value); put(n === null ? null : { anchor: a.value, dx: v.dx, dy: v.dy, [k]: n }); });
        return box;
      };
      a.addEventListener("change", () => put({ ...v, anchor: a.value }));
      return el("span", { class: "c2-seg" }, a, offset("dx", "across"), offset("dy", "down"));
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
    const take = (done) => () => {
      const n = roundFor(s, box.value);
      if (out && n !== null) out.textContent = textForm({ type: t }, n);
      put(n, done);
    };
    if (slider) box.addEventListener("input", take(false));
    box.addEventListener("change", take(true));
    const unit = s.unit ? el("span", { class: "c2-toollabel", textContent: s.unit }) : null;
    return out || unit ? el("span", { class: "c2-seg" }, box, out, unit) : box;
  }

  function row(s, l) {
    const v = valueNow(s, l.variants, tried.values);
    const isTried = Object.hasOwn(tried.values, s.key);
    const bad = el("span", { class: "c2-trybad", role: "status" });
    let now = v; // the row's value as set so far, for the other teams of a per_team setting
    const put = (team) => (x, done = true) => {
      const one = x === null ? null : lookScalar(s, l.variants, x);
      if (one === null) { bad.textContent = "Not a value of this setting, so the stage keeps the last one."; return; }
      bad.textContent = "";
      now = s.per_team ? now.map((old, i) => (i === team ? one : old)) : one;
      set(s.key, now, done);
    };
    const id = `e-try-${s.key}`;
    const controls = s.per_team
      ? v.map((x, i) => el("label", { class: "c2-tryteam" }, `${i}`, control(s, l.variants, x, put(i), `${s.name}, team ${i}`, `${id}-${i}`)))
      : [control(s, l.variants, v, put(0), s.name, id)];
    return el("div", { class: isTried ? "c2-tryrow c2-tried" : "c2-tryrow" },
      el("span", { class: "c2-tryname", textContent: s.name, title: s.help ?? "" }),
      el("span", { class: "c2-tryctl" }, ...controls),
      isTried ? el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Default", "aria-label": `${s.name}: back to the default`, onclick: () => unset(s.key) }) : el("span"),
      bad);
  }

  const status = el("p", { class: "c2-msg", role: "status", id: "e-try-status" });

  function renderStatus() {
    load();
    const l = look();
    const { stale } = lookToTry(l, tried.values, tried.role);
    const lines = [];
    if (unsupported) lines.push("This build of the client can't try looks: it has no set_look.");
    if (dropped?.length) lines.push(`The client dropped ${dropped.join(", ")}: ${dropped.length === 1 ? "it draws its" : "they draw their"} default.`);
    if (stale.length) lines.push(`Not sent, as the look has changed: ${stale.join(", ")}. Reset or set ${stale.length === 1 ? "it" : "them"} again.`);
    status.textContent = lines.join(" ");
    status.classList?.toggle?.("c2-warn", lines.length > 0);
  }

  function render() {
    load();
    const l = look();
    const mine = settingsFor(l.settings, tried.role);
    const roles = el("span", { class: "c2-seg", role: "group", "aria-label": "Try it as" },
      ...ROLES.map((r) => el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: r.label, title: r.help,
        "aria-pressed": tried.role === r.id ? "true" : "false",
        onclick: () => { tried.role = r.id; keep(); apply(); render(); } })));
    const reset = el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Reset to the defaults",
      disabled: !Object.keys(tried.values).length,
      onclick: () => { tried.values = {}; keep(); apply({ force: true }); render(); } });
    const empty = !l.settings.length ? "The pack has no look settings: add them in the Look tab."
      : !mine.length ? "None of the pack's settings is a player's: mark one player in the Look tab to try it here."
      : l.problems.length ? "The Look tab has a problem, so some settings may be missing here." : "";
    const hasPlayer = l.settings.some((s) => s.player);
    host.replaceChildren(
      el("div", { class: "c2-tryhead" },
        el("h3", { class: "c2-sub c2-first", id: "e-try-title", textContent: "Try the look" }), roles, reset),
      el("p", { class: "c2-note", textContent: "Values tried here reach the stage as an arena's look does, so on_look runs. They stay in this browser, not in the pack."
        + (hasPlayer && tried.role === "player" ? " A value set in the client's own Look page wins over one tried here." : "") }),
      ...(empty ? [el("p", { class: "c2-note", textContent: empty })] : []),
      el("div", { class: "c2-trygrid" }, ...mine.filter((s) => shows(s, l, tried.values)).map((s) => row(s, l))),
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
    /** The stage was started again (a new client): the values go again. */
    restarted() { lastSent = null; apply(); },
    get tried() { load(); return tried; },
  };
}
