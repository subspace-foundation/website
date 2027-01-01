// The design editor's Name effects tab: effects players wear on their names (spec page
// name-effects), drawn by the designer runtime (1.11.0) round the name labels, for everyone in the
// arena who holds the pack. The zone decides who wears which and tells the pack (DATA ALL and SET);
// this tab makes the recipes and the zone's settings.
//
// What a design keeps of an effect (design.name_effects; the runtime reads id, glow and emitters):
//
//   { id = 1, name = "Embers", access = "free",
//     glow = { color = "#ff6a20", alpha = 0.4, pulse = 1.2, image = "assets/name-effects/glow.png" },
//     emitters = { { from = "above", rate = 8, life = { 0.6, 1 }, speed = { 10, 30 },
//       angle = { -110, -70 }, scale = { 1, 0 }, alpha = { 1, 0 }, color = "#ffb040",
//       blend = "add", drag = 0, gravity = -20, image = "assets/name-effects/dot.png" } } }
//
//   id       the effect id the zone names, 1-255, unique
//   name     the name the zone's settings give it (Effect<id> = <name>), 1-32 ASCII characters
//   access   who may wear it in the zone's settings: "free", "staff", "earned" or "squad" (with
//            squad = "<squad name>"); only the zone config on this tab uses it
//   glow     a box of light behind the label (its image tinted, or a filled box), pulsing `pulse`
//            times a second; none: no glow
//   emitters particles started `rate` a second from a side of the label, as oss.burst takes them:
//            angle in degrees (0 right, 90 down), each pair a range (life, speed, angle) or a start
//            and an end (scale, alpha)
//
// The spec's budget is kept by the runtime: at most 24 live particles a name. The tab counts them
// (rate × longest life, summed over the emitters) and refuses a change that takes an effect past
// 24, so what the author sees is what players get.
//
// The images at assets/name-effects/glow.png and dot.png belong to this tab: the page draws them
// (white, tinted by each effect's colours), and a save writes those the design's effects use and
// leaves out those they don't. An effect may use the pack's own images instead.
//
// The functions down to the DOM section are pure, for node tests.

import { ACCESS, NAME_MAX } from "./skins-page.js";
import { encodePng } from "./skin-art.js";
import { cosmeticPanel, withoutLuaComments } from "./cosmetic.js";
import { elementUsesOf } from "./assets.js";

export const NFX_DIR = "assets/name-effects";
export const GLOW_PATH = `${NFX_DIR}/glow.png`;
export const DOT_PATH = `${NFX_DIR}/dot.png`;
/** A file this tab writes (its glow or dot), so a save replaces it. */
export const isNfxFile = (path) => path === GLOW_PATH || path === DOT_PATH;
/** The spec's budget: live particles a name. */
export const PER_NAME = 24;
export const MAX_EMITTERS = 4;
export const FROMS = Object.freeze([["above", "Above the name"], ["below", "Below it"], ["sides", "Its sides"], ["around", "All round it"], ["inside", "Over it"]]);

/**
 * The design's effects: the tables in its list, or none when design.lua has no list there. A nil or
 * a number written there by hand is no effect, and the runtime (1.11.0) reads every table past it
 * as the tab does; adding or removing an effect here writes the list without them.
 */
export const nfxList = (design) => (Array.isArray(design?.name_effects) ? design.name_effects.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : []);

const num = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) && v !== null && v !== "" ? Math.max(lo, Math.min(hi, x)) : d; };
/** A pair as the runtime holds it: [a, b], one number meaning both, or the defaults. */
export function pairOf(v, lo, hi, d1, d2) {
  if (Array.isArray(v)) return [num(v[0], lo, hi, d1), num(v[1], lo, hi, d2)];
  if (typeof v === "number") { const x = num(v, lo, hi, d1); return [x, x]; }
  return [d1, d2];
}

/** The particles an emitter keeps alive: its rate times its longest life. */
export const emitterCount = (em) => num(em?.rate, 0, 64, 0) * Math.max(...pairOf(em?.life, 0.05, 5, 0.5, 1));
/** The particles an effect keeps alive on one name (the runtime holds it to PER_NAME). */
export const particleCount = (fx) => (Array.isArray(fx?.emitters) ? fx.emitters : []).reduce((n, em) => n + emitterCount(em), 0);
/** A count as the tab says it: whole, or to one place. */
export const countWords = (n) => (Math.round(n * 10) / 10).toString();

// What the zone's settings can't hold (as for skins): a comment starts at ";", a line ends a value,
// and the server reads global.conf as Latin-1.
const CONFIG_BAD = /[;\n\r]/;
const ASCII = /^[\x20-\x7e]*$/;
const NOT_ASCII = "Use plain letters, digits and punctuation (ASCII) for the zone's settings: the server reads global.conf as Latin-1, so other letters come out garbled.";

