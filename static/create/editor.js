// The design editor's model: a design (the table in scripts/designer/design.lua) and the edits the
// page makes to it, with undo and redo. No DOM here, so every edit is tested in node. The page
// (editor-page.js) draws it and writes the design back through design.js after each change.

import { RUNTIME_VERSION, isPanelGroup, panelName, panelNameOf, panelProblems } from "./design.js";
export { MAX_PANELS, panelName, panelNameOf, panelProblems } from "./design.js";
import { hasBindings, BIND_RUNTIME } from "./bind.js";

/**
 * The oldest runtime that draws everything `design` uses, or null when any does: a group shown one
 * at a time needs 1.3.0, a burst or sound at the nearest flag 1.4.0, a text's outline, shadow or
 * shake 1.5.1 (1.5.0 cut a long key inside a character), a value from the pack's look 1.7.0, a
 * group the player can move 1.8.0, a feed or a token naming the kill 1.9.0, and a rule or a state
 * that tests the look or a burst at a feed 1.10.0 (1.9.0 lost a burst fired before the feed's first
 * draw), name effects 1.11.0, and a rule counting my kills in a row 1.11.1 (entering an arena
 * ends the count there, as the pack creator's help says; 1.11.0 counted on across arenas), as does
 * the pack's own Lua asking the runtime for that count (`design.chain('kill.mine', secs)`), in
 * `scripts` (path -> text, the pack's own scripts), and a text showing the game mode's clock
 * ({game.clock}), in the design or the pack's own Lua, 1.12.0.
 */
export function runtimeNeeded(design, scripts = {}) {
  if (usesGameClock(design) || scriptsShowGameClock(scripts)) return "1.12.0";
  if (chainsMyKills(design) || scriptsChainMyKills(scripts)) return "1.11.1";
  if (Array.isArray(design.name_effects) && design.name_effects.length) return "1.11.0";
  if (usesLookTest(design) || burstsAtFeed(design)) return "1.10.0";
  if (usesFeedOrEvent(design)) return "1.9.0";
  if ((design.elements || []).some(isPanelGroup)) return "1.8.0";
  if (hasBindings(design)) return BIND_RUNTIME;
  if ((design.elements || []).some((e) => e.outline || e.shadow || e.shake)) return "1.5.1";
  const actions = (design.rules || []).flatMap((r) => r.actions || []);
  if (actions.some((a) => a.place === "flag" || a.spec?.at === "flag")) return "1.4.0";
  if ((design.elements || []).some((e) => e.one_at_a_time)) return "1.3.0";
  return null;
}

/** Whether a text shows the game mode's clock: {game.clock}, with or without a format. */
export const GAME_CLOCK = /\{game\.clock(?::[A-Za-z]*)?\}/;
// A text the runtime fills, as written in the design: an element's own (or a look-bound text's
// default), a feed line's parts, a Set's new text or a show's vars. (A panel's title fills only
// the look's own tokens; a Set's colour or opacity isn't a text.) The look's settings add none: a
// look text with braces other than its own tokens ({team}, {player}, {score}) is refused, by look.js
// here and by the client for the pack's default and any value a zone sets (pack-format), so the
// runtime never fills one.
export function designTexts(design) {
  const out = [];
  const add = (v) => {
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object" && typeof v.default === "string") out.push(v.default);
  };
  // A hand-written design.lua may hold anything: a list with named keys, or an entry that isn't a table.
  const list = (v) => (Array.isArray(v) ? v : []);
  for (const e of list(design?.elements)) {
    add(e?.text);
    out.push(...feedTexts(e));
  }
  for (const r of list(design?.rules)) for (const a of list(r?.actions)) {
    if (a?.act === "set" && a.counter == null && a.field === "text") add(a.value);
    if (a?.act === "show" && a.vars && typeof a.vars === "object") Object.values(a.vars).forEach(add);
  }
  return out;
}
// A text showing the game mode's clock (runtime 1.12.0), in the design or in the pack's own Lua (a
// layer turned into Lua fills its text with design.fill).
const usesGameClock = (design) => designTexts(design).some((t) => GAME_CLOCK.test(t));
const scriptsShowGameClock = (scripts) => Object.values(scripts || {}).some((text) => typeof text === "string" && GAME_CLOCK.test(text));

