// Recipes: the pack creator's wizards. A recipe asks a few questions, step by step, and makes plain
// design data from the answers (elements, counters, rules and the files they use), so what it
// leaves is a normal design the editor changes like any other. Nothing here adds to the runtime:
// every part is something static/create/designer/runtime.lua already draws or runs. No DOM, so
// it's tested in node; recipe-page.js shows the steps over the live stage.
//
// A recipe is { id, title, blurb, steps, start(design, ctx), build(answers, design, ctx) }:
//   steps        [{ id, title, help, skip?(answers) }], in order; the page draws each one's questions
//   start        the first answers, filled in from the design
//   build        async: the parts { elements, counters, rules, files, made } for `answers`.
//                `files` are [{ path, data }] the recipe made (a font, a tone); `made` says where
//                each part lives once it's in the design.
// applyRecipe puts a build into a design, taking out what the recipe's last build made there, so
// going back and changing an answer changes the parts instead of adding more.

import { ANCHORS } from "./editor.js";
import { momentId, KEYS } from "./rules.js";
import { TONES, toneSound, isSound, isOgg } from "./sounds.js";
import { panelNameOf, isPanelGroup } from "./design.js";
import { crc32 } from "./zip.js";
import { shape as digitShape, FORMATS, FORMAT_LABELS, CW, CH } from "./lab/digits.js";

// ---- the framework ---------------------------------------------------------------------------

/** The ids of what a build made: { elements, counters, rules, files }, each a list. */
export function partIds(parts) {
  return {
    elements: (parts?.elements || []).map((e) => e.id),
    counters: (parts?.counters || []).map((c) => c.id),
    rules: (parts?.rules || []).map((r) => r.id),
    files: (parts?.files || []).map((f) => f.path),
  };
}

/**
 * `design` with the parts of `before` (a partIds, or null) taken out and `parts` put in: elements
 * and rules where the old ones were (or at the end), counters likewise. A new design; `design` is
 * not changed.
 */
export function applyRecipe(design, parts, before = null) {
  const d = JSON.parse(JSON.stringify(design));
  const swap = (list, gone, add) => {
    const out = [];
    let put = false;
    for (const x of list || []) {
      if (gone.has(x.id)) {
        if (!put) { out.push(...add); put = true; }
      } else out.push(x);
    }
    if (!put) out.push(...add);
    return out;
  };
  const was = before || { elements: [], counters: [], rules: [] };
  d.elements = swap(d.elements, new Set(was.elements), JSON.parse(JSON.stringify(parts.elements || [])));
  d.counters = swap(d.counters, new Set(was.counters), JSON.parse(JSON.stringify(parts.counters || [])));
  d.rules = swap(d.rules, new Set(was.rules), JSON.parse(JSON.stringify(parts.rules || [])));
  return d;
}

/**
 * The ids a recipe can use for its parts: `want` (a stem) when nothing else has it, else the stem
 * with -2, -3 and so on (or _2 for counters, whose ids are tokens). `mine` are ids the recipe's own
 * last build has, free to take again.
 */
export function freeId(stem, taken, mine = new Set(), sep = "-") {
  if (!taken.has(stem) || mine.has(stem)) return stem;
  for (let n = 2; ; n++) {
    const id = `${stem}${sep}${n}`;
    if (!taken.has(id) || mine.has(id)) return id;
  }
}

