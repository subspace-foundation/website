// The editor's Look tab (website#212): the pack's look settings, pack-format 0.5.0's [[setting]],
// declared without writing TOML. Each setting is a card: its key, name, type, group and help, the
// type's range, who may set it, when the Look page shows it, and its default, drawn with the same
// controls as the owner's Look editor (look-editor.js lookControl). look.js checks the rows as the
// client does, and its first problem shows on its field. A pack with a problem still saves: the game
// loads it without its look settings, as the spec has it, and the tab says so. The variants are edited
// in variants-page.js's panel, beside them. Every change goes to `onChange(rows)` (the settings) or
// `onVariants(rows)`, which save the pack and so reload the live stage. Pack text only ever goes into
// textContent.

import { loadLook, lookRoom, tomlValue, LOOK_ROOM, TYPES, PLAYER_TYPES, TEAM_TYPES, TOKENS, LIMITS } from "./look.js";
import { TomlFloat } from "./toml.js";
import { lookControl, groupsOf } from "../look-editor.js";
import { createVariantsPanel } from "./variants-page.js";

/** Each type in words, as the Type picker offers it. */
export const TYPE_WORDS = {
  color: "Colour", text: "Text", int: "Whole number", number: "Number", bool: "On or off",
  choice: "Choice", variant: "Variant", anchor: "Place on the screen", scale: "Size", volume: "Volume",
};
const RANGE_KEYS = ["palette", "max", "tokens", "min", "step", "unit", "choices", "from"];
const KEY = /^[a-z][a-z0-9_]{0,23}$/;
const INTEGER = /^-?(?:0|[1-9][0-9]*)$/;
const DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const isTable = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof TomlFloat);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The help behind each field's ⓘ: what it does, its range from the spec, and who sees it. The
 * default's says how a client that doesn't read looks draws the pack.
 */
export const HELP = {
  key: { does: "The name the pack's Lua reads it by, oss.look().key, and its place in the arena's settings, look.key.", range: "Lowercase letters, digits and _, starting with a letter; at most 24. Each setting's own." },
  name: { does: "What the zone's, an arena owner's and a player's Look page call it.", range: "1 to 64 characters." },
  type: { does: "What kind of value it is, and so the control the Look page shows for it.", range: "Colour, text, whole number, number, on or off, choice, variant, place on the screen, size or volume." },
  group: { does: "Settings with the same group are shown together, under its name. Without one they're under Look, or Other when some settings have a group.", range: "1 to 32 characters; optional." },
  help: { does: "A line under the control on the Look page.", range: "1 to 200 characters; optional." },
  palette: { does: "Limits the colour to these swatches. Without a palette, any colour can be picked.", range: "1 to 32 colours, each #RRGGBB or #RRGGBBAA, no repeats." },
  max: { does: "The longest the text may be.", range: "1 to 64 bytes of UTF-8; 32 when unset." },
  tokens: { does: "Words the game fills in, written in braces: {team} the team's name, {player} the player's name, {score} the score.", range: "Any of team, player and score." },
  min: { does: "The lowest value it takes.", range: "Whole number: −2147483648 or more. Number: −1000000000 or more. Size: 0.5 or more (50%)." },
  step: { does: "The steps the value moves in. A whole number's value is min plus a whole number of steps.", range: "More than 0; 1 for a whole number when unset." },
  unit: { does: "A word shown after the value, such as px or s.", range: "1 to 16 bytes; optional." },
  choices: { does: "The options, each with an id the Lua reads and a name the Look page shows. The first is the default when none is set.", range: "1 to 16; ids of a–z, 0–9, _ and -, at most 32, each its own; names 1 to 64 characters." },
  from: { does: "The variant set it picks from. Its first variant is the default when none is set.", range: "A set of the pack's variants." },
  player: { does: "Lets each player change it for themselves. For readability only: colour-blind team colours, a larger or smaller element, a quieter sound, an effect turned off. A player never picks another variant or writes another text.", range: "Only on a colour, on or off, size or volume." },
  per_team: { does: "One value for each team, and a team-coloured control on the Look page.", range: "1 to 8 teams; only on a colour, on or off, whole number or number." },
  show_if: { does: "Hides it on the Look page unless another setting has a value. Its value still applies while hidden.", range: "Another setting that is on or off, a choice or a variant, not one per team, and one of its values." },
  default: { does: "The value until the zone, an arena's owner or a player sets one.", range: "A value of the setting's type, within its range.", older: "Clients that don't read looks, and Continuum, always draw the pack with its defaults." },
};
const WHO = "The zone sets it for every arena, an arena's owner for theirs when the zone lets them, and a player for themselves when Players may change it.";

/** A deep copy of TOML rows, floats kept as floats. */
export function cloneRows(v) {
  if (v instanceof TomlFloat) return new TomlFloat(+v);
  if (Array.isArray(v)) return v.map(cloneRows);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cloneRows(x)]));
  return v;
}

/** A key from `base` that no row in `rows` has: base, base_2, base_3... */
export function freeKey(base, rows) {
  const taken = new Set(rows.map((r) => r?.key));
  const b = (String(base).toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^[^a-z]+/, "") || "setting").slice(0, 24);
  if (!taken.has(b)) return b;
  for (let n = 2; ; n++) {
    const k = `${b.slice(0, 24 - String(n).length - 1)}_${n}`;
    if (!taken.has(k)) return k;
  }
}

// What a new setting of `type` starts with: what the spec requires it to have.
function starter(type, sets) {
  switch (type) {
    case "color": return { default: "#FFFFFF" };
    case "text": return { default: "" };
    case "int": case "number": return { default: 0 };
    case "choice": return { choices: [{ id: "one", name: "One" }, { id: "two", name: "Two" }] };
    case "variant": return { from: sets[0] ?? "" };
    case "anchor": return { default: { anchor: "tl", dx: 0, dy: 0 } };
    default: return {};
  }
}

