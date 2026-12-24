// Ship Lab: what the lab offers.
//
//   KINDS, GROUPS        every graphic the lab works on: its label, group, stock size, frame grid,
//                        what each part of it is, and the ways it can be made (`how`)
//   howsOf(kind)         those ways: new (drawn by code), recolor (a loaded sheet turned to a new
//                        hue), picture (made from one drawing, in a look) and prompt (drawn from a
//                        description by the Ship Lab service, when the site has one)
//   make(kind, how, opts)
//                        the sheet, or { problem } in words
//   TYPES, strips(kind)  what a sheet's parts are: the grid of types (weapon levels, team colours)
//                        and each animated strip, as the page shows them
//   finish(kind, picture, { turn, palette })
//                        a made sheet turned and kept to a palette
//   MODES, mode(id)      the page's modes (the list down the side). A mode added later (a prompt,
//                        a 3D model) is a file of its own and one line here.
//
// Which ways each kind offers follows the maintainer's Dare zone (GameGraphics.cs: sprite and burst
// sheets recolour, draw new and take a prompt; drawn ones recolour and take a prompt; the screen and
// HUD tables only recolour). This lab adds "from a picture" wherever looks.js makes one. Pure (no
// DOM), for node tests.

import { SHEETS, fresh, recolor } from "./graphics.js";
import { resolve, NAMES as PALETTE_NAMES } from "./palettes.js";
import { snapSheet } from "./looks.js";
import { turnSheet } from "./turn.js";
import { BURSTS, freshBurst } from "./bursts.js";
import { MAPART } from "./mapart.js";
import { HUD } from "./hud.js";
import { DIGITS_SIZE, freshDigits } from "./digits.js";
import { fromPicture, look, LOOKS } from "./looks.js";
import { turnable } from "./turn.js";
import { FLIES } from "./fly.js";

/** The groups, in the picker's order. */
export const GROUPS = ["Weapons", "Items", "Effects", "Map art", "Screen", "HUD"];

const SPRITE = ["new", "recolor", "picture", "prompt"];
const BURST = ["new", "recolor", "picture", "prompt"];
const DRAWN = ["recolor", "picture", "prompt"];
const RECOLOR = ["recolor"];

const k = (label, group, hint, how) => ({ label, group, hint, how });

