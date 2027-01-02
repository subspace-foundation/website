// The pack designer's file format. A designer pack keeps its design in scripts/designer/design.lua:
// one Lua table of plain values (`return { ... }`), drawn by scripts/designer/runtime.lua. The
// creator writes it with writeDesign and reads it back with readDesign, so a downloaded pack opens
// as a design again. Reading accepts plain values only (tables, strings, numbers, booleans, nil);
// anything else is refused with its line, never run. No DOM here.

export const DESIGN_FORMAT = 1;
export const RUNTIME_VERSION = "1.12.0";
export const DESIGN_PATH = "scripts/designer/design.lua";
export const RUNTIME_PATH = "scripts/designer/runtime.lua";
export const MAIN_PATH = "scripts/main.lua";

export const MAIN_LUA_STUB = `-- Your pack's own script. The layers, rules and sounds made in the pack creator are in
-- scripts/designer/design.lua, drawn by scripts/designer/runtime.lua. This file is yours:
-- the creator never rewrites it. Lines ending "-- designer" connect it to the design.
local design = require('designer.runtime').load('designer.design')  -- designer
design.install()  -- designer

-- Add your own Lua below. For example, react to a moment of the design:
--   design.on('kill.mine', function(ev) print('got ' .. ev.killed.name) end)
-- If you define a hook the design also uses (on_draw_hud, on_kill, ...), call the
-- design's own from yours, e.g. design.on_draw_hud(ui).
`;

import { isBinding } from "./bind.js";

const HEADER = `-- Made by the Foundation pack creator. Plain values only, so the creator can read it back:
-- change it in the creator, or by hand as long as it stays a table of plain values.
`;

// Keys are written in this order, then any others alphabetically, so the same design is the same text.
const KEY_ORDER = [
  "format", "runtime", "pack", "id", "kind", "layer", "parent", "anchor", "follow", "x", "y", "x2", "y2", "w", "h", "panel", "feed",
  "text", "asset", "title", "visible", "shown_if", "life", "fade", "opts", "outline", "shadow", "shake", "states", "test", "when", "within", "cond", "actions",
  "act", "target", "mode", "vars", "field", "value", "counter", "spec", "volume", "pitch", "key", "place",
  "loop", "crossfade", "from", "step", "every", "stop_at", "remember", "elements", "counters", "rules", "keys",
];
const RANK = new Map(KEY_ORDER.map((k, i) => [k, i]));
// A value from the pack's look (bind.js) reads setting first, default last.
const BIND_RANK = new Map(["look", "set", "file", "team", "equals", "default"].map((k, i) => [k, i]));
const byBindKey = (a, b) => (BIND_RANK.get(a) ?? Infinity) - (BIND_RANK.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0);
const byKey = (a, b) => {
  const ra = RANK.has(a) ? RANK.get(a) : Infinity, rb = RANK.has(b) ? RANK.get(b) : Infinity;
  return ra - rb || (a < b ? -1 : a > b ? 1 : 0);
};
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "goto", "if",
  "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while"]);

// ---- writing ----------------------------------------------------------------------------

function luaString(s) {
  let out = "'";
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === "\\") out += "\\\\";
    else if (ch === "'") out += "\\'";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (c < 32 || c === 127) out += "\\" + String(c).padStart(3, "0");
    else out += ch;
  }
  return out + "'";
}

function luaNumber(n) {
  if (!Number.isFinite(n)) throw new Error(`a design can't hold the number ${n}`);
  return Object.is(n, -0) ? "0" : String(n);
}

function keyText(k) {
  return NAME.test(k) && !RESERVED.has(k) ? k : `[${luaString(k)}]`;
}