// A rule that counts my kills in a row (`within` on "I make a kill"): 1.11.1 ends the count on
// entering an arena, as my death ends it.
const chainsMyKills = (design) => (design.rules || []).some((r) => r.when === "kill.mine" && typeof r.within === "number" && r.within > 0);
// The pack's own Lua reading that count from the runtime: design.chain('kill.mine', secs).
const CHAIN_MY_KILLS = /\bdesign\s*\.\s*chain\s*\(\s*(['"])kill\.mine\1/;
const scriptsChainMyKills = (scripts) => Object.values(scripts || {}).some((text) => typeof text === "string" && CHAIN_MY_KILLS.test(text));
/** Whether the design counts my kills in a row, in its rules or its own Lua (what 1.11.1 changed). */
export const countsMyKillsInARow = (design, scripts = {}) => chainsMyKills(design) || scriptsChainMyKills(scripts);

/** The tokens that name the kill that showed an element (runtime 1.9.0), as {event.<name>}. */
export const EVENT_TOKENS = ["killer.name", "killer.freq", "killer.ship", "killed.name", "killed.freq", "killed.ship", "bounty", "flags"];
/** Every {event.…} token in a text, by its name: "killer.name". */
export const eventTokensIn = (text) => (typeof text === "string" ? [...text.matchAll(/\{event\.([\w.-]*)(?::[A-Za-z]*)?\}/g)].map((m) => m[1]) : []);
/** The texts of a feed's line parts. */
export const feedTexts = (e) => (Array.isArray(e?.feed?.line) ? e.feed.line : []).map((p) => p?.text).filter((t) => typeof t === "string");
// A feed (runtime 1.9.0), or a text or a show's vars naming the kill that showed it.
function usesFeedOrEvent(design) {
  const els = design.elements || [];
  if (els.some((e) => e.kind === "feed" || eventTokensIn(e.text).length)) return true;
  // A show's vars, or a Set's new text (filled, as the element's own, from the kill that showed it).
  return (design.rules || []).some((r) => (r.actions || []).some((a) => eventTokensIn(a.value).length
    || (a.act === "show" && a.vars && typeof a.vars === "object" && Object.values(a.vars).some((v) => eventTokensIn(v).length))));
}

// A rule's or an element state's test that names a look setting (runtime 1.10.0).
const usesLookTest = (design) => (design.rules || []).some((r) => r.cond && r.cond.look !== undefined)
  || (design.elements || []).some((e) => Array.isArray(e.states) && e.states.some((st) => st?.test?.look !== undefined));
// A burst a rule aims at a feed (runtime 1.10.0 keeps it until the feed is first drawn).
function burstsAtFeed(design) {
  const feeds = new Set((design.elements || []).filter((e) => e.kind === "feed").map((e) => `element:${e.id}`));
  return feeds.size > 0 && (design.rules || []).some((r) => (r.actions || []).some((a) => a.act === "burst" && feeds.has(a.spec?.at)));
}

const older = (a, b) => String(a ?? "0").localeCompare(b, "en", { numeric: true }) < 0;

/** Where elements draw, as the Layers column groups them. Ships and Names are made on their own tabs. */
export const GROUPS = [
  { id: "hud", label: "HUD", layer: "hud", note: "Your own screen. Anchored, so it holds on any screen size." },
  { id: "panels", label: "Panels", layer: "hud", note: "Boxes with a title, on your own screen." },
  { id: "world", label: "World", layer: "world", note: "On the map, above ships, in map pixels." },
  { id: "under", label: "Under ships and names", layer: "under", note: "On the map, beneath ships and their names." },
  { id: "ships", label: "Ships", later: "Ship skins are made on the Skins tab." },
  { id: "names", label: "Names", later: "Name effects are made on the Name effects tab." },
];

/** What the tools add, with the values a new element starts with. */
export const KINDS = {
  text: { label: "Text", start: { text: "Text", opts: { color: "#ffffff" } } },
  image: { label: "Image", start: {} }, // no size: it draws at the image's (or frame's) own
  rect: { label: "Shape", start: { w: 160, h: 40, opts: { color: "#ffffff", fill: true, alpha: 0.5 } } },
  line: { label: "Line", start: { x2: 120, y2: 0, opts: { color: "#ffffff" } } },
  panel: { label: "Panel", start: { w: 240, h: 120, title: "Panel" } },
  group: { label: "Group", start: {} },
  // A kill feed (runtime 1.9.0): a rule's Show adds a line, from the kill that ran it.
  feed: { label: "Feed", start: {
    feed: { max: 5, newest: "top", gap: 18, life: 4, fade: 0.5, mine: "#60e070", enemy: "#ff6060",
      line: [{ text: "{event.killer.name}", color: "killer" }, { text: " killed ", color: "feed" }, { text: "{event.killed.name}", color: "killed" }] },
    opts: { color: "#ffffff" }, outline: { color: "#000000", width: 1 } } },
};

export const ANCHORS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"];

export const ID = /^[a-z][a-z0-9_-]{0,31}$/;

/** The Layers group an element belongs to. A child is in its group's. */
export function groupOf(design, e) {
  const byId = new Map(design.elements.map((x) => [x.id, x]));
  let top = e;
  for (let n = 0; top.parent && byId.has(top.parent) && n < 64; n++) top = byId.get(top.parent);
  const layer = top.layer || "hud";
  if (layer === "hud" && top.kind === "panel") return "panels";
  return layer;
}

const clone = (v) => JSON.parse(JSON.stringify(v));

function getPath(obj, path) {
  let o = obj;
  for (const p of path.split(".")) {
    if (o == null || typeof o !== "object") return undefined;
    o = o[p];
  }
  return o;
}

// Sets an element's field: a feed's line part through setLinePart, anything else through setPath.
function setField(e, path, value) {
  const part = /^feed\.line\.([0-2])\.(text|color)$/.exec(path);
  if (part) setLinePart(e, Number(part[1]), part[2], value);
  else setPath(e, path, value);
}

// Sets a feed's line part i's text or colour (the line is a list: setPath would make it a table).
// Parts after the last with text or a colour go, so the design keeps no empty ones at the end.
function setLinePart(e, i, key, value) {
  const feed = e.feed && typeof e.feed === "object" && !Array.isArray(e.feed) ? e.feed : (e.feed = {});
  const line = Array.isArray(feed.line) ? feed.line.map((p) => (p && typeof p === "object" ? { ...p } : {})) : [];
  while (line.length <= i) line.push({ text: "" });
  if (value === undefined) delete line[i][key]; else line[i][key] = value;
  if (key === "text" && value === undefined) line[i].text = "";
  while (line.length && !line.at(-1).text && !line.at(-1).color) line.pop();
  if (line.length) feed.line = line; else delete feed.line;
}

// Sets obj.a.b.c, making tables on the way; undefined (or "" / null) removes it, and a table left
// empty by that is removed too, so the design keeps no `opts = {}`.
function setPath(obj, path, value) {
  const parts = path.split(".");
  const chain = [obj];
  let o = obj;
  for (const p of parts.slice(0, -1)) {
    if (o[p] == null || typeof o[p] !== "object" || Array.isArray(o[p])) {
      if (value === undefined) return;
      o[p] = {};
    }
    o = o[p];
    chain.push(o);
  }
  const last = parts[parts.length - 1];
  if (value === undefined) delete o[last];
  else o[last] = value;
  for (let i = parts.length - 1; i > 0; i--) {
    if (Object.keys(chain[i]).length) break;
    delete chain[i - 1][parts[i - 1]];
  }
}

/** Every element id a rule or another element points at, so a rename or removal can follow it. */
function forEachReference(design, fn) {
  for (const e of design.elements) if (e.parent) fn(e, "parent");
  for (const r of design.rules || []) {
    for (const a of r.actions || []) {
      if (a.target) fn(a, "target");
      if (typeof a.place === "string" && a.place.startsWith("element:")) fn(a, "place", "element:");
      if (a.spec && typeof a.spec.at === "string" && a.spec.at.startsWith("element:")) fn(a.spec, "at", "element:");
    }
  }
}

/**
 * A number's digits plus `k`, keeping zero padding ("01" + 1 → "02", "09" + 1 → "10"). BigInt, so
 * a long run of digits steps exactly instead of losing precision or turning into "1e+21".
 */
const plus = (digits, k) => (BigInt(digits) + BigInt(k)).toString().padStart(digits.length, "0");

/** `s` with its trailing number stepped by one ("x3" → "x4", "x01" → "x02"), or null when it doesn't end in one. */
export function stepNumber(s) {
  const m = /^(.*?)(\d+)$/.exec(String(s));
  return m ? m[1] + plus(m[2], 1) : null;
}

/**
 * A free id for a copy of `id`: its trailing number stepped ("x3" → "x4", or x5 if x4 is taken),
 * or else "-2", "-3"... added. Kept to 32 characters, the longest id, by shortening the stem; the
 * stem keeps at least its first letter, so a tail too long for that gets "-2"... instead.
 */
export function copyId(id, taken) {
  const m = /^(.*?)(\d+)$/.exec(id);
  for (let k = 1; ; k++) {
    let [stem, tail] = m ? [m[1], plus(m[2], k)] : [id, `-${k + 1}`];
    if (!stem || tail.length > 31) [stem, tail] = [id, `-${k + 1}`];
    const out = stem.slice(0, 32 - tail.length) + tail;
    if (!taken.has(out)) return out;
  }
}

/** A moment with its number stepped (key.F2 → key.F3, every.5 → every.6, counter.round2.end), or as it was. */
function stepMoment(when, counterIds) {
  if (typeof when !== "string") return when; // written by hand: nothing to step
  let m = /^key\.F(\d+)$/.exec(when);
  if (m) return Number(m[1]) < 12 ? `key.F${Number(m[1]) + 1}` : when;
  m = /^every\.(\d+)$/.exec(when);
  if (m) return `every.${plus(m[1], 1).replace(/^0+(?=\d)/, "")}`;
  m = /^counter\.(.+)\.end$/.exec(when);
  if (m) { const c = stepNumber(m[1]); return c && counterIds.has(c) ? `counter.${c}.end` : when; }
  if (!when.includes(".")) return stepNumber(when) ?? when; // a moment from main.lua
  return when;
}

/**
 * An editor for one design. Every change goes through `change`, which keeps the history: `undo`
 * and `redo` step through it. A change with a `merge` key that matches the last one's (typing in
 * one field) joins it, so one undo takes back the whole edit.
 *
 * `scripts` are the pack's own Lua files ({ path: text }), edited in the Files & Lua view. They
 * share the history, so a change to the design and a script together (turning a layer into Lua)
 * is one undo step.
 */
export class Editor {
  constructor(design, { limit = 200, scripts = {} } = {}) {
    this.design = clone(design);
    this.design.elements ??= [];
    this.scripts = { ...scripts };
    this.past = [];
    this.future = [];
    this.limit = limit;
    this.lastMerge = null;
    this.selected = null;
    this.selectedRule = null;
    this.hidden = new Set(); // hidden in the editor only; the design doesn't change
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(kind) { for (const fn of this.listeners) fn(kind); }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  // The history keeps the design and the scripts together.
  snapshot() { return JSON.stringify({ design: this.design, scripts: this.scripts }); }
  restore(s) { ({ design: this.design, scripts: this.scripts } = JSON.parse(s)); }

  /**
   * Changes the design: `fn(draft, scripts)` may change both drafts. One undo step. The design is
   * replaced, never changed in place (as by undo and redo), so a page may cache by the design object.
   */
  change(fn, { merge = null } = {}) {
    const before = this.snapshot();
    const draft = clone(this.design);
    const scripts = { ...this.scripts };
    const result = fn(draft, scripts);
    // A design that starts using what its runtime can't draw moves to this page's runtime, so the
    // pack's scripts/designer/runtime.lua is replaced with it when the pack is saved (editorFiles).
    const need = runtimeNeeded(draft, scripts);
    if (need && older(draft.runtime, need)) draft.runtime = RUNTIME_VERSION;
    if (JSON.stringify({ design: draft, scripts }) === before) return result;
    if (!(merge && merge === this.lastMerge && this.past.length)) {
      this.past.push(before);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.lastMerge = merge;
    this.future = [];
    this.design = draft;
    this.scripts = scripts;
    this.keepSelection();
    this.emit("design");
    return result;
  }

  /** Sets one of the pack's own scripts; typing in it (`merge`) is one undo step. */
  setScript(path, text, merge = `script:${path}`) {
    this.change((_d, s) => { s[path] = text; }, { merge });
  }

  undo() {
    if (!this.past.length) return false;
    this.future.push(this.snapshot());
    this.restore(this.past.pop());
    this.lastMerge = null;
    this.keepSelection();
    this.emit("design");
    return true;
  }

  /**
   * Takes the last undo step back and forgets it, with no Redo: for a step that, all said and done,
   * changed nothing the author asked for (its answers taken back), so no empty step is left. (A
   * state the step pushed off the far end of a full history isn't brought back.)
   */
  dropStep() {
    if (!this.past.length) return false;
    this.restore(this.past.pop());
    this.lastMerge = null;
    this.keepSelection();
    this.emit("design");
    return true;
  }

  redo() {
    if (!this.future.length) return false;
    this.past.push(this.snapshot());
    this.restore(this.future.pop());
    this.lastMerge = null;
    this.keepSelection();
    this.emit("design");
    return true;
  }

  keepSelection() {
    if (this.selected && !this.element(this.selected)) this.selected = null;
    if (this.selectedRule != null && this.selectedRule >= (this.design.rules || []).length)
      this.selectedRule = (this.design.rules || []).length ? this.design.rules.length - 1 : null;
  }

  element(id) { return this.design.elements.find((e) => e.id === id) || null; }

  select(id) {
    this.selected = id && this.element(id) ? id : null;
    this.lastMerge = null;
    this.emit("select");
  }

  /** Layers rows for one group, top of the drawing order first, children under their group. */
  rows(groupId) {
    const els = this.design.elements;
    const out = [];
    const walk = (parent, depth) => {
      const kids = els.filter((e) => (e.parent || null) === parent && (parent || groupOf(this.design, e) === groupId));
      for (const e of [...kids].reverse()) {
        out.push({ element: e, depth, hidden: this.hidden.has(e.id) });
        if (e.kind === "group") walk(e.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  /** A fresh id from a stem: "text", "text2", ... */
  freshId(stem) {
    const base = stem.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[^a-z]+/, "").slice(0, 28) || "element";
    const taken = new Set(this.design.elements.map((e) => e.id));
    // A layer turned into Lua keeps its elements' ids as the keys of its draw calls: a new element
    // with one of them would share a key with a shape the pack's own Lua draws.
    for (const text of Object.values(this.scripts)) {
      for (const m of text.matchAll(/key = '((?:[^'\\]|\\.)*)'/g)) taken.add(m[1].replace(/\\(.)/g, "$1").split("~")[0]);
    }
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(base + n)) return base + n;
  }

  /** Adds an element of `kind` to a group (hud, panels, world or under) and selects it. */
  add(kind, groupId = "hud", parent = null) {
    const k = KINDS[kind];
    const g = GROUPS.find((x) => x.id === groupId);
    if (!k) throw new Error(`there is no "${kind}" element`);
    if (!g || g.later) throw new Error(`elements can't be added to ${g ? g.label : groupId} here`);
    if (groupId === "panels" && kind !== "panel") kind = "panel";
    if (kind === "panel" && g.layer !== "hud") throw new Error("panels draw on the HUD only");
    if (kind === "feed" && g.layer !== "hud") throw new Error("a feed draws on the HUD only");
    // A feed isn't one of a one-at-a-time group's turns: it goes beside the group.
    while (kind === "feed" && parent && this.element(parent)?.one_at_a_time) parent = this.element(parent).parent ?? null;
    const id = this.freshId(kind === "rect" ? "shape" : kind);
    const e = { id, kind, layer: g.layer === "hud" ? undefined : g.layer, ...clone(KINDS[kind].start) };
    if (g.layer === "hud") e.anchor = "center";
    if (g.layer !== "hud") Object.assign(e, { follow: "me" });
    if (parent) {
      e.parent = parent;
      delete e.layer;
      delete e.anchor;
    }
    if (kind === "text") e.text = KINDS.text.label;
    this.change((d) => { d.elements.push(JSON.parse(JSON.stringify(e))); });
    this.select(id);
    return id;
  }

  /** Renames an element and every reference to it. Returns a problem, or null when done. */
  rename(id, to) {
    if (to === id) return null;
    if (!ID.test(to)) return "An id is a lower-case letter, then up to 31 letters, digits, - or _.";
    if (this.element(to)) return `There is already an element called ${to}.`;
    if (!this.element(id)) return `There is no element called ${id}.`;
    const wasSelected = this.selected === id;
    const refused = !!panelProblems(this.design)[id];
    this.change((d) => {
      const e = d.elements.find((x) => x.id === id);
      e.id = to;
      // A panel keeps its name, so the player keeps their place for it; one the client refuses
      // takes the new id's, since renaming is how it's put right.
      // A panel without a name of its own (written by hand) is given the one it had, the old id's.
      if (e.panel && typeof e.panel === "object")
        e.panel = { ...e.panel, name: refused ? panelName(to) : panelNameOf({ id, panel: e.panel }) };
      forEachReference(d, (obj, key, prefix = "") => { if (obj[key] === prefix + id) obj[key] = prefix + to; });
    });
    if (wasSelected) this.selected = to;
    if (this.hidden.delete(id)) this.hidden.add(to);
    this.emit("select");
    return null;
  }

  /**
   * Removes an element, and its children if it's a group. Rule actions that show, hide, set or
   * place at it go too, since they'd point at nothing. Returns how many actions went.
   */
  remove(id) {
    let dropped = 0;
    this.change((d) => {
      const gone = new Set([id]);
      for (let grew = true; grew;) {
        grew = false;
        for (const e of d.elements) if (e.parent && gone.has(e.parent) && !gone.has(e.id)) { gone.add(e.id); grew = true; }
      }
      d.elements = d.elements.filter((e) => !gone.has(e.id));
      const points = (a) => gone.has(a.target) ||
        (typeof a.place === "string" && gone.has(a.place.slice(8)) && a.place.startsWith("element:")) ||
        (a.spec && typeof a.spec.at === "string" && a.spec.at.startsWith("element:") && gone.has(a.spec.at.slice(8)));
      for (const r of d.rules || []) {
        const before = (r.actions || []).length;
        r.actions = (r.actions || []).filter((a) => !points(a));
        dropped += before - r.actions.length;
      }
    });
    for (const h of [...this.hidden]) if (!this.element(h)) this.hidden.delete(h);
    return dropped;
  }

  /**
   * Copies an element with all its fields (a group with its children), just above it in the
   * drawing order, as one undo step, and selects the copy. Ids step their trailing number
   * ("x3" → "x4") or get "-2" (copyId). Returns the copy's id, or null.
   */
  duplicate(id) {
    const e = this.element(id);
    if (!e) return null;
    const els = this.design.elements;
    const inside = new Set([id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const x of els) if (x.parent && inside.has(x.parent) && !inside.has(x.id)) { inside.add(x.id); grew = true; }
    }
    const taken = new Set(els.map((x) => x.id));
    const ids = new Map();
    for (const x of els) if (inside.has(x.id)) { const n = copyId(x.id, taken); taken.add(n); ids.set(x.id, n); }
    this.change((d) => {
      const last = Math.max(...d.elements.map((x, k) => (inside.has(x.id) ? k : -1)));
      const copies = d.elements.filter((x) => inside.has(x.id)).map((x) => {
        const c = clone(x);
        c.id = ids.get(x.id);
        if (x.id !== id) c.parent = ids.get(x.parent);
        if (c.panel && typeof c.panel === "object") c.panel = { ...c.panel, name: panelName(c.id) };
        return c;
      });
      d.elements.splice(last + 1, 0, ...copies);
    });
    this.select(ids.get(id));
    return ids.get(id);
  }

  /**
   * Moves an element one step in the drawing order among its siblings (the same group and
   * parent). "up" draws it later, on top of the next one. Returns whether it moved.
   */
  move(id, dir) {
    const e = this.element(id);
    if (!e) return false;
    const group = groupOf(this.design, e);
    const sibling = (x) => (x.parent || null) === (e.parent || null) && (e.parent || groupOf(this.design, x) === group);
    const idx = this.design.elements.findIndex((x) => x.id === id);
    const step = dir === "up" ? 1 : -1;
    let j = idx + step;
    while (j >= 0 && j < this.design.elements.length && !sibling(this.design.elements[j])) j += step;
    if (j < 0 || j >= this.design.elements.length) return false;
    this.change((d) => {
      const [it] = d.elements.splice(idx, 1);
      d.elements.splice(j, 0, it);
    });
    return true;
  }

  /** Puts an element in a new group at its place, so the two move together. Returns the group's id. */
  group(id) {
    const e = this.element(id);
    if (!e) return null;
    const gid = this.freshId("group");
    this.change((d) => {
      const at = d.elements.findIndex((x) => x.id === id);
      const el = d.elements[at];
      const g = { id: gid, kind: "group" };
      if (el.parent) g.parent = el.parent;
      else {
        if (el.layer) g.layer = el.layer;
        if (el.anchor) g.anchor = el.anchor;
      }
      if (el.x) g.x = el.x;
      if (el.y) g.y = el.y;
      if (el.visible) { g.visible = el.visible; delete el.visible; }
      // A group the player moves stays movable: its panel goes to the group that now holds it.
      if (el.panel && !el.parent) { g.panel = { ...el.panel, name: panelNameOf(el) }; delete el.panel; }
      el.parent = gid;
      // `follow` stays on the element: the runtime reads it on each shape, not on its group.
      for (const k of ["layer", "anchor", "x", "y"]) delete el[k];
      if (el.kind === "line") { el.x2 = (el.x2 || 0) - (g.x || 0); el.y2 = (el.y2 || 0) - (g.y || 0); }
      d.elements.splice(at, 0, g);
    });
    this.select(gid);
    return gid;
  }

  /**
   * Takes a group's children out to where they were, and removes the group. Returns a problem, or
   * null when done: a group shown by a rule can't be taken apart while a child is also shown by a
   * rule of its own, since one element can't wait for both; nor a group shown while a look setting
   * has a value, around a child with a "Shown while" of its own.
   */
  ungroup(gid) {
    const g = this.element(gid);
    if (!g || g.kind !== "group") return `${gid} isn't a group.`;
    if (g.visible && this.design.elements.some((c) => c.parent === gid && c.visible))
      return `${gid} and something in it are each shown by a rule; ungrouping would lose one of them.`;
    if (g.shown_if && this.design.elements.some((c) => c.parent === gid && c.shown_if))
      return `${gid} and something in it each have their own "Shown while"; ungrouping would lose one of them.`;
    if (isPanelGroup(g))
      return `The player can move ${gid}: switch "Player moves it" off first, as ungrouping would lose its panel and the player's place for it.`;
    this.change((d) => {
      const grp = d.elements.find((x) => x.id === gid);
      for (const c of d.elements) {
        if (c.parent !== gid) continue;
        if (grp.parent) c.parent = grp.parent;
        else {
          delete c.parent;
          for (const k of ["layer", "anchor"]) if (grp[k]) c[k] = grp[k];
        }
        if (grp.x) c.x = (c.x || 0) + grp.x;
        if (grp.y) c.y = (c.y || 0) + grp.y;
        if (c.kind === "line") { c.x2 = (c.x2 || 0) + (grp.x || 0); c.y2 = (c.y2 || 0) + (grp.y || 0); }
        if (grp.visible) c.visible = grp.visible;
        if (grp.shown_if) c.shown_if = clone(grp.shown_if);
      }
      d.elements = d.elements.filter((x) => x.id !== gid);
    });
    return null;
  }

  /** A field of an element: "x", "text", "opts.alpha", "opts.pulse.rate". */
  get(id, path) { const e = this.element(id); return e ? getPath(e, path) : undefined; }

  /** Sets several fields of an element at once, { path: value }, in one undo step. */
  setFields(id, fields) {
    this.change((d) => {
      const e = d.elements.find((x) => x.id === id);
      if (!e) return;
      for (const [path, value] of Object.entries(fields)) setField(e, path, value === null || value === "" ? undefined : value);
    });
  }

  /** Sets a field (undefined, null or "" removes it). Typing in one field is one undo step. */
  set(id, path, value) {
    if (value === null || value === "") value = undefined;
    this.change((d) => {
      const e = d.elements.find((x) => x.id === id);
      if (!e) return;
      setField(e, path, value);
    }, { merge: `${id}:${path}` });
  }

  toggleHidden(id) {
    if (this.hidden.has(id)) this.hidden.delete(id); else this.hidden.add(id);
    this.emit("select");
  }

  // Rules (the When tab) ------------------------------------------------------------------

  get rules() { return this.design.rules || []; }
  get counters() { return this.design.counters || []; }

  /** The When tab's selected rule, by its place in the list, or null. */
  selectRule(i) {
    this.selectedRule = Number.isInteger(i) && i >= 0 && i < this.rules.length ? i : null;
    this.lastMerge = null;
    this.emit("select");
  }

  /** Adds a rule at the end and selects it. Returns its place. */
  addRule(rule) {
    this.change((d) => { (d.rules ??= []).push(clone(rule)); });
    this.selectRule(this.rules.length - 1);
    return this.selectedRule;
  }

  removeRule(i) {
    this.change((d) => {
      d.rules.splice(i, 1);
      if (!d.rules.length) delete d.rules;
    });
    this.selectRule(Math.min(i, this.rules.length - 1));
  }

  /**
   * Copies rule `i` (moment, conditions and actions) just below it, as one undo step, and selects
   * the copy. With `step`, each element and counter it names that ends in a number steps on
   * ("t2" → "t3", "x3" → "x4") when the stepped one exists, and so does a moment's number
   * (key.F2, every.5, a counter's end, a moment from main.lua). Returns the copy's place.
   */
  duplicateRule(i, { step = false } = {}) {
    const r = this.rules[i];
    if (!r) return null;
    const copy = clone(r);
    copy.id = copyId(r.id ?? `r${i + 1}`, new Set(this.rules.map((x) => x.id)));
    if (step) {
      const elementIds = new Set(this.design.elements.map((e) => e.id));
      const counterIds = new Set(this.counters.map((c) => c.id));
      const stepIn = (have, v) => { const n = typeof v === "string" ? stepNumber(v) : null; return n && have.has(n) ? n : v; };
      const stepAt = (v) => (typeof v === "string" && v.startsWith("element:") ? `element:${stepIn(elementIds, v.slice(8))}` : v);
      copy.when = stepMoment(copy.when, counterIds);
      if (copy.cond?.counter) copy.cond.counter = stepIn(counterIds, copy.cond.counter);
      for (const a of copy.actions || []) {
        if (a.target) a.target = stepIn(elementIds, a.target);
        if (a.counter) a.counter = stepIn(counterIds, a.counter);
        if (a.place) a.place = stepAt(a.place);
        if (a.spec?.at) a.spec.at = stepAt(a.spec.at);
      }
    }
    this.change((d) => { d.rules.splice(i + 1, 0, copy); });
    this.selectRule(i + 1);
    return i + 1;
  }

  /** Moves a rule up (earlier: it runs first on a shared moment) or down. Returns whether it moved. */
  moveRule(i, dir) {
    const j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= this.rules.length) return false;
    this.change((d) => { const [r] = d.rules.splice(i, 1); d.rules.splice(j, 0, r); });
    this.selectRule(j);
    return true;
  }

  /** Sets a field of a rule: "when", "title", "cond.contains". Typing in one is one undo step.
   *  A field cleared goes, but a rule's when stays, as '': every rule has one (the runtime files
   *  rules by it), and the rule's problems ask for a name. */
  setRule(i, path, value) {
    if (value === null || (value === "" && path !== "when")) value = undefined;
    this.change((d) => { if (d.rules?.[i]) setPath(d.rules[i], path, value); }, { merge: `rule:${i}:${path}` });
  }

  /** Changes a rule's moment and its conditions together, as one undo step. */
  setMoment(i, when, cond) {
    this.change((d) => {
      const r = d.rules?.[i];
      if (!r) return;
      r.when = when;
      delete r.within; // a new moment starts counting each time, not in a row
      if (cond && Object.keys(cond).length) r.cond = clone(cond); else delete r.cond;
    });
  }

  /** Replaces a rule's conditions (an empty table removes them). */
  setCond(i, cond) {
    const c = Object.fromEntries(Object.entries(cond || {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));
    this.change((d) => {
      const r = d.rules?.[i];
      if (!r) return;
      if (Object.keys(c).length) r.cond = c; else delete r.cond;
    });
  }

  addAction(i, action) {
    this.change((d) => { const r = d.rules?.[i]; if (r) (r.actions ??= []).push(clone(action)); });
  }

  removeAction(i, j) {
    this.change((d) => { d.rules?.[i]?.actions?.splice(j, 1); });
  }

  moveAction(i, j, dir) {
    const acts = this.rules[i]?.actions || [];
    const k = dir === "up" ? j - 1 : j + 1;
    if (k < 0 || k >= acts.length) return false;
    this.change((d) => { const a = d.rules[i].actions; const [x] = a.splice(j, 1); a.splice(k, 0, x); });
    return true;
  }

  /** Sets a field of an action: "target", "volume", "spec.count", "spec.at". */
  setAction(i, j, path, value) {
    if (value === null || value === "") value = undefined;
    this.change((d) => { const a = d.rules?.[i]?.actions?.[j]; if (a) setPath(a, path, value); }, { merge: `action:${i}:${j}:${path}` });
  }

  /** Replaces an action whole (a new kind of action in its row). */
  replaceAction(i, j, action) {
    this.change((d) => { const r = d.rules?.[i]; if (r?.actions?.[j]) r.actions[j] = clone(action); });
  }

  // Counters ------------------------------------------------------------------------------

  counter(id) { return this.counters.find((c) => c.id === id) || null; }

  /** Adds a counter (a two-minute countdown to start from) and returns its id. */
  addCounter(stem = "timer") {
    const taken = new Set(this.counters.map((c) => c.id));
    let id = stem;
    for (let n = 2; taken.has(id); n++) id = stem + n;
    this.change((d) => { (d.counters ??= []).push({ id, from: 120, step: -1, every: 1, stop_at: 0 }); });
    return id;
  }

  setCounter(id, path, value) {
    if (value === null || value === "") value = undefined;
    this.change((d) => { const c = d.counters?.find((x) => x.id === id); if (c) setPath(c, path, value); }, { merge: `counter:${id}:${path}` });
  }

  /** Renames a counter and every rule and text that uses it. Returns a problem, or null when done. */
  renameCounter(id, to) {
    if (to === id) return null;
    if (!ID.test(to)) return "A counter's name is a lower-case letter, then up to 31 letters, digits, - or _.";
    if (this.counter(to)) return `There is already a counter called ${to}.`;
    if (!this.counter(id)) return `There is no counter called ${id}.`;
    const token = new RegExp(`\\{counter\\.${id.replace(/[-]/g, "\\-")}(?=[:}])`, "g");
    this.change((d) => {
      d.counters.find((c) => c.id === id).id = to;
      for (const r of d.rules || []) {
        if (r.when === `counter.${id}.end`) r.when = `counter.${to}.end`;
        if (r.cond?.counter === id) r.cond.counter = to;
        for (const a of r.actions || []) {
          if (a.counter === id) a.counter = to;
          if (typeof a.value === "string") a.value = a.value.replace(token, `{counter.${to}`);
          for (const [k, v] of Object.entries(a.vars || {})) if (typeof v === "string") a.vars[k] = v.replace(token, `{counter.${to}`);
        }
      }
      for (const e of d.elements) {
        if (typeof e.text === "string") e.text = e.text.replace(token, `{counter.${to}`);
        for (const st of e.states || []) if (st.test?.counter === id) st.test.counter = to;
      }
    });
    return null;
  }

  /**
   * What uses a counter: rules (its end, a condition or an action) by number from 1, and elements
   * whose look changes with it (a state's test) by id.
   */
  counterUses(id) {
    const rules = [];
    this.rules.forEach((r, i) => {
      if (r.when === `counter.${id}.end` || r.cond?.counter === id || (r.actions || []).some((a) => a.counter === id)) rules.push(i + 1);
    });
    const elements = this.design.elements.filter((e) => (e.states || []).some((st) => st.test?.counter === id)).map((e) => e.id);
    return { rules, elements };
  }

  /** The rules (by number from 1) that play a pack sound, as a sound or as the music. */
  soundUses(path) {
    const rules = [];
    // A sound bound to a variant set plays its default variant's file when the look has no other.
    this.rules.forEach((r, i) => { if ((r.actions || []).some((a) => (a.act === "sound" || a.act === "music") && (a.asset === path || a.asset?.default === path))) rules.push(i + 1); });
    return rules;
  }

  /** Why a sound can't leave the pack (a rule plays it), or null when it can. Changes nothing. */
  soundRemoveProblem(path) {
    const rules = this.soundUses(path);
    if (!rules.length) return null;
    return `${path.replace(/^sounds\//, "")} is played by rule${rules.length > 1 ? "s" : ""} ${rules.join(", ")}: change ${rules.length > 1 ? "them" : "it"} first.`;
  }

  /** Removes a counter, unless a rule uses it: then returns which, and changes nothing. */
  removeCounter(id) {
    const { rules, elements } = this.counterUses(id);
    const users = [...(rules.length ? [`rule${rules.length > 1 ? "s" : ""} ${rules.join(", ")}`] : []),
      ...(elements.length ? [`the look of ${elements.join(", ")}`] : [])];
    if (users.length) return `${id} is used by ${users.join(" and ")}: change ${rules.length + elements.length > 1 ? "them" : "it"} first.`;
    this.change((d) => {
      d.counters = (d.counters || []).filter((c) => c.id !== id);
      if (!d.counters.length) delete d.counters;
    });
    return null;
  }
}