/** Every graphic, in the picker's order: label, group, hint and the ways it is made. */
export const KINDS = {
  bullets: k("Bullets", "Weapons", "5×5 frames, 4 to a row. Rows: levels 1–4, burst item, bouncing levels 1–4, burst going off.", SPRITE),
  bombs: k("Bombs", "Weapons", "16×16 frames, 10 to a row. Rows: levels 1–4, EMP 1–4, bouncing 1–4, then thor.", SPRITE),
  mines: k("Mines", "Weapons", "16×16 frames, 10 to a row. Rows: levels 1–4 (tumbling), then EMP 1–4.", SPRITE),
  shrapnel: k("Shrapnel", "Weapons", "8×8 frames, 10 to a row. Rows: levels 1–3, then bouncing 1–3.", SPRITE),
  repel: k("Repel", "Weapons", "The repel's ring, growing frame by frame.", BURST),
  rocket: k("Rocket", "Weapons", "The rocket's trail: a flash, a glow that swells, then smoke, growing frame by frame.", BURST),
  prizes: k("Greens", "Items", "16×16 frames, 10 to a row: the prize tumbling like a coin.", SPRITE),
  powerb: k("Powerball", "Items", "16×16 frames: normal, phased and trail (burning out), a row each.", SPRITE),
  flag: k("Flag", "Items", "16×16 frames, 10 to a row, tumbling: the enemy's row, then yours.", SPRITE),
  goal: k("Goal", "Items", "16×16 frames, 9 to a row: the enemy's goal, then yours.", DRAWN),
  explode0: k("Bullet hit", "Effects", "The small explosion.", BURST),
  explode1: k("Explosion", "Effects", "Bomb and ship explosion.", BURST),
  explode2: k("Big explosion", "Effects", "The large ship explosion.", BURST),
  empburst: k("EMP burst", "Effects", "EMP bomb explosion.", BURST),
  warp: k("Warp", "Effects", "Warping in and out.", BURST),
  warppnt: k("Warp point", "Effects", "16×16 frames.", SPRITE),
  exhaust: k("Exhaust", "Effects", "Thruster puffs, played once along each row.", BURST),
  shield: k("Shield", "Effects", "The shields effect, tumbling like a coin.", SPRITE),
  super: k("Super", "Effects", "The super effect, spinning flat.", SPRITE),
  over1: k("Small asteroid", "Map art", "16×16 frames: one small asteroid turning through all 30.", DRAWN),
  over2: k("Large asteroid", "Map art", "32×32 frames: one large asteroid turning through all 30.", DRAWN),
  over3: k("Small asteroid 2", "Map art", "16×16 frames: the other small asteroid, turning through all 30.", DRAWN),
  over4: k("Space station", "Map art", "96×96 frames: the space station turning through all 10.", DRAWN),
  over5: k("Wormhole", "Map art", "80×80 frames: the wormhole swirling through all 24.", DRAWN),
  wall: k("Bricks", "Map art", "16×16 tiles, 10 to a row: the enemy's bricks, then your team's.", DRAWN),
  gradient: k("Gradient", "Screen", "Colour gradient.", RECOLOR),
  hlthbar: k("Energy bar", "HUD", "The frame over the middle of the energy bar: two halves, 116×28 each.", RECOLOR),
  // Dare draws new digits and takes a prompt; a picture of digits needs the service's digits guide.
  engyfont: k("Energy digits", "HUD", "The energy readout's digits 0–9, 16×24 each.", ["new", "recolor", "prompt"]),
  icons: k("Item icons", "HUD", "The icons down the side for items you carry, 26×24 each, 9 to a row.", RECOLOR),
  icondoor: k("Item counts", "HUD", "The small numbers beside an item icon, 11×13 each.", RECOLOR),
  tallfont: k("Text font", "HUD", "The game's text: letters 8×12 from the space on, a row per text colour.", RECOLOR),
  colors: k("UI colours", "HUD", "The colours of panels and borders, a row each; read as colours, not drawn.", RECOLOR),
};

/** A label inside a sentence: "Bombs" reads "bombs", but "UI colours" keeps its capitals. */
export const lower = (label) => (/^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1));

const HOW_LABELS = { new: "New look", recolor: "Recolor", picture: "From a picture", prompt: "From a prompt" };
/** What a way of making is called on the page. */
export const howLabel = (how) => HOW_LABELS[how] ?? how;

/** The ways `kind` can be made, in the order the page offers them. */
export function howsOf(kind) {
  return KINDS[kind]?.how ?? [];
}

/** The kinds in `group`, in the picker's order. */
export const kindsIn = (group) => Object.keys(KINDS).filter((x) => KINDS[x].group === group);

/**
 * A kind's frame grid: { width, height, cellW, cellH, cols, rows }. Sheets without square frames
 * (the HUD tables) are one cell.
 */
export function gridOf(kind) {
  const s = SHEETS[kind], m = MAPART[kind], b = BURSTS[kind], h = HUD[kind];
  if (s) return { width: s.width, height: s.height, cellW: s.cell, cellH: s.cell, cols: s.frames, rows: s.rows.length };
  if (m) return { width: m.width, height: m.height, cellW: m.cell, cellH: m.cell, cols: m.frames, rows: m.rows.length };
  if (b) return { width: b.width, height: b.height, cellW: b.side, cellH: b.side, cols: b.width / b.side, rows: b.height / b.side };
  if (kind === "engyfont") return { width: DIGITS_SIZE.width, height: DIGITS_SIZE.height, cellW: 16, cellH: 24, cols: 10, rows: 1 };
  if (kind === "hlthbar") return { width: 232, height: 28, cellW: 116, cellH: 28, cols: 2, rows: 1 };
  if (kind === "icons") return { width: 234, height: 144, cellW: 26, cellH: 24, cols: 9, rows: 6 };
  if (kind === "icondoor") return { width: 132, height: 26, cellW: 11, cellH: 13, cols: 12, rows: 2 };
  if (kind === "tallfont") return { width: 384, height: 192, cellW: 8, cellH: 12, cols: 48, rows: 16 };
  if (h) return { width: h.width, height: h.height, cellW: h.width, cellH: h.height, cols: 1, rows: 1 };
  return null;
}

