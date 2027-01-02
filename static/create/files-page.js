// Files & Lua, the design editor's third tab (/create/2/): every file of the pack with who owns it,
// the pack's own scripts in the script editor (scripts.js), design.lua with a plain note on each
// line, and "Turn into Lua", which writes a layer of the design as plain Pack API 2 calls in
// scripts/main.lua and takes it out of the design. A design.lua that no longer reads opens here
// too, with the line it can't read named, so it can be put right.
//
// Down to the DOM section the functions are pure, for node tests. Pack text only ever goes into
// textContent.

import { designLines, luaValue, readDesign, withPack, isPanelGroup, DESIGN_PATH, RUNTIME_PATH, MAIN_PATH, MAIN_LUA_STUB, DESIGN_FORMAT, RUNTIME_VERSION } from "./design.js";
import { initScripts, splitLines, mainEnding } from "./scripts.js";
import { GROUPS, KINDS, groupOf, eventTokensIn, runtimeNeeded } from "./editor.js";
import { fieldByKey } from "./help.js";
import { ACTIONS, actionKind, ruleTitle } from "./rules.js";
import { ON_TOP_LINES } from "./open.js";
import { bindingsOf, withLookDefaults } from "./bind.js";

const dec = new TextDecoder();
const keepBom = new TextDecoder("utf-8", { ignoreBOM: true }); // a script's BOM is the author's
const enc = new TextEncoder();
const BLANK = { format: DESIGN_FORMAT, elements: [], counters: [], rules: [] };

// ---- files and owners ---------------------------------------------------------------------------

/** The runtime version a runtime.lua says it is, from its first line; null when it doesn't. */
export function runtimeVersionOf(text) {
  return /runtime (\d+\.\d+\.\d+)/.exec(String(text).split("\n", 1)[0])?.[1] ?? null;
}

/**
 * Who a file belongs to: { tag, note }. design.lua is the designer's (it rewrites it on every
 * change), runtime.lua is the runtime the pack creator puts in, and every other file is yours.
 */
export function ownerOf(path, runtimeText = "") {
  if (path === DESIGN_PATH) return { tag: "made by the designer", note: "The pack creator writes this on every change: change the design, not the file." };
  if (path === RUNTIME_PATH) {
    const v = runtimeVersionOf(runtimeText);
    return { tag: v ? `runtime ${v}` : "runtime", note: "Draws the design. The pack creator puts in a newer one when the design needs it." };
  }
  return { tag: "yours", note: "Yours: the pack creator never rewrites it." };
}

/** Whether `path` is one of the pack's own Lua scripts (edited in Files & Lua), not the designer's. */
export const isOwnScript = (path) => path.startsWith("scripts/") && path.endsWith(".lua") && !path.startsWith("scripts/designer/");

/** The pack's own scripts as text, { path: text }: the .lua files under scripts/ that are UTF-8. */
export function ownScripts(files) {
  const out = {};
  for (const f of files) {
    if (!isOwnScript(f.path)) continue;
    // A BOM stays in the text, so a script saved unedited keeps it.
    try { out[f.path] = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(f.data); } catch { /* not text: left as a file */ }
  }
  return out;
}

/** `files` with the scripts' text in place of (or added to) the files at their paths. */
export function withScripts(files, scripts) {
  const out = files.filter((f) => !(f.path in scripts));
  for (const [path, text] of Object.entries(scripts)) out.push({ path, data: enc.encode(text) });
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * The file tree: folders in order, each with its files, { folder, files: [{ path, name, size,
 * owner }] }. `files` are the pack's files with design.lua and runtime.lua among them.
 */
export function fileTree(files) {
  const runtime = files.find((f) => f.path === RUNTIME_PATH);
  const runtimeText = runtime ? dec.decode(runtime.data) : "";
  const folders = new Map();
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const cut = f.path.lastIndexOf("/");
    const folder = cut < 0 ? "" : f.path.slice(0, cut + 1);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push({ path: f.path, name: f.path.slice(cut + 1), size: f.data.length, owner: ownerOf(f.path, runtimeText) });
  }
  return [...folders].map(([folder, list]) => ({ folder, files: list }));
}

// ---- design.lua, line by line -------------------------------------------------------------------

const GROUP_LABEL = new Map(GROUPS.map((g) => [g.id, g.label]));
const firstSentence = (s) => (String(s ?? "").match(/^.*?[.!?](\s|$)/)?.[0] ?? String(s ?? "")).trim();
const TOP = {
  format: "The design format: this pack creator reads format 1.",
  runtime: `The runtime this design needs: ${RUNTIME_PATH} draws it.`,
  pack: "The pack's id, written at each save: the runtime finds the HUD panels the player moves by it.",
  elements: "The elements, in drawing order: each one draws over the ones before it.",
  counters: "The counters: numbers the pack keeps, like a round clock.",
  rules: "The rules: what happens, and when.",
};
const ELEMENT_KEYS = {
  id: "Its id: rules and your Lua name it by this.",
  kind: null, // said with the kind
  layer: "The layer it draws in.",
  parent: null,
  opts: "How it looks: colour, size, motion and the rest, as the draw call takes them.",
  states: "Looks it takes while a test passes.",
  one_at_a_time: "Shows one of its children at a time: showing one hides the others.",
  panel: "The player can move it: a HUD panel this size (the smallest the player can make it), which the player places, resizes, hides and resets; its name keeps the player's place.",
};
const RULE_KEYS = {
  id: "The rule's id.",
  title: "The rule's name in the When tab.",
  when: "The moment it runs on.",
  cond: "What must be true as well.",
  within: "How many seconds a moment in a row may come after the last.",
  actions: "What it does, in order.",
};

function elementName(design, e) {
  const kind = KINDS[e.kind]?.label ?? e.kind;
  const group = GROUP_LABEL.get(groupOf(design, e)) ?? "";
  return `${kind.toLowerCase()} “${e.id}”${e.parent ? ` in group “${e.parent}”` : ` in ${group}`}`;
}

function noteFor(design, path, end) {
  if (!path) return null;
  const [top, i, key, sub] = path;
  if (top === "elements" && i !== undefined) {
    const e = design.elements[i];
    if (key === undefined) return end ? `End of the ${elementName(design, e)}.` : `The ${elementName(design, e)}.`;
    if (end) return `End of its ${key === "opts" ? "look" : (fieldByKey(key)?.label ?? key).toLowerCase()}.`;
    if (key === "kind") return `What it is: ${(KINDS[e.kind]?.label ?? e.kind).toLowerCase()}.`;
    if (key === "parent") return `It's in group “${e.parent}”, placed from the group's spot.`;
    if (key === "opts" && sub !== undefined) {
      const f = fieldByKey(`opts.${sub}`);
      return f ? `${f.label}: ${firstSentence(f.does)}` : `${sub}: passed to the draw call as it is.`;
    }
    if (sub !== undefined) return `${fieldByKey(key)?.label ?? key}: its ${sub}.`;
    if (ELEMENT_KEYS[key]) return ELEMENT_KEYS[key];
    const f = fieldByKey(key);
    return f ? `${f.label}: ${firstSentence(f.does)}` : `${key}: kept as written.`;
  }
  if (top === "rules" && i !== undefined) {
    const r = design.rules[i];
    const name = `rule ${i + 1}, “${ruleTitle(r)}”`;
    if (key === undefined) return end ? `End of ${name}.` : `The ${name}.`;
    if (key === "actions" && sub !== undefined) {
      const a = r.actions[sub];
      const label = ACTIONS.find((x) => x.id === actionKind(a))?.label ?? a.act;
      return path.length > 4 ? `${label}: its ${path.slice(4).join(".")}.` : end ? `End of action ${sub + 1}.` : `Action ${sub + 1}: ${label}.`;
    }
    if (end) return `End of its ${key}.`;
    return RULE_KEYS[key] ?? `${key}: ${sub !== undefined ? `its ${path.slice(3).join(".")}` : "kept as written"}.`;
  }
  if (top === "counters" && i !== undefined) {
    const c = design.counters[i];
    if (key === undefined) return end ? `End of counter “${c.id}”.` : `Counter “${c.id}”.`;
    return `Its ${path.slice(2).join(".")}.`;
  }
  if (path.length === 1) return end ? `End of the ${top}.` : (TOP[top] ?? `${top}: kept as written.`);
  return `${path.join(".")}.`;
}

/**
 * design.lua for `design` with a plain note on each line: [{ n, text, note }]. The lines are
 * writeDesign's own, so the notes always match the file.
 */
export function lineNotes(design) {
  return designLines(design).map((l, k) => {
    let note = noteFor(design, l.path, l.end);
    if (note === null) {
      if (l.text.startsWith("--")) note = "A comment for whoever opens the file.";
      else if (l.text === "return {") note = "The design: one table of plain values, read by the runtime. Nothing in it runs.";
      else note = "End of the design.";
    }
    return { n: k + 1, text: l.text, note };
  });
}

// ---- turn a layer into Lua ----------------------------------------------------------------------