/** An effect's problems, [{ field, message }]: its name, id, squad and particles (`all` is every effect). */
export function nfxProblems(fx, all = [fx]) {
  const out = [];
  const name = typeof fx.name === "string" ? fx.name : "";
  if (!name.trim() || [...name].length > NAME_MAX)
    out.push({ field: "name", message: `An effect's name is 1 to ${NAME_MAX} characters.` });
  else if (name !== name.trim())
    out.push({ field: "name", message: "An effect's name doesn't start or end with a space: the zone's settings would drop it." });
  else if (CONFIG_BAD.test(name))
    out.push({ field: "name", message: 'An effect\'s name has no ";": in the zone\'s settings, it starts a comment.' });
  else if (!ASCII.test(name))
    out.push({ field: "name", message: NOT_ASCII });
  else if (/^\d+$/.test(name) || name.toLowerCase() === "off")
    out.push({ field: "name", message: 'Players type ?nameeffect <name or id>, so a name isn\'t a number or "off".' });
  else if (all.filter((x) => typeof x?.name === "string" && x.name.toLowerCase() === name.toLowerCase()).length > 1)
    out.push({ field: "name", message: `Another effect is called ${name}: ?nameeffect reads a name whatever its case, so each needs its own.` });
  if (!ACCESS.some(([v]) => v === fx.access))
    out.push({ field: "access", message: "Pick who may wear it: the zone's settings name it only once that's chosen." });
  if (fx.access === "squad") {
    const sq = typeof fx.squad === "string" ? fx.squad.trim() : "";
    if (!sq) out.push({ field: "squad", message: "Name the squad whose members may wear it." });
    else if (/[;=:\[\]\n\r]/.test(sq)) out.push({ field: "squad", message: 'A squad name for the settings has no ";", "=", ":", "[" or "]".' });
    else if (!ASCII.test(sq)) out.push({ field: "squad", message: NOT_ASCII });
    else if (/^[#/]/.test(sq)) out.push({ field: "squad", message: 'A squad name doesn\'t start with "#" or "/": the zone\'s settings read such a line as a directive or a comment.' });
    else {
      // The first effect to name the squad sets how it's written; a later one written otherwise is told.
      const other = all.find((x) => x?.access === "squad" && typeof x.squad === "string" && x.squad.trim().toLowerCase() === sq.toLowerCase());
      if (other && other.squad.trim() !== sq) out.push({ field: "squad", message: `Write the squad as ${other.squad.trim()}, as another effect does: the zone reads squad names whatever their case.` });
    }
  }
  if (!Number.isInteger(fx.id) || fx.id < 1 || fx.id > 255)
    out.push({ field: "id", message: "An effect's id is a whole number from 1 to 255." });
  else if (all.filter((x) => x.id === fx.id).length > 1)
    out.push({ field: "id", message: `Effect id ${fx.id} is used twice.` });
  const n = particleCount(fx);
  if (n > PER_NAME)
    out.push({ field: "particles", message: `It keeps ${countWords(n)} particles alive on a name; the game draws at most ${PER_NAME}, so some would never show. Lower a rate or a life.` });
  if (!Array.isArray(fx.emitters) || !fx.emitters.length) {
    if (!fx.glow) out.push({ field: "particles", message: "It has no glow and no emitters, so it draws nothing." });
  }
  return out;
}

// The starting recipes: each is the author's to change.
const ember = (over = {}) => ({
  from: "above", rate: 8, life: [0.6, 1], speed: [10, 30], angle: [-110, -70], scale: [1, 0], alpha: [1, 0],
  color: "#ffb040", blend: "add", drag: 0, gravity: -20, image: DOT_PATH, ...over,
});
export const STARTS = Object.freeze({
  embers: { name: "Embers", glow: { color: "#ff6a20", alpha: 0.4, pulse: 1.2, image: GLOW_PATH }, emitters: [ember()] },
  sparkles: {
    name: "Sparkles", glow: { color: "#fff2a8", alpha: 0.25, pulse: 0, image: GLOW_PATH },
    emitters: [ember({ from: "around", rate: 10, life: [0.4, 0.8], speed: [0, 8], angle: [0, 360], scale: [1.2, 0.2], color: "#fff6c0", gravity: 0 })],
  },
  frost: {
    name: "Frost", glow: { color: "#7fd4ff", alpha: 0.35, pulse: 0.5, image: GLOW_PATH },
    emitters: [ember({ from: "below", rate: 6, life: [0.8, 1.4], speed: [4, 12], angle: [60, 120], scale: [0.8, 0.4], alpha: [0.9, 0], color: "#d8f4ff", gravity: 10 })],
  },
  smoke: {
    name: "Smoke", glow: null,
    emitters: [ember({ from: "above", rate: 5, life: [1, 2], speed: [6, 14], angle: [-100, -80], scale: [1, 2.5], alpha: [0.5, 0], color: "#9aa0a8", blend: "normal", drag: 1, gravity: -8 })],
  },
});

/** A new effect for `design` from a start: the next free id (1 to 255), or null when all are taken. */
export function newEffect(design, start = "embers") {
  const used = new Set(nfxList(design).map((x) => x.id));
  let id = 1;
  while (used.has(id) && id <= 255) id++;
  if (id > 255) return null;
  const s = structuredClone(STARTS[start] ?? STARTS.embers);
  // A name no other effect has in any case (?nameeffect reads names whatever their case).
  const taken = new Set(nfxList(design).map((x) => (typeof x.name === "string" ? x.name.toLowerCase() : "")));
  let name = s.name;
  for (let n = id; taken.has(name.toLowerCase()); n++) name = `${s.name} ${n}`;
  return { id, name, access: "free", ...(s.glow ? { glow: s.glow } : {}), emitters: s.emitters };
}

/** A new emitter, like the first of the embers start. */
export const newEmitter = () => ember();

/**
 * The zone's settings for these effects (an oss-server global.conf's [NameEffects] and
 * [NameEffectSquads]), as text to copy. `packId` and `version` name the pack, which the zone must
 * also offer in [Packs].
 */
export function nameEffectsConfig(packId, version, list) {
  const ids = (access) => list.filter((x) => x.access === access).map((x) => x.id).join(" ");
  const lines = [
    `; The pack must be offered too: in [Packs], Optional = ${packId} ${version}`,
    "[NameEffects]",
    `Pack = ${packId}`,
    ...list.map((x) => `Effect${x.id} = ${x.name}`),
  ];
  if (ids("free")) lines.push(`Free = ${ids("free")}`);
  if (ids("staff")) lines.push(`Staff = ${ids("staff")}`);
  const squads = new Map();
  for (const x of list.filter((f) => f.access === "squad" && f.squad?.trim())) {
    const k = x.squad.trim();
    squads.set(k, [...(squads.get(k) ?? []), x.id]);
  }
  if (squads.size) lines.push("", "[NameEffectSquads]", ...[...squads].map(([k, v]) => `${k} = ${v.join(" ")}`));
  return lines.join("\n") + "\n";
}

/**
 * The effects the zone's settings can name: { listed, held }, `held` the names of those left out
 * until a problem with their name, id or who may wear them is fixed (a setting the server would
 * misread, or an effect no one could wear). Too many particles doesn't hold one back: the game
 * draws 24.
 */
export function forTheZone(list) {
  const held = new Set(list.filter((x) => nfxProblems(x, list).some((p) => p.field !== "particles")));
  return { listed: list.filter((x) => !held.has(x)), held: [...held].map((x) => (typeof x.name === "string" && x.name.trim() ? x.name : `effect ${x.id}`)) };
}

/** The staff command that gives an earned effect to a player, one line per earned effect. */
export const nfxGrantLines = (list) => list.filter((x) => x.access === "earned").map((x) => `?grant name-effect <player>:${x.id}`);

/** The page's glow: a soft white box of light, 64 × 24, brightest in the middle (tinted in the game). */
export function glowImage() {
  const w = 64, h = 24, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (w / 2), dy = (y + 0.5 - h / 2) / (h / 2);
      const d = Math.min(1, Math.hypot(dx * 0.9, dy));
      const a = Math.round(255 * (1 - d) ** 1.6);
      data.set([255, 255, 255, a], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
}
/** The page's dot: a soft white particle, 6 × 6 (tinted in the game). */
export function dotImage() {
  const s = 6, data = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const d = Math.min(1, Math.hypot(x + 0.5 - s / 2, y + 0.5 - s / 2) / (s / 2));
      data.set([255, 255, 255, Math.round(255 * (1 - d * d))], (y * s + x) * 4);
    }
  return { width: s, height: s, data };
}

/** The tab's images the effects of `design` use: [GLOW_PATH?, DOT_PATH?]. */
export function nfxImagesUsed(design) {
  const list = nfxList(design);
  const out = [];
  if (list.some((x) => x?.glow?.image === GLOW_PATH)) out.push(GLOW_PATH);
  if (list.some((x) => (Array.isArray(x?.emitters) ? x.emitters : []).some((e) => e?.image === DOT_PATH))) out.push(DOT_PATH);
  return out;
}

/**
 * Whether something besides the name effects uses one of the tab's images: a design element, or
 * the pack's own scripts (not scripts/designer/) naming its path outside a comment.
 */
export function usedOutsideTheTab(design, packFiles, path) {
  if (elementUsesOf(design, path).length) return true;
  const dec = new TextDecoder();
  return (packFiles ?? []).some((f) => /^scripts\/.+\.lua$/.test(f.path) && !f.path.startsWith("scripts/designer/")
    && withoutLuaComments(dec.decode(f.data)).includes(path));
}

/**
 * What a save writes for the name effects: the pack's files less the tab's images, then those the
 * design's effects use, drawn afresh. A tab image something else uses (usedOutsideTheTab) stays as
 * it is. A design without a name_effects list leaves the files as they are.
 */
export async function nfxSave(design, packFiles) {
  if (!Array.isArray(design?.name_effects)) return packFiles;
  const kept = new Set(packFiles.filter((f) => isNfxFile(f.path) && usedOutsideTheTab(design, packFiles, f.path)).map((f) => f.path));
  const made = await Promise.all(nfxImagesUsed(design).filter((path) => !kept.has(path))
    .map(async (path) => ({ path, data: await encodePng(path === GLOW_PATH ? glowImage() : dotImage()) })));
  return [...packFiles.filter((f) => !isNfxFile(f.path) || kept.has(f.path)), ...made];
}

/** The images an effect may use: the tab's, then the pack's own (not the skins'). */
export const packImages = (files) => (files ?? []).map((f) => f.path)
  .filter((p) => /\.(png|bmp)$/i.test(p) && !isNfxFile(p) && !p.startsWith("assets/skins/")).sort();

// ---------------------------------------------------------------- the preview

/** Where on label box b an emitter's particles start, as the runtime does. */
export function emitAt(from, b, rnd = Math.random) {
  if (from === "below") return [b.x + b.w * rnd(), b.y + b.h];
  if (from === "sides") return [rnd() < 0.5 ? b.x : b.x + b.w, b.y + b.h * rnd()];
  if (from === "inside") return [b.x + b.w * rnd(), b.y + b.h * rnd()];
  if (from === "around") {
    let t = rnd() * 2 * (b.w + b.h);
    if (t < b.w) return [b.x + t, b.y];
    t -= b.w;
    if (t < b.h) return [b.x + b.w, b.y + t];
    t -= b.h;
    if (t < b.w) return [b.x + b.w - t, b.y + b.h];
    return [b.x, b.y + b.h - (t - b.w)];
  }
  return [b.x + b.w * rnd(), b.y];
}

/**
 * The preview's particles: one name's effect, as the game runs it, stepped `dt` seconds. `state`
 * is { parts, acc, t }; particles start as each emitter builds them up, no more than PER_NAME alive.
 */
export function stepPreview(state, fx, box, dt, rnd = Math.random) {
  state.t += dt;
  for (const p of state.parts) {
    p.age += dt;
    const k = Math.exp(-p.drag * dt); // as the client slows a particle
    p.vx *= k; p.vy = p.vy * k + p.gravity * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  state.parts = state.parts.filter((p) => p.age < p.life);
  (Array.isArray(fx?.emitters) ? fx.emitters : []).forEach((em, i) => {
    if (!em || typeof em !== "object") return;
    state.acc[i] = Math.min((state.acc[i] ?? 0) + num(em.rate, 0, 64, 0) * dt, PER_NAME);
    while (state.acc[i] >= 1 && state.parts.length < PER_NAME) {
      state.acc[i] -= 1;
      const [x, y] = emitAt(em.from, box, rnd);
      const between = ([a, b]) => a + (b - a) * rnd();
      const speed = between(pairOf(em.speed, 0, 2000, 10, 30));
      const ang = (between(pairOf(em.angle, -3600, 3600, 0, 360)) * Math.PI) / 180;
      state.parts.push({
        x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, age: 0,
        life: between(pairOf(em.life, 0.05, 5, 0.5, 1)), scale: pairOf(em.scale, 0, 16, 1, 1), alpha: pairOf(em.alpha, 0, 1, 1, 0),
        color: /^#[0-9a-f]{6}$/i.test(em.color ?? "") ? em.color : "#ffffff", add: em.blend === "add",
        drag: num(em.drag, 0, 20, 0), gravity: num(em.gravity, -2000, 2000, 0), dot: typeof em.image === "string",
      });
    }
  });
  return state;
}

// ---------------------------------------------------------------- DOM

/**
 * Wires the Name effects tab in `host`. `ed()` is the design editor: effects change through it, so
 * its undo covers them. `session()` is the open pack; `look()` the look now (for the cosmetic
 * warning). Returns { open, render, add, change, ... }.
 */
export function createNameEffectsView({ host, el, ed, session, look = () => null }) {
  let selected = null;
  let message = "";
  let msgEl = null;
  let canvas = null, timer = null, last = 0;
  let sim = { parts: [], acc: [], t: 0 };
  let simFor = null;

  const effects = () => nfxList(ed()?.design);
  const fxOf = (id) => effects().find((x) => x.id === id) ?? null;
  const btn = (text, onclick, extra = {}) => el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: text, onclick, ...extra });

  function open() {
    message = "";
    selected = effects()[0]?.id ?? null;
    sim = { parts: [], acc: [], t: 0 };
    render();
  }

  // ---- the design's effects, through the editor ------------------------------------------------

  /**
   * Changes effect `id` by `fn`, as one undo step (a run of typing with the same `merge` as one).
   * A change that takes the effect past PER_NAME live particles is refused and the tab says why; one
   * that lowers an effect already past it (written by hand) is taken. Returns whether it was taken.
   */
  function change(id, fn, merge = null) {
    const now = fxOf(id);
    if (!now) return false;
    const next = structuredClone(now);
    fn(next);
    const was = particleCount(now), will = particleCount(next);
    if (will > PER_NAME && will > was) {
      message = `Not changed: that would keep ${countWords(will)} particles alive on a name, and the game draws at most ${PER_NAME}. Lower a rate or a life first.`;
      render();
      return false;
    }
    message = "";
    ed().change((d) => { const x = nfxList(d).find((f) => f.id === id); if (x) fn(x); }, { merge });
    return true;
  }

  function add(start = "embers") {
    const fx = newEffect(ed().design, start);
    if (!fx) { message = "All 255 effect ids are used."; render(); return; }
    message = "";
    ed().change((d) => { d.name_effects = [...nfxList(d), fx]; });
    selected = fx.id;
    sim = { parts: [], acc: [], t: 0 };
    render();
  }

  function remove(id) {
    ed().change((d) => { d.name_effects = nfxList(d).filter((x) => x.id !== id); });
    selected = effects()[0]?.id ?? null;
    render();
  }

  function addEmitter(id) {
    const fx = fxOf(id);
    if ((fx?.emitters?.length ?? 0) >= MAX_EMITTERS) return;
    change(id, (x) => { x.emitters = [...(Array.isArray(x.emitters) ? x.emitters : []), newEmitter()]; });
  }

  // ---- the preview ---------------------------------------------------------------------------------

  // The preview draws one name, 3 pixels a HUD unit, as the game draws it under the ship.
  const SCALE = 3, LABEL = { x: 40, y: 28, w: 40, h: 12 };
  function drawPreview() {
    const g = canvas?.getContext?.("2d");
    if (!g) return;
    const fx = fxOf(selected);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.fillStyle = "#070a10";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    // The ship, above its name.
    g.fillStyle = "#6f7a8c";
    g.beginPath(); g.moveTo(60, 12); g.lineTo(55, 24); g.lineTo(65, 24); g.closePath(); g.fill();
    const glow = fx?.glow && typeof fx.glow === "object" ? fx.glow : null;
    if (glow) {
      const a0 = num(glow.alpha, 0, 1, 0.4);
      const hz = num(glow.pulse, 0, 20, 0);
      const a = hz > 0 ? a0 * (0.75 + 0.25 * Math.cos(2 * Math.PI * hz * sim.t)) : a0;
      const colour = /^#[0-9a-f]{6}$/i.test(glow.color ?? "") ? glow.color : "#ffffff";
      const pad = 8, x = LABEL.x - pad, y = LABEL.y - pad * 0.6, w = LABEL.w + pad * 2, h = LABEL.h + pad * 1.2;
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = a;
      if (typeof glow.image === "string") {
        const grad = g.createRadialGradient?.(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, w / 2);
        if (grad) { grad.addColorStop(0, colour); grad.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = grad; }
        g.save(); g.translate(x + w / 2, y + h / 2); g.scale(1, h / w); g.translate(-(x + w / 2), -(y + h / 2));
        g.fillRect(x, y + h / 2 - w / 2, w, w);
        g.restore();
      } else { g.fillStyle = colour; g.fillRect(x, y, w, h); }
    }
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.fillStyle = "#cfe3ff";
    g.font = "9px monospace";
    g.textBaseline = "middle";
    g.textAlign = "center";
    g.fillText("Player", LABEL.x + LABEL.w / 2, LABEL.y + LABEL.h / 2 + 0.5);
    for (const p of sim.parts) {
      const t = p.age / p.life;
      const s = p.scale[0] + (p.scale[1] - p.scale[0]) * t, a = p.alpha[0] + (p.alpha[1] - p.alpha[0]) * t;
      const side = (p.dot ? 6 : 4) * s; // as the client draws one: its image's size, or 4, times its scale
      g.globalCompositeOperation = p.add ? "lighter" : "source-over";
      g.globalAlpha = Math.max(0, Math.min(1, a));
      g.fillStyle = p.color;
      if (p.dot) { g.beginPath(); g.arc?.(p.x, p.y, side / 2, 0, Math.PI * 2); g.fill(); }
      else g.fillRect(p.x - side / 2, p.y - side / 2, side, side);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }

  function tick() {
    if (!canvas?.isConnected || host.hidden || host.closest?.("[hidden]")) { timer = null; return; }
    const now = globalThis.performance?.now?.() ?? Date.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    stepPreview(sim, fxOf(selected), LABEL, dt);
    drawPreview();
    timer = setTimeout(tick, 33);
  }
  function play() {
    clearTimeout(timer);
    timer = null;
    if (simFor !== selected) { sim = { parts: [], acc: [], t: 0 }; simFor = selected; }
    if (typeof setTimeout === "function" && canvas?.getContext) {
      last = globalThis.performance?.now?.() ?? Date.now();
      timer = setTimeout(tick, 33);
    }
  }

  // ---- drawing the tab -------------------------------------------------------------------------------

  function render() {
    const focused = globalThis.document?.activeElement;
    const keep = focused?.id && host.contains?.(focused) ? { id: focused.id, start: focused.selectionStart, end: focused.selectionEnd } : null;
    build();
    if (keep) {
      const again = globalThis.document.getElementById?.(keep.id);
      if (again) {
        again.focus();
        if (typeof keep.start === "number") try { again.setSelectionRange(keep.start, keep.end); } catch { /* not a text field */ }
      }
    }
  }

  function msgNode() {
    msgEl ??= el("p", { class: "c2-msg err", id: "n-msg", role: "status" });
    if (msgEl.textContent !== message) msgEl.textContent = message;
    return msgEl;
  }

  const notAList = () => { const v = ed()?.design?.name_effects; return v !== undefined && v !== null && !Array.isArray(v); };

  function build() {
    const list = effects();
    if (selected !== null && !fxOf(selected)) selected = list[0]?.id ?? null;
    const fx = fxOf(selected);
    const head = el("div", { class: "c2-lkhead" },
      el("h2", { class: "c2-sub c2-first", id: "n-title", textContent: "Name effects" }),
      el("p", { class: "c2-note", textContent: "A name effect is drawn round a player's name, under the ships, for everyone who holds the pack, and changes nothing else. The game draws the whole effect on the 8 names nearest you and the glow alone on the next 16, with at most 24 particles a name. The zone decides who wears which, with the settings at the bottom." }),
      msgNode());
    const rows = el("ul", { class: "c2-skinlist", "aria-label": "Name effects" }, ...list.map((x) => el("li", {},
      el("button", { type: "button", id: `n-row-${x.id}`, class: `c2-skinrow${x.id === selected ? " sel" : ""}`, "aria-current": x.id === selected ? "true" : "false",
        onclick: () => { selected = x.id; render(); } },
        el("span", { class: "c2-skinname", textContent: x.name || `Effect ${x.id}` }),
        el("span", { class: "c2-lkind", textContent: `id ${x.id} · ${countWords(particleCount(x))} particles` }),
        nfxProblems(x, list).length ? el("span", { class: "c2-lwarn", textContent: "Needs a fix" }) : null))));
    const startSel = el("select", { class: "c2-in", id: "n-start", "aria-label": "Start from" },
      ...Object.entries(STARTS).map(([k, s]) => el("option", { value: k, textContent: s.name })));
    const left = el("div", { class: "c2-lkcol c2-skinside" },
      el("h3", { class: "c2-lkgname", textContent: "Effects" }), rows,
      el("p", { class: "c2-skinstarts" }, startSel, btn("Add an effect", () => add(startSel.value), { id: "n-add" })),
      ...cosmeticPanel({ el, ed, manifest: () => session()?.report?.manifest, look, prefix: "n" }));
    const none = el("div", { class: "c2-lkcol" }, el("p", { class: "c2-note", id: "n-none", textContent: notAList()
      ? "design.lua's name_effects isn't a list, so the tab shows none and the runtime draws none. Adding an effect here makes it a list of the effects you add."
      : "No name effects yet. Add one from a start, then change it." }));
    canvas = null;
    host.replaceChildren(head, el("div", { class: "c2-skingrid c2-nfxgrid" }, left, ...(fx ? [recipeCol(fx), sideCol(fx, list)] : [none])), configBlock(list));
    if (fx) { drawPreview(); play(); }
  }

  // A number field: a change goes through change(), so the budget is kept.
  function numField(id, label, value, { min, max, step = "any", set, merge }) {
    const input = el("input", { type: "number", class: "c2-in c2-num", id, min: String(min), max: String(max), step: String(step), value: String(value),
      onchange: (ev) => {
        const v = Number(ev.target.value);
        if (ev.target.value === "" || !Number.isFinite(v)) { render(); return; }
        if (!change(selected, (x) => set(x, Math.max(min, Math.min(max, v))), merge)) return;
        render();
      } });
    return el("label", { class: "c2-nfxnum" }, el("span", { textContent: label }), input);
  }
  function pairField(id, label, pair, { min, max, step, set, words = ["from", "to"] }) {
    const one = (k) => el("input", { type: "number", class: "c2-in c2-num", id: `${id}-${k}`, min: String(min), max: String(max), step: String(step), value: String(pair[k]),
      "aria-label": `${label}, ${words[k]}`,
      onchange: (ev) => {
        const v = Number(ev.target.value);
        if (ev.target.value === "" || !Number.isFinite(v)) { render(); return; }
        const next = [...pair];
        next[k] = Math.max(min, Math.min(max, v));
        if (!change(selected, (x) => set(x, next))) return;
        render();
      } });
    return el("div", { class: "c2-nfxpair", role: "group", "aria-label": label }, el("span", { textContent: label }), one(0), el("span", { class: "muted", textContent: words[1] === "to" ? "to" : "→" }), one(1));
  }
  function colourField(id, label, value, set) {
    return el("label", { class: "c2-skincolour" }, `${label} `, el("input", { type: "color", id, value: /^#[0-9a-f]{6}$/i.test(value ?? "") ? value : "#ffffff",
      onchange: (ev) => { change(selected, (x) => set(x, ev.target.value)); render(); } }));
  }
  function imageSelect(id, label, value, options, set) {
    return el("label", { class: "c2-nfxnum" }, el("span", { textContent: label }), el("select", { class: "c2-in", id, onchange: (ev) => { change(selected, (x) => set(x, ev.target.value || null)); render(); } },
      ...options.map(([v, text]) => el("option", { value: v ?? "", textContent: text, selected: (value ?? null) === v }))));
  }

  function recipeCol(fx) {
    const own = packImages(session()?.files);
    const glow = fx.glow && typeof fx.glow === "object" ? fx.glow : null;
    const glowBlock = el("fieldset", { class: "c2-nfxset", id: "n-glow" }, el("legend", { textContent: "Glow" }),
      el("label", { class: "c2-skincosmetic" }, el("input", { type: "checkbox", id: "n-glow-on", checked: !!glow,
        onchange: (ev) => { change(selected, (x) => { if (ev.target.checked) x.glow = structuredClone(STARTS.embers.glow); else delete x.glow; }); render(); } }), " A glow behind the name"),
      ...(glow ? [
        colourField("n-glow-colour", "Colour", glow.color, (x, v) => { x.glow.color = v; }),
        numField("n-glow-alpha", "Brightness (0 to 1)", num(glow.alpha, 0, 1, 0.4), { min: 0, max: 1, step: 0.05, set: (x, v) => { x.glow.alpha = v; } }),
        numField("n-glow-pulse", "Pulses a second (0: steady)", num(glow.pulse, 0, 20, 0), { min: 0, max: 20, step: 0.1, set: (x, v) => { x.glow.pulse = v; } }),
        imageSelect("n-glow-image", "Drawn as", typeof glow.image === "string" ? glow.image : null,
          [[GLOW_PATH, "Soft glow"], [null, "A box"], ...own.map((p) => [p, p])], (x, v) => { if (v) x.glow.image = v; else delete x.glow.image; }),
      ] : []));
    const ems = (Array.isArray(fx.emitters) ? fx.emitters : []).map((em, k) => {
      if (!em || typeof em !== "object") return null;
      const set = (f) => (x, v) => f(x.emitters[k], v);
      return el("fieldset", { class: "c2-nfxset", id: `n-em-${k}` },
        el("legend", { textContent: `Particles ${k + 1}: ${countWords(emitterCount(em))} alive` }),
        el("label", { class: "c2-nfxnum" }, el("span", { textContent: "Start from" }), el("select", { class: "c2-in", id: `n-em-${k}-from`,
          onchange: (ev) => { change(selected, (x) => { x.emitters[k].from = ev.target.value; }); render(); } },
          ...FROMS.map(([v, text]) => el("option", { value: v, textContent: text, selected: (em.from ?? "above") === v })))),
        numField(`n-em-${k}-rate`, "A second", num(em.rate, 0, 64, 0), { min: 0, max: 64, step: 1, set: set((e, v) => { e.rate = v; }) }),
        pairField(`n-em-${k}-life`, "Life (seconds)", pairOf(em.life, 0.05, 5, 0.5, 1), { min: 0.05, max: 5, step: 0.05, set: set((e, v) => { e.life = v; }) }),
        pairField(`n-em-${k}-speed`, "Speed", pairOf(em.speed, 0, 2000, 10, 30), { min: 0, max: 2000, step: 1, set: set((e, v) => { e.speed = v; }) }),
        pairField(`n-em-${k}-angle`, "Direction (degrees, 0 right, 90 down)", pairOf(em.angle, -3600, 3600, 0, 360), { min: -3600, max: 3600, step: 5, set: set((e, v) => { e.angle = v; }) }),
        pairField(`n-em-${k}-scale`, "Size", pairOf(em.scale, 0, 16, 1, 1), { min: 0, max: 16, step: 0.1, set: set((e, v) => { e.scale = v; }), words: ["at the start", "at the end"] }),
        pairField(`n-em-${k}-alpha`, "Opacity", pairOf(em.alpha, 0, 1, 1, 0), { min: 0, max: 1, step: 0.05, set: set((e, v) => { e.alpha = v; }), words: ["at the start", "at the end"] }),
        colourField(`n-em-${k}-colour`, "Colour", em.color, set((e, v) => { e.color = v; })),
        el("label", { class: "c2-skincosmetic" }, el("input", { type: "checkbox", id: `n-em-${k}-add`, checked: em.blend === "add",
          onchange: (ev) => { change(selected, (x) => { x.emitters[k].blend = ev.target.checked ? "add" : "normal"; }); render(); } }), " Glowing (adds light)"),
        numField(`n-em-${k}-gravity`, "Gravity (down is +)", num(em.gravity, -2000, 2000, 0), { min: -2000, max: 2000, step: 5, set: set((e, v) => { e.gravity = v; }) }),
        numField(`n-em-${k}-drag`, "Drag (0 to 20)", num(em.drag, 0, 20, 0), { min: 0, max: 20, step: 0.5, set: set((e, v) => { e.drag = v; }) }),
        imageSelect(`n-em-${k}-image`, "Each particle", typeof em.image === "string" ? em.image : null,
          [[DOT_PATH, "Soft dot"], [null, "A square"], ...own.map((p) => [p, p])], set((e, v) => { if (v) e.image = v; else delete e.image; })),
        el("p", {}, btn("Remove these particles", () => { change(selected, (x) => { x.emitters.splice(k, 1); }); render(); }, { id: `n-em-${k}-remove` })));
    });
    const n = fx.emitters?.length ?? 0;
    return el("div", { class: "c2-lkcol c2-skinedit c2-nfxrecipe" },
      el("h3", { class: "c2-lkgname", textContent: "Recipe" }), glowBlock, ...ems,
      el("p", {}, btn("Add particles", () => { addEmitter(selected); render(); }, { id: "n-em-add", disabled: n >= MAX_EMITTERS,
        title: n >= MAX_EMITTERS ? `At most ${MAX_EMITTERS} sets of particles an effect` : "Another set of particles, from another side or in another colour" })));
  }

  function sideCol(fx, list) {
    const problems = nfxProblems(fx, list);
    const msg = (field) => problems.filter((p) => p.field === field).map((p) => p.message).join(" ");
    const n = particleCount(fx);
    canvas = el("canvas", { class: "c2-nfxview", id: "n-preview", width: 360, height: 150, role: "img", "aria-label": `${fx.name || "The effect"} round a player's name, as the game draws it` });
    const countEl = el("p", { class: `c2-lkroom${n > PER_NAME ? " c2-over" : ""}`, id: "n-count", "aria-live": "polite",
      textContent: `${countWords(n)} of ${PER_NAME} particles alive on a name (a second's particles times their longest life).` });
    const field = (label, input, m, mid) => el("div", { class: "c2-skinfield" }, el("label", { htmlFor: input.id, textContent: label }), input,
      el("p", { class: "c2-msg err", id: mid, textContent: m }));
    const id = fx.id;
    const nameIn = el("input", { class: "c2-in", id: "n-name", value: fx.name ?? "", maxLength: 40, autocomplete: "off", "aria-describedby": "n-name-msg",
      oninput: (ev) => change(id, (x) => { x.name = ev.target.value; }, `nfx:${id}:name`) });
    const idIn = el("input", { class: "c2-in c2-num", id: "n-id", type: "number", min: "1", max: "255", step: "1", value: String(fx.id), "aria-describedby": "n-id-msg",
      onchange: (ev) => {
        const v = Number(ev.target.value);
        if (v === id) return;
        if (!Number.isInteger(v) || v < 1 || v > 255 || fxOf(v)) { message = `Not changed: the id is a whole number from 1 to 255 that no other effect has.`; render(); return; }
        message = "";
        ed().change((d) => { const x = nfxList(d).find((f) => f.id === id); if (x) x.id = v; });
        selected = v;
        render();
      } });
    const access = el("select", { class: "c2-in", id: "n-access", onchange: (ev) => change(id, (x) => { x.access = ev.target.value; if (x.access !== "squad") delete x.squad; }) },
      ...(ACCESS.some(([v]) => v === fx.access) ? [] : [el("option", { value: "", textContent: "Pick who may wear it", selected: true, disabled: true })]),
      ...ACCESS.map(([v, label]) => el("option", { value: v, textContent: label, selected: fx.access === v })));
    const squad = fx.access === "squad" ? field("Squad", el("input", { class: "c2-in", id: "n-squad", value: fx.squad ?? "", autocomplete: "off", "aria-describedby": "n-squad-msg",
      oninput: (ev) => change(id, (x) => { x.squad = ev.target.value; }, `nfx:${id}:squad`) }), msg("squad"), "n-squad-msg") : null;
    return el("div", { class: "c2-lkcol c2-skinmeta" },
      el("h3", { class: "c2-lkgname", textContent: "In the game" }), canvas, countEl,
      msg("particles") ? el("p", { class: "c2-msg err", id: "n-particles-msg", textContent: msg("particles") }) : null,
      el("p", { class: "c2-note", textContent: "The preview draws the page's glow and dot for your own images too." }),
      el("h3", { class: "c2-lkgname", textContent: "This effect" }),
      field("Name", nameIn, msg("name"), "n-name-msg"),
      field("Effect id (1 to 255)", idIn, msg("id"), "n-id-msg"),
      field("Who may wear it", access, msg("access"), "n-access-msg"), squad,
      el("p", {}, btn("Remove this effect", () => remove(id), { id: "n-remove" })));
  }

  function configBlock(list) {
    if (!list.length) return el("div");
    const meta = session()?.report?.manifest ?? {};
    const { listed, held } = forTheZone(list);
    const text = nameEffectsConfig(session()?.packId ?? meta.pack_id ?? "", session()?.version ?? meta.version ?? "", listed);
    const grants = nfxGrantLines(listed);
    const box = el("textarea", { class: "c2-skinconf", id: "n-config", readOnly: true, rows: String(text.split("\n").length), value: text, "aria-label": "The zone's settings for these name effects" });
    return el("div", { class: "c2-lkcol c2-skinzone" },
      el("h3", { class: "c2-lkgname", textContent: "For the zone" }),
      el("p", { class: "c2-note", textContent: "Add these to the zone's global.conf (Open SubSpace server, with the nameeffects module loaded). Players type ?nameeffect to see and wear the effects they may." }),
      held.length ? el("p", { class: "c2-note c2-lwarn", id: "n-held", textContent: `Left out until fixed: ${held.join(", ")}.` }) : null,
      box,
      el("p", {}, btn("Copy", async (ev) => {
        const b = ev?.target;
        try {
          await navigator.clipboard.writeText(text);
          message = "";
          msgNode();
          if (b) { b.textContent = "Copied"; setTimeout(() => { if (b.isConnected) b.textContent = "Copy"; }, 1500); }
        } catch { message = "The browser didn't let the page copy: select the settings and copy them."; render(); }
      }, { id: "n-copy" })),
      ...(grants.length ? [el("p", { class: "c2-note", textContent: "Staff give an earned effect with:" }), el("pre", { class: "c2-skinconf", id: "n-grants", textContent: grants.join("\n") })] : []));
  }

  return {
    open, render, add, remove, change, addEmitter,
    select: (id) => { selected = id; render(); },
    selected: () => selected,
    message: () => message,
  };
}