/** Why `pic` can't be the loaded sheet for `kind` (its stock size), or null. */
export function sheetProblem(kind, pic) {
  const g = gridOf(kind);
  if (!g) return `There is no graphic called ${kind}.`;
  if (!pic || pic.width !== g.width || pic.height !== g.height)
    return `${KINDS[kind].label} is ${g.width}×${g.height} pixels; this picture is ${pic ? `${pic.width}×${pic.height}` : "missing"}.`;
  return null;
}

/** Whether Watch it fly shows `kind`. */
export const flies = (kind) => FLIES.includes(kind);
/** The ways the turning tools turn `kind` (none: not turned). */
export const turnsOf = (kind) => turnable(kind);

/**
 * The sheet for `kind` made `how`: { picture } at the stock size, or { problem } in words.
 * opts: { seed, template (the loaded sheet, or the base set's), picture (a drawing, for "picture"),
 * look (looks.js look(), for "picture"), prompt (none here: the service makes those) }.
 */
export function make(kind, how, { seed, template = null, picture = null, look: lk = look("game") } = {}) {
  const spec = KINDS[kind];
  if (!spec) return { problem: `There is no graphic called ${kind}.` };
  if (!spec.how.includes(how)) return { problem: `${spec.label} can't be made that way here.` };
  if (template) {
    const problem = sheetProblem(kind, template);
    if (problem) return { problem };
  }
  try {
    switch (how) {
      case "new":
        if (SHEETS[kind]) return { picture: fresh(kind, seed, template) };
        if (BURSTS[kind]) return { picture: freshBurst(kind, seed, template) };
        return { picture: freshDigits(seed) };
      case "recolor":
        if (!template) return { problem: `Load your ${lower(spec.label)} sheet to recolour it.` };
        return { picture: recolor(template, seed) };
      case "picture":
        if (!picture) return { problem: `Load a picture to make the ${lower(spec.label)} from.` };
        return { picture: fromPicture(kind, seed, picture, template, lk) };
      default:
        return { problem: `${howLabel(how)} needs the Ship Lab service, which this site doesn't have yet.` };
    }
  } catch (e) {
    return { problem: e.message };
  }
}

// ---------------------------------------------------------------- a sheet's parts

const ROLE_NAMES = { regular: "Regular", emp: "EMP", bounce: "Bounce", thor: "Thor", burst: "Burst", armed: "Armed",
  item: "Item", ball: "Ball", phased: "Phased", trail: "Trail", enemy: "Enemy", own: "Own" };

/** A row's caption: what it is and its weapon level ("Bounce L2", "Thor"). */
export const rowLabel = ({ role, level }) => `${ROLE_NAMES[role] ?? role}${level ? ` L${level}` : ""}`;

/**
 * The sheets with types: column headings, then [row label, sheet rows]. Rows the game never draws are
 * left out (Dare's kit, TYPES). The goal and the bricks are the enemy's row then yours, as the game
 * reads them (mapart.js).
 */
