// Files & Lua, the design editor's third tab (/create/2/): every file of the pack with who owns it,
// the pack's own scripts in the script editor (scripts.js), design.lua with a plain note on each
// line, and "Turn into Lua", which writes a layer of the design as plain Pack API 2 calls in
// scripts/main.lua and takes it out of the design. A design.lua that no longer reads opens here
// too, with the line it can't read named, so it can be put right.
//
// Down to the DOM section the functions are pure, for node tests. Pack text only ever goes into
// textContent.

import { designLines, luaValue, DESIGN_PATH, RUNTIME_PATH, MAIN_PATH, MAIN_LUA_STUB } from "./design.js";
import { GROUPS, KINDS, groupOf } from "./editor.js";
import { fieldByKey } from "./help.js";
import { ACTIONS, actionKind, ruleTitle } from "./rules.js";

const dec = new TextDecoder();
const enc = new TextEncoder();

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
    try { out[f.path] = new TextDecoder("utf-8", { fatal: true }).decode(f.data); } catch { /* not text: left as a file */ }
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
// A token the runtime fills in ({me.kills}, {counter.t:clock}), as its fill() finds them.
const TOKEN = /\{[A-Za-z0-9_.-]+:?[A-Za-z]*\}/;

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

/** Why an element can't be written as plain Lua that draws the same, or null when it can. */
function lockedBy(design, e, actedOn) {
  const parent = design.elements.find((p) => p.id === e.parent);
  if (e.visible === "shown" || parent?.one_at_a_time) return "a rule shows it";
  if (e.one_at_a_time) return "it shows one child at a time, by rules";
  if (e.states?.length) return "its look changes with a test";
  if (e.kind === "text" && typeof e.text === "string" && TOKEN.test(e.text)) return "its text fills in as the game goes";
  if (e.shake) return "it shakes on the design's clock";
  if (e.follow === "me") return "it follows your ship";
  if (actedOn.has(e.id)) return "a rule acts on it";
  return null;
}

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
 * When an element can't be drawn the same by plain Lua (a rule shows it or acts on it, its text
 * fills in, it shakes, ...), `blocked` names it and why, and nothing is written.
 */
export function turnLayer(design, groupId) {
  const group = GROUPS.find((g) => g.id === groupId);
  if (!group || group.later) return { ok: false, why: "This layer isn't made in the designer." };
  const els = design.elements;
  // As the runtime draws them: top-level elements, each with its children (one whose group is
  // missing is never drawn, so it stays as it is).
  const tops = els.filter((e) => !e.parent && groupOf(design, e) === groupId);
  if (!tops.length) return { ok: false, why: `The ${group.label} layer has nothing in it.`, blocked: [] };
  const kids = (id) => els.filter((c) => c.parent === id);
  const all = [];
  const walk = (e) => { all.push(e); for (const c of kids(e.id)) walk(c); };
  tops.forEach(walk);
  const actedOn = new Set();
  const at = (x) => (typeof x === "string" && x.startsWith("element:") ? x.slice(8) : null);
  for (const r of design.rules || []) {
    for (const a of r.actions || []) for (const id of [a.target, at(a.place), at(a.spec?.at)]) if (id) actedOn.add(id);
  }
  const blocked = all.map((e) => ({ id: e.id, why: lockedBy(design, e, actedOn) })).filter((b) => b.why);
  if (blocked.length) return { ok: false, blocked, why: `${blocked.length === 1 ? "One element" : `${blocked.length} elements`} can't be drawn the same by plain Lua.` };

  // Every element is always drawn, so the runtime's caps are known now: with all of them keyed and
  // every copy drawn, the Lua below draws exactly what the runtime did.
  const shapes = all.filter((e) => e.kind !== "group");
  const copies = shapes.reduce((n, e) => n + (e.kind === "text" ? textCopies(e.outline, e.shadow, typeof e.opts?.scale === "number" ? e.opts.scale : 1).length : 0), 0);
  if (shapes.length + copies > MAX_CALLS || all.length + copies > MAX_KEYED)
    return { ok: false, blocked: [], why: `The ${group.label} layer is too big to write out: ${shapes.length + copies} draws and ${all.length + copies} keyed shapes, past the runtime's 990 and 250.` };

  const layer = group.layer;
  const [hook, ctx] = HOOK[layer];
  const body = [];
  let needsLine = false;
  const draw = (e, baseX, baseY, fx, fy, pad) => {
    const x = plus(baseX, e.x), y = plus(baseY, e.y);
    if (e.kind === "group") {
      body.push(`${pad}-- group ${e.id}`);
      for (const c of kids(e.id)) draw(c, x, y, fx, fy, pad);
      return;
    }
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
  const pad = "    ";
  for (const e of tops) {
    if (layer === "hud") {
      const [fx, fy] = ANCHOR_AT[e.anchor || "top-left"] ?? ANCHOR_AT["top-left"];
      draw(e, fx === 0 ? "0" : fx === 1 ? "W" : `${num(fx)} * W`, fy === 0 ? "0" : fy === 1 ? "H" : `${num(fy)} * H`, fx, fy, pad);
    } else draw(e, "0", "0", 0, 0, pad);
  }
  const ids = all.map((e) => e.id);
  const lines = [
    "",
    `-- ${group.label} layer, turned into Lua by the pack creator (${ids.length} element${ids.length === 1 ? "" : "s"}: ${ids.join(", ")}).`,
    `-- It's yours now: the creator won't change it, and design.show, hide and set no longer reach these.`,
    `-- It draws beneath what's left of the design's ${group.layer === "hud" ? "HUD" : group.layer} layer.`,
    "do",
    `  local design_${hook} = ${hook}`,
    `  function ${hook}(${ctx})`,
  ];
  if (layer === "hud") lines.push(`    local W, H = ${ctx}.width, ${ctx}.height`);
  if (needsLine) {
    lines.push(
      `    -- A grid font's line height, as the runtime finds it: a sixth of the sheet, scaled.`,
      `    local function line(font, scale)`,
      `      if not ${ctx}.image_size then return 16 end`,
      `      local _, ih = ${ctx}.image_size(font)`,
      `      return ih and math.floor(ih / 6) * scale or 16`,
      `    end`);
  }
  lines.push(...body,
    `    if design_${hook} then design_${hook}(${ctx}) end`,
    "  end",
    "end",
    `-- (end of the ${group.label} layer)`,
    "");
  return { ok: true, ids, lua: lines.join("\n"), blocked: [] };
}

/**
 * Turns a layer into Lua in the editor `ed`, as one undo step: the Lua goes at the end of
 * scripts/main.lua and the layer's elements leave the design. Returns turnLayer's result.
 */
export function turnIntoLua(ed, groupId) {
  const t = turnLayer(ed.design, groupId);
  if (!t.ok) return t;
  const gone = new Set(t.ids);
  ed.change((d, scripts) => {
    d.elements = d.elements.filter((e) => !gone.has(e.id));
    const main = scripts[MAIN_PATH] ?? MAIN_LUA_STUB;
    scripts[MAIN_PATH] = main.replace(/\n*$/, "\n") + t.lua;
  });
  return t;
}