// A value as Lua lines, each with the path to what it starts ([] for the value itself), so the
// Files view can say what each line of design.lua is. A table fits on one line when it can
// (at most 96 characters), else it takes a line per entry and one to close (`end: true`).
function valueLines(v, indent, path) {
  if (v === null || v === undefined) return [{ text: "nil", path }];
  if (typeof v === "string") return [{ text: luaString(v), path }];
  if (typeof v === "number") return [{ text: luaNumber(v), path }];
  if (typeof v === "boolean") return [{ text: v ? "true" : "false", path }];
  let entries;
  if (Array.isArray(v)) entries = v.map((x, i) => ({ head: "", lines: valueLines(x, indent + "  ", [...path, i]) }));
  else if (typeof v === "object") {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined && v[k] !== null).sort(isBinding(v) ? byBindKey : byKey);
    entries = keys.map((k) => ({ head: `${keyText(k)} = `, lines: valueLines(v[k], indent + "  ", [...path, k]) }));
  } else throw new Error(`a design can't hold a ${typeof v}`);
  if (!entries.length) return [{ text: "{}", path }];
  if (entries.every((e) => e.lines.length === 1)) {
    const flat = `{ ${entries.map((e) => e.head + e.lines[0].text).join(", ")} }`;
    if (flat.length <= 96) return [{ text: flat, path }];
  }
  const out = [{ text: "{", path }];
  for (const { head, lines } of entries) {
    lines.forEach((l, i) => {
      let text = l.text;
      if (i === 0) text = indent + "  " + head + text;
      if (i === lines.length - 1) text += ",";
      out.push({ ...l, text });
    });
  }
  out.push({ text: `${indent}}`, path, end: true });
  return out;
}

const value = (v, indent) => valueLines(v, indent, []).map((l) => l.text).join("\n");

/**
 * scripts/designer/design.lua for `design` as lines: { text, path, end }. `path` is where in the
 * design the line's value starts (["elements", 2, "opts", "color"]), null for the header and the
 * `return {` / `}` around it; `end` marks the line that closes a table. The lines joined with
 * newlines are writeDesign's text.
 */
export function designLines(design) {
  const keys = Object.keys(design).filter((k) => design[k] !== undefined && design[k] !== null).sort(byKey);
  const out = HEADER.trimEnd().split("\n").map((text) => ({ text, path: null }));
  out.push({ text: "return {", path: null });
  for (const k of keys) {
    const lines = valueLines(design[k], "  ", [k]);
    lines.forEach((l, i) => {
      let text = l.text;
      if (i === 0) text = `  ${keyText(k)} = ${text}`;
      if (i === lines.length - 1) text += ",";
      out.push({ ...l, text });
    });
  }
  out.push({ text: "}", path: null, end: true });
  return out;
}

/** Whether `e` is a group the player can move: a HUD panel (runtime 1.8.0), at the top of the HUD. */
export const isPanelGroup = (e) =>
  e.kind === "group" && !e.parent && (e.layer || "hud") === "hud" && !!e.panel && typeof e.panel === "object" && !Array.isArray(e.panel);

// The client's own HUD parts (lua-client-api "The slots"): a panel may not take one's name.
const HUD_SLOTS = ["energy_bar", "energy_number", "effects", "status", "items", "weapons", "radar", "stat_box", "chat", "centre_note"];
/** The most panels a pack may have (lua-client-api "Pack panels"). */
export const MAX_PANELS = 16;
/** A panel name the client takes: 1 to 32 of a-z, 0-9 and _. */
export const PANEL_NAME = /^[a-z0-9_]{1,32}$/;
/** The panel name a group of id `id` starts with: its id with each - as _. */
export const panelName = (id) => String(id).replace(/-/g, "_");
/**
 * A group's panel name, as the runtime asks for it: its panel's `name` when that's one the client
 * takes, or else its id with each - as _. The name is kept when the group is renamed or put in a
 * group, since the client keeps the player's place for a panel by its name.
 */
export const panelNameOf = (e) => (typeof e.panel?.name === "string" && PANEL_NAME.test(e.panel.name) ? e.panel.name : panelName(e.id));

/**
 * Why the client won't make a group the player can move into a panel: { [group id]: message }. Its
 * name can't be one of the client's own HUD parts or another panel's, and a pack has at most 16
 * panels; the runtime draws such a group at its anchor.
 */
export function panelProblems(design) {
  const out = {};
  const seen = new Map();
  let n = 0;
  for (const e of (design.elements || []).filter(isPanelGroup)) {
    const name = panelNameOf(e);
    if (!PANEL_NAME.test(name)) out[e.id] = `The client takes a panel name of 1 to 32 lower-case letters, digits and _: rename the group so it can be a panel.`;
    else if (HUD_SLOTS.includes(name)) out[e.id] = `The client has a HUD part called ${name}: rename the group so it can be a panel.`;
    else if (seen.has(name)) out[e.id] = `Its panel is called ${name}, like ${seen.get(name)}'s: rename this group so it gets a name of its own.`;
    else if (++n > MAX_PANELS) out[e.id] = `A pack has at most ${MAX_PANELS} panels: this group is past them, so it's drawn at its anchor.`;
    if (!seen.has(name)) seen.set(name, e.id);
  }
  return out;
}