export const TYPES = {
  bullets: { cols: ["1", "2", "3", "4"], rows: [["Regular", [0, 1, 2, 3]], ["Bouncing", [5, 6, 7, 8]]] },
  bombs: { cols: ["1", "2", "3", "4"], rows: [["Regular", [0, 1, 2, 3]], ["EMP", [4, 5, 6, 7]], ["Bouncing", [8, 9, 10, 11]], ["Thor", [12]]] },
  mines: { cols: ["1", "2", "3", "4"], rows: [["Regular", [0, 1, 2, 3]], ["EMP", [4, 5, 6, 7]]] },
  shrapnel: { cols: ["1", "2", "3"], rows: [["Regular", [0, 1, 2]], ["Bouncing", [3, 4, 5]]] },
  powerb: { cols: ["Normal", "Phased"], rows: [["", [0, 1]]], big: true },
  flag: { cols: ["Theirs", "Yours"], rows: [["", [0, 1]]], big: true },
  goal: { cols: ["Theirs", "Yours"], rows: [["", [0, 1]]], big: true },
  wall: { cols: ["Theirs", "Yours"], rows: [["", [0, 1]]], big: true },
};

const TEAM = { enemy: "Theirs", own: "Yours" };
const EXHAUST_ROWS = ["Thrust", "Afterburners"];

/**
 * How a sheet plays, as strips: { label, row (the sheet row, or null for the whole sheet), first (the
 * first frame, counted along the rows), n (frames), w, h (a frame), cols (frames to a row) }. A
 * weapon or item plays each row; the goal, the bricks and the exhaust each team or row; an effect,
 * an asteroid, the station, the wormhole and the digits every frame in turn; a HUD table is still.
 */
export function strips(kind) {
  const g = gridOf(kind);
  if (!g) return [];
  const { cellW: w, cellH: h, cols } = g;
  const each = (labels) => labels.map((label, r) => ({ label, row: r, first: r * cols, n: cols, w, h, cols }));
  if (SHEETS[kind]) return each(SHEETS[kind].rows.map(rowLabel));
  if (MAPART[kind] && !MAPART[kind].continuous) return each(MAPART[kind].rows.map((r) => TEAM[r] ?? r));
  if (kind === "exhaust") return each(EXHAUST_ROWS);
  if (HUD[kind] && kind !== "engyfont") return [{ label: KINDS[kind].label, row: null, first: 0, n: 1, w: g.width, h: g.height, cols: 1 }];
  return [{ label: "Every frame", row: null, first: 0, n: cols * g.rows, w, h, cols }];
}

/** The palettes the page offers ("none": the sheet as it is made). "reference" needs a picture to take colours from. */
export const PALETTES = ["none", ...PALETTE_NAMES.filter((n) => n !== "reference")];
export { LOOKS };

/**
 * A made sheet finished: turned `turn` (one of turnsOf(kind); "" leaves it), then kept to palette
 * `palette` (PALETTES; "none" leaves it; "default" is the game's colours and the loaded sheet's).
 * Returns { picture } or { problem }.
 */
export function finish(kind, picture, { turn = "", palette = "none", template = null } = {}) {
  try {
    let out = picture;
    if (turn) out = turnSheet(kind, out, turn);
    const { colours, byLight } = resolve(palette, { template });
    if (colours) out = snapSheet(kind, out, colours, byLight);
    return { picture: out };
  } catch (e) {
    return { problem: e.message };
  }
}

// ---------------------------------------------------------------- the page's modes

/**
 * The modes down the side of the page: { id, label, tag ("Free" or "Coming"), href? (a mode that
 * is another page), needs? (a mode hidden until the site says it can: "render" is the Ship Lab
 * worker's renders, from /api/shiplab/status) }. A later mode adds a file of its own and one line here.
 */
export const MODES = [
  { id: "ship", label: "Random ship", tag: "Free" },
  { id: "set", label: "Random ship set ×8", tag: "Free" },
  { id: "graphics", label: "Graphics", tag: "Free" },
  { id: "picture", label: "Ship from a picture", tag: "Free", href: "/create/#ships" },
  { id: "model", label: "From a 3D model", tag: "Free", needs: "render" },
  { id: "prompt", label: "From a prompt", tag: "Coming" },
];

/** The mode with this id. */
export const mode = (id) => MODES.find((m) => m.id === id) ?? null;