/** The rule ids r<n> a build may use: `count` of them, the last build's first, then free ones. */
export function ruleIds(design, count, mine = []) {
  const taken = new Set((design.rules || []).map((r) => r.id));
  const out = mine.slice(0, count);
  let n = 1;
  while (out.length < count) {
    const id = `r${n++}`;
    if (!taken.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

// ---- pictures -------------------------------------------------------------------------------

/** PNG bytes for a picture { width, height, data } (straight RGBA). */
export async function pngBytes(pic) {
  const { width: w, height: h, data } = pic;
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"));
  const z = new Uint8Array(await new Response(stream).arrayBuffer());
  const chunk = (type, body) => {
    const out = new Uint8Array(12 + body.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    dv.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", z), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** A grid font's sheet: 16 × 6 cells of 16 × 24, characters 32 to 127 (pack-format "grid font"). */
export const FONT_SIZE = { width: 16 * CW, height: 6 * CH };
const cellOf = (ch) => { const i = ch.charCodeAt(0) - 32; return [i % 16, Math.floor(i / 16)]; };

// Light grey, so a text's colour tints it: a grid font's pixels are multiplied by the colour.
const GREYS = { base: [222, 222, 222], light: [255, 255, 255], dim: [60, 60, 60], shadow: [70, 70, 70] };

function shadeCell(out, col, row, lit, ghost) {
  const on = (x, y) => x >= 0 && x < CW && y >= 0 && y < CH && lit[y * CW + x];
  for (let y = 0; y < CH; y++)
    for (let x = 0; x < CW; x++) {
      let c = null;
      if (lit[y * CW + x]) c = !on(x - 1, y) || !on(x, y - 1) ? GREYS.light : GREYS.base;
      else if (ghost[y * CW + x]) c = GREYS.dim;
      else if (on(x - 1, y - 1) || on(x - 1, y) || on(x, y - 1)) c = GREYS.shadow;
      if (c) out.data.set([...c, 255], ((row * CH + y) * out.width + col * CW + x) * 4);
    }
}

/**
 * A grid font with the digits 0 to 9 and a colon (all a clock needs) in a number style from Ship
 * Lab's digits (FORMATS), light grey so the text's colour tints it. Other cells are empty (black
 * is see-through in the game).
 */
export function digitFont(format) {
  if (!FORMATS.includes(format)) throw new RangeError(`There is no number style called ${format}.`);
  const out = { width: FONT_SIZE.width, height: FONT_SIZE.height, data: new Uint8ClampedArray(FONT_SIZE.width * FONT_SIZE.height * 4) };
  for (let d = 0; d < 10; d++) {
    const [lit, ghost] = digitShape(format, d);
    const [c, r] = cellOf(String(d));
    shadeCell(out, c, r, lit, format === "segment" || format === "dots" ? ghost : new Uint8Array(CW * CH));
  }
  // The colon: two dots, square for the blocky styles, round otherwise, on the digits' thirds.
  const lit = new Uint8Array(CW * CH);
  const round = format === "round" || format === "segment";
  for (const cy of [8, 16])
    for (let y = cy - 2; y < cy + 2; y++)
      for (let x = 6; x < 10; x++) {
        if (round && (x === 6 || x === 9) && (y === cy - 2 || y === cy + 1)) continue;
        lit[y * CW + x] = 1;
      }
  const [c, r] = cellOf(":");
  shadeCell(out, c, r, lit, new Uint8Array(CW * CH));
  return out;
}

// ---- the HUD timer ----------------------------------------------------------------------------

/** What the timer can count. The game mode's own clock waits for the client (oss-client#622). */
export const TIMER_COUNTS = [
  { id: "down", label: "Down to zero", help: "From the time you set down to 0:00, then it stops." },
  { id: "up", label: "Up from zero", help: "From 0:00 up, until the time you set (or for ever, at 0)." },
  { id: "arena", label: "The arena's timer", help: "The time the arena's own timer has left, when the arena runs one. It shows nothing while there's none, and the arena starts and stops it, so there are no moments to pick." },
];

/** The moments each control of a counting timer can follow: a rule's moment (rules.js). */
export const TIMER_MOMENTS = {
  start: [
    { id: "load", label: "The pack starts" },
    { id: "arena_enter", label: "I enter an arena" },
    { id: "chat.arena", label: "An arena message says…" },
    { id: "key", label: "I press a key" },
  ],
  stop: [
    { id: "none", label: "Never: it runs to the end" },
    { id: "chat.arena", label: "An arena message says…" },
    { id: "death", label: "I die" },
    { id: "key", label: "I press a key" },
  ],
  reset: [
    { id: "none", label: "Never: only Start puts it back" },
    { id: "chat.arena", label: "An arena message says…" },
    { id: "arena_leave", label: "I leave the arena" },
    { id: "key", label: "I press a key" },
  ],
};

export const TIMER_SHAPES = [
  { id: "plain", label: "Just the numbers", help: "The time alone, with a dark outline so it reads on any background." },
  { id: "box", label: "In a box", help: "The time on a see-through box." },
  { id: "titled", label: "Box with a title", help: "A small title over the time, like TIME or ROUND." },
];

export const TIMER_SIZES = [
  { id: "s", label: "Small", h: 26 },
  { id: "m", label: "Medium", h: 32 },
  { id: "l", label: "Large", h: 44 },
];

/** The number styles: the client's own font, Ship Lab's digit styles (made as a grid font), or the pack's grid fonts. */
export function timerStyles(packFonts = []) {
  return [
    { id: "client", label: "The client's font" },
    ...FORMATS.map((f) => ({ id: `digits:${f}`, label: FORMAT_LABELS[f], format: f })),
    ...packFonts.map((p) => ({ id: `font:${p}`, label: p.replace(/^assets\//, ""), path: p })),
  ];
}

export const TIMER_SOUNDS = [
  { id: "start", label: "When it starts" },
  { id: "tick", label: "Each of the last seconds" },
  { id: "end", label: "When it ends" },
];

const MAX_SECONDS = 99 * 60 + 59;
const HEX = /^#[0-9a-f]{6}$/i;
const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
/** The clock text the runtime draws for `s` seconds: m:ss. */
export const clockText = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * The sounds a timer with these answers plays, by TIMER_SOUNDS id: the arena's timer none (it has no
 * moments of its own), the tick only with the warning, the end only when the count has an end.
 */
export function timerSoundRoles(a) {
  if (a.count === "arena") return [];
  const ends = a.count === "down" || Number(a.seconds) > 0;
  return TIMER_SOUNDS.map((s) => s.id).filter((id) => (id !== "tick" || (a.warn && ends)) && (id !== "end" || ends));
}

/**
 * A file name of the recipe's own in `dir`: `stem`, else stem-2 and on, never one of the pack's
 * files (`taken`) unless the recipe made it (`mine`), so a file of the author's is never written over.
 */
export function freeFile(dir, stem, ext, taken, mine = new Set()) {
  for (let n = 1; ; n++) {
    const path = `${dir}/${n === 1 ? stem : `${stem}-${n}`}.${ext}`;
    if (!taken.has(path) || mine.has(path)) return path;
  }
}

/** Why the answers can't make a timer yet, by step id: { [step]: message }. Empty when they can. */
export function timerProblems(a) {
  const out = {};
  const counting = a.count !== "arena";
  if (counting) {
    const s = Number(a.seconds);
    if (!Number.isInteger(s) || s < 0 || s > MAX_SECONDS) out.count = `The time is whole seconds from 0 to ${MAX_SECONDS} (99:59).`;
    else if (a.count === "down" && s < 1) out.count = "A timer counting down needs a time to count down from.";
    for (const role of ["start", "stop", "reset"]) {
      const m = a[role];
      if (m.kind === "chat.arena" && !String(m.text || "").trim()) out.moments ??= `Say what the arena message for ${role} contains.`;
      if (m.kind === "key" && !KEYS.includes(m.key)) out.moments ??= `Pick a key for ${role}.`;
    }
    const keys = ["start", "stop", "reset"].filter((r) => a[r].kind === "key").map((r) => a[r].key);
    if (new Set(keys).size !== keys.length) out.moments ??= "Each control needs a key of its own.";
    // A rule waits for a message that contains its text: if one text is in the other, the message
    // that should stop the clock starts it too (or the other way round).
    const said = (r) => a[r].kind === "chat.arena" && String(a[r].text || "").trim().toLowerCase();
    const [st, sp] = [said("start"), said("stop")];
    if (st && sp && (st.includes(sp) || sp.includes(st))) out.moments ??= "Start and stop need arena messages apart: one text is in the other, so one message would start the clock and stop it.";
  }
  for (const k of ["color", "back", "warnColor"]) if (!HEX.test(a[k] || "")) out.look ??= "Colours are #rrggbb.";
  if (a.shape === "titled" && !String(a.title || "").trim()) out.look ??= "Give the box a title, or pick another shape.";
  if (a.warn && counting) {
    const w = Number(a.warnAt);
    if (!Number.isInteger(w) || w < 1 || w > 60) out.look ??= "The last seconds are 1 to 60.";
    else if (a.count === "up" && !(Number(a.seconds) > 0)) out.look ??= "A timer counting up warns before its end: give it a time to stop at, or turn the warning off.";
  }
  if (!ANCHORS.includes(a.anchor)) out.place = "Pick where the timer starts.";
  // Only the sounds the timer plays: a hidden row's answer never holds a step.
  for (const role of timerSoundRoles(a)) {
    const v = a.sounds?.[role];
    if (v?.kind === "tone" && !TONES[v.tone]) out.sounds ??= "Pick a tone.";
    if (v?.kind === "pack" && !String(v.path || "")) out.sounds ??= "Pick one of the pack's sounds, or add your own.";
  }
  return out;
}

export const HUD_TIMER = {
  id: "hud-timer",
  title: "HUD timer",
  blurb: "A clock on the HUD that counts down, counts up or shows the arena's timer, in a box the player can move and resize.",
  steps: [
    { id: "count", title: "What it counts", help: "A counter of the design counts the seconds; or the timer shows the arena's own." },
    { id: "moments", title: "Start, stop and reset", help: "What starts the clock, stops it and puts it back. Start always starts again from the top.", skip: (a) => a.count === "arena" },
    { id: "look", title: "How it looks", help: "Its shape, the number style and the colours. A grid font is an image of 16 × 6 characters: the digit styles are made for you." },
    { id: "place", title: "Where it starts", help: "Where the box starts on the screen. Players move and resize it in the client's layout editor, like every HUD part; this is only where it starts." },
    { id: "sounds", title: "Sounds", help: "Sounds of your own (WAV, WA2 or Ogg Vorbis, at most 10 seconds), one of the pack's, or a tone made here." },
    { id: "try", title: "Try it", help: "Make the moments happen on the live stage and watch the timer. The design is saved as you go." },
  ],

  start(design) {
    return {
      count: "down", seconds: 120,
      start: { kind: "load", text: "", key: "F9" },
      stop: { kind: "none", text: "", key: "F10" },
      reset: { kind: "none", text: "", key: "F11" },
      shape: "box", title: "TIME", style: "digits:segment",
      color: "#ffffff", back: "#101820", warn: true, warnAt: 10, warnColor: "#ff4040",
      anchor: "top-left", size: "s",
      sounds: { start: { kind: "none" }, tick: { kind: "none" }, end: { kind: "none" } },
    };
  },

  problems: timerProblems,

  /**
   * The parts for `answers`. `before` is the last build's partIds, whose ids and files it takes
   * again; `fonts` the pack's grid fonts as { [path]: { width, height } }, for their cells' size;
   * `paths` the pack's file paths, which the files it makes keep clear of.
   */
  async build(a, design, { before = null, fonts = {}, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const takenEl = new Set((design.elements || []).map((e) => e.id));
    const takenPanels = new Set((design.elements || []).filter((e) => isPanelGroup(e) && !mine("elements").has(e.id)).map(panelNameOf));
    // The group's id is also its panel's name, so it must be free among panels too.
    let gid = "timer";
    for (let n = 2; (takenEl.has(gid) && !mine("elements").has(gid)) || takenPanels.has(gid); n++) gid = `timer_${n}`;
    const id = (part) => freeId(`${gid}-${part}`, takenEl, mine("elements"));
    const counting = a.count !== "arena";
    const cid = counting ? freeId(gid, new Set((design.counters || []).map((c) => c.id)), mine("counters"), "_") : null;
    const secs = clampInt(a.seconds, 0, MAX_SECONDS, 120);
    const takenFiles = new Set(paths);
    const fileStem = gid.replace(/_/g, "-");
    const files = [];
    const made = [];

    // The number style: a font made here, one of the pack's, or the client's.
    let font = null;
    let fontMade = null;
    const style = String(a.style || "client");
    if (style.startsWith("digits:")) {
      const fmt = style.slice(7);
      font = freeFile("assets", `${fileStem}-digits-${fmt}`, "png", takenFiles, mine("files"));
      files.push({ path: font, data: await pngBytes(digitFont(fmt)) });
      fontMade = { what: `The ${FORMAT_LABELS[fmt]} digits, a grid font`, where: `Assets: ${font.slice(7)}` };
    } else if (style.startsWith("font:")) font = style.slice(5);

    // Sizes: the box's height sets the text's; its width fits the longest time it shows.
    const size = TIMER_SIZES.find((s) => s.id === a.size) || TIMER_SIZES[0];
    const longest = counting ? clockText(a.count === "up" && secs === 0 ? 59 * 60 + 59 : secs) : "00:00";
    const chars = Math.max(4, longest.length);
    const titled = a.shape === "titled";
    const titleH = titled ? Math.round(size.h * 0.4) : 0;
    const pad = a.shape === "plain" ? 2 : 4;
    // A grid font's line and advance are its cell's (the digits made here: 16 x 24); the client's
    // own font is about 8 x 16.
    const sheet = font && fonts[font];
    const line = !font ? 16 : sheet ? Math.max(1, Math.floor(sheet.height / 6)) : CH;
    const advance = !font ? 8 : sheet ? Math.max(1, Math.floor(sheet.width / 16)) : CW;
    const textH = size.h - 2 * pad;
    // In quarter steps, so a pixel font's pixels stay even.
    const scale = Math.max(0.25, Math.floor((textH / line) * 4) / 4);
    // Just the numbers: room for the outline, a scaled unit round each glyph.
    const w = Math.ceil(chars * advance * scale + 2 * pad + (a.shape === "plain" ? 2 * Math.ceil(scale) : 6));
    const h = size.h + titleH;
    const [fx, fy] = ANCHOR_FRACTION[a.anchor] || ANCHOR_FRACTION["top-left"];
    // Each text is centred in its room: the client scales a text about its pivot (by default the
    // middle of its unscaled line), and the runtime puts that line's top at y less the anchor's
    // share of the text's line height (a grid font's line times its scale, else 16).
    const left = -fx * w, top = -fy * h;
    const [dx, dy] = startOffset(a.anchor);

    const group = {
      id: gid, kind: "group", anchor: a.anchor, x: dx, y: dy,
      panel: { w, h, name: gid },
    };
    const kids = [];
    if (a.shape !== "plain") {
      kids.push({ id: id("box"), kind: "rect", parent: gid, x: 0, y: 0, w, h, opts: { color: a.back, fill: true, alpha: 0.6 } });
    }
    if (titled) {
      const ts = Math.max(0.5, Math.floor(((titleH - 2) / 16) * 4) / 4);
      kids.push({
        id: id("title"), kind: "text", parent: gid, x: left + w / 2, y: top + pad + titleH / 2 - 8 + fy * 16,
        text: String(a.title).trim().slice(0, 24), opts: { color: a.color, align: "center", scale: ts, alpha: 0.8 },
      });
    }
    const text = {
      id: id("text"), kind: "text", parent: gid,
      x: left + w / 2, y: top + titleH + pad + textH / 2 - line / 2 + fy * (font ? line * scale : 16),
      text: counting ? `{counter.${cid}:clock}` : "{scores.timer:clock}",
      opts: { color: a.color, align: "center", scale, ...(font ? { font } : {}) },
    };
    if (a.shape === "plain") text.outline = { color: "#000000", width: 1 };
    const warnAt = clampInt(a.warnAt, 1, 60, 10);
    const warning = a.warn && counting && (a.count === "down" || secs > 0);
    if (warning) {
      const test = a.count === "down" ? { counter: cid, below: warnAt + 1 } : { counter: cid, above: secs - warnAt - 1 };
      text.states = [{ test, opts: { color: a.warnColor } }];
    }
    kids.push(text);
    const elements = [group, ...kids];
    made.push({
      what: `The timer: layer group ${gid}, with ${kids.map((k) => k.id).join(", ")}`,
      where: `Design tab, Layers, HUD. Players move and resize it (panel ${gid}); it starts at the ${ANCHOR_WORDS[a.anchor]}.`,
    });
    if (fontMade) made.push(fontMade);

    // The counter, and the rules that run it.
    const counters = [];
    const rules = [];
    const want = [];
    const sound = (role) => {
      const v = a.sounds?.[role];
      if (!v || v.kind === "none") return null;
      if (v.kind === "tone" && TONES[v.tone]) {
        const path = freeFile("sounds", `${fileStem}-${role}`, "wav", takenFiles, mine("files"));
        const f = toneSound(v.tone, path.slice(7, -4));
        if (!files.some((x) => x.path === f.path)) files.push(f);
        made.push({ what: `The ${role} sound, a tone`, where: `Assets, sounds: ${f.path.slice(7)}` });
        return f.path;
      }
      if (v.kind === "pack" && (isSound(v.path) || isOgg(v.path))) return v.path;
      return null;
    };
    const momentRule = (m) => {
      const when = m.kind === "key" ? momentId("key", m.key) : m.kind;
      const r = { when };
      if (m.kind === "chat.arena") r.cond = { contains: String(m.text).trim() };
      return r;
    };
    if (counting) {
      const c = { id: cid, from: a.count === "down" ? secs : 0, step: a.count === "down" ? -1 : 1, every: 1 };
      if (a.count === "down") c.stop_at = 0;
      else if (secs > 0) c.stop_at = secs;
      counters.push(c);
      made.push({ what: `The counter ${cid}, counting ${a.count === "down" ? `down from ${clockText(secs)}` : secs ? `up to ${clockText(secs)}` : "up"}`, where: "When tab, Counters" });
      const startSound = sound("start");
      want.push({ ...momentRule(a.start), actions: [{ act: "reset", counter: cid }, { act: "start", counter: cid },
        ...(startSound ? [{ act: "sound", asset: startSound, volume: 0.8 }] : [])], label: "starts it" });
      if (a.stop.kind !== "none") want.push({ ...momentRule(a.stop), actions: [{ act: "stop", counter: cid }], label: "stops it" });
      if (a.reset.kind !== "none") want.push({ ...momentRule(a.reset), actions: [{ act: "reset", counter: cid }], label: "puts it back" });
      const tick = warning ? sound("tick") : null;
      if (tick) {
        const cond = a.count === "down" ? { counter: cid, running: true, below: warnAt + 1, above: 0 } : { counter: cid, running: true, above: secs - warnAt - 1, below: secs };
        want.push({ when: "every.1", cond, actions: [{ act: "sound", asset: tick, volume: 0.6 }], label: "ticks in the last seconds" });
      }
      const end = c.stop_at !== undefined ? sound("end") : null;
      if (end) want.push({ when: `counter.${cid}.end`, actions: [{ act: "sound", asset: end, volume: 0.9 }], label: "plays the end sound" });
    }
    const ids = ruleIds(design, want.length, before?.rules || []);
    want.forEach(({ label, ...r }, i) => {
      rules.push({ id: ids[i], ...r });
      made.push({ what: `Rule ${ids[i]}: ${label}`, where: "When tab, Rules" });
    });
    return { elements, counters, rules, files, made };
  },
};

/**
 * Where a timer starts from its anchor: 8 units in from each edge it touches. Where that overlaps
 * a part of the client's own HUD, the client moves the panel to the nearest free place along the
 * edge (lua-client-api "Where slots go"); players move it from there.
 */
export function startOffset(anchor) {
  const [fx, fy] = ANCHOR_FRACTION[anchor] || [1, 0];
  const inset = (f) => (f === 0 ? 8 : f === 1 ? -8 : 0);
  return [inset(fx), inset(fy)];
}

const ANCHOR_FRACTION = {
  "top-left": [0, 0], top: [0.5, 0], "top-right": [1, 0], left: [0, 0.5], center: [0.5, 0.5],
  right: [1, 0.5], "bottom-left": [0, 1], bottom: [0.5, 1], "bottom-right": [1, 1],
};
export const ANCHOR_WORDS = {
  "top-left": "top left", top: "top centre", "top-right": "top right", left: "middle left", center: "centre",
  right: "middle right", "bottom-left": "bottom left", bottom: "bottom centre", "bottom-right": "bottom right",
};

/**
 * The timer's parts for "Jump to the last seconds" on the live stage: its counter a few seconds
 * before the warning, started as the pack starts. Only the stage runs these; the design keeps
 * `parts`. null when the timer doesn't count or has no last seconds.
 */
export function lastSecondsParts(parts, a) {
  const c = parts.counters?.[0];
  if (!c || !a.warn || c.stop_at === undefined) return null;
  const w = clampInt(a.warnAt, 1, 60, 10);
  const out = JSON.parse(JSON.stringify(parts));
  const counter = out.counters[0];
  counter.from = c.step < 0 ? Math.min(c.from, w + 3) : Math.max(0, c.stop_at - w - 3);
  const start = out.rules.find((r) => r.actions.some((x) => x.act === "start" && x.counter === c.id));
  if (start) { start.when = "load"; delete start.cond; }
  return out;
}

/** Every recipe, in the order the start page lists them. */
export const RECIPES = [HUD_TIMER];
export const recipeById = (id) => RECIPES.find((r) => r.id === id) || null;

/** The steps a recipe shows for these answers: those it doesn't skip. */
export const stepsFor = (recipe, answers) => recipe.steps.filter((s) => !s.skip?.(answers));