/** A new setting of `type` for `rows`, with what it needs to be valid. `sets`: the pack's variant sets. */
export function newSetting(type, rows, sets = []) {
  return { key: freeKey(type, rows), type, name: TYPE_WORDS[type], ...starter(type, sets) };
}

/**
 * `row` as a setting of `type`: its range keys and default go (they belonged to the old type),
 * player and per_team too where the new type doesn't take them, and what the new type needs is
 * added. Its key, name, group, help, show_if and any field the creator doesn't know stay.
 */
export function retype(row, type, sets = []) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (RANGE_KEYS.includes(k) || k === "default") continue;
    if (k === "player" && !PLAYER_TYPES.includes(type)) continue;
    if (k === "per_team" && !TEAM_TYPES.includes(type)) continue;
    out[k] = k === "type" ? type : v;
  }
  Object.assign(out, starter(type, sets));
  if (typeof out.per_team === "number" && "default" in out) out.default = Array(out.per_team).fill(out.default);
  return out;
}

// A value that stands in for the default while the row's range is read, so a default being typed
// doesn't stop the control from being drawn.
function standIn(row) {
  const t = row.type;
  if (t === "color") return Array.isArray(row.palette) && typeof row.palette[0] === "string" ? row.palette[0] : "#FFFFFF";
  if (t === "text") return "";
  if (t === "anchor") return { anchor: "tl", dx: 0, dy: 0 };
  if (t === "int") return Number.isInteger(row.min) ? row.min : Number.isInteger(row.max) && row.max < 0 ? row.max : 0;
  if (t === "number") return Number.isFinite(+row.min) && typeof row.min !== "string" ? +row.min : +row.max < 0 ? +row.max : 0;
  return undefined; // choice, variant, bool, scale, volume: the type's own
}

/**
 * The setting `row` is, its range read as look.js reads it, whatever its default, key, name, group,
 * help, player and show_if: or null when its type or range has a problem. The default control is
 * drawn from it.
 */
export function settingOf(row, variantRows, paths) {
  if (!isTable(row) || !TYPES.includes(row.type)) return null;
  const probe = { key: "x", name: "x" };
  for (const [k, v] of Object.entries(row)) {
    if (!["key", "name", "group", "help", "player", "show_if", "default"].includes(k)) probe[k] = v;
  }
  const d = standIn(row);
  if (d !== undefined) probe.default = d;
  const s = loadLook([probe], variantRows, paths).settings[0];
  return s ? { ...s, key: row.key, name: row.name } : null;
}

