// Recipes: the pack creator's wizards. A recipe asks a few questions, step by step, and makes plain
// design data from the answers (elements, counters, rules and the files they use), so what it
// leaves is a normal design the editor changes like any other. Nothing here adds to the runtime:
// every part is something static/create/designer/runtime.lua already draws or runs. No DOM, so
// it's tested in node; recipe-page.js shows the steps over the live stage.
//
// A recipe is { id, title, noun, blurb, steps, start(design, ctx), problems(answers), build(answers, design, ctx),
// styles(packFonts), sample }:
//   noun         what it makes, in the page's notes ("timer")
//   steps        [{ id, title, help, skip?(answers) }], in order; the page draws each one's questions
//   problems     why the answers can't be built yet, by step id
//   styles       the lettering it offers ({ id, label, format?, path? }); sample the text the page shows in each
//   start        the first answers, filled in from the design
//   build        async: the parts { elements, counters, rules, files, made } for `answers`.
//                `files` are [{ path, data }] the recipe made (a font, a tone); `made` says where
//                each part lives once it's in the design: [{ what, where, ids?, file? }], `ids` the
//                [kind, id] of the parts an entry is about, `file` the path of the file it is.
// applyRecipe puts a build into a design, taking out what the recipe's last build made there, so
// going back and changing an answer changes the parts instead of adding more.

import { ANCHORS } from "./editor.js";
import { momentId, KEYS, BURSTS, soundKey, SOUND_LIMITS } from "./rules.js";
import { TONES, toneSound, risingSound, isSound, isOgg } from "./sounds.js";
import { panelNameOf, isPanelGroup } from "./design.js";
import { crc32 } from "./zip.js";
import { freeKey } from "./look-page.js";
import { LIMITS } from "./look.js";
import { shape as digitShape, FORMATS, FORMAT_LABELS, CW, CH } from "./lab/digits.js";

// ---- the framework ---------------------------------------------------------------------------

/** The ids of what a build made: { elements, counters, rules, files }, each a list. */
export function partIds(parts) {
  return {
    elements: (parts?.elements || []).map((e) => e.id),
    counters: (parts?.counters || []).map((c) => c.id),
    rules: (parts?.rules || []).map((r) => r.id),
    files: (parts?.files || []).map((f) => f.path),
    // A settings build's: the fields it set, and the keys of the look's rows it made.
    ...(parts?.patch?.length ? { patch: parts.patch } : {}),
    ...(parts?.settings?.length ? { settings: parts.settings.map((r) => r.key) } : {}),
  };
}

/**
 * `design` with the parts of `before` (a partIds, or null) taken out and `parts` put in: elements
 * and rules where the old ones were (or at the end), counters likewise; and a settings build's
 * patch, `before`'s taken back and `parts`' put in. A new design; `design` is not changed.
 */
export function applyRecipe(design, parts, before = null) {
  const d = JSON.parse(JSON.stringify(unpatch(design, before?.patch)));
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
  return patchIn(d, parts.patch);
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

/** What the timer can count: a counter of the design's own, the arena's timer, or the game mode's clock. */
export const TIMER_COUNTS = [
  { id: "down", label: "Down to zero", help: "From the time you set down to 0:00, then it stops." },
  { id: "up", label: "Up from zero", help: "From 0:00 up, until the time you set (or for ever, at 0)." },
  { id: "arena", label: "The arena's timer", help: "The time the arena's own timer has left, when the arena runs one. It shows nothing while there's none, and the arena starts and stops it, so there are no moments to pick." },
  { id: "game", label: "The game's clock", help: "The clock of the game mode the zone runs: a round's time left, or the time played, as the game mode counts it. It shows -:-- while there's none, and the game mode starts and stops it, so there are no moments to pick. Needs designer runtime 1.12.0." },
];

/** Whether the timer counts with a counter of its own (down or up), not a clock it shows. */
export const timerCounting = (a) => a.count === "down" || a.count === "up";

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
/** The widest a HUD panel can be (lua-client-api "Pack panels"): 8 to 1000 each way. */
export const PANEL_MAX = 1000;

/**
 * The scale that fits a font's line (`line` units) in `room` units: in quarter steps, so a pixel
 * font's pixels stay even, and in sixteenths below a quarter (a tall font in a small room), at
 * least a sixteenth.
 */
export function fitScale(room, line) {
  const q = Math.floor((room / line) * 4) / 4;
  if (q >= 0.25) return q;
  return Math.max(1 / 16, Math.floor((room / line) * 16) / 16);
}

/**
 * `scale`, made smaller (a quarter at a time, then a sixteenth below a quarter) until
 * `widthAt(scale)` fits in `max` units, or it is a sixteenth.
 */
export function fitWidth(scale, widthAt, max = PANEL_MAX) {
  let s = scale;
  while (widthAt(s) > max && s > 0.25) s = Math.max(0.25, s - 0.25);
  while (widthAt(s) > max && s > 1 / 16) s = Math.max(1 / 16, s - 1 / 16);
  return s;
}

/** The scale a text comes in from, a little bigger than its own: in the same steps, at most 16. */
export const popScale = (scale) => Math.min(16, scale >= 0.25 ? Math.round(scale * 1.6 * 4) / 4 : Math.round(scale * 1.6 * 16) / 16);

/** The clock text the runtime draws for `s` seconds: m:ss. */
export const clockText = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * The sounds a timer with these answers plays, by TIMER_SOUNDS id: the arena's timer none (it has no
 * moments of its own), the tick only with the warning, the end only when the count has an end.
 */