// The runtime's own values (runtime.lua), so the Lua written draws what it drew.
const ANCHOR_AT = {
  "top-left": [0, 0], top: [0.5, 0], "top-right": [1, 0], left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5],
  "bottom-left": [0, 1], bottom: [0.5, 1], "bottom-right": [1, 1],
};
const ALIGN = { 0: "left", 0.5: "center", 1: "right" };
const OUTLINE_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const MAX_CALLS = 990;
const MAX_KEYED = 250;
const HOOK = { hud: ["on_draw_hud", "ui"], world: ["on_draw_world", "g"], under: ["on_draw_under", "g"] };

const within = (v, lo, hi, dflt) => (typeof v !== "number" || Number.isNaN(v) ? dflt : v < lo ? lo : v > hi ? hi : v);
const isHex = (v) => typeof v === "string" && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);

/** The runtime's fitKey: a key within the client's 64 bytes, cut on a character, ending in a hash. */
export function fitKey(k) {
  const b = enc.encode(k);
  if (b.length <= 64) return k;
  let h = 5381;
  for (const x of b) h = (h * 33 + x) % 4294967296;
  let cut = 55;
  while (cut > 0 && b[cut] >= 0x80 && b[cut] < 0xc0) cut--;
  return dec.decode(b.slice(0, cut)) + "~" + h.toString(16).padStart(8, "0");
}

// The runtime's textCopies: a shadow, then an outline's 8, each { dx, dy, color, suffix }.
function textCopies(outline, shadow, scale) {
  const out = [];
  if (shadow && typeof shadow === "object") {
    const dx = within(shadow.dx, -16, 16, 2), dy = within(shadow.dy, -16, 16, 2);
    if (dx !== 0 || dy !== 0) out.push({ dx: dx * scale, dy: dy * scale, color: isHex(shadow.color) ? shadow.color : "#00000099", suffix: "~s" });
  }
  if (outline && typeof outline === "object") {
    const w = Math.floor(within(outline.width, 1, 3, 1) + 0.5) * scale;
    const color = isHex(outline.color) ? outline.color : "#000000";
    OUTLINE_DIRS.forEach(([x, y], i) => out.push({ dx: x * w, dy: y * w, color, suffix: `~o${i + 1}` }));
  }
  return out;
}

// The runtime's actions on a counter: `set` with a counter (and no target) is one too.
const COUNTER_ACTS = new Set(["start", "stop", "reset", "add", "set"]);
const isCounterAct = (a) => COUNTER_ACTS.has(a.act) && !(a.act === "set" && a.counter == null);
// The Set fields the turned Lua keeps, as design.set takes them: the text and any of opts.
const SETTABLE = (field) => field === "text" || /^opts\.[^.]+$/.test(String(field));
const ruleName = (r, i) => (r.id ? `Rule “${r.id}”` : `Rule ${i + 1} (${r.when})`);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LUA_WORDS = new Set("and break do else elseif end false for function goto if in local nil not or repeat return then true until while".split(" "));
const luaKey = (k) => (IDENT.test(k) && !LUA_WORDS.has(k) ? `.${k}` : `[${luaValue(k)}]`);

/**
 * The rules that act on `ids` (elements about to leave the design), as the turned Lua takes them
 * over: { turned: [{ r, i, mine }], problems: [{ id, why }] }. `mine` are a rule's actions on those
 * elements (show, hide, set); the Lua runs them in design.on handlers, after the design's own
 * rules for the moment. A problem is a rule plain Lua beside the design can't follow the same way.
 */