// A TomlFloat as a plain number, through arrays and tables: what the controls take.
const plain = (v) => (v instanceof TomlFloat ? +v : Array.isArray(v) ? v.map(plain) : isTable(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v);
const hasNaN = (v) => (typeof v === "number" ? !Number.isFinite(v) : Array.isArray(v) ? v.some(hasNaN) : isTable(v) ? Object.values(v).some(hasNaN) : false);

/** The default the control shows: the row's, else the type's, one per team for per_team. */
export function defaultShown(row, s) {
  const d = plain(row.default);
  const own = (x) => (s.type === "anchor" && !isTable(x) ? plain(s.per_team ? s.default[0] : s.default) : x);
  if (!s.per_team) return d === undefined ? plain(s.default) : own(d);
  if (Array.isArray(d) && d.length === s.per_team) return d.map(own);
  return Array(s.per_team).fill(d === undefined || Array.isArray(d) ? plain(s.default[0]) : own(d));
}

/** A range field's text: "" when unset, a float with its point, text as it was typed. */
const shownText = (v) => (v === undefined ? "" : typeof v === "string" ? v : typeof v === "number" || v instanceof TomlFloat ? tomlValue(v) : JSON.stringify(v));

/** A range field's typed text as a value: unset when empty, a number when it reads as one, else the text (look.js then names the problem). */
export function rangeValue(text, type) {
  const t = text.trim();
  if (t === "") return undefined;
  // A whole number past what a double holds exactly stays text, for look.js to name.
  if (INTEGER.test(t) && !Number.isSafeInteger(Number(t))) return t;
  if (type === "int" || type === "text") return INTEGER.test(t) ? Number(t) : t;
  if (!DECIMAL.test(t)) return t;
  return t.includes(".") ? new TomlFloat(Number(t)) : Number(t);
}

/**
 * The Look tab in `$("l-view")`. `session()` is the open pack (its report's look, its files, and
 * `look` and `variant`, the rows as edited, or null while unchanged); `onChange(rows)` takes every
 * edit of the settings and `onVariants(rows)` of the variants. The variants panel puts and drops
 * files through `putFiles(list)` and `dropFiles(paths)`, and `captureStage()` resolves to the live
 * stage's frame as { png } or to { problem }. `packFiles()` resolves to the pack's files as a save
 * writes them, for the limits a copied variant must keep to.
 */
export function createLookView({ $, el, session, onChange, onVariants = () => {}, putFiles = () => {}, dropFiles = () => {}, captureStage = async () => ({ problem: "There's no stage here." }), packFiles = async () => session()?.files ?? [], onPlayerSettings = null, playerSettingsBusy = () => null }) {
  let rows = [];
  let unreadable = false; // the manifest's `setting` isn't a list of tables: shown, not edited
  let vrows = []; // the [[variant]] rows as edited
  let vunreadable = false; // the manifest's `variant` isn't a list of tables: shown, not edited
  let openHelp = null; // "i:field" whose help is open
  let removed = null; // { row, at }: the last setting removed, to put back
  const local = new Map(); // "i:field" → a problem the page catches before look.js could (a number that isn't one)
  let cards = []; // per row: { msgs: Map(field → p), drawDefault(), legend }
  let bitmaps = new Map(); // a variant's preview path → a promise of its ImageBitmap (or null)
  let look = { variants: [], settings: [], problems: [] };
  let keyWas = new WeakMap(); // row → its key before the edit being typed
  // A press in progress: a redraw waits for its release, or the click it makes would be lost
  // (the field's change event comes on the press, and the redraw would replace what was pressed).
  let pressing = false;
  globalThis.addEventListener?.("pointerdown", () => { pressing = true; }, true);
  globalThis.addEventListener?.("pointerup", () => { pressing = false; }, true);
  globalThis.addEventListener?.("pointercancel", () => { pressing = false; }, true);

  const btn = (text, onclick, extra = {}) => el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: text, onclick, ...extra });
  // look-editor.js's makers: el(tag, class, text) and button(text, class).
  const kit = {
    el: (tag, cls, text) => el(tag, { ...(cls ? { class: cls } : {}), ...(text !== undefined ? { textContent: text } : {}) }),
    button: (text, cls) => el("button", { type: "button", class: cls, textContent: text }),
  };

  const report = () => session()?.report;
  // What look.js reads: the variants as edited (none written when there are none left).
  const variantRows = () => (vunreadable ? report()?.look?.variant ?? null : vrows.length ? vrows : null);
  const paths = () => (session()?.files ?? []).map((f) => f.path);
  const sets = () => [...new Set(look.variants.map((v) => v.set))];

  function open() {
    const raw = report()?.look?.setting ?? null;
    unreadable = !(raw === null || (Array.isArray(raw) && raw.every(isTable)));
    rows = session()?.look ?? (unreadable ? [] : cloneRows(raw ?? []));
    const vraw = report()?.look?.variant ?? null;
    vunreadable = !session()?.variant && !(vraw === null || (Array.isArray(vraw) && vraw.every(isTable)));
    vrows = session()?.variant ?? (vunreadable ? [] : cloneRows(vraw ?? []));
    panel.reset();
    openHelp = null;
    removed = null;
    local.clear();
    keyWas = new WeakMap();
    for (const p of bitmaps.values()) p.then((b) => b?.close?.());
    bitmaps = new Map();
  }

  function changed() {
    onChange(rows);
  }

  function check() {
    look = loadLook(rows.length ? rows : null, variantRows(), paths());
  }

  // A preview is a file of the pack, not a URL of the site, and the page's CSP (img-src 'self')
  // loads no other image: so it is decoded to an ImageBitmap, as the asset thumbnails are, and
  // drawn into a canvas. Each file is decoded once, until it is put again (the panel's putFiles).
  function bitmapOf(path) {
    if (!bitmaps.has(path)) {
      const f = (session()?.files ?? []).find((x) => x.path === path);
      bitmaps.set(path, f && typeof createImageBitmap === "function"
        ? createImageBitmap(new Blob([f.data], { type: "image/png" })).catch(() => null)
        : Promise.resolve(null));
    }
    return bitmaps.get(path);
  }

  /** A variant's preview as a 16:9 canvas, the picture cropped to fill it; null when it has none. */
  function picture(v, cls = "") {
    if (!v.preview) return null;
    const c = el("canvas", { width: 320, height: 180, class: cls, "aria-hidden": "true" });
    bitmapOf(v.preview).then((b) => {
      const g = b && c.getContext?.("2d");
      if (!g) return;
      const k = Math.max(c.width / b.width, c.height / b.height);
      const w = c.width / k, h = c.height / k;
      g.drawImage(b, (b.width - w) / 2, (b.height - h) / 2, w, h, 0, 0, c.width, c.height);
    });
    return c;
  }
  kit.picture = (card) => picture(card);

  const panel = createVariantsPanel({
    el, btn, picture,
    rows: () => (vunreadable ? null : vrows),
    settings: () => rows,
    look: () => look,
    files: () => session()?.files ?? [],
    redraw: (focus) => render({ focus }),
    redrawSoon: () => redrawSoon(),
    edit: {
      changed: (list) => { vunreadable = false; vrows = list; onVariants(vrows); },
      settingsChanged: () => changed(),
      putFiles: (list) => {
        for (const f of list) {
          bitmaps.get(f.path)?.then((b) => b?.close?.());
          bitmaps.delete(f.path);
        }
        putFiles(list);
      },
      dropFiles: (paths) => { for (const p of paths) bitmaps.delete(p); dropFiles(paths); },
      captureStage: () => captureStage(),
      packFiles: () => packFiles(),
    },
  });

  // ---- drawing ----------------------------------------------------------------------------------

  function render({ focus } = {}) {
    const box = $("l-view");
    if (!box || !session()) return;
    check();
    cards = [];
    const head = el("div", { class: "c2-lkhead" },
      el("h2", { class: "c2-sub c2-first", id: "l-title", textContent: "Look" }),
      el("p", { class: "c2-note", textContent: "Settings the zone, an arena's owner and, for readability, a player change live, with nothing to download. The pack's Lua reads them with oss.look() and redraws on on_look." }),
      el("p", { class: "c2-lkroom", id: "l-room", role: "status" }),
      el("p", { class: "c2-msg", id: "l-tablemsg", role: "status" }));
    const settingsCol = el("div", { class: "c2-lkcol c2-lksettings", "aria-labelledby": "l-sets-h" },
      el("h2", { class: "c2-sub", id: "l-sets-h", textContent: "Settings" }),
      // The rewrite writes the tables afresh (open.js rewriteManifest): said where the author edits them.
      el("p", { class: "c2-note", id: "l-sets-note", textContent: "Once a setting is changed here, manifest.toml's [[setting]] tables are written afresh, so comments inside them aren't kept. The rest of the manifest stays as written." }));
    if (unreadable) {
      settingsCol.append(el("p", { class: "c2-msg err", textContent: "manifest.toml's setting isn't a list of tables, so the game loads this pack without look settings. Starting again leaves the rest of the manifest as it is." }),
        btn("Start again with no settings", () => { unreadable = false; rows = []; changed(); render({ focus: "l-addtype" }); }));
    } else {
      for (const g of groupsOf(rows.map((row, i) => ({ s: row, i })))) {
        const section = el("section", { class: "c2-lkgroup", "aria-label": g.name },
          el("h3", { class: "c2-lkgname", textContent: g.name }));
        for (const r of g.rows) section.append(card(r.i, g));
        settingsCol.append(section);
      }
      if (!rows.length) settingsCol.append(el("p", { class: "c2-note", textContent: "No settings yet. Add one to let the zone, an arena's owner or a player change how the pack looks." }));
      settingsCol.append(addBar());
      if (onPlayerSettings) {
        // One recipe at a time: while another's steps are open, the button says why it waits.
        const busy = playerSettingsBusy();
        settingsCol.append(el("p", { class: "c2-rinline" },
          btn("Let players change HUD parts", () => { if (!playerSettingsBusy()) onPlayerSettings(); }, busy ? { disabled: true } : {}),
          el("span", { class: "muted", textContent: busy || "A recipe: players hide a part, or change the colour of its words." })));
      }
      if (removed) {
        settingsCol.append(el("p", { class: "c2-msg", role: "status" },
          `Removed ${removed.row.name || removed.row.key}. `,
          btn("Put it back", () => {
            rows.splice(Math.min(removed.at, rows.length), 0, removed.row);
            const at = Math.min(removed.at, rows.length - 1);
            removed = null;
            local.clear();
            changed();
            render({ focus: `l-${at}-name` });
          })));
      }
    }
    box.replaceChildren(head, el("div", { class: "c2-lkgrid" }, panel.column(), settingsCol));
    refresh();
    // The first of the ids given that can take focus (a button at the end of its list is disabled).
    for (const id of [focus].flat().filter(Boolean)) {
      const e = $(id);
      if (e && !e.disabled) { e.focus?.(); break; }
    }
  }

  // Redraws once a change event's focus has moved on, keeping it where it went.
  function redrawSoon() {
    const go = () => setTimeout(() => render({ focus: document.activeElement?.id }), 0);
    // After the release the click comes in the same task, so the redraw follows it.
    if (!pressing) return go();
    const done = () => {
      for (const type of ["pointerup", "pointercancel"]) globalThis.removeEventListener(type, done, true);
      go();
    };
    for (const type of ["pointerup", "pointercancel"]) globalThis.addEventListener(type, done, true);
  }

  // The problems, the room and each card's legend, after an edit that doesn't redraw the page.
  function refresh() {
    check();
    const where = new Map(); // "i:field" → message
    let tableMsg = "";
    for (const p of look.problems) {
      const m = /^setting\.(\d+)\.(\w+)$/.exec(p.where);
      if (m) where.set(`${Number(m[1]) - 1}:${m[2]}`, p.message);
      else if (p.where === "setting") tableMsg = p.message;
    }
    for (const [k, v] of local) where.set(k, v);
    cards.forEach((c, i) => {
      for (const [f, p] of c.msgs) {
        const text = where.get(`${i}:${f}`) || "";
        p.textContent = text;
        p.classList?.toggle?.("err", !!text);
        $(`l-${i}-${f}`)?.setAttribute?.("aria-invalid", text ? "true" : "false");
      }
      // A problem on a field this card doesn't show (one look.js reads but the creator doesn't edit).
      const elsewhere = [...where].find(([k]) => k.startsWith(`${i}:`) && !c.msgs.has(k.slice(k.indexOf(":") + 1)));
      c.top.textContent = elsewhere ? elsewhere[1] : "";
      c.top.classList?.toggle?.("err", !!elsewhere);
      c.legend.textContent = rows[i].name || rows[i].key || "A setting";
      c.key.textContent = `look.${typeof rows[i].key === "string" ? rows[i].key : ""}`;
    });
    const settingProblem = look.problems.find((p) => p.code.startsWith("setting_"));
    const msg = $("l-tablemsg");
    if (msg) {
      msg.textContent = settingProblem && !unreadable
        ? `${tableMsg ? `${tableMsg} ` : ""}With this problem the game loads the pack without its look settings${tableMsg ? "" : "; it's marked on the setting below"}. The pack still saves.`
        : "";
      msg.classList?.toggle?.("err", !!settingProblem);
    }
    const room = $("l-room");
    if (room) {
      const measured = rows.map((r) => settingOf(r, variantRows(), paths())).filter(Boolean);
      const { keys, bytes } = lookRoom(measured, look.variants);
      const near = rows.length > LIMITS.settings - 4 || bytes > LOOK_ROOM.bytes * 0.9;
      room.textContent = `Room in the arena's settings: ${plural(rows.length, "setting")} of ${LOOK_ROOM.keys}, ${bytes} of ${LOOK_ROOM.bytes} bytes at most${keys < rows.length ? " (a setting with a problem in its range isn't counted)" : ""}.`;
      room.setAttribute("data-kind", near ? "warn" : "");
    }
  }

  function addBar() {
    const has = sets().length > 0;
    const pick = el("select", { class: "c2-in", id: "l-addtype", "aria-label": "Type of the new setting" },
      ...TYPES.map((t) => el("option", { value: t, textContent: t === "variant" && !has ? `${TYPE_WORDS[t]} (the pack has no variants)` : TYPE_WORDS[t], ...(t === "variant" && !has ? { disabled: true } : {}) })));
    const full = rows.length >= LIMITS.settings;
    return el("div", { class: "c2-lkadd" }, pick,
      btn("Add setting", () => {
        rows.push(newSetting(pick.value, rows, sets()));
        changed();
        render({ focus: `l-${rows.length - 1}-name` });
      }, { class: "btn btn-primary btn-sm", disabled: full, id: "l-add" }),
      full ? el("span", { class: "c2-note", textContent: `A pack has at most ${LIMITS.settings} settings.` }) : null);
  }

  // One field: its label, the ⓘ, the control, its problem line and, when open, its help.
  function field(i, f, label, control, { group = false } = {}) {
    const id = `l-${i}-${f}`;
    const key = `${i}:${f}`;
    const open = openHelp === key;
    const info = el("button", { type: "button", class: "c2-info", id: `${id}-info`, textContent: "i", "aria-expanded": open ? "true" : "false",
      "aria-label": `About ${label}`, onclick: () => { openHelp = open ? null : key; render({ focus: `${id}-info` }); } });
    const lab = group ? el("span", { class: "c2-ik", id: `${id}-name`, textContent: label }) : el("label", { class: "c2-ik", id: `${id}-name`, htmlFor: id, textContent: label });
    const msg = el("p", { class: "c2-msg", id: `${id}-hint`, role: "status" });
    cards[i].msgs.set(f, msg);
    return el("div", { class: "c2-field" }, el("div", { class: "c2-irow" }, lab, info, control), msg, open ? helpBox(f) : null);
  }

  function helpBox(f) {
    const h = HELP[f];
    return el("div", { class: "c2-help", role: "note" },
      el("p", { textContent: h.does }),
      el("dl", {},
        el("dt", { textContent: "Range" }), el("dd", { textContent: h.range }),
        el("dt", { textContent: "Who sets it" }), el("dd", { textContent: WHO }),
        ...(h.older ? [el("dt", { textContent: "Older clients" }), el("dd", { textContent: h.older })] : [])));
  }

  const input = (i, f, value, { mono = false, onInput, onChange, numeric = false, placeholder = "" } = {}) => {
    const inp = el("input", { id: `l-${i}-${f}`, class: `c2-in${mono ? " c2-mono" : ""}`, value: value ?? "", placeholder,
      spellcheck: false, autocomplete: "off", "aria-describedby": `l-${i}-${f}-hint`, ...(numeric ? { inputMode: "decimal" } : {}) });
    if (onInput) inp.addEventListener("input", () => onInput(inp.value));
    if (onChange) inp.addEventListener("change", () => onChange(inp.value));
    return inp;
  };

  // Sets or clears a row's field (undefined clears it: look.js reads a field that's there).
  const put = (row, k, v) => { if (v === undefined) delete row[k]; else row[k] = v; };

  function card(i, group) {
    const row = rows[i];
    const t = row.type;
    const c = { msgs: new Map(), drawDefault: () => {}, legend: null, key: null, top: null };
    cards[i] = c;
    const same = group.rows.map((r) => r.i);
    const at = same.indexOf(i);
    // A change typed into a field: saved and checked, the page not redrawn (the caret stays).
    const typed = (fn, { redrawDefault = false } = {}) => (v) => { fn(v); changed(); if (redrawDefault) c.drawDefault(); refresh(); };
    // A change that alters what the card shows: saved, and the page redrawn. One that moves or
    // retypes settings drops the page's own problems, which are kept by place.
    const redraw = (fn, focus) => (v) => { fn(v); changed(); render({ focus }); };
    const restructure = (fn, focus) => () => { fn(); local.clear(); changed(); render({ focus }); };
    const move = (to) => restructure(() => { [rows[i], rows[to]] = [rows[to], rows[i]]; },
      [`l-${to}-${to < i ? "up" : "down"}`, `l-${to}-${to < i ? "down" : "up"}`])();

    c.legend = el("span", { class: "c2-lkname" });
    c.key = el("code", { class: "c2-lkkey" });
    c.top = el("p", { class: "c2-msg", role: "status" });
    const what = row.name || row.key;
    const acts = el("span", { class: "c2-lkacts" },
      btn("↑", () => move(same[at - 1]), { id: `l-${i}-up`, "aria-label": `Move ${what} up`, disabled: at === 0 }),
      btn("↓", () => move(same[at + 1]), { id: `l-${i}-down`, "aria-label": `Move ${what} down`, disabled: at === same.length - 1 }),
      btn("Remove", restructure(() => { removed = { row: rows.splice(i, 1)[0], at: i }; }, "l-addtype"),
        { id: `l-${i}-remove`, "aria-label": `Remove ${what}` }));
    const node = el("section", { class: "c2-lkcard", role: "group", "aria-labelledby": `l-${i}-legend` },
      el("div", { class: "c2-lkbar" },
        el("h4", { class: "c2-lklegend", id: `l-${i}-legend` }, c.legend, el("span", { class: "c2-lktype", textContent: TYPE_WORDS[t] ?? String(t) }), c.key),
        acts),
      c.top);

    // What it is. A new key is carried into the settings shown only while this one has a value once
    // the field is left, from the key it had then: never through a key it passes on the way, which
    // may be another setting's.
    const rekey = () => {
      const was = keyWas.has(row) ? keyWas.get(row) : row.key;
      // A key another setting has: nothing is carried yet, and the key from before is kept, so the
      // next one of its own carries from it (never from the shared one, which names that other setting).
      if (rows.some((r) => r !== row && r.key === row.key)) return;
      keyWas.delete(row);
      if (was === row.key || rows.some((r) => r !== row && r.key === was)) return;
      let carried = false;
      for (const other of rows) {
        if (other !== row && isTable(other.show_if) && other.show_if.key === was) { other.show_if.key = row.key; carried = true; }
      }
      if (carried) changed();
    };
    // The key before this edit, kept through a redraw while it's typed (a ⓘ opened, say).
    const remember = () => { if (!keyWas.has(row)) keyWas.set(row, row.key); };
    const keyInput = input(i, "key", typeof row.key === "string" ? row.key : String(row.key ?? ""), { mono: true,
      onInput: typed((v) => { remember(); row.key = v; }), onChange: () => { rekey(); redrawSoon(); } });
    keyInput.addEventListener("focus", remember);
    node.append(
      field(i, "key", "Key", keyInput),
      field(i, "name", "Name", input(i, "name", typeof row.name === "string" ? row.name : "", { onInput: typed((v) => { row.name = v; }) })),
      field(i, "type", "Type", typeSelect(i, row, (v) => restructure(() => { rows[i] = retype(row, v, sets()); }, `l-${i}-type`)())),
      field(i, "group", "Group", input(i, "group", typeof row.group === "string" ? row.group : "", { placeholder: "None", onInput: typed((v) => put(row, "group", v === "" ? undefined : v)), onChange: redrawSoon })),
      field(i, "help", "Help", input(i, "help", typeof row.help === "string" ? row.help : "", { placeholder: "None", onInput: typed((v) => put(row, "help", v === "" ? undefined : v)) })));

    // Its range.
    const rangeFields = range(i, row, typed, redraw);
    if (rangeFields.length) node.append(el("h4", { class: "c2-lksub", textContent: "Range" }), ...rangeFields);

    // Who sets it, and when it shows.
    // Shown where the type takes it, and where a hand-written manifest has it anyway, so it can be cleared.
    const who = [];
    if (PLAYER_TYPES.includes(t) || row.player !== undefined) {
      const cb = el("input", { type: "checkbox", id: `l-${i}-player`, checked: row.player === true, "aria-describedby": `l-${i}-player-hint` });
      cb.addEventListener("change", typed(() => put(row, "player", cb.checked ? true : undefined)));
      who.push(field(i, "player", "Players may change it", cb));
    }
    if (TEAM_TYPES.includes(t) || row.per_team !== undefined) {
      const s = el("select", { class: "c2-in", id: `l-${i}-per_team`, "aria-describedby": `l-${i}-per_team-hint` },
        el("option", { value: "", textContent: "One for every team" }),
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => el("option", { value: String(n), textContent: n === 1 ? "One per team: 1 team" : `One per team: ${n} teams` })));
      const valid = Number.isInteger(row.per_team) && row.per_team >= 1 && row.per_team <= 8;
      if (row.per_team !== undefined && !valid) s.append(el("option", { value: "?", textContent: `${shownText(row.per_team)} (not 1 to 8)`, disabled: true }));
      s.value = valid ? String(row.per_team) : row.per_team === undefined ? "" : "?";
      s.addEventListener("change", redraw(() => {
        const n = s.value ? Number(s.value) : undefined;
        const d = row.default;
        if (n) {
          const list = Array.isArray(d) ? d : d === undefined ? undefined : [d];
          if (list) put(row, "default", Array.from({ length: n }, (_, k) => cloneRows(list[Math.min(k, list.length - 1)])));
        } else if (Array.isArray(d)) put(row, "default", d[0]);
        put(row, "per_team", n);
      }, `l-${i}-per_team`));
      who.push(field(i, "per_team", "Teams", s));
    }
    who.push(field(i, "show_if", "Shown", showIf(i, row, redraw)));
    node.append(el("h4", { class: "c2-lksub", textContent: "Who and when" }), ...who);

    // Its default.
    const holder = el("div", { class: "c2-lkdefault" });
    c.drawDefault = () => holder.replaceChildren(defaultControl(i, row));
    c.drawDefault();
    node.append(el("h4", { class: "c2-lksub", textContent: "Default" }), field(i, "default", "Default", holder, { group: true }));
    return node;
  }

  function typeSelect(i, row, onPick) {
    const has = sets().length > 0;
    const s = el("select", { class: "c2-in", id: `l-${i}-type`, "aria-describedby": `l-${i}-type-hint` },
      ...TYPES.map((t) => el("option", { value: t, textContent: TYPE_WORDS[t], ...(t === "variant" && !has && row.type !== "variant" ? { disabled: true } : {}) })),
      ...(TYPES.includes(row.type) ? [] : [el("option", { value: String(row.type), textContent: String(row.type ?? "None"), disabled: true })]));
    s.value = String(row.type);
    s.addEventListener("change", () => onPick(s.value));
    return s;
  }

  // The type's range fields.
  function range(i, row, typed, redraw) {
    const t = row.type;
    // Each placeholder is what the spec takes when the field is unset.
    const num = (f, label, unset) => field(i, f, label, input(i, f, shownText(row[f]), {
      mono: true, numeric: true, placeholder: unset,
      onInput: typed((v) => put(row, f, rangeValue(v, t)), { redrawDefault: true }) }));
    if (t === "color") return [field(i, "palette", "Palette", palette(i, row, typed, redraw), { group: true })];
    if (t === "text") return [num("max", "Longest (bytes)", "32"), field(i, "tokens", "Tokens", tokens(i, row, typed), { group: true })];
    if (t === "int" || t === "number") {
      const int = t === "int";
      return [num("min", "Lowest", int ? "-2147483648" : "-1000000000"), num("max", "Highest", int ? "2147483647" : "1000000000"),
        num("step", "Step", int ? "1" : "Any"),
        field(i, "unit", "Unit", input(i, "unit", shownText(row.unit), { placeholder: "None", onInput: typed((v) => put(row, "unit", v === "" ? undefined : v), { redrawDefault: true }) }))];
    }
    if (t === "scale") return [num("min", "Smallest", "0.5"), num("max", "Largest", "2.0")];
    if (t === "choice") return [field(i, "choices", "Choices", choices(i, row, typed, redraw), { group: true })];
    if (t === "variant") {
      const list = sets();
      const s = el("select", { class: "c2-in", id: `l-${i}-from`, "aria-describedby": `l-${i}-from-hint` },
        ...list.map((x) => el("option", { value: x, textContent: x })),
        ...(list.includes(row.from) ? [] : [el("option", { value: "", textContent: "None of the pack's sets", disabled: true })]));
      s.value = list.includes(row.from) ? row.from : "";
      s.addEventListener("change", redraw(() => { row.from = s.value; delete row.default; }, `l-${i}-from`));
      return [field(i, "from", "Picks from", s)];
    }
    return [];
  }

  function palette(i, row, typed, redraw) {
    const on = Array.isArray(row.palette);
    const box = el("div", { class: "c2-lkpal", role: "group", "aria-labelledby": `l-${i}-palette-name` });
    const toggle = el("input", { type: "checkbox", id: `l-${i}-palette`, checked: on, "aria-describedby": `l-${i}-palette-hint` });
    toggle.addEventListener("change", redraw(() => {
      const first = Array.isArray(row.default) ? row.default[0] : row.default;
      put(row, "palette", toggle.checked ? [typeof first === "string" ? first.toUpperCase() : "#FFFFFF"] : undefined);
    }, `l-${i}-palette`));
    box.append(el("label", { class: "c2-lkcheck" }, toggle, " Only these colours"));
    if (!on) return box;
    row.palette.forEach((c, j) => {
      const hex = el("input", { class: "c2-in c2-mono c2-lkhex", id: `l-${i}-pal-${j}`, value: typeof c === "string" ? c : String(c), spellcheck: false, autocomplete: "off", "aria-label": `Colour ${j + 1}` });
      const pick = el("input", { type: "color", class: "c2-lkpick", id: `l-${i}-pal-${j}-pick`, value: /^#[0-9A-Fa-f]{6}/.test(String(c)) ? String(c).slice(0, 7).toLowerCase() : "#ffffff", "aria-label": `Pick colour ${j + 1}` });
      const set = typed((v) => { row.palette[j] = v; }, { redrawDefault: true });
      hex.addEventListener("input", () => { if (/^#[0-9A-Fa-f]{6}/.test(hex.value)) pick.value = hex.value.slice(0, 7).toLowerCase(); set(hex.value.trim()); });
      pick.addEventListener("input", () => { const alpha = hex.value.length === 9 ? hex.value.slice(7) : ""; hex.value = (pick.value + alpha).toUpperCase(); set(hex.value); });
      box.append(el("span", { class: "c2-lkswatch" }, pick, hex,
        btn("×", redraw(() => { row.palette.splice(j, 1); if (!row.palette.length) delete row.palette; }, `l-${i}-palette`), { "aria-label": `Remove colour ${j + 1}`, class: "btn btn-secondary btn-sm c2-lkx" })));
    });
    if (row.palette.length < 32) box.append(btn("Add a colour", redraw(() => { row.palette.push("#FFFFFF"); }, `l-${i}-pal-${row.palette.length}`)));
    return box;
  }

  function tokens(i, row, typed) {
    const now = () => (Array.isArray(row.tokens) ? row.tokens : []);
    const box = el("div", { class: "c2-lktoks", role: "group", "aria-labelledby": `l-${i}-tokens-name` });
    for (const tok of TOKENS) {
      const cb = el("input", { type: "checkbox", id: tok === TOKENS[0] ? `l-${i}-tokens` : `l-${i}-tokens-${tok}`, checked: now().includes(tok) });
      cb.addEventListener("change", typed(() => {
        const list = TOKENS.filter((x) => (x === tok ? cb.checked : now().includes(x)));
        put(row, "tokens", list.length ? list : undefined);
      }, { redrawDefault: true }));
      box.append(el("label", { class: "c2-lkcheck" }, cb, ` {${tok}}`));
    }
    return box;
  }

  function choices(i, row, typed, redraw) {
    const list = Array.isArray(row.choices) ? row.choices : [];
    const box = el("div", { class: "c2-lkchoices", role: "group", "aria-labelledby": `l-${i}-choices-name` });
    list.forEach((ch, j) => {
      const c = isTable(ch) ? ch : {};
      // A choice that isn't a table (a hand-written mistake) becomes one when it's typed in.
      const setChoice = (k) => typed((v) => { if (!isTable(list[j])) list[j] = {}; list[j][k] = v; }, { redrawDefault: true });
      const id = input(i, `choice-${j}-id`, typeof c.id === "string" ? c.id : "", { mono: true, onInput: setChoice("id") });
      id.setAttribute("aria-label", `Choice ${j + 1} id`);
      if (j === 0) id.id = `l-${i}-choices`;
      const name = input(i, `choice-${j}-name`, typeof c.name === "string" ? c.name : "", { onInput: setChoice("name") });
      name.setAttribute("aria-label", `Choice ${j + 1} name`);
      // Their problems show on the choices' field.
      for (const box of [id, name]) box.setAttribute("aria-describedby", `l-${i}-choices-hint`);
      const swap = (to) => redraw(() => { [list[j], list[to]] = [list[to], list[j]]; }, `l-${i}-choice-${to}-${to < j ? "up" : "down"}`);
      box.append(el("div", { class: "c2-lkchoice" }, id, name,
        btn("↑", swap(j - 1), { id: `l-${i}-choice-${j}-up`, "aria-label": `Move choice ${j + 1} up`, disabled: j === 0 }),
        btn("↓", swap(j + 1), { id: `l-${i}-choice-${j}-down`, "aria-label": `Move choice ${j + 1} down`, disabled: j === list.length - 1 }),
        btn("×", redraw(() => { list.splice(j, 1); }, `l-${i}-choices`), { "aria-label": `Remove choice ${j + 1}`, class: "btn btn-secondary btn-sm c2-lkx", disabled: list.length === 1 })));
    });
    if (list.length < 16) {
      box.append(btn("Add a choice", redraw(() => {
        if (!Array.isArray(row.choices)) row.choices = [];
        const taken = new Set(row.choices.map((x) => x?.id));
        let n = row.choices.length + 1;
        while (taken.has(`choice_${n}`)) n++;
        row.choices.push({ id: `choice_${n}`, name: `Choice ${n}` });
      }, `l-${i}-choice-${list.length}-id`)));
    }
    box.append(el("p", { class: "c2-note", textContent: "The first is the default when none is set." }));
    return box;
  }

  // Shown always, or while another on-or-off, choice or variant setting has a value.
  function showIf(i, row, redraw) {
    const others = rows.map((r, j) => ({ r, j })).filter(({ r, j }) => j !== i && ["bool", "choice", "variant"].includes(r.type) && !r.per_team && typeof r.key === "string");
    const cond = isTable(row.show_if) ? row.show_if : null;
    const box = el("div", { class: "c2-lkshow" });
    const keySel = el("select", { class: "c2-in", id: `l-${i}-show_if`, "aria-describedby": `l-${i}-show_if-hint` },
      el("option", { value: "", textContent: "Always" }),
      ...others.map(({ r }) => el("option", { value: r.key, textContent: `When ${r.name || r.key} is` })),
      ...(cond && !others.some(({ r }) => r.key === cond.key) ? [el("option", { value: String(cond.key), textContent: `When ${String(cond.key)} is`, disabled: true })] : []));
    keySel.value = cond ? String(cond.key) : "";
    keySel.addEventListener("change", redraw(() => {
      const other = rows.find((r) => r.key === keySel.value);
      if (!other) return put(row, "show_if", undefined);
      const s = settingOf(other, variantRows(), paths());
      const first = other.default !== undefined ? other.default : s ? s.default : undefined;
      row.show_if = { ...(cond ?? {}), key: other.key, equals: plain(first) };
    }, `l-${i}-show_if`));
    box.append(keySel);
    if (cond) {
      const other = rows.find((r) => r.key === cond.key);
      const s = other ? settingOf(other, variantRows(), paths()) : null;
      const values = !s ? [] : s.type === "bool" ? [[true, "On"], [false, "Off"]]
        : s.type === "choice" ? s.choices.map((x) => [x.id, x.name])
          : look.variants.filter((v) => v.set === s.from).map((v) => [v.id, v.name]);
      const eq = el("select", { class: "c2-in", id: `l-${i}-equals`, "aria-label": "Its value" },
        ...values.map(([v, words]) => el("option", { value: JSON.stringify(v), textContent: words })),
        ...(values.some(([v]) => v === cond.equals) ? [] : [el("option", { value: JSON.stringify(cond.equals ?? null), textContent: String(cond.equals ?? "None"), disabled: true })]));
      eq.value = JSON.stringify(cond.equals ?? null);
      eq.addEventListener("change", redraw(() => { row.show_if = { ...cond, equals: JSON.parse(eq.value) }; }, `l-${i}-equals`));
      box.append(eq);
    }
    return box;
  }

  // The default, drawn with the owner's Look editor's control for the setting's type.
  function defaultControl(i, row) {
    const s = settingOf(row, variantRows(), paths());
    if (!s) return el("p", { class: "c2-note", textContent: "Fix the setting's type or range first: the default is picked within it." });
    let value = defaultShown(row, s);
    const { node } = lookControl(kit, { s, narrow: {} }, look.variants, `l-${i}-default`, () => value, (v) => {
      if (hasNaN(v)) {
        local.set(`${i}:default`, "Type a number.");
        refresh();
        return;
      }
      local.delete(`${i}:default`);
      value = v;
      row.default = v;
      changed();
      refresh();
    });
    return node;
  }

  /** The look as look.js loads it now: { settings, variants, problems }. */
  function current() {
    check();
    return look;
  }

  /**
   * The `[[setting]]` and `[[variant]]` rows as edited: { settings, variants }, settings null while
   * pack.toml's can't be read (they're shown, not edited, until the author starts them again).
   */
  function tables() {
    return { settings: unreadable ? null : rows, variants: variantRows() };
  }

  /**
   * Takes out the settings with a key in `drop` and puts in `add` (copies: a recipe's), each in
   * place of the row with its key or else at the end, as the author's own changes are: saved, and
   * drawn when the tab shows. False while the settings can't be read.
   */
  function changeSettings({ add = [], drop = [] } = {}) {
    if (unreadable) return false;
    const gone = new Set(drop);
    rows = rows.filter((r) => !gone.has(r?.key));
    for (const r of cloneRows(add)) {
      const i = rows.findIndex((x) => x?.key === r.key);
      if (i >= 0) rows[i] = r; else rows.push(r);
    }
    changed();
    return true;
  }

  return { open, render, current, tables, changeSettings };
}