export function timerSoundRoles(a) {
  if (!timerCounting(a)) return [];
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
  if (!TIMER_COUNTS.some((c) => c.id === a.count)) out.count = "Pick what the timer counts.";
  const counting = timerCounting(a);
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
  noun: "timer",
  styles: timerStyles,
  sample: "1:23",
  blurb: "A clock on the HUD that counts down, counts up, or shows the arena's timer or the game's clock, in a box the player can move and resize.",
  steps: [
    { id: "count", title: "What it counts", help: "A counter of the design counts the seconds; or the timer shows the arena's timer or the game's clock." },
    { id: "moments", title: "Start, stop and reset", help: "What starts the clock, stops it and puts it back. Start always starts again from the top.", skip: (a) => !timerCounting(a) },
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
    const counting = timerCounting(a);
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
      fontMade = { what: `The ${FORMAT_LABELS[fmt]} digits, a grid font`, where: `Assets: ${font.slice(7)}`, file: font };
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
    // Just the numbers: room for the outline, a scaled unit round each glyph. A wide font is made
    // smaller until the box fits a panel.
    const widthAt = (k) => Math.ceil(chars * advance * k + 2 * pad + (a.shape === "plain" ? 2 * Math.ceil(k) : 6));
    const scale = fitWidth(fitScale(textH, line), widthAt);
    const w = Math.min(PANEL_MAX, widthAt(scale));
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
      text: counting ? `{counter.${cid}:clock}` : a.count === "game" ? "{game.clock:clock}" : "{scores.timer:clock}",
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
      ids: elements.map((e) => ["elements", e.id]),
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
        made.push({ what: `The ${role} sound, a tone`, where: `Assets, sounds: ${f.path.slice(7)}`, file: f.path });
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
      made.push({ what: `The counter ${cid}, counting ${a.count === "down" ? `down from ${clockText(secs)}` : secs ? `up to ${clockText(secs)}` : "up"}`, where: "When tab, Counters", ids: [["counters", cid]] });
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
      made.push({ what: `Rule ${ids[i]}: ${label}`, where: "When tab, Rules", ids: [["rules", ids[i]]] });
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
 * The corner the client stacks a panel in when it finds no free place for it: the bottom one for
 * an anchor on the bottom row, the left one for one in the left column, else the top and right.
 */
export const stackCorner = (anchor) => {
  const [fx, fy] = ANCHOR_FRACTION[anchor] ?? [1, 0];
  return `${fy === 1 ? "bottom" : "top"}-${fx === 0 ? "left" : "right"}`;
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

// ---- the streak banner -------------------------------------------------------------------------

/** The streaks a banner has a title for: the last also stands for every streak above it. */
export const STREAK_TIERS = [2, 3, 4, 5, 6];
export const STREAK_TITLES = { 2: "DOUBLE KILL", 3: "TRIPLE KILL", 4: "RAMPAGE", 5: "UNSTOPPABLE", 6: "GODLIKE" };
const TITLE_MAX = 24;

export const BANNER_SHAPES = [
  { id: "text", label: "Just the words", help: "The title alone, with a dark outline so it reads on any background." },
  { id: "ribbon", label: "On a ribbon", help: "The title on a see-through band across the banner." },
];

export const BANNER_SIZES = [
  { id: "s", label: "Small", h: 24 },
  { id: "m", label: "Medium", h: 36 },
  { id: "l", label: "Large", h: 52 },
];

/** The lettering: the client's font or one of the pack's grid fonts (the digit styles have no letters). */
export function bannerStyles(packFonts = []) {
  return [
    { id: "client", label: "The client's font" },
    ...packFonts.map((p) => ({ id: `font:${p}`, label: p.replace(/^assets\//, ""), path: p })),
  ];
}

export const BANNER_BURSTS = [{ id: "none", label: "None" }, ...Object.entries(BURSTS).map(([id, b]) => ({ id, label: b.label }))];

export const BANNER_SOUNDS = [
  { id: "kill", label: "With each banner" },
  { id: "ended", label: "When my streak ends" },
];

/** The sounds a banner with these answers plays, by BANNER_SOUNDS id. */
export const bannerSoundRoles = (a) => (a.ended ? ["kill", "ended"] : ["kill"]);

/**
 * Where a banner or a scoreboard starts from its anchor: at the top centre just under the energy
 * bar (whose foot the client API puts at y 28, the energy_below point), which is clear of the
 * client's own HUD on most screens; elsewhere 8 units in from each edge it touches, as the timer.
 * Wherever it starts, a HUD part or another panel in the way has the client move it along the edge.
 */
export const UNDER_ENERGY = 36;
export const bannerOffset = (anchor) => (anchor === "top" ? [0, UNDER_ENERGY] : startOffset(anchor));

/** The tiers a banner from streak `from` shows: from it up to the last, which stands for every streak above. */
export const bannerTiers = (from) => STREAK_TIERS.filter((t) => t >= Math.min(Math.max(from, 2), 6));

/** Why the answers can't make a banner yet, by step id. Empty when they can. */
export function bannerProblems(a) {
  const out = {};
  const from = Number(a.from);
  if (!Number.isInteger(from) || from < 2 || from > 6) out.when = "A banner starts at a streak of 2 to 6.";
  else {
    for (const t of bannerTiers(from)) {
      if (!String(a.titles?.[t] ?? "").trim()) out.words ??= `Give the streak of ${t}${t === 6 ? " and up" : ""} a title.`;
    }
  }
  if (a.ended && !String(a.endedText ?? "").trim()) out.words ??= "Say what the banner shows when your streak ends, or turn it off.";
  for (const k of ["color", "back"]) if (!HEX.test(a[k] || "")) out.look ??= "Colours are #rrggbb.";
  const secs = Number(a.seconds);
  if (!(secs >= 1 && secs <= 5)) out.look ??= "The banner stays 1 to 5 seconds.";
  if (!ANCHORS.includes(a.anchor)) out.place = "Pick where the banner starts.";
  if (a.burst !== "none" && !BURSTS[a.burst]) out.effects ??= "Pick a burst.";
  for (const role of bannerSoundRoles(a)) {
    const v = a.sounds?.[role];
    if (v?.kind === "tone" && !TONES[v.tone]) out.effects ??= "Pick a tone.";
    if (v?.kind === "pack" && !String(v.path || "")) out.effects ??= "Pick one of the pack's sounds, or add your own.";
  }
  return out;
}

/** The title shown for streak `t` (and the banner's widest line), trimmed as the build trims it. */
const titleOf = (a, t) => String(a.titles?.[t] ?? "").trim().slice(0, TITLE_MAX);

/**
 * A banner's group id, free in `design` and among every other panel's names (a banner made before,
 * in `before`, keeps its own), and a function naming its parts: `stem`, then `stem_2`, and so on.
 */
function bannerIds(design, before, stem) {
  const mine = new Set(before?.elements || []);
  const takenEl = new Set((design.elements || []).map((e) => e.id));
  const takenPanels = new Set((design.elements || []).filter((e) => isPanelGroup(e) && !mine.has(e.id)).map(panelNameOf));
  let gid = stem;
  for (let n = 2; (takenEl.has(gid) && !mine.has(gid)) || takenPanels.has(gid); n++) gid = `${stem}_${n}`;
  return { gid, id: (part) => freeId(`${gid}-${part}`, takenEl, mine) };
}

/**
 * A banner's elements, shared by the streak banner and Multi Kill: a HUD panel group `gid` that
 * players move and resize, starting under the energy bar at the top centre (or 8 units in from
 * the edges it touches), with a title (`{vars.title}`), a count line under it when `a.count`
 * (`{vars.count}`), and an end line when `endText` isn't null. `titles` are every title the rules
 * show and `countWidest` the widest count line: the banner fits them. Its entry goes on `made`.
 */
function bannerGroup(a, { gid, id, made, fonts = {}, titles, countWidest, endText = null }) {
  // The lettering: one of the pack's grid fonts, or the client's own (about 8 x 16).
  const style = String(a.style || "client");
  const font = style.startsWith("font:") ? style.slice(5) : null;
  const sheet = font && fonts[font];
  const line = !font ? 16 : sheet ? Math.max(1, Math.floor(sheet.height / 6)) : 16;
  const advance = !font ? 8 : sheet ? Math.max(1, Math.floor(sheet.width / 16)) : 8;

  // Sizes: the title's height sets its scale; the banner's width fits its longest title.
  const size = BANNER_SIZES.find((x) => x.id === a.size) || BANNER_SIZES[1];
  const ribbon = a.shape === "ribbon";
  const pad = ribbon ? 6 : 2;
  const subH = a.count ? Math.round(size.h * 0.4) : 0;
  const subScale = Math.max(0.5, Math.floor(((subH - 2) / 16) * 4) / 4);
  const words = [...titles, ...(endText !== null ? [endText] : [])];
  const longest = Math.max(4, ...words.map((x) => [...x].length));
  const subLongest = a.count ? countWidest.length + 1 : 0;
  // The title fits its room (a tall grid font is made small enough), and the banner a panel (a
  // wide one is made smaller still).
  const widthAt = (k) => Math.ceil(Math.max(longest * advance * k, subLongest * 8 * subScale) + 2 * pad + (ribbon ? 16 : 2 * Math.ceil(k)));
  const scale = fitWidth(fitScale(size.h - 2 * pad, line), widthAt);
  const w = Math.min(PANEL_MAX, widthAt(scale));
  const h = size.h + subH;
  // With a count line, the end of a streak shows its words in a line of their own, in the middle
  // of the whole banner: the title and count show and hide with the kills, the end line with a death.
  const endLine = endText !== null && !!a.count;
  const [fx, fy] = ANCHOR_FRACTION[a.anchor] || ANCHOR_FRACTION.top;
  const left = -fx * w, top = -fy * h;
  const [bx, by] = bannerOffset(a.anchor);
  const life = Math.min(5, Math.max(1, Number(a.seconds) || 2));

  // A panel group shown by the rules: it stays `life` seconds, then fades out. Each show is new to
  // the client (the runtime keys it by the show), so each part comes in from its `from` again;
  // each fades with its own `fade`, the time the client eases it to nothing.
  const FADE = 0.4;
  const group = {
    id: gid, kind: "group", anchor: a.anchor, x: bx, y: by, visible: "shown", life, fade: FADE,
    panel: { w, h, name: gid },
  };
  const kids = [];
  if (ribbon) {
    kids.push({ id: id("ribbon"), kind: "rect", parent: gid, x: 0, y: 0, w, h, fade: FADE,
      opts: { color: a.back, fill: true, alpha: 0.7, ease: 0.15, from: { alpha: 0 } } });
  }
  const title = {
    id: id("title"), kind: "text", parent: gid, fade: FADE,
    x: left + w / 2, y: top + pad + (size.h - 2 * pad) / 2 - line / 2 + fy * (font ? line * scale : 16),
    text: "{vars.title}",
    opts: { color: a.color, align: "center", scale, ease: 0.2, from: { scale: popScale(scale), alpha: 0 }, ...(font ? { font } : {}) },
  };
  if (endLine) title.visible = "shown";
  if (!ribbon) title.outline = { color: "#000000", width: 1 };
  kids.push(title);
  let sub = null;
  if (a.count) {
    sub = {
      id: id("count"), kind: "text", parent: gid, fade: FADE, x: left + w / 2, y: top + size.h + subH / 2 - 8 + fy * 16,
      text: "{vars.count}", opts: { color: a.color, align: "center", scale: subScale, alpha: 0.85, ease: 0.2, from: { alpha: 0 } },
    };
    if (endLine) sub.visible = "shown";
    if (!ribbon) sub.outline = { color: "#000000", width: 1 };
    kids.push(sub);
  }
  let end = null;
  if (endLine) {
    end = {
      id: id("ended"), kind: "text", parent: gid, fade: FADE, visible: "shown",
      x: left + w / 2, y: top + h / 2 - line / 2 + fy * (font ? line * scale : 16),
      text: endText,
      opts: { color: a.color, align: "center", scale, ease: 0.2, from: { scale: popScale(scale), alpha: 0 }, ...(font ? { font } : {}) },
    };
    if (!ribbon) end.outline = { color: "#000000", width: 1 };
    kids.push(end);
  }
  const elements = [group, ...kids];
  made.push({
    what: `The banner: layer group ${gid}, with ${kids.map((k) => k.id).join(", ")}`,
    where: `Design tab, Layers, HUD. It shows for ${life} s when a rule shows it; players move and resize it (panel ${gid}); it starts at the ${ANCHOR_WORDS[a.anchor]}${a.anchor === "top" ? ", under the energy bar" : ""}.`,
    ids: elements.map((e) => ["elements", e.id]),
  });
  return { elements, title, sub, end, endLine };
}

export const STREAK_BANNER = {
  id: "streak-banner",
  title: "Streak banner",
  noun: "banner",
  styles: bannerStyles,
  sample: "STREAK",
  blurb: "A banner with the streak's title (DOUBLE KILL, RAMPAGE…) as your kills add up, with a sound and a burst. The player can move and resize it.",
  steps: [
    { id: "when", title: "When it shows", help: "Your streak is your kills since you last died, counted by the pack from the kill line." },
    { id: "words", title: "What it says", help: "A title for each streak. The last one also stands for every streak above it." },
    { id: "look", title: "How it looks", help: "Its shape, lettering and colours, and how long it stays. A grid font is an image of 16 × 6 characters." },
    { id: "place", title: "Where it starts", help: "Where the banner starts on the screen. Players move and resize it in the client's layout editor, like every HUD part; this is only where it starts." },
    { id: "effects", title: "Sound and burst", help: "A sound with the banner (your own file, one of the pack's, or a tone made here) and a burst of particles at your ship." },
    { id: "try", title: "Try it", help: "Make kills on the live stage and watch the banner. The design is saved as you go." },
  ],

  start() {
    return {
      from: 3, titles: { ...STREAK_TITLES }, count: true, ended: false, endedText: "STREAK OVER",
      shape: "ribbon", style: "client", color: "#ffd060", back: "#201008", size: "m", seconds: 2,
      anchor: "top", burst: "sparks",
      sounds: { kill: { kind: "none" }, ended: { kind: "none" } },
    };
  },

  problems: bannerProblems,

  /** The parts for `answers`; `before`, `fonts` and `paths` as for the HUD timer. */
  async build(a, design, { before = null, fonts = {}, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const { gid, id } = bannerIds(design, before, "streak");
    const takenFiles = new Set(paths);
    const fileStem = gid.replace(/_/g, "-");
    const files = [];
    const made = [];
    const from = clampInt(a.from, 2, 6, 3);
    const tiers = bannerTiers(from);

    const endText = a.ended ? String(a.endedText).trim().slice(0, TITLE_MAX) : null;
    const { elements, title, sub, end, endLine } = bannerGroup(a, {
      gid, id, made, fonts, titles: tiers.map((t) => titleOf(a, t)), countWidest: `${tiers.at(-1)} IN A ROW`, endText,
    });

    const sound = (role) => {
      const v = a.sounds?.[role];
      if (!v || v.kind === "none") return null;
      if (v.kind === "tone" && TONES[v.tone]) {
        const path = freeFile("sounds", `${fileStem}-${role}`, "wav", takenFiles, mine("files"));
        const t = toneSound(v.tone, path.slice(7, -4));
        if (!files.some((x) => x.path === t.path)) files.push(t);
        made.push({ what: `The ${role === "kill" ? "banner's" : "streak's end"} sound, a tone`, where: `Assets, sounds: ${t.path.slice(7)}`, file: t.path });
        return t.path;
      }
      if (v.kind === "pack" && (isSound(v.path) || isOgg(v.path))) return v.path;
      return null;
    };
    const killSound = sound("kill");
    const burst = BURSTS[a.burst] ? [{ act: "burst", spec: { ...JSON.parse(JSON.stringify(BURSTS[a.burst].spec)), at: "me" } }] : [];
    const want = tiers.map((t, i) => {
      const last = i === tiers.length - 1;
      const vars = { title: titleOf(a, t), ...(a.count ? { count: last ? "{me.streak} IN A ROW" : `${t} IN A ROW` } : {}) };
      const shows = endLine
        ? [{ act: "show", target: gid }, { act: "show", target: title.id, vars: { title: vars.title } },
          { act: "show", target: sub.id, vars: { count: vars.count } }, { act: "hide", target: end.id }]
        : [{ act: "show", target: gid, vars }];
      return {
        when: "kill.mine", cond: last ? { streak_at_least: t } : { streak_is: t },
        actions: [...shows, ...(killSound ? [{ act: "sound", asset: killSound, volume: 0.9 }] : []), ...burst],
        label: `shows ${vars.title} at a streak of ${t}${last ? " and up" : ""}`,
      };
    });
    if (a.ended) {
      const endSound = sound("ended");
      const vars = { title: String(a.endedText).trim().slice(0, TITLE_MAX) };
      const shows = endLine
        ? [{ act: "show", target: gid }, { act: "show", target: end.id }, { act: "hide", target: title.id }, { act: "hide", target: sub.id }]
        : [{ act: "show", target: gid, vars }];
      want.push({
        when: "death", cond: { streak_at_least: from },
        actions: [...shows, ...(endSound ? [{ act: "sound", asset: endSound, volume: 0.9 }] : [])],
        label: `shows ${vars.title} when a streak of ${from} or more ends`,
      });
    }
    const ids = ruleIds(design, want.length, before?.rules || []);
    const rules = want.map(({ label, ...r }, i) => {
      made.push({ what: `Rule ${ids[i]}: ${label}`, where: "When tab, Rules", ids: [["rules", ids[i]]] });
      return { id: ids[i], ...r };
    });
    return { elements, counters: [], rules, files, made };
  },
};

// ---- the team scoreboard -----------------------------------------------------------------------

export const MAX_TEAMS = 4;
export const NAME_MAX = 12;
export const FREQ_MAX = 9999;
/** The digits a score has room for; a longer one reaches into the gap beside it. */
const SCORE_DIGITS = 3;
/** The colours new teams get, in turn. */
export const TEAM_COLORS = ["#ff6060", "#60a8ff", "#60e070", "#ffd040"];

export const SCORE_LAYOUTS = [
  { id: "versus", label: "Side by side", help: "Two teams on one line, their names at the ends: RED 3 : 2 BLUE." },
  { id: "list", label: "A list", help: "A line for each team, its name on the left and its score on the right." },
];

export const SCORE_SHAPES = [
  { id: "box", label: "In a box", help: "On a see-through box." },
  { id: "plain", label: "Just the text", help: "The names and numbers alone, with a dark outline so they read on any background." },
];

/** A line's height for each size. */
export const SCORE_SIZES = [
  { id: "s", label: "Small", h: 20 },
  { id: "m", label: "Medium", h: 28 },
  { id: "l", label: "Large", h: 40 },
];

export const SCORE_SOUNDS = [{ id: "goal", label: "When a goal is scored" }];
export const scoreSoundRoles = () => ["goal"];

/** The scores the stage shows while the author tries the board: the stage's arena keeps none. */
export const SAMPLE_SCORES = [3, 2, 1, 0];
/** The arena message the stage's "Goal for" button sends for team `i`, which the sample board counts. */
export const sampleGoalText = (i) => `sample goal #${i + 1}`;

/** Why the answers can't make a scoreboard yet, by step id. Empty when they can. */
export function scoreProblems(a) {
  const out = {};
  const teams = Array.isArray(a.teams) ? a.teams : [];
  if (teams.length < 1 || teams.length > MAX_TEAMS) out.teams = `A scoreboard shows 1 to ${MAX_TEAMS} teams.`;
  const freqs = new Set();
  for (const t of teams) {
    const f = Number(t.freq);
    if (!Number.isInteger(f) || f < 0 || f > FREQ_MAX) out.teams ??= `A team's frequency is a whole number from 0 to ${FREQ_MAX}.`;
    else if (freqs.has(f)) out.teams ??= `Two teams have frequency ${f}: each needs its own.`;
    freqs.add(f);
    if (!String(t.name ?? "").trim()) out.teams ??= "Give each team a name.";
    if (!HEX.test(t.color || "")) out.teams ??= "Colours are #rrggbb.";
  }
  if (a.layout === "versus" && teams.length !== 2) out.layout = "Side by side fits two teams: pick a list for more or fewer.";
  else if (!SCORE_LAYOUTS.some((l) => l.id === a.layout)) out.layout = "Pick a layout.";
  for (const k of ["color", "back"]) if (!HEX.test(a[k] || "")) out.look ??= "Colours are #rrggbb.";
  if (!ANCHORS.includes(a.anchor)) out.place = "Pick where the scoreboard starts.";
  if (!HEX.test(a.goalColor || "")) out.goal ??= "Colours are #rrggbb.";
  const v = a.sounds?.goal;
  if (v?.kind === "tone" && !TONES[v.tone]) out.goal ??= "Pick a tone.";
  if (v?.kind === "pack" && !String(v.path || "")) out.goal ??= "Pick one of the pack's sounds, or add your own.";
  return out;
}

/** A team as the build draws it: its frequency, name and colour held to their ranges. */
const teamOf = (t) => ({
  freq: clampInt(t.freq, 0, FREQ_MAX, 0),
  name: String(t.name ?? "").trim().slice(0, NAME_MAX),
  color: HEX.test(t.color || "") ? t.color : "#ffffff",
});

/**
 * What a board shows, read from its texts' tokens (not from the answers, which Undo may have left
 * behind): the frequencies whose scores it shows, in the order they first appear; the name beside
 * each (its `-name-N` text, for a `-score-N` one; "" when there's none); and whether it shows the
 * arena's timer.
 */
export function boardShows(parts) {
  const els = parts.elements || [];
  const freqs = [], names = [];
  let timer = false;
  for (const e of els) {
    if (typeof e.text !== "string") continue;
    for (const m of e.text.matchAll(/\{scores\.teams\.(\d+)\}/g)) {
      const f = Number(m[1]);
      if (freqs.includes(f) || freqs.length >= MAX_TEAMS) continue;
      freqs.push(f);
      const beside = /-score-(\d+)$/.test(e.id) ? els.find((x) => x.id === e.id.replace(/-score-(\d+)$/, "-name-$1")) : null;
      names.push(typeof beside?.text === "string" ? beside.text : "");
    }
    if (e.text.includes("{scores.timer:clock}")) timer = true;
  }
  return { freqs, names, timer };
}

/**
 * The scoreboard's parts for the stage's "Show sample scores": each score the board shows a counter
 * at a sample score (and the arena's timer one counting down from 10:00), and a rule for each that
 * adds a goal when the stage sends sampleGoalText(i) as an arena message, i its place in
 * boardShows(parts).freqs. Only the stage runs these; the design keeps `parts`. `design` is the
 * design with `parts` in it, whose counter and rule ids the sample's keep clear of. null when
 * `parts` has no layer group.
 */
export function sampleScoreParts(parts, design) {
  const out = JSON.parse(JSON.stringify(parts));
  const group = out.elements.find((e) => e.kind === "group");
  if (!group) return null;
  const stem = `${group.id.replace(/-/g, "_")}_try`;
  const shows = boardShows(out);
  const teams = shows.freqs.map((freq) => ({ freq }));
  const taken = new Set((design.counters || []).map((c) => c.id));
  const ids = teams.map((_, i) => freeId(`${stem}_${i + 1}`, taken, new Set(), "_"));
  const timer = freeId(`${stem}_timer`, taken, new Set(), "_");
  const swap = (text) => {
    let s = text;
    teams.forEach((t, i) => { s = s.split(`{scores.teams.${t.freq}}`).join(`{counter.${ids[i]}}`); });
    return s.split("{scores.timer:clock}").join(`{counter.${timer}:clock}`);
  };
  for (const e of out.elements) if (typeof e.text === "string") e.text = swap(e.text);
  out.counters.push(...teams.map((_, i) => ({ id: ids[i], from: SAMPLE_SCORES[i] ?? 0, step: 1, every: 1 })));
  const want = teams.map((_, i) => ({ when: "chat.arena", cond: { contains: sampleGoalText(i) }, actions: [{ act: "add", counter: ids[i], value: 1 }] }));
  if (shows.timer) {
    out.counters.push({ id: timer, from: 600, step: -1, every: 1, stop_at: 0 });
    want.push({ when: "load", actions: [{ act: "start", counter: timer }] });
  }
  const rids = ruleIds(design, want.length);
  out.rules.push(...want.map((r, i) => ({ id: rids[i], ...r })));
  return out;
}

export const TEAM_SCOREBOARD = {
  id: "team-scoreboard",
  title: "Team scoreboard",
  noun: "scoreboard",
  styles: timerStyles,
  sample: "3:2",
  blurb: "The teams' scores on the HUD, side by side or as a list, with the arena's timer if you like and a flash when a goal is scored. The player can move and resize it.",
  steps: [
    { id: "teams", title: "The teams", help: "Each team is a frequency (freq) of the arena, with a name and a colour. The board shows the score the client's scoreboard shows for it, as ball and flag games keep them." },
    { id: "layout", title: "How it's laid out", help: "Side by side or as a list, and whether the arena's timer shows with the scores." },
    { id: "look", title: "How it looks", help: "Its shape, the number style and the colours. The names are in the client's font; a grid font is an image of 16 × 6 characters, and the digit styles are made for you." },
    { id: "place", title: "Where it starts", help: "Where the board starts on the screen. Players move and resize it in the client's layout editor, like every HUD part; this is only where it starts." },
    { id: "goal", title: "When a goal is scored", help: "A flash over the board, a word over it for a moment, and a sound (your own file, one of the pack's, or a tone made here). The client tells a pack about goals in ball games." },
    { id: "try", title: "Try it", help: "The stage's arena keeps no scores, so it shows the board with sample scores, and you score the goals. The design is saved as you go." },
  ],

  start() {
    return {
      teams: [{ freq: 0, name: "RED", color: TEAM_COLORS[0] }, { freq: 1, name: "BLUE", color: TEAM_COLORS[1] }],
      layout: "versus", timer: false,
      shape: "box", style: "digits:segment", color: "#ffffff", back: "#101820", teamNumbers: true,
      size: "m", anchor: "top",
      flash: true, goalText: "GOAL!", goalColor: "#ffd060",
      sounds: { goal: { kind: "none" } },
    };
  },

  problems: scoreProblems,

  /** The parts for `answers`; `before`, `fonts` and `paths` as for the HUD timer. */
  async build(a, design, { before = null, fonts = {}, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const takenEl = new Set((design.elements || []).map((e) => e.id));
    const takenPanels = new Set((design.elements || []).filter((e) => isPanelGroup(e) && !mine("elements").has(e.id)).map(panelNameOf));
    let gid = "scoreboard";
    for (let n = 2; (takenEl.has(gid) && !mine("elements").has(gid)) || takenPanels.has(gid); n++) gid = `scoreboard_${n}`;
    const id = (part) => freeId(`${gid}-${part}`, takenEl, mine("elements"));
    const takenFiles = new Set(paths);
    const fileStem = gid.replace(/_/g, "-");
    const files = [];
    const made = [];
    const teams = (a.teams || []).slice(0, MAX_TEAMS).map(teamOf);
    const versus = a.layout === "versus" && teams.length === 2;

    // The number style, as the timer's: a font made here, one of the pack's, or the client's.
    let font = null;
    let fontMade = null;
    const style = String(a.style || "client");
    if (style.startsWith("digits:") && FORMATS.includes(style.slice(7))) {
      const fmt = style.slice(7);
      font = freeFile("assets", `${fileStem}-digits-${fmt}`, "png", takenFiles, mine("files"));
      files.push({ path: font, data: await pngBytes(digitFont(fmt)) });
      fontMade = { what: `The ${FORMAT_LABELS[fmt]} digits, a grid font`, where: `Assets: ${font.slice(7)}`, file: font };
    } else if (style.startsWith("font:")) font = style.slice(5);
    const sheet = font && fonts[font];
    const line = !font ? 16 : sheet ? Math.max(1, Math.floor(sheet.height / 6)) : CH;
    const advance = !font ? 8 : sheet ? Math.max(1, Math.floor(sheet.width / 16)) : CW;

    // Sizes: each line's height sets its texts' scales; the names in the client's font (8 x 16).
    const size = SCORE_SIZES.find((x) => x.id === a.size) || SCORE_SIZES[1];
    const box = a.shape !== "plain";
    const pad = box ? 4 : 2;
    const textH = size.h - 2 * pad;
    // Just the text: each text's outline reaches a scaled unit round it, so it fits with it.
    const ring = box ? 0 : 2;
    const nameScale = fitScale(textH, 16 + ring);
    const nameW = Math.max(3, ...teams.map((t) => [...t.name].length)) * 8 * nameScale;
    const gap = Math.max(6, Math.round(size.h / 3));
    const timerH = a.timer ? Math.round(size.h * 0.8) : 0;
    const rowsH = versus ? size.h : teams.length * size.h;
    const h = rowsH + timerH;
    // The width for a number scale `k`: the names, the scores (and between them a colon, side by
    // side), room for outlines, and the timer's 5 characters; a wide font is made smaller to fit.
    const timerScaleAt = (k) => Math.min(k, fitScale(Math.max(4, timerH - pad), line + ring));
    const widthAt = (k) => {
      const outl = box ? 0 : 2 * Math.ceil(Math.max(k, nameScale));
      const numW = SCORE_DIGITS * advance * k;
      const rows = versus ? 2 * (nameW + numW + gap) + gap + advance * k : nameW + 2 * gap + numW;
      return Math.ceil(Math.max(rows, a.timer ? 5 * advance * timerScaleAt(k) : 0) + 2 * pad + outl);
    };
    const num = fitWidth(fitScale(textH, line + ring), widthAt);
    // The outline's room at the board's ends (widthAt counts it).
    const inset = pad + (box ? 0 : Math.ceil(Math.max(num, nameScale)));
    const timerScale = timerScaleAt(num);
    const w = Math.min(PANEL_MAX, widthAt(num));
    const [fx, fy] = ANCHOR_FRACTION[a.anchor] || ANCHOR_FRACTION.top;
    const left = -fx * w, top = -fy * h;
    const [bx, by] = bannerOffset(a.anchor);
    // A text's y, its line's room starting at `rowTop` and `room` tall: centred in it, as the timer's.
    const yName = (rowTop, room = size.h) => top + rowTop + room / 2 - 8 + fy * 16;
    const yNum = (rowTop, k, room = size.h) => top + rowTop + room / 2 - line / 2 + fy * (font ? line * k : 16);
    const outline = box ? {} : { outline: { color: "#000000", width: 1 } };
    // A text that grows from its edge (the client scales about the pivot): left or right aligned.
    const edge = (align) => ({ align, pivot: [align === "left" ? 0 : align === "right" ? 1 : 0.5, 0.5] });
    const numOpts = (color, align) => ({ color, ...edge(align), scale: num, ...(font ? { font } : {}) });
    const numColor = (t) => (a.teamNumbers ? t.color : a.color);

    const group = { id: gid, kind: "group", anchor: a.anchor, x: bx, y: by, panel: { w, h, name: gid } };
    const kids = [];
    if (box) kids.push({ id: id("box"), kind: "rect", parent: gid, x: 0, y: 0, w, h, opts: { color: a.back, fill: true, alpha: 0.6 } });
    const FLASH = 0.3;
    const flash = a.flash ? { id: id("flash") } : null;
    if (flash) {
      kids.push({ id: flash.id, kind: "rect", parent: gid, x: 0, y: 0, w, h, visible: "shown", life: 0.35, fade: FLASH,
        opts: { color: "#ffffff", fill: true, alpha: 0.4 } });
    }
    const texts = [];
    if (versus) {
      const [t0, t1] = teams;
      const c = left + w / 2, half = (advance * num) / 2 + gap / 2;
      texts.push(
        { part: "name-1", x: left + inset, y: yName(0), text: t0.name, opts: { color: t0.color, ...edge("left"), scale: nameScale } },
        { part: "score-1", x: c - half, y: yNum(0, num), text: `{scores.teams.${t0.freq}}`, opts: numOpts(numColor(t0), "right") },
        { part: "colon", x: c, y: yNum(0, num), text: ":", opts: { ...numOpts(a.color, "center"), alpha: 0.7 } },
        { part: "score-2", x: c + half, y: yNum(0, num), text: `{scores.teams.${t1.freq}}`, opts: numOpts(numColor(t1), "left") },
        { part: "name-2", x: left + w - inset, y: yName(0), text: t1.name, opts: { color: t1.color, ...edge("right"), scale: nameScale } },
      );
    } else {
      teams.forEach((t, i) => texts.push(
        { part: `name-${i + 1}`, x: left + inset, y: yName(i * size.h), text: t.name, opts: { color: t.color, ...edge("left"), scale: nameScale } },
        { part: `score-${i + 1}`, x: left + w - inset, y: yNum(i * size.h, num), text: `{scores.teams.${t.freq}}`, opts: numOpts(numColor(t), "right") },
      ));
    }
    if (a.timer) {
      texts.push({ part: "timer", x: left + w / 2, y: yNum(rowsH, timerScale, timerH), text: "{scores.timer:clock}",
        opts: { ...numOpts(a.color, "center"), scale: timerScale, alpha: 0.85 } });
    }
    for (const { part, ...t } of texts) kids.push({ id: id(part), kind: "text", parent: gid, ...t, ...outline });

    // The goal's word, over the middle of the board, as big as fits it.
    const goalWord = String(a.goalText ?? "").trim().slice(0, NAME_MAX);
    let goal = null;
    if (goalWord) {
      const gs = Math.min(3, fitScale(h - 2, 18), fitScale(w - 2 * pad, [...goalWord].length * 8 + 2));
      goal = { id: id("goal"), kind: "text", parent: gid, visible: "shown", life: 1.2, fade: 0.4,
        x: left + w / 2, y: top + h / 2 - 8 + fy * 16, text: goalWord, outline: { color: "#000000", width: 1 },
        opts: { color: HEX.test(a.goalColor || "") ? a.goalColor : "#ffd060", align: "center", scale: gs, ease: 0.2, from: { scale: popScale(gs), alpha: 0 } } };
      kids.push(goal);
    }
    const elements = [group, ...kids];
    made.push({
      what: `The scoreboard: layer group ${gid}, with ${kids.map((k) => k.id).join(", ")}`,
      where: `Design tab, Layers, HUD. Players move and resize it (panel ${gid}); it starts at the ${ANCHOR_WORDS[a.anchor]}${a.anchor === "top" ? ", under the energy bar" : ""}.`,
      ids: elements.map((e) => ["elements", e.id]),
    });
    if (fontMade) made.push(fontMade);

    // The goal: the flash, the word and the sound.
    let goalSound = null;
    const v = a.sounds?.goal;
    if (v?.kind === "tone" && TONES[v.tone]) {
      const path = freeFile("sounds", `${fileStem}-goal`, "wav", takenFiles, mine("files"));
      const t = toneSound(v.tone, path.slice(7, -4));
      files.push(t);
      made.push({ what: "The goal sound, a tone", where: `Assets, sounds: ${t.path.slice(7)}`, file: t.path });
      goalSound = t.path;
    } else if (v?.kind === "pack" && (isSound(v.path) || isOgg(v.path))) goalSound = v.path;
    const actions = [
      ...(flash ? [{ act: "show", target: flash.id }] : []),
      ...(goal ? [{ act: "show", target: goal.id }] : []),
      ...(goalSound ? [{ act: "sound", asset: goalSound, volume: 0.9 }] : []),
    ];
    const rules = [];
    if (actions.length) {
      const [rid] = ruleIds(design, 1, before?.rules || []);
      rules.push({ id: rid, when: "goal", actions });
      const what = [a.flash && "flashes the board", goal && `shows ${goalWord}`, goalSound && "plays the goal sound"].filter(Boolean);
      made.push({ what: `Rule ${rid}: ${what.join(", ").replace(/, ([^,]*)$/, " and $1")} when a goal is scored`, where: "When tab, Rules", ids: [["rules", rid]] });
    }
    return { elements, counters: [], rules, files, made };
  },
};

// ---- the kill feed -----------------------------------------------------------------------------

export const FEED_KILLS = [
  { id: "all", label: "Every kill", help: "Every kill the kill line shows, yours and everyone else's." },
  { id: "mine", label: "Only kills I'm in", help: "The kills you make and the times you're killed." },
];

export const FEED_NEWEST = [
  { id: "top", label: "On top", help: "A new line comes in at the top and the others move down." },
  { id: "bottom", label: "At the bottom", help: "A new line comes in at the bottom and the others move up." },
];

/** A line's height sets its text's: the gap between lines, in units. */
export const FEED_SIZES = [
  { id: "s", label: "Small", gap: 14 },
  { id: "m", label: "Medium", gap: 18 },
  { id: "l", label: "Large", gap: 26 },
];

export const FEED_SOUNDS = [{ id: "kill", label: "When I make a kill" }];
export const FEED_WORD_MAX = 24;
// The names a line's width is made for: 14 characters each, longer than most. A longer line runs
// past the box (nothing is cut), and players can make the box wider.
const FEED_NAME_CHARS = 14;

/**
 * Where a feed starts from its anchor. At the top right it starts under the client's energy
 * number and status lines (whose classic rects end at y 24 and 73) and left of its timed-effects
 * column (154 wide at the screen's right edge, from y 77), so it is clear of the client's own HUD
 * there without the client having to move it: a client that finds no free place (along the side,
 * or from client API 0.23.0 over both axes; as on a short screen, where the weapon column starts
 * high) stacks it in the top-right corner, over them.
 * Elsewhere it starts 8 units in from each edge it touches, as the timer.
 */
export const FEED_TOP_RIGHT = [-158, 81];
export const feedOffset = (anchor) => (anchor === "top-right" ? FEED_TOP_RIGHT : startOffset(anchor));

/**
 * The runtime has no escape for a brace, and fills a line's tokens in one pass, its show's vars
 * first: so each { the author types that would start a token (the runtime's {name} or
 * {name:format}) is the token {vars.brace}, which the show gives as "{", and their words draw as
 * typed ("{me.name}" too). Any other { or } starts no token and stays as it is; and no escape
 * makes a new one, since a token's name stops at the { each escape starts with.
 */
export const FEED_BRACE = { name: "brace", token: "{vars.brace}" };
const TOKEN_START = /\{(?=[A-Za-z0-9_.-]+:?[A-Za-z]*\})/g;
/** The longest a line's part is in the editor (help.js): the words with their spaces and escapes. */
const FEED_PART_MAX = 40;

/** The text between the two names, with a space each side, as a line shows it (its braces escaped). */
export const feedWord = (a) =>
  ` ${[...String(a.word ?? "").trim()].slice(0, FEED_WORD_MAX).join("").replace(TOKEN_START, FEED_BRACE.token)} `;

/** The three parts of each line: the killer, the word, the killed player (and the bounty). */
export const feedLine = (a) => [
  { text: "{event.killer.name}", color: "killer" },
  { text: feedWord(a), color: "feed" },
  { text: a.bounty ? "{event.killed.name} ({event.bounty})" : "{event.killed.name}", color: "killed" },
];

/** Why the answers can't make a feed yet, by step id. Empty when they can. */
export function feedProblems(a) {
  const out = {};
  if (!FEED_KILLS.some((k) => k.id === a.kills)) out.kills = "Pick which kills it shows.";
  const word = String(a.word ?? "").trim();
  if (!word) out.line = "Say what goes between the two names, like killed.";
  else if ([...word].length > FEED_WORD_MAX) out.line = `The words between the names are at most ${FEED_WORD_MAX} characters.`;
  else if (feedWord(a).length > FEED_PART_MAX)
    out.line = feedWord(a).includes(FEED_BRACE.token)
      ? "Each {…} in the words is kept as typed, which takes room in the design: use fewer of them."
      : "The words take too much room in the design: shorten them.";
  for (const k of ["color", "mine", "enemy"]) if (!HEX.test(a[k] || "")) out.look ??= "Colours are #rrggbb.";
  const lines = Number(a.lines);
  if (!(Number.isInteger(lines) && lines >= 1 && lines <= 6)) out.look ??= "It keeps 1 to 6 lines.";
  if (!FEED_NEWEST.some((n) => n.id === a.newest)) out.look ??= "Pick where a new line comes in.";
  const life = Number(a.life);
  if (!(life >= 0.5 && life <= 60)) out.look ??= "Each line stays 0.5 to 60 seconds.";
  const fade = Number(a.fade);
  if (!(fade >= 0 && fade <= 2)) out.look ??= "A line fades out over 0 to 2 seconds.";
  if (!ANCHORS.includes(a.anchor)) out.place = "Pick where the feed starts.";
  const v = a.sounds?.kill;
  if (v?.kind === "tone" && !TONES[v.tone]) out.sound = "Pick a tone.";
  if (v?.kind === "pack" && !String(v.path || "")) out.sound = "Pick one of the pack's sounds, or add your own.";
  return out;
}

export const KILL_FEED = {
  id: "kill-feed",
  title: "Kill feed",
  noun: "feed",
  styles: bannerStyles,
  sample: "Kill",
  blurb: "The last few kills as lines on the HUD (who killed whom, in their team's colours) that stay a few seconds and fade. The player can move and resize it.",
  steps: [
    { id: "kills", title: "Which kills", help: "Each kill the feed shows adds a line. The pack reads the kills from the kill line." },
    { id: "line", title: "What a line says", help: "The killer's name, your words, then the killed player's name. Each name takes its team's colour." },
    { id: "look", title: "How it looks", help: "Its lettering and colours, how many lines it keeps and how long each stays. A grid font is an image of 16 × 6 characters." },
    { id: "place", title: "Where it starts", help: "Where the feed starts on the screen. Players move and resize it in the client's layout editor, like every HUD part; this is only where it starts." },
    { id: "sound", title: "Sound", help: "A sound when you make a kill: your own file (WAV, WA2 or Ogg Vorbis, at most 10 seconds), one of the pack's, or a tone made here." },
    { id: "try", title: "Try it", help: "Make kills on the live stage and watch the lines come in and fade. The design is saved as you go." },
  ],

  start() {
    return {
      kills: "all", word: "killed", bounty: false,
      style: "client", color: "#ffffff", mine: "#60e070", enemy: "#ff6060",
      lines: 5, newest: "top", life: 4, fade: 0.5,
      anchor: "top-right", size: "m",
      sounds: { kill: { kind: "none" } },
    };
  },

  problems: feedProblems,

  /** The parts for `answers`; `before`, `fonts` and `paths` as for the HUD timer. */
  async build(a, design, { before = null, fonts = {}, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const takenEl = new Set((design.elements || []).map((e) => e.id));
    const takenPanels = new Set((design.elements || []).filter((e) => isPanelGroup(e) && !mine("elements").has(e.id)).map(panelNameOf));
    let gid = "killfeed";
    for (let n = 2; (takenEl.has(gid) && !mine("elements").has(gid)) || takenPanels.has(gid); n++) gid = `killfeed_${n}`;
    const id = (part) => freeId(`${gid}-${part}`, takenEl, mine("elements"));
    const takenFiles = new Set(paths);
    const fileStem = gid.replace(/_/g, "-");
    const files = [];
    const made = [];

    // The lettering: one of the pack's grid fonts, or the client's own (about 8 x 16).
    const style = String(a.style || "client");
    const font = style.startsWith("font:") ? style.slice(5) : null;
    const sheet = font && fonts[font];
    const line = sheet ? Math.max(1, Math.floor(sheet.height / 6)) : 16;
    const advance = sheet ? Math.max(1, Math.floor(sheet.width / 16)) : 8;

    // Sizes: a line's height sets the text's scale; the box is as wide as a line of long names
    // (a wide font is made smaller until it fits a panel) and as tall as its lines.
    const size = FEED_SIZES.find((x) => x.id === a.size) || FEED_SIZES[1];
    const lines = clampInt(a.lines, 1, 6, 5);
    const pad = 4;
    const parts = feedLine(a);
    const chars = 2 * FEED_NAME_CHARS + [...parts[1].text.replaceAll(FEED_BRACE.token, "{")].length + (a.bounty ? " (1000)".length : 0);
    const widthAt = (k) => Math.ceil(chars * advance * k + 2 * pad + 2 * Math.ceil(k));
    const scale = fitWidth(fitScale(size.gap - 2, line), widthAt);
    const w = Math.min(PANEL_MAX, widthAt(scale));
    const h = lines * size.gap;
    // The feed's lines line up with the side of the screen the feed is on (to the right at the
    // right, centred in the middle), so they sit at that side of the box, `pad` in.
    const [fx, fy] = ANCHOR_FRACTION[a.anchor] || ANCHOR_FRACTION["top-right"];
    const [dx, dy] = feedOffset(a.anchor);
    const life = Math.min(60, Math.max(0.5, Number(a.life) || 4));
    const fade = Math.min(2, Math.max(0, Number.isFinite(Number(a.fade)) ? Number(a.fade) : 0.5));

    const group = { id: gid, kind: "group", anchor: a.anchor, x: dx, y: dy, panel: { w, h, name: gid } };
    const feed = {
      id: id("lines"), kind: "feed", parent: gid,
      // The box runs from -fx * w to (1 - fx) * w about the group's point and the lines from its
      // top (the runtime puts a feed's top at y less fy of its lines' height, which is the box's).
      x: fx === 0 ? pad : fx === 1 ? -pad : 0, y: 0,
      feed: { max: lines, newest: a.newest === "bottom" ? "bottom" : "top", gap: size.gap, life, fade, mine: a.mine, enemy: a.enemy, line: parts },
      opts: { color: a.color, scale, ...(font ? { font } : {}) },
      outline: { color: "#000000", width: 1 },
    };
    const elements = [group, feed];
    made.push({
      what: `The feed: layer group ${gid}, with ${feed.id}`,
      where: `Design tab, Layers, HUD. It keeps ${lines} line${lines === 1 ? "" : "s"}, each for ${life} s; players move and resize it (panel ${gid}); it starts at the ${ANCHOR_WORDS[a.anchor]}${a.anchor === "top-right" ? ", under the energy number" : ""}.`,
      ids: elements.map((e) => ["elements", e.id]),
    });

    let sound = null;
    const v = a.sounds?.kill;
    if (v?.kind === "tone" && TONES[v.tone]) {
      const path = freeFile("sounds", `${fileStem}-kill`, "wav", takenFiles, mine("files"));
      const t = toneSound(v.tone, path.slice(7, -4));
      files.push(t);
      made.push({ what: "The kill sound, a tone", where: `Assets, sounds: ${t.path.slice(7)}`, file: t.path });
      sound = t.path;
    } else if (v?.kind === "pack" && (isSound(v.path) || isOgg(v.path))) sound = v.path;
    const show = { act: "show", target: feed.id,
      ...(parts.some((p) => p.text.includes(FEED_BRACE.token)) ? { vars: { [FEED_BRACE.name]: "{" } } : {}) };
    const play = sound ? [{ act: "sound", asset: sound, volume: 0.9 }] : [];
    const want = a.kills === "mine"
      ? [{ when: "kill.mine", actions: [show, ...play], label: `adds a line for each kill I make${sound ? ", with the kill sound" : ""}` },
        { when: "death", actions: [{ ...show }], label: "adds a line when I'm killed" }]
      : [{ when: "kill", actions: [show], label: "adds a line for every kill" },
        ...(sound ? [{ when: "kill.mine", actions: play, label: "plays the kill sound when I make a kill" }] : [])];
    const ids = ruleIds(design, want.length, before?.rules || []);
    const rules = want.map(({ label, ...r }, i) => {
      made.push({ what: `Rule ${ids[i]}: ${label}`, where: "When tab, Rules", ids: [["rules", ids[i]]] });
      return { id: ids[i], ...r };
    });
    return { elements, counters: [], rules, files, made };
  },
};

// ---- event sounds ------------------------------------------------------------------------------

/**
 * The moments the event sounds recipe can give a sound, each a rule's moment (rules.js MOMENTS):
 * `when` and `cond` for the rule, `param` the answer it needs besides its sound.
 */
export const EVENT_MOMENTS = [
  { id: "mykill", label: "I make a kill", when: "kill.mine" },
  { id: "mydeath", label: "I die", when: "death" },
  { id: "streak", label: "My streak reaches…", when: "streak", param: "streak" },
  { id: "otherkill", label: "A kill that isn't mine", when: "kill", cond: { mine: false } },
  { id: "goal", label: "A goal is scored", when: "goal" },
  { id: "flag", label: "A flag game is won", when: "flag_victory" },
  { id: "enter", label: "I enter an arena", when: "arena_enter" },
  { id: "message", label: "An arena message says…", when: "chat.arena", param: "text" },
  { id: "key", label: "I press a key", when: "key", param: "key" },
];
export const EVENT_STREAK = { min: 2, max: 10 };
export const EVENT_VOLUME = { min: 10, max: 100 };
export const EVENT_TEXT_MAX = 64;
/** The most moments a set has: one under the client's sound starts a second. */
export const EVENT_MAX = SOUND_LIMITS.starts - 1;

/** The moments that are on, in EVENT_MOMENTS's order. */
export const eventsOn = (a) => EVENT_MOMENTS.filter((m) => a.on?.[m.id] === true);

/** A moment as the Made list says it, with its setting: "My streak reaches 5". */
export function eventName(m, a) {
  if (m.id === "streak") return `My streak reaches ${clampInt(a.streak, EVENT_STREAK.min, EVENT_STREAK.max, 5)}`;
  if (m.id === "message") return `An arena message says ‘${String(a.text ?? "").trim()}’`;
  if (m.id === "key") return `I press ${a.key}`;
  return m.label;
}

/** A moment's rule without its actions: its moment and test. */
export function eventRule(m, a) {
  if (m.id === "streak") return { when: "streak", cond: { streak_is: clampInt(a.streak, EVENT_STREAK.min, EVENT_STREAK.max, 5) } };
  if (m.id === "message") return { when: "chat.arena", cond: { contains: String(a.text ?? "").trim() } };
  if (m.id === "key") return { when: momentId("key", a.key) };
  return { when: m.when, ...(m.cond ? { cond: { ...m.cond } } : {}) };
}

/** Why the answers can't make the sounds yet, by step id. Empty when they can. */
export function eventProblems(a) {
  const out = {};
  const on = eventsOn(a);
  if (!on.length) out.moments = "Pick at least one moment.";
  // The When tab counts each moment's sound as once a second at the busiest, and shows 90% of the
  // client's starts a second as over: one fewer keeps the set clear of it, with room for a sound more.
  if (on.length > EVENT_MAX) out.moments = `At most ${EVENT_MAX} moments: the client starts at most ${SOUND_LIMITS.starts} of a pack's sounds a second, and this leaves room for one more.`;
  for (const m of on) {
    if (m.id === "streak" && !(Number.isInteger(Number(a.streak)) && a.streak >= EVENT_STREAK.min && a.streak <= EVENT_STREAK.max))
      out.moments ??= `The streak is ${EVENT_STREAK.min} to ${EVENT_STREAK.max} kills.`;
    if (m.id === "message") {
      const text = String(a.text ?? "").trim();
      if (!text) out.moments ??= "Say what the arena message contains.";
      else if ([...text].length > EVENT_TEXT_MAX) out.moments ??= `The arena message's text is at most ${EVENT_TEXT_MAX} characters.`;
    }
    if (m.id === "key" && !KEYS.includes(a.key)) out.moments ??= "Pick a key.";
  }
  for (const m of on) {
    const v = a.sounds?.[m.id];
    const name = out.moments ? m.label.replace(/…$/, "") : eventName(m, a); // its setting as named, once it's a good one
    if (!v || v.kind === "none") out.sounds ??= `Give “${name}” a sound, or turn it off in Moments.`;
    else if (v.kind === "tone" && !TONES[v.tone]) out.sounds ??= `Pick a tone for “${name}”.`;
    else if (v.kind === "pack" && !(isSound(v.path) || isOgg(v.path))) out.sounds ??= `Pick one of the pack's sounds for “${name}”, or add your own.`;
    const vol = Number(a.volume?.[m.id] ?? 100);
    if (!(vol >= EVENT_VOLUME.min && vol <= EVENT_VOLUME.max)) out.sounds ??= `A volume is ${EVENT_VOLUME.min} to ${EVENT_VOLUME.max}%.`;
  }
  return out;
}

export const EVENT_SOUNDS = {
  id: "event-sounds",
  title: "Sound set",
  noun: "sound set",
  styles: () => [],
  sample: "",
  blurb: "Sounds on the game's moments: your kills and deaths, a streak, others' kills, a goal, a flag win, entering an arena, an arena message or a key. Nothing on the HUD.",
  steps: [
    { id: "moments", title: "Which moments", help: "Each moment you pick plays its own sound. The player's volume settings and the Packs menu's mute apply to every one." },
    { id: "sounds", title: "Sounds", help: "A sound for each moment: your own file (WAV, WA2 or Ogg Vorbis, at most 10 seconds), one of the pack's, or a tone made here." },
    { id: "try", title: "Try it", help: "Make the moments happen on the live stage and hear their sounds. The design is saved as you go." },
  ],

  start() {
    const tone = { mykill: "up", mydeath: "down", streak: "chime", otherkill: "blip", goal: "chime", flag: "chime", enter: "ding", message: "ding", key: "blip" };
    return {
      on: Object.fromEntries(EVENT_MOMENTS.map((m) => [m.id, m.id === "mykill" || m.id === "mydeath"])),
      streak: 5, text: "", key: "F8",
      sounds: Object.fromEntries(EVENT_MOMENTS.map((m) => [m.id, { kind: "tone", tone: tone[m.id] }])),
      volume: Object.fromEntries(EVENT_MOMENTS.map((m) => [m.id, 100])),
    };
  },

  problems: eventProblems,

  /**
   * The parts for `answers`: a rule for each moment that's on, playing its sound through the
   * runtime's sound action (so the player's volume, mute and the Packs menu apply, and the runtime
   * and client keep to 8 starts a second). A sound replaces itself while still playing (its key is
   * the file's), so a moment that comes in bursts holds one voice. `before` and `paths` as for the
   * HUD timer.
   */
  async build(a, design, { before = null, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const takenFiles = new Set(paths);
    const files = [];
    const made = [];
    const want = [];
    for (const m of eventsOn(a)) {
      const v = a.sounds?.[m.id];
      let asset = null;
      if (v?.kind === "tone" && TONES[v.tone]) {
        const path = freeFile("sounds", `events-${m.id}`, "wav", takenFiles, mine("files"));
        takenFiles.add(path);
        const t = toneSound(v.tone, path.slice(7, -4));
        files.push(t);
        made.push({ what: `The sound for “${eventName(m, a)}”, a tone`, where: `Assets, sounds: ${t.path.slice(7)}`, file: t.path });
        asset = t.path;
      } else if (v?.kind === "pack" && (isSound(v.path) || isOgg(v.path))) asset = v.path;
      if (!asset) continue;
      const volume = Math.min(EVENT_VOLUME.max, Math.max(EVENT_VOLUME.min, Number(a.volume?.[m.id] ?? 100) || 100)) / 100;
      want.push({ ...eventRule(m, a), actions: [{ act: "sound", asset, volume, key: soundKey(asset) }], label: eventName(m, a) });
    }
    const ids = ruleIds(design, want.length, before?.rules || []);
    const rules = want.map(({ label, ...r }, i) => {
      made.push({ what: `Rule ${ids[i]}: plays its sound when “${label}”`, where: "When tab, Rules", ids: [["rules", ids[i]]] });
      return { id: ids[i], ...r };
    });
    return { elements: [], counters: [], rules, files, made };
  },
};

// ---- ship aura ----------------------------------------------------------------------------

/** The aura's shapes: each a white picture the game tints with the aura's colour. */
export const AURA_SHAPES = [
  { id: "glow", label: "Glow", help: "A soft disc of light around the ship." },
  { id: "ring", label: "Ring", help: "A soft ring around the ship, clear in the middle." },
  { id: "sparks", label: "Sparks", help: "Eight soft dots in a ring: a spin shows only on this one." },
];
export const AURA_WHEN = [
  { id: "always", label: "Always", help: "Whenever the game draws your ship." },
  { id: "kill", label: "After a kill", help: "For a few seconds after each kill you make." },
  { id: "streak", label: "On a streak", help: "From a streak of kills until you die or change arenas." },
];
export const AURA_PULSES = [
  { id: "none", label: "Off" },
  { id: "gentle", label: "Gentle", rate: 0.6, scale: 0.88 },
  { id: "strong", label: "Strong", rate: 1.2, scale: 0.72 },
];
export const AURA_SPINS = [
  { id: "none", label: "Off", turns: 0 },
  { id: "slow", label: "Slow", turns: 0.25 },
  { id: "fast", label: "Fast", turns: 1 },
];
export const AURA_SIZE = { min: 24, max: 160 };
export const AURA_OPACITY = { min: 10, max: 100 };
export const AURA_SECONDS = { min: 1, max: 10 };
export const AURA_STREAK = { min: 2, max: 10 };
const AURA_FADE = 0.4;
const AURA_PICTURE = 128; // its side: the element stretches it to the aura's size

/**
 * The aura's picture for a shape: white, its alpha the shape, `AURA_PICTURE` square. The game
 * multiplies it by the tint, so one picture serves every colour.
 */
export function auraPicture(shape) {
  const s = AURA_PICTURE, data = new Uint8Array(s * s * 4);
  const R = 0.72; // the ring's and the sparks' radius, as a fraction of the half side
  const dots = Array.from({ length: 8 }, (_, i) => [R * Math.cos((i * Math.PI) / 4), R * Math.sin((i * Math.PI) / 4)]);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const dx = (x + 0.5 - s / 2) / (s / 2), dy = (y + 0.5 - s / 2) / (s / 2);
      const d = Math.hypot(dx, dy);
      let a;
      if (shape === "ring") a = Math.exp(-(((d - R) / 0.11) ** 2));
      else if (shape === "sparks") a = Math.max(...dots.map(([px, py]) => Math.max(0, 1 - Math.hypot(dx - px, dy - py) / 0.2) ** 0.9));
      else a = Math.max(0, 1 - d) ** 1.2;
      a *= Math.min(1, Math.max(0, (1 - d) / 0.12)); // to nothing at the picture's edge, so stretched it shows no square
      data.set([255, 255, 255, Math.round(255 * a)], (y * s + x) * 4);
    }
  return { width: s, height: s, data };
}

const auraWhen = (a) => (AURA_WHEN.some((w) => w.id === a.when) ? a.when : "always");

/** Why the answers can't make an aura yet, by step id: { [step]: message }. Empty when they can. */
export function auraProblems(a) {
  const out = {};
  const inRange = (v, r) => Number.isFinite(Number(v)) && Number(v) >= r.min && Number(v) <= r.max; // "" is 0: below every range
  if (!AURA_SHAPES.some((x) => x.id === a.shape)) out.look = "Pick a shape.";
  else if (!/^#[0-9a-f]{6}$/i.test(String(a.color))) out.look = "Pick a colour.";
  else if (!inRange(a.size, AURA_SIZE)) out.look = `The aura is ${AURA_SIZE.min} to ${AURA_SIZE.max} pixels across.`;
  else if (!inRange(a.opacity, AURA_OPACITY)) out.look = `Its opacity is ${AURA_OPACITY.min} to ${AURA_OPACITY.max}%.`;
  const when = auraWhen(a);
  if (when === "kill" && !inRange(a.seconds, AURA_SECONDS)) out.when = `It stays ${AURA_SECONDS.min} to ${AURA_SECONDS.max} seconds after a kill.`;
  if (when === "streak" && !(inRange(a.streak, AURA_STREAK) && Number.isInteger(Number(a.streak))))
    out.when = `The streak is ${AURA_STREAK.min} to ${AURA_STREAK.max} kills.`;
  return out;
}

/** When the aura shows, as words: "always shown", "shown for 3 s after each kill I make", "shown from a streak of 5 until I die or change arenas". */
export function auraWhenWords(a) {
  const when = auraWhen(a);
  if (when === "kill") return `shown for ${Number(a.seconds)} s after each kill I make`;
  if (when === "streak") return `shown from a streak of ${Number(a.streak)} until I die or change arenas`;
  return "always shown";
}

export const SHIP_AURA = {
  id: "ship-aura",
  title: "Ship aura",
  noun: "aura",
  styles: () => [],
  sample: "",
  blurb: "A glow that follows your ship on the map: always, after each kill or on a streak. Nothing on the HUD.",
  steps: [
    { id: "look", title: "Look", help: "How the aura looks around your ship. Other players see it only if they have your pack too." },
    { id: "when", title: "When", help: "When the aura shows. The game draws it only where it draws your ship, so it's gone while you're dead or watching someone else." },
    { id: "try", title: "Try it", help: "Make the moments happen on the live stage and watch your ship. The design is saved as you go." },
  ],

  start() {
    return { shape: "glow", color: "#4fc3ff", size: 64, opacity: 70, under: true, pulse: "gentle", spin: "none", when: "always", seconds: 3, streak: 5 };
  },

  problems: auraProblems,

  /**
   * The parts for `answers`: one image on the map that follows my ship (the under layer or the
   * world's), its picture (white, tinted by the colour), and for "after a kill" or "on a streak"
   * a rule that shows it and two that hide it: when I die, and when I enter an arena (which starts my
   * streak again). `before` and `paths` as for the HUD timer.
   */
  async build(a, design, { before = null, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const takenEl = new Set((design.elements || []).map((e) => e.id));
    const id = freeId("aura", takenEl, mine("elements"));
    const shape = AURA_SHAPES.some((x) => x.id === a.shape) ? a.shape : "glow";
    const path = freeFile("assets", `${id}-${shape}`, "png", new Set(paths), mine("files"));
    const files = [{ path, data: await pngBytes(auraPicture(shape)) }];
    const size = clampInt(a.size, AURA_SIZE.min, AURA_SIZE.max, 64);
    const alpha = clampInt(a.opacity, AURA_OPACITY.min, AURA_OPACITY.max, 70) / 100;
    const pulse = AURA_PULSES.find((p) => p.id === a.pulse && p.rate);
    const turns = AURA_SPINS.find((p) => p.id === a.spin)?.turns || 0;
    const when = auraWhen(a);
    const layer = a.under === false ? "world" : "under";
    const element = {
      id, kind: "image", layer, follow: "me", asset: path,
      x: -Math.round(size / 2), y: -Math.round(size / 2), w: size, h: size,
      opts: {
        tint: String(a.color).toLowerCase(), alpha, blend: "add",
        // Its size only: a pulse of its opacity would swing back up while a hidden aura fades out.
        ...(pulse ? { pulse: { rate: pulse.rate, scale: pulse.scale } } : {}),
        ...(turns ? { spin: Math.round(turns * 2 * Math.PI * 10000) / 10000 } : {}),
      },
      ...(when === "always" ? {} : { visible: "shown", ...(when === "kill" ? { life: Number(a.seconds) } : {}), fade: AURA_FADE }),
    };
    const made = [
      { what: `The aura: image ${id}, following my ship, ${auraWhenWords(a)}`,
        where: `Design tab, Layers, ${layer === "under" ? "Under ships and names" : "World"}`, ids: [["elements", id]] },
      { what: `The aura's picture, ${AURA_SHAPES.find((x) => x.id === shape).label.toLowerCase()}, white so the colour tints it`, where: `Assets: ${path.slice(7)}`, file: path },
    ];
    const want = when === "always" ? [] : [
      when === "kill"
        ? { when: "kill.mine", actions: [{ act: "show", target: id }], label: "shows the aura when I make a kill" }
        : { when: "streak", cond: { streak_is: clampInt(a.streak, AURA_STREAK.min, AURA_STREAK.max, 5) }, actions: [{ act: "show", target: id }],
          label: `shows the aura when my streak reaches ${clampInt(a.streak, AURA_STREAK.min, AURA_STREAK.max, 5)}` },
      { when: "death", actions: [{ act: "hide", target: id }], label: "hides the aura when I die" },
      // A new arena starts my streak again, and a shown element stays shown across it: hide it there too.
      { when: "arena_enter", actions: [{ act: "hide", target: id }], label: "hides the aura when I enter an arena" },
    ];
    const ids = ruleIds(design, want.length, before?.rules || []);
    const rules = want.map(({ label, ...r }, i) => {
      made.push({ what: `Rule ${ids[i]}: ${label}`, where: "When tab, Rules", ids: [["rules", ids[i]]] });
      return { id: ids[i], ...r };
    });
    return { elements: [element], counters: [], rules, files, made };
  },
};

// ---- Multi Kill ------------------------------------------------------------------------------

/** The counts in a row Multi Kill has a title for: the top one stands for every count above it. */
export const MULTI_TIERS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
export const MULTI_TITLES = {
  2: "DOUBLE KILL", 3: "TRIPLE KILL", 4: "QUAD KILL", 5: "PENTA KILL", 6: "HEXA KILL",
  7: "HEPTA KILL", 8: "OCTA KILL", 9: "NONA KILL", 10: "DECA KILL",
};
/** How far apart kills in a row may be, in seconds. */
export const MULTI_WITHIN = { min: 1, max: 10 };
/** Where the titles can top out. */
export const MULTI_TOP = { min: 3, max: 10 };
/** The most particles a tier's burst has (the runtime's limit). */
const MULTI_BURST_MAX = 64;

export const MULTI_SOUNDS = [{ id: "kill", label: "With each title" }];

/** The tiers for these answers: 2 in a row up to the top, which stands for every count above it. */
export const multiTiers = (a) => MULTI_TIERS.filter((t) => t <= clampInt(a.top, MULTI_TOP.min, MULTI_TOP.max, 10));
/** The title shown at `t` in a row, trimmed as the build trims it. */
const multiTitle = (a, t) => String(a.titles?.[t] ?? "").trim().slice(0, TITLE_MAX);
/** How many particles the burst at `t` in a row has: 8 more at each tier, at most 64. */
export const multiBurstCount = (t) => Math.min(MULTI_BURST_MAX, 8 * (t - 1));

/**
 * The burst's size in words, from `from` in a row to the top: the same at every count (when the
 * start's burst is already the top's), growing at each count, or growing until it reaches 64 (at 9
 * in a row) and staying there. A start above the top counts as the top, as the build has it.
 */
export function multiBurstWords(from, top) {
  from = Math.min(from, top);
  const first = multiBurstCount(from), last = multiBurstCount(top);
  if (first === last) return `${first} particles at ${from} in a row and up.`;
  let full = from;
  while (multiBurstCount(full) < last) full++;
  return full === top
    ? `It grows at each count: ${first} particles at ${from} in a row, up to ${last} at ${top}.`
    : `It grows with the count: ${first} particles at ${from} in a row, up to ${last} from ${full} in a row.`;
}

/** Why the answers can't make a Multi Kill yet, by step id. Empty when they can. */
export function multiProblems(a) {
  const out = {};
  const within = Number(a.within);
  if (!(Number.isFinite(within) && within >= MULTI_WITHIN.min && within <= MULTI_WITHIN.max)) out.when = "Kills count in a row within 1 to 10 seconds of the last.";
  const top = Number(a.top);
  if (!Number.isInteger(top) || top < MULTI_TOP.min || top > MULTI_TOP.max) out.when ??= "The titles top out at 3 to 10 in a row.";
  else {
    for (const t of multiTiers(a)) if (!multiTitle(a, t)) out.words ??= `Give ${t} in a row${t === top ? " and up" : ""} a title.`;
  }
  for (const k of ["color", "back"]) if (!HEX.test(a[k] || "")) out.look ??= "Colours are #rrggbb.";
  const secs = Number(a.seconds);
  if (!(secs >= 1 && secs <= 5)) out.look ??= "The banner stays 1 to 5 seconds.";
  if (!ANCHORS.includes(a.anchor)) out.place = "Pick where the banner starts.";
  if (a.burst !== "none" && !BURSTS[a.burst]) out.effects ??= "Pick a burst.";
  const from = Number(a.burstFrom);
  // Past the top, the burst starts at the top: lowering the top leaves it a good answer.
  if (a.burst !== "none" && !(Number.isInteger(from) && from >= 2 && from <= MULTI_TOP.max)) out.effects ??= "The burst starts at 2 to 10 in a row.";
  const v = a.sounds?.kill;
  if (v?.kind === "tone" && !TONES[v.tone]) out.effects ??= "Pick a tone.";
  if (v?.kind === "pack" && !String(v.path || "")) out.effects ??= "Pick one of the pack's sounds, or add your own.";
  return out;
}

export const MULTI_KILL = {
  id: "multi-kill",
  title: "Multi Kill",
  noun: "banner",
  styles: bannerStyles,
  sample: "TRIPLE",
  blurb: "A banner for kills close together: DOUBLE KILL, TRIPLE KILL and on to DECA KILL, with a sound and, from a count you pick, a burst. The player can move and resize it.",
  steps: [
    { id: "when", title: "Kills in a row", help: "Your kills count in a row while each comes within a few seconds of the last. Each count shows its own title." },
    { id: "words", title: "What it says", help: "A title for each count. The top one also stands for every count above it." },
    { id: "look", title: "How it looks", help: "Its shape, lettering and colours, and how long it stays. A grid font is an image of 16 × 6 characters." },
    { id: "place", title: "Where it starts", help: "Where the banner starts on the screen. Players move and resize it in the client's layout editor, like every HUD part; this is only where it starts." },
    { id: "effects", title: "Sound and burst", help: "A sound with each title (a note that rises at each count, your own file, one of the pack's, or a tone made here) and a burst of particles at your ship that grows with the count." },
    { id: "try", title: "Try it", help: "Make kills on the live stage and watch the banner. The design is saved as you go." },
  ],

  start() {
    return {
      within: 3, top: 10, titles: { ...MULTI_TITLES }, count: true,
      shape: "ribbon", style: "client", color: "#ff9040", back: "#200c04", size: "m", seconds: 2,
      anchor: "top", burst: "sparks", burstFrom: 4,
      sounds: { kill: { kind: "rising" } },
    };
  },

  problems: multiProblems,

  /**
   * The parts for `answers`: the banner (a HUD panel group, as the streak banner's), a rule for each
   * count, "I make a kill, in a row within S s, count is N" (the top one "at least N"), showing the
   * banner with that count's title, its sound and its burst, and a rule that hides the banner when I
   * enter an arena. `before`, `fonts` and `paths` as for the HUD timer.
   */
  async build(a, design, { before = null, fonts = {}, paths = [] } = {}) {
    const mine = (k) => new Set(before?.[k] || []);
    const { gid, id } = bannerIds(design, before, "multikill");
    const takenFiles = new Set(paths);
    const fileStem = gid.replace(/_/g, "-");
    const files = [];
    const made = [];
    const tiers = multiTiers(a);
    const top = tiers.at(-1);
    const within = Math.min(MULTI_WITHIN.max, Math.max(MULTI_WITHIN.min, Number(a.within) || 3));
    const { elements } = bannerGroup(a, { gid, id, made, fonts, titles: tiers.map((t) => multiTitle(a, t)), countWidest: `${top} IN A ROW` });

    // The sound for each count: a note a step higher at each (a file each), or one sound for all.
    const v = a.sounds?.kill;
    const soundFor = new Map();
    if (v?.kind === "rising") {
      tiers.forEach((t, i) => {
        const path = freeFile("sounds", `${fileStem}-${t}`, "wav", takenFiles, mine("files"));
        const f = risingSound(i, path.slice(7, -4));
        files.push(f);
        soundFor.set(t, f.path);
        made.push({ what: `The sound for ${multiTitle(a, t)}, a rising note (${i + 1} of ${tiers.length})`, where: `Assets, sounds: ${f.path.slice(7)}`, file: f.path });
      });
    } else if (v?.kind === "tone" && TONES[v.tone]) {
      const path = freeFile("sounds", `${fileStem}-kill`, "wav", takenFiles, mine("files"));
      const f = toneSound(v.tone, path.slice(7, -4));
      files.push(f);
      made.push({ what: "The banner's sound, a tone", where: `Assets, sounds: ${f.path.slice(7)}`, file: f.path });
      for (const t of tiers) soundFor.set(t, f.path);
    } else if (v?.kind === "pack" && (isSound(v.path) || isOgg(v.path))) {
      for (const t of tiers) soundFor.set(t, v.path);
    }
    const look = BURSTS[a.burst];
    const from = clampInt(a.burstFrom, 2, top, Math.min(4, top));

    const want = tiers.map((t) => {
      const last = t === top;
      const title = multiTitle(a, t);
      const vars = { title, ...(a.count ? { count: last ? "{chain} IN A ROW" : `${t} IN A ROW` } : {}) };
      const sound = soundFor.get(t);
      const burst = look && t >= from
        ? [{ act: "burst", spec: { ...JSON.parse(JSON.stringify(look.spec)), count: multiBurstCount(t), at: "me" } }] : [];
      return {
        when: "kill.mine", within, cond: last ? { chain_at_least: t } : { chain_is: t },
        actions: [{ act: "show", target: gid, vars }, ...(sound ? [{ act: "sound", asset: sound, volume: 0.9 }] : []), ...burst],
        label: `shows ${title} at ${t} kills in a row${last ? " and up" : ""}`,
      };
    });
    // Entering an arena starts the count again (runtime 1.11.1), and the banner from the last
    // arena goes at once, not at the end of its seconds.
    want.push({ when: "arena_enter", actions: [{ act: "hide", target: gid }], label: "hides the banner when I enter an arena" });
    const ids = ruleIds(design, want.length, before?.rules || []);
    const rules = want.map(({ label, ...r }, i) => {
      made.push({ what: `Rule ${ids[i]}: ${label}`, where: "When tab, Rules", ids: [["rules", ids[i]]] });
      return { id: ids[i], ...r };
    });
    return { elements, counters: [], rules, files, made };
  },
};

// ---- Player settings ---------------------------------------------------------------------------

/** A name the recipe gives a setting: what the client's settings panel shows (the look takes 64). */
export const SETTING_NAME = { min: 1, max: 40 };
const HEX6 = /^#[0-9a-f]{6}$/i;

// Key-order-free JSON, to tell whether a field still holds what a build put there.
const canonOf = (v) => (Array.isArray(v) ? `[${v.map(canonOf).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonOf(v[k])}`).join(",")}}`
    : JSON.stringify(v));
const fieldOf = (e, path) => path.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), e);
/** Whether `design` still holds one of a build's patch entries ({ id, path, value }) as it made it. */
export const patchHolds = (design, p) => {
  const e = (design.elements || []).find((x) => x.id === p.id);
  return !!e && canonOf(fieldOf(e, p.path)) === canonOf(p.value);
};
function putField(e, path, v) {
  const ks = path.split(".");
  let o = e;
  for (const k of ks.slice(0, -1)) o = o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? o[k] : (o[k] = {});
  if (v === undefined) delete o[ks.at(-1)];
  else o[ks.at(-1)] = JSON.parse(JSON.stringify(v));
}

/**
 * `design` with the fields a build's `patch` set given back what they held before it, where they
 * still hold what it put there (a field changed by hand since stays). A new design.
 */
export function unpatch(design, patch = []) {
  if (!patch?.length) return design;
  const d = JSON.parse(JSON.stringify(design));
  const byId = new Map((d.elements || []).map((e) => [e.id, e]));
  for (const p of patch) {
    const e = byId.get(p.id);
    if (e && canonOf(fieldOf(e, p.path)) === canonOf(p.value)) putField(e, p.path, p.was);
  }
  return d;
}

/** `design` with each of `patch`'s fields set ({ id, path, value }). Changes `design`. */
function patchIn(design, patch = []) {
  const byId = new Map((design.elements || []).map((e) => [e.id, e]));
  for (const p of patch) { const e = byId.get(p.id); if (e) putField(e, p.path, p.value); }
  return design;
}

const words = (id) => String(id).replace(/[-_]+/g, " ").trim();
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The HUD parts the recipe offers, in the design's order, as they are without `before`'s patch: the
 * groups players can move (each recipe's part is one). Each is { id, canHide (it has no Shown while
 * of the author's), shownBy (the look key its Shown while reads, when it reads one: players can hide
 * it already; shownOn when it's shown while that setting is on), colours (the hex colours its words are drawn in, each once, upper case), colourKeys
 * (the look keys its words' colours read already), texts }.
 */
export function settingParts(design, before = null) {
  const base = unpatch(design, before?.patch);
  const els = base.elements || [];
  return els.filter(isPanelGroup).map((g) => {
    const under = new Set([g.id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const e of els) if (!under.has(e.id) && under.has(e.parent)) { under.add(e.id); grew = true; }
    }
    const texts = els.filter((e) => e.kind === "text" && e.id !== g.id && under.has(e.id) && HEX6.test(String(e.opts?.color ?? "")));
    const colours = [...new Set(texts.map((t) => t.opts.color.toUpperCase()))];
    const shownBy = typeof g.shown_if?.look === "string" ? g.shown_if.look : null;
    const shownOn = shownBy !== null && g.shown_if.equals === true;
    const colourKeys = [...new Set(els.filter((e) => e.kind === "text" && under.has(e.id) && typeof e.opts?.color?.look === "string")
      .map((e) => e.opts.color.look))];
    return { id: g.id, canHide: g.shown_if === undefined, shownBy, shownOn, colours, colourKeys, texts };
  });
}

/**
 * The settings `a` asks for, in order: { id (the answers' name for it), type, key (the one it would
 * like), name (the one it starts with), value (its default), part, colour }. A Made entry with a
 * `key` names a look row: the Made list leaves it out once the look has none with that key; one with
 * `bound` (patch entries) goes once the design holds none of them (Undo, or changed by hand).
 */
export function settingWants(design, a, before = null) {
  const out = [];
  for (const p of settingParts(design, before)) {
    const pick = a.picks?.[p.id];
    if (!pick) continue;
    if (pick.hide && p.canHide) out.push({ id: `show:${p.id}`, type: "bool", key: `show_${p.id}`, name: capital(`show ${words(p.id)}`), value: true, part: p.id });
    if (pick.colour) {
      p.colours.forEach((c, i) => out.push({
        id: `colour:${p.id}:${c}`, type: "color", key: `${p.id}_colour${i ? `_${i + 1}` : ""}`,
        name: capital(`${words(p.id)} colour${p.colours.length > 1 ? ` ${i + 1}` : ""}`), value: c, part: p.id, colour: c,
      }));
    }
  }
  return out;
}

/** The name `a` gives a wanted setting, trimmed: the one it starts with until the author types one. */
export const settingName = (a, w) => (typeof a.names?.[w.id] === "string" ? a.names[w.id].trim() : w.name);

/**
 * Where each wanted setting goes, beside the look's rows `look` (the `[[setting]]` tables, `before`'s
 * own left out: a build makes those again): { keys: Map(want id -> { key, reused, default }), rows
 * (the new rows, in order), theirs (the rows it keeps), kept (`before`'s rows these answers don't
 * make again: still in the look while something else names them) }. A setting the author has with
 * the key and type it wants is used as it is, with its own default; any other gets a key no row has.
 */
export function settingKeys(design, a, before = null, look = []) {
  const mine = new Set(before?.settings || []);
  const rowsNow = (Array.isArray(look) ? look : []).filter((r) => r && typeof r === "object");
  const theirs = rowsNow.filter((r) => !mine.has(r.key));
  const wants = settingWants(design, a, before);
  const wanted = new Set(wants.map((w) => freeKey(w.key, [])));
  // Its own rows no want takes by its plain key: a new key keeps clear of one of another type.
  const apart = rowsNow.filter((r) => mine.has(r.key) && !wanted.has(r.key));
  const player = a.who !== "everyone";
  const keys = new Map(), rows = [], taken = [...theirs], used = new Set();
  for (const w of wants) {
    const want = freeKey(w.key, []);
    // One per team can't back a Shown while, nor take one colour: it's left to the author.
    const same = !used.has(want) && theirs.find((r) => r.key === want && r.type === w.type && r.per_team === undefined);
    if (same) {
      const ok = w.type === "bool" ? typeof same.default === "boolean" : HEX6.test(String(same.default ?? ""));
      keys.set(w.id, { key: want, reused: true, default: ok ? same.default : w.value, name: typeof same.name === "string" ? same.name : want });
      used.add(want);
      continue;
    }
    // A kept row of its own type is the one it makes again, in place; one of another type it keeps clear of.
    const key = freeKey(w.key, [...taken, ...apart.filter((r) => r.type !== w.type)]);
    const row = { key, type: w.type, name: settingName(a, w), default: w.value, ...(player ? { player: true } : {}) };
    taken.push(row);
    rows.push(row);
    used.add(key);
    keys.set(w.id, { key, reused: false, default: w.value, name: row.name });
  }
  // Those not made again, in place or otherwise, stay beside the new rows (the look's count has them).
  const kept = rowsNow.filter((r) => mine.has(r.key) && !rows.some((x) => x.key === r.key));
  return { keys, rows, theirs, kept };
}

/**
 * What stops `a` (by step): nothing to change, names, and the look's count of settings (the spec's
 * limits keep a valid look within the store's bytes, lookRoom). `design` as it is now, `before` the
 * build it holds (its patch and its settings' keys), `look` the look's rows (null when
 * manifest.toml's settings can't be read).
 */
export function settingsProblems(a, { design = null, before = null, look = [] } = {}) {
  const out = {};
  if (!design) return out;
  if (look === null) {
    out.parts = "manifest.toml's settings can't be read, so there's nowhere to put these: start them again on the Look tab first.";
    return out;
  }
  const wants = settingWants(design, a, before);
  if (!settingParts(design, before).length) {
    out.parts = "The design has no HUD part players can move yet. Make one with another recipe (a timer, a banner, a feed), or make a group on the HUD that players can move.";
  } else if (!wants.length) out.parts = "Pick something players can change.";
  if (!wants.length) return out;
  const { keys, rows, theirs, kept } = settingKeys(design, a, before, look);
  const all = theirs.length + kept.length + rows.length;
  if (all > LIMITS.settings) out.parts = `The look holds ${LIMITS.settings} settings at most, and this makes ${all}: pick fewer, or delete some on the Look tab.`;
  const named = new Map();
  for (const w of wants) {
    if (keys.get(w.id).reused) continue;
    const n = settingName(a, w);
    const chars = [...n].length;
    if (chars < SETTING_NAME.min || chars > SETTING_NAME.max) { out.names = `Each name is ${SETTING_NAME.min} to ${SETTING_NAME.max} characters long.`; break; }
    const k = n.toLowerCase();
    if (named.has(k)) { out.names = `Two settings are called “${n}”: give each its own name, so players can tell them apart.`; break; }
    named.set(k, w);
  }
  return out;
}

export const PLAYER_SETTINGS = {
  id: "player-settings",
  title: "Player settings",
  noun: "settings",
  styles: () => [],
  sample: "",
  blurb: "Lets players hide a HUD part, or change the colour of its words, in the client's settings for the pack. Each choice is a setting on the Look tab.",
  rebuilt: "The settings and the Shown while and Colour fields that use them are made again from these answers, so finish here before changing them by hand.",
  steps: [
    { id: "parts", title: "What they change", help: "The design's HUD parts that players can move. Hiding one hides all of it; a colour takes over the colour of its words. Players already move and resize each part in the client's layout editor." },
    { id: "names", title: "What they're called", help: "What the client's settings for the pack call each one. A setting of yours that the recipe uses keeps its own name." },
    { id: "who", title: "Who changes them", help: "Each player for themselves, or the zone and an arena's owner for everyone there." },
    { id: "try", title: "Try it", help: "Flip the settings on the live stage. The design is saved as you go." },
  ],

  start() {
    return { picks: {}, names: {}, who: "player" };
  },

  problems: settingsProblems,
  // Answers that ask for nothing still build (nothing), so unticking the last box takes the last build back.
  none: (a, design, before, look) => look !== null && settingWants(design, a, before).length === 0,

  /**
   * The settings for `answers` and the bindings that use them: each part picked to hide gets a
   * Shown while on its setting (an on or off, on to start with), and each colour of its words a
   * colour setting that those words take their colour from. A build puts no parts in the design: it
   * patches the author's (`patch`, each field's old value kept, so the next build or Undo gives it
   * back) and names the look's new rows (`settings`). `before` as for the HUD timer, with its patch
   * and its settings' keys; `look` the look's `[[setting]]` rows.
   */
  async build(a, design, { before = null, look = [] } = {}) {
    const base = unpatch(design, before?.patch);
    const parts = new Map(settingParts(base).map((p) => [p.id, p]));
    // Its own rows by key alone (the patch is already taken back): the same keys the names step shows.
    const { keys, rows } = settingKeys(base, a, { settings: before?.settings ?? [] }, look);
    const patch = [];
    const made = rows.map((r) => ({ what: `The setting ${r.key}, “${r.name}”${r.player ? ": each player sets their own" : ""}`, where: "Look tab, Settings", key: r.key }));
    for (const w of settingWants(base, a)) {
      const k = keys.get(w.id);
      const p = parts.get(w.part);
      const reused = (bound) => { if (k.reused) made.push({ what: `Your setting ${k.key}, “${k.name}”, used as it is`, where: "Look tab, Settings", key: k.key, bound }); };
      if (w.type === "bool") {
        const g = base.elements.find((e) => e.id === p.id);
        const entry = { id: p.id, path: "shown_if", value: { look: k.key, equals: true, default: k.default }, was: g.shown_if };
        patch.push(entry);
        reused([entry]);
        made.push({ what: `${p.id}, drawn only while ${k.key} is on`, where: "Design tab: its Shown while", ids: [["elements", p.id]], bound: [entry] });
      } else {
        const texts = p.texts.filter((t) => t.opts.color.toUpperCase() === w.colour);
        const entries = texts.map((t) => ({ id: t.id, path: "opts.color", value: { look: k.key, default: k.default }, was: t.opts.color }));
        patch.push(...entries);
        reused(entries);
        made.push({ what: `${texts.map((t) => t.id).join(", ")}: ${texts.length > 1 ? "their" : "its"} colour from ${k.key}`, where: "Design tab: Colour", ids: texts.map((t) => ["elements", t.id]), bound: entries });
      }
    }
    return { elements: [], counters: [], rules: [], files: [], patch, settings: rows, made };
  },
};

/** Every recipe, in the order the start page lists them. */
export const RECIPES = [HUD_TIMER, STREAK_BANNER, TEAM_SCOREBOARD, KILL_FEED, EVENT_SOUNDS, SHIP_AURA, MULTI_KILL];
export const recipeById = (id) => RECIPES.find((r) => r.id === id) || null;

/** The steps a recipe shows for these answers: those it doesn't skip. */
export const stepsFor = (recipe, answers) => recipe.steps.filter((s) => !s.skip?.(answers));