function rulesOn(design, ids) {
  const rules = design.rules || [];
  const at = (x) => (typeof x === "string" && x.startsWith("element:") ? x.slice(8) : null);
  const mineOf = (a) => (a.act === "show" || a.act === "hide" || (a.act === "set" && a.counter == null)) && ids.has(a.target);
  const turned = [];
  const problems = [];
  rules.forEach((r, i) => {
    const acts = r.actions || [];
    for (const a of acts) {
      const id = a.act === "burst" ? at(a.spec?.at) : a.act === "sound" ? at(a.place) : null;
      if (id && ids.has(id)) problems.push({ id, why: `${ruleName(r, i)} ${a.act === "burst" ? "bursts" : "plays a sound"} where it's drawn, and only the design knows where that is.` });
    }
    const mine = acts.filter(mineOf);
    for (const a of mine) if (a.act === "set" && !SETTABLE(a.field)) problems.push({ id: a.target, why: `${ruleName(r, i)} sets its ${a.field}: the Lua keeps a Set of its text, colour or another option, not that.` });
    if (mine.length) turned.push({ r, i, mine });
  });
  // The Lua's handler for a moment runs after all the design's rules for it, so a counter one of
  // them changes after a turned rule would change before it instead: what it reads, and the
  // counter's end (which runs its rules there and then) would come first.
  const moment = (w) => (typeof w === "string" && w.startsWith("every.") ? "every" : w);
  const counters = new Map((design.counters || []).map((c) => [c.id, c]));
  const endsHere = (id) => counters.get(id)?.stop_at !== undefined && turned.some((t) => t.r.when === `counter.${id}.end`);
  const readsCounter = (a) => JSON.stringify(a.vars ?? a.value ?? "").includes("{counter.");
  for (const t of turned) {
    const condReads = t.r.cond?.counter !== undefined;
    const reads = condReads || t.mine.some(readsCounter);
    for (let j = t.i; j < rules.length; j++) {
      if (moment(rules[j].when) !== moment(t.r.when)) continue;
      const acts = rules[j].actions || [];
      // In its own rule, the test comes before every action, but an action only after those
      // before it: a change there before the turned actions is seen by both.
      const late = (x) => j !== t.i || condReads || acts.slice(0, acts.indexOf(x)).some((y) => t.mine.includes(y));
      const a = acts.find((x) => isCounterAct(x) && (reads || endsHere(x.counter)) && late(x));
      if (a) {
        problems.push({ id: t.mine[0].target, why: `${ruleName(t.r, t.i)} would run after ${j === t.i ? "its own" : `${ruleName(rules[j], j).replace(/^R/, "r")}'s`} change to counter “${a.counter}”, not before: plain Lua beside the design runs after the design's rules for a moment.` });
        break;
      }
    }
  }
  return { turned, problems };
}

/**
 * Whether some {chain} relies on the runtime's last chain (the chain the last "within" rule saw),
 * which a rule leaving the design would stop feeding: anywhere in the pack's scripts, or in the
 * design where no chain of its own fills it. A text's {chain} is filled from the show that shows
 * it (its own, or the shown group it's in, the innermost), and only a "within" rule's show passes
 * a chain; so are that show's vars. Any {chain} in a script counts, as written (a comment too),
 * except in a turned layer's own Lua that says it counts its own chain and is still as the turn
 * wrote it (ownChainBlocks). With `only` (element ids), just those elements and the rules'
 * actions on them are looked at: whether a turned layer counts its own chain.
 */
function onLastChain(design, scripts, only = null) {
  const has = (v) => JSON.stringify(v ?? "").includes("{chain");
  if (Object.values(scripts).some((s) => typeof s === "string" && withoutOwnChainBlocks(s).includes("{chain"))) return true;
  const els = design.elements || [];
  const byId = new Map(els.map((e) => [e.id, e]));
  const mine = (id) => !only || only.has(id);
  const shows = (design.rules || []).flatMap((r) => (r.actions || []).filter((a) => a.act === "show" && mine(a.target)).map((a) => ({ r, a })));
  const tracked = (e) => e.visible === "shown" || !!byId.get(e.parent)?.one_at_a_time;
  // Shown only by "within" rules: every show of it passes a chain.
  const chained = (e) => { const s = shows.filter((x) => x.a.target === e.id); return s.length > 0 && s.every((x) => x.r.within > 0); };
  const ownChain = (e) => {
    for (let p = e, seen = 0; p && seen <= els.length; p = byId.get(p.parent), seen++) if (tracked(p)) return chained(p);
    return false;
  };
  for (const e of els) if (mine(e.id) && has(e.text) && !ownChain(e)) return true;
  for (const { r, a } of shows) if (has(a.vars) && !(r.within > 0)) return true;
  for (const r of design.rules || []) for (const a of r.actions || []) {
    if (a.act === "set" && a.counter == null && mine(a.target) && has(a.value)) { const e = byId.get(a.target); if (!e || !ownChain(e)) return true; }
  }
  return false;
}

// A turned layer's own Lua, in a script: from its first line to its last.
const TURNED_RE = /^-- [^\n]+ layer, turned into Lua by the pack creator \([^\n]*\n[\s\S]*?^-- \(end of the [^\n]+ layer\)$/gm;
// The line a turn writes when the layer's {chain}s are all filled from its own shows' chains,
// with a check of the rest of its Lua: while that still matches, a later turn needn't keep the
// design's "within" rules counting for it.
const OWN_CHAIN = (check) => `-- It counts its own chain (check ${check}): its {chain}s don't need the designer's "within" rules.`;
const OWN_CHAIN_RE = /^-- It counts its own chain \(check ([0-9a-f]{8})\)[^\n]*\n/m;
// FNV-1a, 32 bits, as 8 hex digits.
const check = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
};
// A script without the turned layers' Lua that counts its own chain, unchanged since the turn: one
// edited, without the line, or running into another (anything more than the turn wrote changes
// the check) stays.
const withoutOwnChainBlocks = (s) => s.replace(TURNED_RE, (block) => {
  const m = OWN_CHAIN_RE.exec(block);
  return m && check(block.replace(m[0], "")) === m[1] ? "" : block;
});
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A whole quoted string, with nothing but plain characters in it.
const LIT = `(['"])[^'"\\\\\\n]*\\`;
// The pack's own Lua naming an element to design.show, hide or set it: those stop reaching it.
// Scripts are read as written: a comment or a string can only make this refuse more.
const namedByLua = (scripts, id) => Object.values(scripts).some((s) => typeof s === "string"
  && new RegExp(`design\\s*\\.\\s*(show|hide|set)\\s*\\(\\s*(['"])${escRe(id)}\\2`).test(s));
// The scripts that use design.show, hide or set other than with a whole written-out id (then `,`
// or `)`), design.chain other than with a whole written-out moment (then `,`), or design itself
// as a value (`local d = design`, `f(design)`, `design[...]`), which could hide either.
const unwritten = (scripts, fns) => Object.entries(scripts).filter(([, s]) => {
  if (typeof s !== "string") return false;
  const code = withoutKnownLines(s);
  const after = fns === "chain" ? "," : "[,)]";
  if (new RegExp(`design\\s*\\.\\s*(${fns})\\b(?!\\s*\\(\\s*${LIT}2\\s*${after})`).test(code)) return true;
  // Every other design is design.member or design:member, on the same line.
  return /\bdesign\b(?![ \t]*[.:][ \t]*[A-Za-z_])/.test(code);
}).map(([path]) => path);
// Whole lines known to hold no code that matters here: the lines the pack creator starts main.lua
// with, or adds to a pack's own main.lua (their comments, the require of the design,
// design.install), and the comment lines an older turn wrote above its Lua ("design.show, hide
// and set" there is prose).
const KNOWN_LINES = new Set([...MAIN_LUA_STUB.split("\n"), ...ON_TOP_LINES].filter((l) => l.trim()));
const OLD_TURN_LINES = [
  /^-- It's yours now: the creator won't change it, and design\.show, hide and set no longer reach these\.$/,
  /^-- The rules that showed, hid or set them are here too, as design\.on handlers; the design keeps the rest\.$/,
  /^-- It draws where the layer drew: (?:(?:before|after) the rest of the design's on_draw_(?:hud|world|under)|as on_draw_(?:hud|world|under) did), inside design\.install's hooks\.$/,
  /^ *-- Where a shaking text is now, in whole units, on the design's clock\.$/,
  /^ *-- rule (?:“[^\n\]]*”|\d+) \(its other actions stay in the design\)$/,
];
const withoutKnownLines = (s) => s.split("\n").map((l) => l.replace(/\r$/, ""))
  .filter((l) => !KNOWN_LINES.has(l) && !OLD_TURN_LINES.some((re) => re.test(l))).join("\n");
// The scripts that read a chain with design.chain(moment, secs).
const readsChain = (scripts, moment, secs) => Object.values(scripts).some((s) => typeof s === "string"
  && [...s.matchAll(new RegExp(`design\\s*\\.\\s*chain\\s*\\(\\s*(['"])${escRe(moment)}\\1\\s*,\\s*([^)]*?)\\s*\\)`, "g"))]
    .some((m) => !/^[\d.]+$/.test(m[2]) || Number(m[2]) === Number(secs)));
// A Lua comment can't hold a line break: an id in one keeps to its line.
const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, " ");

// A Lua number, as design.lua writes one.
const num = (n) => luaValue(n);
// `a + b` as the runtime works it out (a base, then the field), written plainly: adding 0, adding
// to a base of 0, adding a minus number and multiplying by 1 give the same number as the long form.
const plus = (a, b) => {
  if (!b) return a;
  if (a === "0") return num(b);
  return b < 0 ? `${a} - ${num(-b)}` : `${a} + ${num(b)}`;
};
// `a - f * size`, the runtime's left or top edge from an anchored spot.
const minus = (a, f, size) => (!f ? a : f === 1 ? `${a} - ${size}` : `${a} - ${num(f)} * ${size}`);

/**
 * A layer of the Layers list (hud, panels, world, under) as plain Lua: { ok, lua, ids, blocked,
 * why }. `ids` are the elements it takes out of the design (the layer's, with their children).
 * Elements that rules drive (shown by a rule or one at a time, with {tokens}, states, a shake or
 * following my ship) are written as Lua that works each frame out as the runtime does, and the
 * rules' actions on them as design.on handlers: `rules` and `keys` are then the design's rules
 * and keys without them, and `runtime` the runtime the Lua needs (for design.now, fill, test and
 * streak). When a rule acts on an element in a way the Lua can't follow the same, `blocked` names
 * the element and the rule, and nothing is written; so it does for an element only the pack's own
 * Lua shows or changes (design.show, hide and set no longer reach it). `main` is
 * scripts/main.lua's text, null when the pack has none, or false when it has one that isn't text:
 * the Lua goes in after its line that loads the design (insertAfterLoad). `scripts` are the
 * pack's other scripts' texts by path, read for the ids and {chain}s they name.
 */
export function turnLayer(design, groupId, main = undefined, scripts = {}) {
  const group = GROUPS.find((g) => g.id === groupId);
  if (!group || group.later) return { ok: false, why: "This layer isn't made in the designer." };
  const els = design.elements;
  // As the runtime draws them: top-level elements, each with its children (one whose group is
  // missing is never drawn, so it stays as it is).
  const tops = els.filter((e) => !e.parent && groupOf(design, e) === groupId);
  if (!tops.length) return { ok: false, empty: true, why: `The ${group.label} layer has nothing in it.`, blocked: [] };
  const kids = (id) => els.filter((c) => c.parent === id);
  const all = [];
  const walk = (e) => { all.push(e); for (const c of kids(e.id)) walk(c); };
  tops.forEach(walk);
  const { turned, problems: blocked } = rulesOn(design, new Set(all.map((e) => e.id)));
  const texts = { ...scripts };
  if (typeof main === "string") texts[MAIN_PATH] = main;
  // A show of the element whose vars name the kill (runtime 1.9.0).
  // A Set of its text naming the kill fills from it too.
  const eventVars = (id) => (design.rules || []).some((r) => (r.actions || []).some((a) => a.target === id
    && ((a.act === "show" && a.vars && typeof a.vars === "object" && Object.values(a.vars).some((v) => eventTokensIn(v).length))
      || (a.act === "set" && eventTokensIn(a.value).length))));
  const shownByRule = new Set((design.rules || []).flatMap((r) => (r.actions || []).filter((a) => a.act === "show").map((a) => a.target)));
  for (const e of all) {
    const oneOfKid = !!els.find((p) => p.id === e.parent && p.kind === "group" && p.one_at_a_time);
    if (namedByLua(texts, e.id))
      blocked.push({ id: e.id, why: "The pack's own Lua shows, hides or sets it with design.show, hide or set, which wouldn't reach it as Lua." });
    else if (isPanelGroup(e))
      blocked.push({ id: e.id, why: "The player can move it: the runtime draws it where the player put its panel, and plain Lua would draw it at its anchor." });
    else if (e.kind === "feed")
      blocked.push({ id: e.id, why: "It's a feed: the runtime keeps its lines, each from the kill that added it, and plain Lua beside the design can't." });
    else if (eventTokensIn(e.text).length || eventVars(e.id))
      blocked.push({ id: e.id, why: "It's filled from the kill that showed it ({event.…}), which the runtime keeps with the show and plain Lua beside the design can't read." });
    else if (bindingsOf({ elements: [e] }).length)
      blocked.push({ id: e.id, why: "It takes a value from the pack's look, which the runtime reads as the look changes: plain Lua would draw one value." });
    else if ((e.visible === "shown" || oneOfKid) && !shownByRule.has(e.id))
      blocked.push({ id: e.id, why: "It waits to be shown, and no rule shows it: only the pack's own Lua could, and design.show wouldn't reach it as Lua." });
  }
  for (const path of unwritten(texts, "show|hide|set"))
    blocked.push({ id: path, script: true, why: "It calls design.show, hide or set with an id that isn't written out, which could be one of these: once they're Lua, those calls wouldn't reach them." });
  // A "within" rule leaving the design stops feeding the runtime's last chain, and its own count,
  // unless a rule that stays counts the same.
  const leaves = (t) => t.mine.length === (t.r.actions || []).length;
  const gone = new Set(turned.filter(leaves).map((t) => t.r));
  for (const t of turned) {
    if (!(t.r.within > 0) || !leaves(t)) continue;
    if (onLastChain(design, texts))
      blocked.push({ id: t.mine[0].target, why: `${ruleName(t.r, t.i)} counts in a row, and a {chain} that the runtime fills from the last such count would stop counting it.` });
    const counted = (design.rules || []).some((r) => !gone.has(r) && r.when === t.r.when && r.within === t.r.within);
    if (!counted && (readsChain(texts, t.r.when, t.r.within) || unwritten(texts, "chain").length))
      blocked.push({ id: t.mine[0].target, why: `${ruleName(t.r, t.i)} counts in a row, and the pack's own Lua reads that count with design.chain, which would stay 0.` });
  }
  if (blocked.length) {
    const n = new Set(blocked.filter((b) => !b.script).map((b) => b.id)).size;
    const what = n === 0 ? "The layer" : n === 1 ? "One element" : `${n} elements`;
    return { ok: false, blocked, why: `${what} can't be drawn the same by plain Lua beside the design.` };
  }

  const layer = group.layer;
  const [hook, ctx] = HOOK[layer];

  // The runtime draws a hook's top-level elements in the design's order, HUD and Panels together
  // in on_draw_hud. The turned calls go in just before or just after what's left of the hook, so
  // the layer must sit wholly before or wholly after the rest of it.
  const inHook = els.filter((e) => !e.parent && (e.layer || "hud") === layer);
  const ours = new Set(tops);
  const pos = inHook.map((e, i) => [i, ours.has(e)]);
  const tIdx = pos.filter(([, t]) => t).map(([i]) => i), rIdx = pos.filter(([, t]) => !t).map(([i]) => i);
  const before = !rIdx.length || Math.max(...tIdx) < Math.min(...rIdx);
  const after = !before && Math.min(...tIdx) > Math.max(...rIdx);
  if (!before && !after) {
    const rest = inHook.filter((e) => !ours.has(e)).map((e) => e.id);
    return { ok: false, blocked: [], why: `The ${group.label} layer draws in between the rest of ${hook} (${rest.join(", ")}), so plain Lua beside the design can't keep that order. In the Layers list, move its elements all up or all down past ${rest.length === 1 ? "that one" : "those"} first.` };
  }

  // The runtime's caps count the whole hook: only while every element of it, copies and all, fits
  // under them does the runtime draw every copy and key, so that the Lua below draws the same.
  const hookAll = [];
  const walkAll = (e) => { hookAll.push(e); for (const c of kids(e.id)) walkAll(c); };
  inHook.forEach(walkAll);
  const shapes = hookAll.filter((e) => e.kind !== "group");
  const copies = shapes.reduce((n, e) => n + (e.kind === "text" ? textCopies(e.outline, e.shadow, typeof e.opts?.scale === "number" ? e.opts.scale : 1).length : 0), 0);
  if (shapes.length + copies > MAX_CALLS || hookAll.length + copies > MAX_KEYED)
    return { ok: false, blocked: [], why: `The design draws too much in ${hook} to write this layer out the same: ${shapes.length + copies} draws and ${hookAll.length + copies} keyed shapes, past the runtime's ${MAX_CALLS} and ${MAX_KEYED}, where it starts leaving outline and shadow copies out.` };

  // Where the Lua goes: right after the line of scripts/main.lua that loads the design, before
  // design.install, so the pack's own drawing and any layer turned before keep their places.
  if (main === false) return { ok: false, blocked: [], why: `${MAIN_PATH} isn't text the creator can read (UTF-8), so it can't add to it: the file stays as it is.` };
  if (typeof main === "string" && loadLineAt(main) < 0)
    return { ok: false, blocked: [], why: `${MAIN_PATH} has no line loading the design followed by design.install (the lines ending "-- designer"), so the creator can't tell where the layer drew.` };
  // Elements a rule shows (visible = "shown", or a child of a one-at-a-time group): drawn only
  // while the Lua's `shown` has them, as the runtime's did.
  const byId = new Map(els.map((e) => [e.id, e]));
  const oneOf = (e) => { const p = byId.get(e.parent); return !!(p && p.kind === "group" && p.one_at_a_time); };
  const tracked = (e) => e.visible === "shown" || oneOf(e);
  const setTargets = new Set(turned.flatMap((t) => t.mine.filter((a) => a.act === "set").map((a) => a.target)));
  // An element drawn with what only the game knows: a test, a token, the clock, a ship, a Set.
  const lively = (e) => !!(e.states?.length || setTargets.has(e.id) || (layer !== "hud" && e.follow === "me")
    || (e.kind === "text" && (String(e.text ?? "").includes("{") || (e.shake && typeof e.shake === "object"))));
  const need = { shown: turned.length > 0 || all.some(tracked), me: false, shake: false, copy: false, key: false, lively: false };
  const body = [];
  let needsLine = false;
  let seq = 0;
  const draw = (e, baseX, baseY, fx, fy, pad, st = null) => {
    const x = plus(baseX, e.x), y = plus(baseY, e.y);
    if (!tracked(e)) return shape(e, x, y, baseX, baseY, fx, fy, pad, st);
    // Drawn while shown, with the show's vars, generation (a fresh key, so it comes in again) and
    // streak; and fading out, with its children, while it hides.
    // Its own do ... end, so its locals end with it: a hook may hold no more than 200.
    const n = ++seq, s = `s${n}`, h = `h${n}`;
    body.push(`${pad}do -- shown ${oneLine(e.id)}`, `${pad}  local ${s} = shown[${luaValue(e.id)}]`, `${pad}  if ${s} then`,
      `${pad}    local ${h} = ${s}.hiding${st ? ` or ${st.hiding}` : ""}`);
    shape(e, x, y, baseX, baseY, fx, fy, pad + "    ", { hiding: h, vars: `${s}.vars`, gen: `${s}.gen`, streak: `${s}.streak` });
    body.push(`${pad}  end`, `${pad}end`);
  };
  // The key the runtime gives an element (and a copy, by its suffix): with the generation of the
  // show it's drawn by, if any, and cut to the client's 64 bytes.
  const keyOf = (e, st, suffix = "") => {
    if (!st) return luaValue(fitKey(e.id + suffix));
    const tail = suffix ? ` .. ${luaValue(suffix)}` : "";
    if (enc.encode(e.id).length + 1 + 10 + suffix.length <= 64) return `${luaValue(e.id + "#")} .. ${st.gen}${tail}`;
    need.key = true;
    return `key(${luaValue(e.id + "#")} .. ${st.gen}${tail})`;
  };
  const shape = (e, x, y, baseX, baseY, fx, fy, pad, st) => {
    if (e.kind === "group") {
      body.push(`${pad}-- group ${oneLine(e.id)}`);
      for (const c of kids(e.id)) draw(c, x, y, fx, fy, pad, st);
      return;
    }
    if (st || lively(e)) return livelyShape(e, x, y, baseX, baseY, fx, fy, pad, st);
    const opts = { ...(e.opts || {}) };
    const fill = opts.fill;
    delete opts.fill;
    opts.key = fitKey(e.id);
    const w = e.w ?? 0, h = e.h ?? 0;
    const left = minus(x, fx, num(w)), top = minus(y, fy, num(h));
    if (e.kind === "text") {
      opts.align = opts.align ?? ALIGN[fx] ?? "left";
      const scale = typeof opts.scale === "number" ? opts.scale : 1;
      let ty = y;
      if (fy) {
        let lh = num(h || 16);
        if (!h && opts.font) { lh = `line(${luaValue(opts.font)}, ${num(opts.scale ?? 1)})`; needsLine = true; }
        ty = `${y} - ${num(fy)} * ${lh}`;
      }
      const text = luaValue(e.text ?? "");
      for (const c of textCopies(e.outline, e.shadow, scale)) {
        const o = { ...opts, color: c.color, key: fitKey(e.id + c.suffix) };
        delete o.blend;
        if (o.from && typeof o.from === "object") {
          o.from = { ...o.from };
          if (typeof o.from.x === "number") o.from.x += c.dx;
          if (typeof o.from.y === "number") o.from.y += c.dy;
        }
        body.push(`${pad}${ctx}.text(${plus(x, c.dx)}, ${plus(ty, c.dy)}, ${text}, ${luaValue(o, pad)})`);
      }
      body.push(`${pad}${ctx}.text(${x}, ${ty}, ${text}, ${luaValue(opts, pad)})`);
    } else if (e.kind === "image") {
      body.push(`${pad}${ctx}.image(${luaValue(e.asset)}, ${left}, ${top}, ${w > 0 ? num(w) : "nil"}, ${h > 0 ? num(h) : "nil"}, ${luaValue(opts, pad)})`);
    } else if (e.kind === "rect") {
      if (fill) opts.fill = fill;
      body.push(`${pad}${ctx}.rect(${left}, ${top}, ${num(w)}, ${num(h)}, ${luaValue(opts, pad)})`);
    } else if (e.kind === "panel") {
      if (e.title !== undefined) opts.title = e.title;
      body.push(`${pad}${ctx}.panel(${left}, ${top}, ${num(w)}, ${num(h)}, ${luaValue(opts, pad)})`);
    } else if (e.kind === "line") {
      body.push(`${pad}${ctx}.line(${x}, ${y}, ${plus(baseX, e.x2)}, ${plus(baseY, e.y2)}, ${luaValue(opts, pad)})`);
    }
  };
  // An element whose look is worked out each frame, step by step as the runtime's optsFor and
  // draw do: its options, a Set's, its states', its key, its fade out, the ship it follows.
  const livelyShape = (e, x, y, baseX, baseY, fx, fy, pad, st) => {
    need.lively = true;
    let P = pad + "  ";
    const out = [`${pad}do -- ${oneLine(e.id)}`, `${P}local o = ${luaValue({ ...(e.opts || {}) }, P)}`];
    const set = setTargets.has(e.id);
    if (set) out.push(`${P}local ov = over[${luaValue(e.id)}]`, `${P}if ov and ov.opts then for k, v in pairs(ov.opts) do o[k] = v end end`);
    for (const s of e.states || []) {
      const sets = Object.entries(s.opts || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `o${luaKey(k)} = ${luaValue(v)}`);
      if (!sets.length) continue;
      out.push(s.test == null ? `${P}${sets.join("; ")}` : `${P}if design.test(${luaValue(s.test)}) then ${sets.join("; ")} end`);
    }
    out.push(e.kind === "rect" ? `${P}if not o.fill then o.fill = nil end` : `${P}o.fill = nil`, `${P}o.key = ${keyOf(e, st)}`);
    if (st) out.push(`${P}if ${st.hiding} then o.alpha = 0;${e.fade != null ? ` o.ease = ${num(e.fade)};` : ""} o.from = nil end`);
    const follows = layer !== "hud" && e.follow === "me";
    if (follows) {
      need.me = true;
      out.push(`${P}me = me or oss.me()`, `${P}if me then`, `${P}  o.follow = me.pid`);
      P += "  ";
    }
    const w = e.w ?? 0, h = e.h ?? 0;
    const left = minus(x, fx, num(w)), top = minus(y, fy, num(h));
    if (e.kind === "text") {
      out.push(`${P}o.align = o.align or ${luaValue(ALIGN[fx] ?? "left")}`);
      if (h) out.push(`${P}local lh = ${num(h)}`);
      else out.push(`${P}local lh = 16`,
        `${P}if o.font and ${ctx}.image_size then local _, ih = ${ctx}.image_size(o.font); lh = ih and math.floor(ih / 6) * (o.scale or 1) or 16 end`);
      let text = luaValue(e.text ?? "");
      if (set) { out.push(`${P}local text = ${text}`, `${P}if ov and ov.text ~= nil then text = ov.text or '' end`); text = "text"; }
      const fills = set || String(e.text ?? "").includes("{");
      const args = [text, st?.vars ?? "nil", st?.streak ?? "nil"];
      while (args.length > 1 && args[args.length - 1] === "nil") args.pop();
      out.push(`${P}local str = ${fills ? `design.fill(${args.join(", ")})` : text}`);
      const shake = e.shake && typeof e.shake === "object";
      if (shake) {
        need.shake = true;
        out.push(`${P}local sx, sy = shake(${num(within(e.shake.amp, 0, 20, 4))}, ${num(within(e.shake.rate, 0.5, 20, 12))})`);
      }
      out.push(`${P}local px, py = ${x}${shake ? " + sx" : ""}, ${fy ? `${y} - ${num(fy)} * lh` : y}${shake ? " + sy" : ""}`);
      // The runtime's textCopies, with the scale the options have now.
      const copies = [];
      const shadow = e.shadow, outline = e.outline;
      if (shadow && typeof shadow === "object") {
        const dx = within(shadow.dx, -16, 16, 2), dy = within(shadow.dy, -16, 16, 2);
        if (dx !== 0 || dy !== 0) copies.push([`${num(dx)} * sc`, `${num(dy)} * sc`, isHex(shadow.color) ? shadow.color : "#00000099", "~s"]);
      }
      if (outline && typeof outline === "object") {
        out.push(`${P}local ow = ${num(Math.floor(within(outline.width, 1, 3, 1) + 0.5))} * (type(o.scale) == 'number' and o.scale or 1)`);
        const color = isHex(outline.color) ? outline.color : "#000000";
        OUTLINE_DIRS.forEach(([dx, dy], i) => copies.push([`${dx} * ow`, `${dy} * ow`, color, `~o${i + 1}`]));
      }
      if (copies.length) {
        need.copy = true;
        if (copies[0][3] === "~s") out.push(`${P}local sc = type(o.scale) == 'number' and o.scale or 1`);
        for (const [dx, dy, color, suffix] of copies)
          out.push(`${P}copy(${ctx}, o, str, px, py, ${dx}, ${dy}, ${luaValue(color)}, ${keyOf(e, st, suffix)})`);
      }
      out.push(`${P}${ctx}.text(px, py, str, o)`);
    } else if (e.kind === "image") {
      out.push(`${P}${ctx}.image(${luaValue(e.asset)}, ${left}, ${top}, ${w > 0 ? num(w) : "nil"}, ${h > 0 ? num(h) : "nil"}, o)`);
    } else if (e.kind === "rect") {
      out.push(`${P}${ctx}.rect(${left}, ${top}, ${num(w)}, ${num(h)}, o)`);
    } else if (e.kind === "panel") {
      out.push(`${P}o.title = ${e.title !== undefined ? luaValue(e.title) : "nil"}`, `${P}${ctx}.panel(${left}, ${top}, ${num(w)}, ${num(h)}, o)`);
    } else if (e.kind === "line") {
      out.push(`${P}${ctx}.line(${x}, ${y}, ${plus(baseX, e.x2)}, ${plus(baseY, e.y2)}, o)`);
    }
    if (follows) out.push(`${pad}  end`);
    out.push(`${pad}end`);
    body.push(...out);
  };
  const pad = "    ";
  for (const e of tops) {
    if (layer === "hud") {
      const [fx, fy] = ANCHOR_AT[e.anchor || "top-left"] ?? ANCHOR_AT["top-left"];
      draw(e, fx === 0 ? "0" : fx === 1 ? "W" : `${num(fx)} * W`, fy === 0 ? "0" : fy === 1 ? "H" : `${num(fy)} * H`, fx, fy, pad);
    } else draw(e, "0", "0", 0, 0, pad);
  }
  const ids = all.map((e) => e.id);
  // (Its comments never use the word design but as design.something: a later turn refuses any
  // other, reading scripts as written. ids are an element's; layer labels are fixed words.)
  const rest = `what else the designer draws in ${hook}`;
  const lines = [
    `-- ${group.label} layer, turned into Lua by the pack creator (${ids.length} element${ids.length === 1 ? "" : "s"}: ${oneLine(ids.join(", "))}).`,
    `-- It's yours now: the creator won't change it, and the designer's show, hide and set no longer reach these.`,
    ...(turned.length ? [`-- The rules that showed, hid or set them are here too, as design.on handlers; the others stay in the designer.`] : []),
    `-- It draws where the layer drew: ${rIdx.length ? `${before ? "before" : "after"} ${rest}` : `as ${hook} did`}, inside design.install's hooks.`,
    "do",
    ...stateLines(),
    `  local design_${hook} = design.${hook}`,
    `  function design.${hook}(${ctx})`,
  ];
  if (layer === "hud") lines.push(`    local W, H = ${ctx}.width, ${ctx}.height`);
  if (need.me) lines.push(`    local me`);
  if (needsLine) {
    lines.push(
      `    -- A grid font's line height, as the runtime finds it: a sixth of the sheet, scaled.`,
      `    local function line(font, scale)`,
      `      if not ${ctx}.image_size then return 16 end`,
      `      local _, ih = ${ctx}.image_size(font)`,
      `      return ih and math.floor(ih / 6) * scale or 16`,
      `    end`);
  }
  const call = `    design_${hook}(${ctx})`;
  lines.push(...(before ? [...body, call] : [call, ...body]),
    "  end",
    "end",
    `-- (end of the ${group.label} layer)`,
    "");
  // Its {chain}s all filled from its own shows' chains: a line that says so, with a check of the
  // rest, so that a later turn can tell it apart from a {chain} on the runtime's last chain.
  if (lines.some((l) => l.includes("{chain")) && !onLastChain(design, {}, new Set(ids)))
    lines.splice(2, 0, OWN_CHAIN(check(lines.slice(0, -1).join("\n"))));

  // The design without what the Lua took over: the rules' actions on these elements (a rule left
  // with none goes), and a key such a rule listened for, which the design still binds.
  const takes = new Map(turned.map((t) => [t.i, new Set(t.mine)]));
  const rules = (design.rules || []).flatMap((r, i) => {
    const mine = takes.get(i);
    if (!mine) return [r];
    const left = (r.actions || []).filter((a) => !mine.has(a));
    return left.length ? [{ ...r, actions: left }] : [];
  });
  // The Lua's design.test calls that test the look (a rule's cond, or a state's test).
  const testsLook = turned.some((t) => t.r.cond?.look !== undefined)
    || all.some((e) => Array.isArray(e.states) && e.states.some((st) => st?.test?.look !== undefined));
  let keys;
  for (const t of turned) {
    const k = /^key\.(.+)$/.exec(t.r.when)?.[1];
    if (k && !rules.some((r) => r.when === t.r.when) && !(keys ?? design.keys ?? []).includes(k)) keys = [...(keys ?? design.keys ?? []), k];
  }
  return {
    ok: true, ids, lua: lines.join("\n"), blocked: [], before,
    rules: turned.length ? rules : undefined, keys,
    // design.now, fill, test and streak: runtime 1.6.0; design.test of the look: 1.10.0.
    runtime: testsLook ? "1.10.0" : need.shown || need.lively ? "1.6.0" : null,
  };

  // What goes before the hook: the shown elements' state and the runtime's helpers the frames use,
  // the clock that fades them out, and the rules as design.on handlers.
  function stateLines() {
    const out = [];
    const helpers = [];
    if (need.key) helpers.push(
      `  -- A key within the client's 64 bytes, cut as the runtime cuts it.`,
      `  local function key(k)`,
      `    if #k <= 64 then return k end`,
      `    local h = 5381`,
      `    for i = 1, #k do h = (h * 33 + string.byte(k, i)) % 4294967296 end`,
      `    local cut = 55`,
      `    while cut > 0 do`,
      `      local b = string.byte(k, cut + 1)`,
      `      if not b or b < 0x80 or b >= 0xC0 then break end`,
      `      cut = cut - 1`,
      `    end`,
      `    return string.sub(k, 1, cut) .. '~' .. string.format('%08x', math.floor(h))`,
      `  end`);
    if (need.shake) helpers.push(
      `  -- Where a shaking text is now, in whole units, on the designer's clock.`,
      `  local function shake(amp, rate)`,
      `    local t = 2 * math.pi * rate * design.now()`,
      `    return math.floor(amp * math.sin(t) + 0.5), math.floor(amp * math.sin(t * 1.3 + 2) + 0.5)`,
      `  end`);
    if (need.copy) helpers.push(
      `  -- An outline's or a shadow's copy of a text, beneath it: dx, dy units off, in its own colour.`,
      `  local function copy(ui, o, s, x, y, dx, dy, color, key)`,
      `    local c = {}`,
      `    for k, v in pairs(o) do c[k] = v end`,
      `    c.color, c.blend, c.key = color, nil, key`,
      `    if type(c.from) == 'table' then`,
      `      local f = {}`,
      `      for k, v in pairs(c.from) do f[k] = v end`,
      `      if type(f.x) == 'number' then f.x = f.x + dx end`,
      `      if type(f.y) == 'number' then f.y = f.y + dy end`,
      `      c.from = f`,
      `    end`,
      `    ui.text(x + dx, y + dy, s, c)`,
      `  end`);
    if (!need.shown) return helpers;
    const life = {};
    for (const e of all) if (e.life != null || e.fade != null) life[e.id] = { life: e.life, fade: e.fade };
    const groups = {};
    for (const e of all) if (oneOf(e)) groups[e.id] = kids(e.parent).map((c) => c.id);
    out.push(
      `  -- Which of these a rule has shown: since when, with what vars, and since when it's been hiding.`,
      `  local shown, gens${setTargets.size ? ", over" : ""} = {}, {}${setTargets.size ? ", {}" : ""}`,
      `  local LIFE = ${luaValue(life, "  ")} -- seconds each stays, and fades`);
    if (Object.keys(groups).length) out.push(`  local ONE_OF = ${luaValue(groups, "  ")} -- one at a time: showing one hides the others`);
    out.push(
      `  local function hide(id)`,
      `    local s = shown[id]`,
      `    if s and not s.hiding then s.hiding = design.now() end`,
      `  end`,
      `  local function show(id, vars, mode, chain)`,
      `    local s = shown[id]`,
      `    if s and not s.hiding and mode == 'keep' then return end`);
    if (Object.keys(groups).length) out.push(`    for _, other in ipairs(ONE_OF[id] or {}) do if other ~= id then hide(other) end end`);
    out.push(
      `    gens[id] = (gens[id] or 0) + 1`,
      `    -- Each var filled from the moment alone (its chain), as the runtime fills them.`,
      `    local from, filled = { _chain = chain }, { _chain = chain }`,
      `    for k, v in pairs(vars or {}) do filled[k] = design.fill(v, from) end`,
      `    shown[id] = { born = design.now(), vars = filled, gen = gens[id], streak = design.streak() }`,
      `  end`);
    if (setTargets.size) out.push(
      `  local function set(id, field, value)`,
      `    over[id] = over[id] or {}`,
      `    local opt = string.match(field, '^opts%.(.+)$')`,
      `    if opt then`,
      `      over[id].opts = over[id].opts or {}`,
      `      over[id].opts[opt] = value`,
      `    else over[id][field] = value end`,
      `  end`);
    const chained = turned.filter((t) => typeof t.r.within === "number" && t.r.within > 0);
    if (chained.length) out.push(
      `  -- Moments in a row, each within secs of the last, counted as the runtime counts them.`,
      `  local chains = {}`,
      `  local function count(moment, secs)`,
      `    local k, now = moment .. '|' .. secs, design.now()`,
      `    local c = chains[k]`,
      `    if c and now - c.last <= secs then c.n = c.n + 1 else c = { n = 1 }; chains[k] = c end`,
      `    c.last = now`,
      `    return c.n`,
      `  end`);
    const act = (a, chain) => {
      const args = a.act === "show" ? [luaValue(a.target), a.vars ? luaValue(a.vars) : "nil", a.mode ? luaValue(a.mode) : "nil", chain]
        : a.act === "hide" ? [luaValue(a.target)] : [luaValue(a.target), luaValue(a.field), luaValue(a.value)];
      while (args.length > 1 && args[args.length - 1] === "nil") args.pop();
      return `${a.act}(${args.join(", ")})`;
    };
    const ruleLines = (t, P, ev) => {
      const r = t.r;
      const res = [`${P}-- ${r.id ? `rule “${oneLine(r.id)}”` : `rule ${t.i + 1}`}${t.mine.length < (r.actions || []).length ? " (its other actions stay in the designer)" : ""}`];
      let chain = "nil";
      if (ev && typeof r.within === "number" && r.within > 0) {
        res.push(`${P}${ev}.chain = chains[${luaValue(r.when)} .. '|' .. ${num(r.within)}].n`);
        chain = `${ev}.chain`;
      }
      const acts = t.mine.map((a) => act(a, chain));
      if (r.cond != null) res.push(`${P}if design.test(${luaValue(r.cond, P)}, ${ev ?? "nil"}) then`, ...acts.map((l) => `${P}  ${l}`), `${P}end`);
      else res.push(...acts.map((l) => P + l));
      if (chain !== "nil") res.push(`${P}${ev}.chain = nil`);
      return res;
    };
    // The clock: what the runtime does each tick for shown elements and every-N-seconds rules.
    const everies = turned.map((t) => ({ t, secs: Number(/^every\.([\d.]+)$/.exec(t.r.when)?.[1]) })).filter((x) => x.secs > 0);
    if (everies.length) out.push(`  local every = { ${everies.map(() => "0").join(", ")} } -- seconds since each every-N rule last ran`);
    out.push(
      `  local design_on_tick = design.on_tick`,
      `  function design.on_tick(dt)`,
      `    design_on_tick(dt)`,
      `    local now = design.now()`,
      `    for id, s in pairs(shown) do`,
      `      local l = LIFE[id]`,
      `      if l and not s.hiding and l.life and now - s.born >= l.life then s.hiding = now end`,
      `      if s.hiding and now - s.hiding >= (l and l.fade or 0) then shown[id] = nil end`,
      `    end`);
    everies.forEach(({ t, secs }, k) => out.push(
      `    every[${k + 1}] = every[${k + 1}] + dt`,
      `    if every[${k + 1}] >= ${num(secs)} then`,
      `      every[${k + 1}] = every[${k + 1}] - ${num(secs)}`,
      ...ruleLines(t, "      ", null),
      `    end`));
    out.push(`  end`);
    // The moments, each a handler after the design's own rules for it, its rules in their order.
    const moments = [];
    // (An every-N-seconds rule runs on the clock above, as the runtime runs it.)
    for (const t of turned) if (!moments.includes(t.r.when) && !String(t.r.when).startsWith("every.")) moments.push(t.r.when);
    const killChains = chained.some((t) => t.r.when === "kill.mine");
    if (killChains && !moments.includes("death")) moments.push("death");
    if (killChains && !moments.includes("arena_enter")) moments.push("arena_enter");
    for (const m of moments) {
      const here = turned.filter((t) => t.r.when === m);
      out.push(`  design.on(${luaValue(m)}, function(ev)`);
      if (m === "death" && killChains) out.push(
        `    -- My death ends my kill chains, as in the runtime.`,
        `    for k in pairs(chains) do if string.sub(k, 1, 10) == 'kill.mine|' then chains[k] = nil end end`);
      if (m === "arena_enter" && killChains) out.push(
        `    -- Entering an arena ends my kill chains, as in the runtime (1.11.1).`,
        `    for k in pairs(chains) do if string.sub(k, 1, 10) == 'kill.mine|' then chains[k] = nil end end`);
      const secs = [...new Set(here.filter((t) => typeof t.r.within === "number" && t.r.within > 0).map((t) => t.r.within))];
      for (const s of secs) out.push(`    count(${luaValue(m)}, ${num(s)})`);
      for (const t of here) out.push(...ruleLines(t, "    ", "ev"));
      out.push(`  end)`);
    }
    return [...helpers, ...out];
  }
}

// ---- runtime 1.11.1: entering an arena ends my kill chains ----------------------------------------

// The lines a turned layer's Lua ends its kill chains with: on my death since it could count them,
// and on entering an arena since runtime 1.11.1 (turnLayer above writes both).
const DEATH_ENDS = "-- My death ends my kill chains, as in the runtime.";
const ARENA_ENDS = "-- Entering an arena ends my kill chains, as in the runtime (1.11.1).";
const TURNED_START = /^-- .* layer, turned into Lua by the pack creator \(/;
const TURNED_END = /^-- \(end of the .* layer\)$/;
const OLD_ARENA = "1.11.1";
const olderThan = (a, b) => String(a ?? "0").localeCompare(b, "en", { numeric: true }) < 0;

/**
 * In main.lua, the turned layers whose Lua counts my kills in a row but goes on counting across
 * arenas (turned before runtime 1.11.1): for each, the index of the line that ends its death
 * handler, where the arena handler goes.
 */
function arenaGaps(main) {
  const lines = splitLines(String(main ?? "")).map((l) => l.text);
  const at = [];
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (TURNED_START.test(lines[i])) start = i;
    else if (start >= 0 && TURNED_END.test(lines[i].trim())) {
      const block = lines.slice(start, i);
      const death = block.findIndex((l) => l.trim() === DEATH_ENDS);
      if (death >= 0 && !block.some((l) => l.trim() === ARENA_ENDS)) {
        // The death handler's own end: the first end) at the indent of its design.on line.
        let open = death;
        while (open >= 0 && !/^\s*design\.on\(\s*(['"])death\1/.test(block[open])) open--;
        const pad = open >= 0 ? /^\s*/.exec(block[open])[0] : null;
        const end = pad === null ? -1 : block.findIndex((l, j) => j > death && l.trimEnd() === `${pad}end)`);
        if (end >= 0) at.push(start + end);
      }
      start = -1;
    }
  }
  return at;
}

/**
 * What a design made before runtime 1.11.1 needs so that entering an arena ends my kill count, as
 * the pack creator's help says, or null when nothing: `runtime` when it counts my kills in a row
 * (its rules, or its own Lua asking the runtime) on an older runtime, and `turned`, how many
 * layers turned into Lua count them without ending the count on entering an arena.
 */
export function arenaUpdate(design, scripts = {}) {
  const runtime = runtimeNeeded(design, scripts) === OLD_ARENA && olderThan(design.runtime, OLD_ARENA);
  const turned = typeof scripts[MAIN_PATH] === "string" ? arenaGaps(scripts[MAIN_PATH]).length : 0;
  return runtime || turned ? { runtime, turned, from: design.runtime ?? null } : null;
}

/**
 * main.lua with an arena handler after each turned layer's death handler that lacks one: the same
 * lines turnLayer writes now, at that handler's indent and in the file's line ending.
 */
export function addArenaEnds(main) {
  const gaps = arenaGaps(main);
  if (!gaps.length) return main;
  const lines = splitLines(main);
  const nl = mainEnding(lines);
  for (const g of gaps.reverse()) {
    const pad = /^\s*/.exec(lines[g].text)[0];
    const add = [
      `${pad}design.on('arena_enter', function(ev)`,
      `${pad}  ${ARENA_ENDS}`,
      `${pad}  for k in pairs(chains) do if string.sub(k, 1, 10) == 'kill.mine|' then chains[k] = nil end end`,
      `${pad}end)`,
    ].map((text) => ({ text, eol: nl }));
    if (!lines[g].eol) lines[g] = { ...lines[g], eol: nl };
    lines.splice(g + 1, 0, ...add);
  }
  return lines.map((l) => l.text + l.eol).join("");
}

/**
 * Brings a design up to runtime 1.11.1's arena ends in the editor `ed`, as one undo step: the arena
 * handler in each turned layer that lacks one, and the runtime, which an edit moves to this page's
 * when the design needs a newer one (editor.js change). A design that doesn't keeps its own.
 */
export function applyArenaUpdate(ed) {
  ed.change((d, scripts) => {
    if (typeof scripts[MAIN_PATH] === "string") scripts[MAIN_PATH] = addArenaEnds(scripts[MAIN_PATH]);
  });
}

// The line of main.lua that loads the design, when design.install follows it: the turned Lua goes
// right after it. -1 when there's none.
const LOAD = /^\s*local\s+design\s*=\s*require\(\s*['"]designer\.runtime['"]\s*\)\.load\(.*--\s*designer\s*$/;
const INSTALL = /^\s*design\.install\(.*--\s*designer\s*$/;
export function loadLineAt(main) {
  const lines = splitLines(String(main)).map((l) => l.text);
  const at = lines.findIndex((l) => LOAD.test(l));
  return at >= 0 && lines.slice(at + 1).some((l) => INSTALL.test(l)) ? at : -1;
}

/**
 * main.lua with `lua` (whole lines) put right after the line that loads the design. Every line of
 * main.lua keeps its own ending; the new lines take the file's main one.
 */
export function insertAfterLoad(main, lua) {
  const lines = splitLines(main);
  const nl = mainEnding(lines);
  const at = loadLineAt(main);
  const block = ["", ...lua.replace(/\n$/, "").split("\n"), ""];
  const whole = (ls) => ls.map((l) => l.text + l.eol).join("");
  return whole(lines.slice(0, at + 1)) + block.map((t) => t + nl).join("") + whole(lines.slice(at + 1));
}

/**
 * Turns a layer into Lua in the editor `ed`, as one undo step: the Lua goes into scripts/main.lua
 * right after the line that loads the design, and the layer's elements leave the design, with
 * the rules' actions on them; the design moves to the runtime the Lua needs. `main`
 * is as turnLayer takes it (the view passes false for a main.lua that isn't text). Returns
 * turnLayer's result.
 */
export function turnIntoLua(ed, groupId, main = ed.scripts[MAIN_PATH] ?? null, look = null) {
  // Each look value and look test is written with its setting's default as it is now, as a save
  // writes design.lua (withLookDefaults); with no look given, as the design has them.
  const t = turnLayer(look ? withLookDefaults(ed.design, look) : ed.design, groupId, main, ed.scripts);
  if (!t.ok) return t;
  const gone = new Set(t.ids);
  ed.change((d, scripts) => {
    d.elements = d.elements.filter((e) => !gone.has(e.id));
    if (t.rules) d.rules = structuredClone(t.rules);
    if (t.keys) d.keys = [...t.keys];
    // The Lua asks the runtime for its clock, tokens and tests: the pack's runtime.lua moves to
    // this page's when it's older (editorFiles, on save).
    if (t.runtime && String(d.runtime ?? "0").localeCompare(t.runtime, "en", { numeric: true }) < 0) d.runtime = RUNTIME_VERSION;
    scripts[MAIN_PATH] = insertAfterLoad(scripts[MAIN_PATH] ?? MAIN_LUA_STUB, t.lua);
  });
  return t;
}

// ---- opening ------------------------------------------------------------------------------------

/**
 * What the editor opens for a pack: { design, scripts, broken }. `design` is read from design.lua
 * (`known` is the report's, when the files are the report's own). When it no longer reads,
 * `broken` is { line, message, text } and `design` an empty one: the rest of the pack opens as
 * files, and design.lua can be put right in Files & Lua.
 */
export function openDesign(files, known = null) {
  const scripts = ownScripts(files);
  if (known) return { design: known, scripts, broken: null };
  const file = files.find((f) => f.path === DESIGN_PATH);
  const text = file ? dec.decode(file.data) : "";
  const read = readDesign(text);
  if (read.ok) return { design: read.design, scripts, broken: null };
  // `bytes` is the file as it came: saved as it is until its text is edited here (`edited`).
  return { design: { ...BLANK, runtime: RUNTIME_VERSION }, scripts,
    broken: { line: read.line, message: read.message, text, bytes: file ? file.data : enc.encode(""), edited: false } };
}

/** The bytes design.lua is saved with while it doesn't read: as it came, until it's edited. */
export const brokenBytes = (broken) => (broken.edited ? enc.encode(broken.text) : broken.bytes);

/**
 * The state of scripts/main.lua for Turn into Lua and New script: its text, null when the pack
 * has none, or false when it has one that isn't text (left as it is, never replaced).
 */
export function mainState(files, scripts) {
  if (MAIN_PATH in scripts) return scripts[MAIN_PATH];
  return files.some((f) => f.path === MAIN_PATH) ? false : null;
}

/** The text of line `n` (from 1) of `text`, or "". */
export const lineOf = (text, n) => String(text).split("\n")[n - 1] ?? "";

// ---- the view -----------------------------------------------------------------------------------

const IMAGE = /\.(png|bmp)$/i;
const SOUND = /\.(wav|wa2|ogg)$/i;
const kib = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KiB` : `${(n / 1048576).toFixed(2)} MiB`);

/**
 * The Files & Lua view. `ed()` and `session()` are the editor's; `files()` resolves to the pack's
 * files as the next save writes them (design.lua and runtime.lua among them); `onFixed(design)` is
 * told when a design.lua that didn't read reads again; `onBrokenText()` when its text is edited.
 * The pack's own scripts open in the script editor (scripts.js), whose edits go into the editor's
 * history (`ed().setScript`). Call `changed()` after every change, `render()` to draw.
 */
export function createFilesView({ $, el, ed, session, files, onFixed, onBrokenText, look = () => null }) {
  let selected = null;
  let msg = { text: "", ok: true };
  let last = []; // the files as last drawn
  const listeners = new Set();
  const flushers = new Set();

  // Only scripts that are text open in the script editor; one that isn't is left as it is.
  const editable = (path) => isOwnScript(path) && !!session() && path in ed().scripts;

  // The script editor works on the pack's own scripts in the editor's history.
  initScripts({
    files: () => (session() ? Object.entries(ed().scripts).map(([path, text]) => ({ path, data: enc.encode(text) })) : []),
    putFile: (path, data) => ed().setScript(path, keepBom.decode(data)),
    onChange: (fn) => listeners.add(fn),
    beforeBuild: (fn) => flushers.add(fn),
    // A path the pack holds as a file that isn't text: New script must not replace it.
    unreadable: (path) => last.some((f) => f.path === path) && !editable(path),
    // The script the editor opened (New script, the picker): the tree and heading follow it.
    opened: (path) => { if (selected !== path) { selected = path; render(); } },
    say: (text) => { msg = { text, ok: false }; render(); },
  });

  function changed() { for (const fn of listeners) fn(); }
  /** Saves what's typed in the script editor into the editor (before a save or download). */
  function flush() { for (const fn of flushers) fn(); }

  function select(path) {
    selected = path;
    if (editable(path)) {
      const pick = $("script-file");
      pick.value = path;
      pick.fire ? pick.fire("change") : pick.dispatchEvent(new Event("change"));
    }
    render();
  }

  async function render() {
    if (!session()) return;
    last = await files();
    const broken = session().broken;
    if (!selected || !last.some((f) => f.path === selected)) {
      selected = !broken && editable(MAIN_PATH) ? MAIN_PATH : DESIGN_PATH;
      if (editable(selected)) return select(selected);
    }
    renderTree();
    renderFile();
    renderTurn();
    $("f-msg").textContent = msg.text;
    $("f-msg").className = `c2-msg${msg.ok ? " ok" : " err"}`;
  }

  function renderTree() {
    $("f-tree").replaceChildren(...fileTree(last).map(({ folder, files: list }) => el("div", { class: "c2-fgroup" },
      el("h3", { class: "c2-lgroup c2-mono", textContent: folder || "(the pack's top folder)" }),
      el("ul", { class: "c2-frows" }, ...list.map((f) => el("li", {},
        el("button", {
          type: "button", class: `c2-frow${f.path === selected ? " sel" : ""}`, "aria-pressed": String(f.path === selected),
          "aria-label": `${f.path}, ${f.owner.tag}`, onclick: () => select(f.path),
        },
        el("span", { class: "c2-mono c2-fname", textContent: f.name }),
        el("span", { class: `c2-tag c2-tag-${f.owner.tag === "yours" ? "yours" : f.path === DESIGN_PATH ? "design" : "runtime"}`, textContent: f.owner.tag }),
        el("span", { class: "muted c2-fsize", textContent: kib(f.size) }))))))));
  }

  function renderFile() {
    const f = last.find((x) => x.path === selected);
    const owner = ownerOf(selected, dec.decode(last.find((x) => x.path === RUNTIME_PATH)?.data ?? new Uint8Array()));
    $("f-head").replaceChildren(
      el("h2", { class: "c2-fpath c2-mono", textContent: selected }),
      el("p", { class: "c2-note" }, el("span", { class: "c2-tag", textContent: owner.tag }), " ", owner.note));
    const script = editable(selected);
    $("f-script").hidden = !script;
    $("f-show").hidden = script;
    if (script) return;
    const broken = session().broken;
    if (selected === DESIGN_PATH && broken) return $("f-show").replaceChildren(...brokenDesign(broken));
    if (selected === DESIGN_PATH) return $("f-show").replaceChildren(designNotes());
    if (!f) return $("f-show").replaceChildren();
    if (IMAGE.test(selected)) return $("f-show").replaceChildren(el("p", { class: "c2-note", textContent: `An image, ${kib(f.size)}. Layers draw it with an Image element; Assets lists it.` }));
    if (SOUND.test(selected)) return $("f-show").replaceChildren(el("p", { class: "c2-note", textContent: `A sound, ${kib(f.size)}. A rule's Sound or Music action plays it.` }));
    let text = null;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(f.data); } catch { /* not text */ }
    if (text === null) return $("f-show").replaceChildren(el("p", { class: "c2-note", textContent: isOwnScript(selected)
      ? `${kib(f.size)}, not text the creator can read (UTF-8). It stays in the pack as it is: the creator won't open it, add to it or replace it.`
      : `${kib(f.size)}, not text.` }));
    $("f-show").replaceChildren(el("pre", { class: "c2-code", tabIndex: 0, "aria-label": `${selected}, read only`, textContent: text }));
  }

  // design.lua as the next save writes it, each line with its note.
  function designNotes() {
    return el("ol", { class: "c2-dlines", "aria-label": "design.lua, line by line" },
      ...lineNotes(withPack(ed().design, session()?.packId)).map((l) => el("li", { class: "c2-dline" },
        el("span", { class: "c2-dn muted", textContent: String(l.n) }),
        el("code", { class: "c2-dcode", textContent: l.text }),
        el("span", { class: "c2-dnote", textContent: l.note }))));
  }

  // A design.lua that doesn't read: the line named, the text to put right, and a way back in.
  function brokenDesign(broken) {
    const area = el("textarea", { class: "c2-in c2-mono c2-dtext", value: broken.text, spellcheck: false, wrap: "off",
      autocomplete: "off", "aria-label": "design.lua text", rows: 24 });
    const problem = el("p", { class: "c2-msg err", role: "alert" });
    const at = el("pre", { class: "c2-code c2-dbad", "aria-label": "The line it can't read" });
    const say = (b) => {
      problem.textContent = `${DESIGN_PATH} line ${b.line} can't be read: ${b.message}`;
      at.textContent = `${b.line} | ${lineOf(b.text, b.line)}`;
    };
    say(broken);
    area.addEventListener("input", () => { broken.text = area.value; broken.edited = true; onBrokenText(); });
    const retry = el("button", { type: "button", class: "btn btn-primary btn-sm", textContent: "Open the design" });
    retry.addEventListener("click", () => {
      const read = readDesign(area.value);
      if (read.ok) { msg = { text: "The design reads again: Design and When are open.", ok: true }; onFixed(read.design); return; }
      Object.assign(broken, { line: read.line, message: read.message, text: area.value });
      say(broken);
    });
    return [
      problem, at,
      el("p", { class: "c2-note", textContent: "Put that line right here, then open the design. Until then Design and When wait; the rest of the pack is here as files, and Download keeps design.lua as it is." }),
      area, el("p", {}, retry),
    ];
  }

  function renderTurn() {
    if (session().broken) return $("f-turn").replaceChildren(el("p", { class: "c2-note", textContent: "Open the design first." }));
    $("f-turn").replaceChildren(...GROUPS.filter((g) => !g.later).map((g) => {
      const main = mainState(last, ed().scripts);
      const t = turnLayer(ed().design, g.id, main, ed().scripts);
      const empty = !!t.empty;
      const b = el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Turn into Lua",
        disabled: !t.ok, "aria-label": `Turn the ${g.label} layer into Lua` });
      b.addEventListener("click", () => {
        // main.lua as it is now, with anything typed in the script editor saved into it first.
        flush();
        const r = turnIntoLua(ed(), g.id, mainState(last, ed().scripts), look());
        msg = r.ok
          ? { text: `The ${g.label} layer is Lua now, in ${MAIN_PATH} after the line that loads the design (${r.ids.length} element${r.ids.length === 1 ? "" : "s"}). Undo puts it back.`, ok: true }
          : { text: r.why, ok: false };
        if (r.ok) select(MAIN_PATH);
        else render();
      });
      return el("div", { class: "c2-turn" },
        el("p", { class: "c2-turnrow" }, el("strong", { textContent: g.label }), ...(empty ? [] : [" ", b])),
        ...(empty || t.ok ? [] : [el("p", { class: "c2-note", textContent: t.why }),
          ...(t.blocked.length ? [el("ul", { class: "c2-blocked" }, ...t.blocked.map((x) => el("li", { textContent: `“${x.id}”: ${x.why}` })))] : [])]),
        ...(empty ? [el("p", { class: "c2-note", textContent: "Nothing in it." })] : []));
    }));
  }

  return { render, changed, flush, select, get selected() { return selected; }, say(text, ok = true) { msg = { text, ok }; } };
}