/** Whether the client makes a panel of `e`: a group the player can move whose panel isn't refused. */
export const madePanel = (design, e) => isPanelGroup(e) && !panelProblems(design)[e.id];

/**
 * `design` as it's written for the pack `packId`: with `pack`, the pack's id, when it has a group
 * the player can move (the runtime reads its panel by the pack's id), and without one otherwise.
 * The id is written at each save, so it follows the pack's id; reading a design drops it.
 */
export function withPack(design, packId) {
  const { pack: _, ...rest } = design;
  return typeof packId === "string" && packId && (rest.elements || []).some(isPanelGroup) ? { ...rest, pack: packId } : rest;
}

/** The text of scripts/designer/design.lua for `design`. */
export function writeDesign(design) {
  return designLines(design).map((l) => l.text).join("\n") + "\n";
}

/** A plain value (string, number, boolean or table of them) as Lua source, as design.lua writes it. */
export function luaValue(v, indent = "") {
  return value(v, indent);
}

// ---- reading ----------------------------------------------------------------------------

class ReadError extends Error {
  constructor(line, message) { super(message); this.line = line; }
}

function tokenize(src) {
  const toks = [];
  let i = 0, line = 1;
  const n = src.length;
  const longBracket = (at) => {
    const m = /^\[(=*)\[/.exec(src.slice(at, at + 260));
    return m ? m[1].length : -1;
  };
  while (i < n) {
    const c = src[i];
    if (c === "\n") { line++; i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }
    if (c === "-" && src[i + 1] === "-") {
      const lvl = longBracket(i + 2);
      if (lvl >= 0) {
        const close = "]" + "=".repeat(lvl) + "]";
        const end = src.indexOf(close, i + 4 + lvl);
        if (end < 0) throw new ReadError(line, "A comment that starts with --[[ never ends.");
        for (let j = i; j < end; j++) if (src[j] === "\n") line++;
        i = end + close.length;
      } else {
        while (i < n && src[i] !== "\n") i++;
      }
      continue;
    }
    const start = line;
    if (c === "'" || c === '"') {
      let s = "";
      i++;
      for (;;) {
        if (i >= n || src[i] === "\n") throw new ReadError(start, "A string isn't closed on its line.");
        const d = src[i];
        if (d === c) { i++; break; }
        if (d === "\\") {
          const e = src[i + 1];
          const simple = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'", "\n": "\n" };
          if (e in simple) { s += simple[e]; if (e === "\n") line++; i += 2; continue; }
          const m = /^\d{1,3}/.exec(src.slice(i + 1, i + 4));
          if (m) { s += String.fromCharCode(Number(m[0])); i += 1 + m[0].length; continue; }
          throw new ReadError(line, `"\\${e}" isn't an escape a design can use.`);
        }
        s += d; i++;
      }
      toks.push({ t: "str", v: s, line: start });
      continue;
    }
    if (c === "[") {
      const lvl = longBracket(i);
      if (lvl >= 0) {
        const close = "]" + "=".repeat(lvl) + "]";
        let from = i + 2 + lvl;
        if (src[from] === "\r") from++;
        if (src[from] === "\n") { from++; line++; }
        const end = src.indexOf(close, from);
        if (end < 0) throw new ReadError(start, "A [[ string never ends.");
        const s = src.slice(from, end);
        for (const ch of s) if (ch === "\n") line++;
        toks.push({ t: "str", v: s, line: start });
        i = end + close.length;
        continue;
      }
      toks.push({ t: "[", line }); i++; continue;
    }
    if ("{}]=,;".includes(c)) { toks.push({ t: c, line }); i++; continue; }
    const num = /^-?(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(src.slice(i, i + 64));
    if (num && (c !== "-" || /[\d.]/.test(src[i + 1]))) {
      const t = num[0];
      const neg = t.startsWith("-");
      const body = neg ? t.slice(1) : t;
      const v = /^0[xX]/.test(body) ? parseInt(body.slice(2), 16) : Number(body);
      toks.push({ t: "num", v: neg ? -v : v, line });
      i += t.length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 256));
    if (word) { toks.push({ t: "name", v: word[0], line }); i += word[0].length; continue; }
    throw new ReadError(line, `"${c}" can't appear in a design: it holds only plain values.`);
  }
  toks.push({ t: "eof", line });
  return toks;
}

// `at`, when given, keeps each table's entry lines: a list's by index, named fields' by key.
function parse(toks, at = null) {
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const want = (t, what) => {
    const k = next();
    if (k.t !== t) throw new ReadError(k.line, k.t === "eof" ? `The file ends before ${what}.` : `Expected ${what} here.`);
    return k;
  };
  const plainOnly = (k) => new ReadError(k.line, "A design holds only plain values (text, numbers, true, false, nil and tables), not code.");

  function val() {
    const k = next();
    if (k.t === "str" || k.t === "num") return k.v;
    if (k.t === "{") { p--; return table(); }
    if (k.t === "name") {
      if (k.v === "true") return true;
      if (k.v === "false") return false;
      if (k.v === "nil") return null;
      throw plainOnly(k);
    }
    if (k.t === "eof") throw new ReadError(k.line, "The file ends in the middle of a value.");
    throw plainOnly(k);
  }

  function table() {
    want("{", "a table");
    const list = [], map = {}, listLines = [], mapLines = {};
    let hasKeys = false;
    for (;;) {
      const k = peek();
      if (k.t === "}") { next(); break; }
      if (k.t === "eof") throw new ReadError(k.line, "The file ends before a table's closing }.");
      let key = null;
      if (k.t === "name" && toks[p + 1].t === "=") { key = k.v; p += 2; }
      else if (k.t === "[") {
        next();
        const kk = next();
        if (kk.t !== "str") throw new ReadError(kk.line, "A [key] in a design must be a string.");
        want("]", "]");
        want("=", "=");
        key = kk.v;
      }
      const v = val();
      if (key === null) {
        if (hasKeys) throw new ReadError(k.line, "A table can't mix a list with named fields.");
        list.push(v);
        listLines.push(k.line);
      } else {
        if (list.length) throw new ReadError(k.line, "A table can't mix a list with named fields.");
        hasKeys = true;
        if (v !== null) { map[key] = v; mapLines[key] = k.line; }
      }
      const sep = peek();
      if (sep.t === "," || sep.t === ";") { next(); continue; }
      if (sep.t !== "}") throw sep.t === "eof" ? new ReadError(sep.line, "The file ends before a table's closing }.") : plainOnly(sep);
    }
    const out = hasKeys ? map : list;
    at?.set(out, hasKeys ? mapLines : listLines);
    return out;
  }

  const first = next();
  if (first.t !== "name" || first.v !== "return") throw new ReadError(first.line, "A design file starts with return { ... }.");
  const design = table();
  if (peek().t === ";") next();
  const end = next();
  if (end.t !== "eof") throw new ReadError(end.line, "Nothing may follow the design's table.");
  return design;
}

const isTable = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * The first place `design` isn't the shape the editor writes and the runtime walks, as
 * { line, message }, or null. Elements, rules and counters are lists (Lua's { ... } with no named
 * fields) of tables, as are an element's states and its feed's line, and a rule's actions; a feed
 * is a table, and keys a list of key names. Each element and counter has an id, and each rule a
 * when: the runtime looks them up by those, and a missing one stops the pack as it loads. The
 * runtime walks each list with ipairs, so named fields are never read and a nil before another
 * entry ends the list early; an element, state, rule, action or counter that isn't a table stops
 * the pack. What the runtime reads as none is none here too: false for any of these lists or a
 * feed, and nils at a list's end. (The runtime skips a feed or a feed's part that isn't a table,
 * but the editor's feed tools don't: it's put right in the file all the same.) An empty table ({})
 * reads as an empty list, so where a table is wanted it is made one here: it writes back as {} all
 * the same. `at` holds the lines parse kept.
 */
function shapeProblem(design, at) {
  const lineOf = (t, k, fallback) => at.get(t)?.[k] ?? fallback;
  // An empty list where a table is wanted: the same {} in Lua.
  const tableAt = (owner, key) => {
    if (Array.isArray(owner[key]) && !owner[key].length) owner[key] = {};
    return owner[key];
  };
  // What the runtime reads as none: `false` where it takes `x or {}` (or checks a feed's type) is
  // taken out, the same in Lua, so no tool of the editor's meets it; and a list's trailing nils,
  // where ipairs stops all the same, go.
  const none = (owner, key) => {
    if (owner[key] === false) delete owner[key];
    const v = owner[key];
    if (Array.isArray(v)) while (v.length && v.at(-1) === null) v.pop();
    return v;
  };
  // The list at owner[key] (name, as Lua writes its path) and each of its entries a table; `inner`
  // checks an entry further.
  const list = (owner, key, name, line, inner = () => null) => {
    const v = none(owner, key);
    if (v === undefined) return null;
    const here = lineOf(owner, key, line);
    if (!Array.isArray(v)) return { line: here, message: `${name} should be a list of tables, { { ... }, { ... } }${isTable(v) ? ", not a table of named fields" : ""}.` };
    for (let i = 0; i < v.length; i++) {
      const x = tableAt(v, i);
      const there = lineOf(v, i, here);
      if (!isTable(x)) return { line: there, message: `${name}[${i + 1}] is ${x === null ? "nil" : "not a table"}, but each entry of ${name} should be a table, { ... }.` };
      const problem = inner(x, `${name}[${i + 1}]`, there);
      if (problem) return problem;
    }
    return null;
  };
  // A field the runtime looks each entry up by: an element's and a counter's id, a rule's moment.
  const needs = (x, key, name, line, what, like) =>
    (x[key] === undefined ? { line, message: `${name} has no ${key}, but each ${what} needs one, like ${key} = ${like}.` } : null);
  const element = (e, name, line) => {
    const id = needs(e, "id", name, line, "element", "'title'");
    if (id) return id;
    const states = list(e, "states", `${name}.states`, line);
    if (states) return states;
    if (none(e, "feed") === undefined) return null;
    const feed = tableAt(e, "feed");
    if (!isTable(feed)) return { line: lineOf(e, "feed", line), message: `${name}.feed should be a table, { line = { ... } }.` };
    return list(feed, "line", `${name}.feed.line`, lineOf(e, "feed", line));
  };
  const rule = (r, name, line) => needs(r, "when", name, line, "rule", "'load'") || list(r, "actions", `${name}.actions`, line);
  const counter = (c, name, line) => needs(c, "id", name, line, "counter", "'timer'");
  // The keys the runtime binds at load, by name.
  const keys = () => {
    const v = none(design, "keys");
    if (v === undefined) return null;
    const here = lineOf(design, "keys", 1);
    if (!Array.isArray(v)) return { line: here, message: `keys should be a list of key names, { 'F1', 'F2' }${isTable(v) ? ", not a table of named fields" : ""}.` };
    const i = v.findIndex((k) => typeof k !== "string");
    return i < 0 ? null : { line: lineOf(v, i, here), message: `keys[${i + 1}] is ${v[i] === null ? "nil" : "not a key name"}, but each entry of keys should be one, like 'F1'.` };
  };
  return list(design, "elements", "elements", 1, element) || list(design, "rules", "rules", 1, rule) || list(design, "counters", "counters", 1, counter) || keys();
}

/**
 * Read the text of a design.lua. Returns { ok: true, design } or { ok: false, line, message }.
 * Nothing in it is run.
 */
export function readDesign(src) {
  try {
    const at = new WeakMap();
    const design = parse(tokenize(src), at);
    if (Array.isArray(design) || typeof design !== "object")
      return { ok: false, line: 1, message: "A design file returns one table of named fields." };
    if (design.format !== DESIGN_FORMAT) {
      if (typeof design.format === "number" && design.format > DESIGN_FORMAT)
        return { ok: false, line: 1, message: `This design was made by a newer pack creator (format ${design.format}); this one reads format ${DESIGN_FORMAT}.` };
      return { ok: false, line: 1, message: `A design needs format = ${DESIGN_FORMAT}.` };
    }
    // A hand-written design the editor and the runtime can't walk: said, with its line, so it's
    // fixed in the file, never taken apart and written back another way.
    const shape = shapeProblem(design, at);
    if (shape) return { ok: false, ...shape };
    // The pack's id, written at each save (withPack), is the pack's, not the design's.
    delete design.pack;
    return { ok: true, design };
  } catch (e) {
    if (e instanceof ReadError) return { ok: false, line: e.line, message: e.message };
    throw e;
  }
}

/**
 * The designer's files for a pack: design.lua, runtime.lua and, when the pack has no main.lua
 * of its own yet, the stub that connects one. Returns [{ path, data: Uint8Array }].
 */
export function designerFiles(design, runtimeText, existingMain = null) {
  const enc = new TextEncoder();
  const files = [
    { path: DESIGN_PATH, data: enc.encode(writeDesign(design)) },
    { path: RUNTIME_PATH, data: enc.encode(runtimeText) },
  ];
  if (existingMain === null) files.push({ path: MAIN_PATH, data: enc.encode(MAIN_LUA_STUB) });
  return files;
}
