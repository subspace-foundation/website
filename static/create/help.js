// The inspector's fields and the ⓘ help beside each one. The ranges come from the client API spec
// itself: the build reads its "More options" table into /create/api.json (`options`), so the help
// says what the spec says and can't drift from it. The one-line "what it does" and "how others see
// it" are ours. No DOM here.

import { isBinding } from "./bind.js";

const SPEC = "https://github.com/subspace-foundation/subspace-extensions/blob/main/spec/lua-client-api.md";
const TAU = Math.PI * 2;

export const COLOUR_NAMES = ["white", "yellow", "green", "blue", "red"];
export const PIVOTS = {
  centre: [0.5, 0.5], "top-left": [0, 0], top: [0.5, 0], "top-right": [1, 0], left: [0, 0.5],
  right: [1, 0.5], "bottom-left": [0, 1], bottom: [0.5, 1], "bottom-right": [1, 1],
};
export const COMES_IN = {
  none: null,
  fade: { alpha: 0 },
  pop: { alpha: 0, scale: 0.4 },
  grow: { scale: 0 },
  "spin in": { alpha: 0, rotate: -1.5708 },
};

/** What a text's outline, shadow and shake start as when switched on in the inspector. */
export const EFFECTS = {
  outline: { color: "#000000", width: 1 },
  shadow: { color: "#00000099", dx: 2, dy: 2 },
  shake: { amp: 4, rate: 12 },
};

// A grid font's pixels are multiplied by the colour, so only a white font draws copies in it exactly.
const FONT_COPIES = "With a grid font the colour is multiplied into the font's pixels: a font drawn in white " +
  "takes it exactly, a coloured one mixes with it, so the copies aren't solid in this colour.";

// The runtime keys the first 250 shapes of a layer (so they can move), and keeps a key for each:
// in a very big design the early texts' copies give way, while later, keyless texts keep theirs.
const PAST_KEYS = "In a design of more than about 250 elements in a layer, copies are left out of the " +
  "first texts (they'd take the keys that let later elements move), while texts after the 250th keep theirs.";

const HEX = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const num = (v) => typeof v === "number" && Number.isFinite(v);

const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * The fields, in the inspector's order. `kinds` and `layers` say which elements show a field
 * (absent means all); `top` means only an element that isn't in a group. `spec` names the
 * option in the spec's table, whose values text becomes the help's range.
 */
export const FIELDS = [
  // Content
  { key: "text", section: "Content", label: "Text", kinds: ["text"], input: "text", max: 200,
    does: "What it says. Tokens in braces fill in as the game goes: {me.kills}, {streak.title}, {counter.timer:clock}.",
    range: "Up to 200 characters. A token names something the player can see; When lists them." },
  { key: "title", section: "Content", label: "Title", kinds: ["panel"], input: "text", max: 80,
    does: "The title along the panel's top edge.", range: "Any text; leave it empty for no title." },
  { key: "asset", section: "Content", label: "Image", kinds: ["image"], input: "asset",
    does: "Which of the pack's images it draws.", range: "A PNG or BMP in assets/, at most 4096 pixels a side." },
  { key: "opts.src", section: "Content", label: "Frame", kinds: ["image"], input: "frame", spec: "src",
    does: "Draws only part of the image: one frame of a sheet." },
  { key: "opts.font", section: "Content", label: "Font", kinds: ["text", "feed"], input: "font", spec: "font",
    does: "Draws the text with a grid font from the pack's images, instead of the game's own." },
  { key: "opts.scale", dflt: "1", section: "Content", label: "Size", kinds: ["text", "image", "rect", "panel", "feed"], input: "number",
    min: 0, max: 16, step: 0.1, unit: "×", spec: "scale", does: "Makes it bigger or smaller about its pivot." },
  { key: "opts.font_advance", dflt: "cell", section: "Content", label: "Advance", kinds: ["text", "feed"], input: "number", min: 1, max: 256,
    step: 1, spec: "font_advance", needs: "opts.font", does: "How far each character moves the next one along." },
  { key: "opts.color", section: "Content", label: "Colour", kinds: ["text", "rect", "line", "feed"], input: "colour", spec: "color",
    does: "Its colour: one of the game's text colours, or your own hex colour." },
  { key: "opts.tint", section: "Content", label: "Tint", kinds: ["image"], input: "colour", spec: "tint", hexOnly: true,
    does: "A colour multiplied into the image's pixels: white leaves it as drawn." },
  { key: "opts.fill", section: "Content", label: "Filled", kinds: ["rect"], input: "switch",
    does: "Fills the shape. Off, it's an outline one unit wide.", range: "On or off; off by default." },
  { key: "opts.width", dflt: "1", section: "Content", label: "Width", kinds: ["line"], input: "number", min: 1, max: 8, step: 1,
    spec: "width", does: "How thick the line is." },
  { key: "opts.alpha", section: "Content", label: "Opacity", input: "range", min: 0, max: 1, step: 0.01, spec: "alpha",
    does: "How solid it is: 0 can't be seen, 1 is fully solid." },
  { key: "opts.blend", section: "Content", label: "Blend", input: "choice", choices: ["normal", "add"],
    names: { normal: "Normal", add: "Add (glow)" }, spec: "blend",
    does: "Add makes it glow: its colour is added to what's beneath, so dark parts vanish and bright parts shine." },
  { key: "outline", section: "Content", label: "Outline", kinds: ["text", "feed"], input: "outline",
    does: "A border round each letter: the text drawn 8 more times in this colour, just off each side and corner, beneath it. " +
      FONT_COPIES,
    range: "A hex colour (#rrggbb or #rrggbbaa) and a width of 1 to 3 units. Costs 8 draw calls. " + PAST_KEYS },
  { key: "shadow", section: "Content", label: "Shadow", kinds: ["text", "feed"], input: "shadow",
    does: "The text drawn once more beneath it, offset, in this colour. A see-through dark colour looks like a drop shadow. " +
      FONT_COPIES,
    range: "A hex colour (#rrggbb or #rrggbbaa) and an offset of −16 to 16 units across and down. Costs 1 draw call. " + PAST_KEYS },
  // A feed's lines (runtime 1.9.0)
  ...[0, 1, 2].flatMap((i) => [
    { key: `feed.line.${i}.text`, section: "Lines", label: ["First part", "Second part", "Third part"][i], kinds: ["feed"], input: "text", max: 40,
      does: "Part of each line, side by side with the others. Tokens fill in from the kill that added the line: {event.killer.name}, {event.killed.name}, {event.bounty}.",
      range: "Up to 40 characters; empty for none. The When tab lists the kill's tokens." },
    { key: `feed.line.${i}.color`, section: "Lines", label: "Its colour", kinds: ["feed"], input: "choice", choices: ["killer", "killed", "feed"],
      names: { killer: "The killer's team", killed: "The killed player's team", feed: "The feed's colour" },
      does: "The part's colour: the team colour of the killer or the killed player (your team's or the other teams'), or the feed's own colour.",
      range: "A team's colour, or the feed's." },
  ]),
  { key: "feed.mine", section: "Lines", label: "My team", kinds: ["feed"], input: "colour", hexOnly: true,
    does: "The colour of a player on your own team (your frequency), you included.", range: "A hex colour, #rrggbb or #rrggbbaa." },
  { key: "feed.enemy", section: "Lines", label: "Other teams", kinds: ["feed"], input: "colour", hexOnly: true,
    does: "The colour of a player on any other team.", range: "A hex colour, #rrggbb or #rrggbbaa." },
  { key: "feed.max", section: "Lines", label: "Lines", kinds: ["feed"], input: "number", min: 1, max: 6, step: 1,
    does: "How many lines it keeps. A new line past them takes the oldest away.", range: "1 to 6 lines." },
  { key: "feed.newest", section: "Lines", label: "Newest", kinds: ["feed"], input: "choice", choices: ["top", "bottom"],
    names: { top: "On top", bottom: "At the bottom" }, does: "Where a new line comes in: the others move along to make room.",
    range: "On top or at the bottom." },
  { key: "feed.gap", section: "Lines", label: "Line height", kinds: ["feed"], input: "number", min: 8, max: 64, step: 1,
    does: "How far apart the lines are. The feed's box is this times its lines tall.", range: "8 to 64 units." },
  { key: "feed.life", section: "Lines", label: "Each line stays", kinds: ["feed"], input: "number", min: 0.5, max: 60, step: 0.5, unit: "s",
    does: "How long each line stays, then it fades out.", range: "0.5 to 60 seconds." },
  { key: "feed.fade", section: "Lines", label: "Fades out", kinds: ["feed"], input: "number", min: 0, max: 2, step: 0.05, unit: "s",
    does: "How long a line takes to fade.", range: "0 to 2 seconds." },
  // Place
  { key: "anchor", section: "Place", label: "Anchor", layers: ["hud"], top: true, input: "anchor",
    does: "The corner, edge or centre of the screen it holds to, so it stays put on any screen size and UI scale.",
    range: "One of nine points; the offset counts from there." },
  { key: "follow", section: "Place", label: "Attach to", layers: ["world", "under"], input: "choice",
    choices: ["me", ""], names: { me: "My ship", "": "A fixed map point" }, spec: "follow",
    does: "Moves with your ship, or stays at one place on the map." },
  { key: "x", dflt: "0", section: "Place", label: "X", input: "number", step: 1, does: "Across, in HUD units from the anchor (map pixels on the map).",
    range: "Any number. HUD units are screen pixels divided by the UI scale." },
  { key: "y", dflt: "0", section: "Place", label: "Y", input: "number", step: 1, does: "Down, in HUD units from the anchor (map pixels on the map).",
    range: "Any number. HUD units are screen pixels divided by the UI scale." },
  { key: "w", dflt: "0", section: "Place", label: "Width", kinds: ["image", "rect", "panel"], input: "number", min: 0, step: 1,
    does: "Its width. On an image, 0 uses the image's own.", range: "0 or more." },
  { key: "h", dflt: "0", section: "Place", label: "Height", kinds: ["image", "rect", "panel"], input: "number", min: 0, step: 1,
    does: "Its height. On an image, 0 uses the image's own.", range: "0 or more." },
  { key: "x2", dflt: "0", section: "Place", label: "End x", kinds: ["line"], input: "number", step: 1, does: "Where the line ends, across.",
    range: "Any number, counted from the same point as X." },
  { key: "y2", dflt: "0", section: "Place", label: "End y", kinds: ["line"], input: "number", step: 1, does: "Where the line ends, down.",
    range: "Any number, counted from the same point as Y." },
  { key: "opts.rotate", dflt: "0", section: "Place", label: "Rotate", kinds: ["text", "image", "rect", "panel"], input: "number",
    step: 1, unit: "°", spec: "rotate", toUi: (v) => round((v * 180) / Math.PI, 1), fromUi: (v) => round((v * Math.PI) / 180, 4),
    does: "Turns it clockwise about its pivot." },
  { key: "opts.pivot", section: "Place", label: "Pivot", kinds: ["text", "image", "rect", "panel"], input: "pivot", spec: "pivot",
    does: "The point that rotating and resizing keep still." },
  // Motion
  { key: "opts.from", section: "Motion", label: "Comes in", input: "comes-in", spec: "from",
    does: "How it arrives when it appears: it starts from these values and moves in over the ease time." },
  { key: "opts.ease", dflt: "0", section: "Motion", label: "Ease", input: "number", min: 0, max: 2, step: 0.05, unit: "s", spec: "ease",
    does: "How long it takes to glide to a new place, size or opacity, instead of jumping." },
  { key: "opts.pulse", section: "Motion", label: "Pulse", input: "pulse", spec: "pulse",
    does: "Swings its size or opacity back and forth. The game runs it every frame, so it costs your script nothing." },
  { key: "opts.spin", dflt: "0", section: "Motion", label: "Spin", kinds: ["text", "image", "rect", "panel"], input: "number",
    min: -7.95, max: 7.95, step: 0.05, unit: "turns/s", spec: "spin", toUi: (v) => round(v / TAU, 3), fromUi: (v) => round(v * TAU, 4),
    does: "Keeps it turning. The game runs it every frame." },
  { key: "shake", section: "Motion", label: "Shake", kinds: ["text"], input: "shake",
    does: "Jolts the text and its outline and shadow about, as on a hit. With an ease, the shake is softer.",
    range: "1 to 20 units from its place at most, 0.5 to 20 jolts a second." },
  { key: "visible", section: "Motion", label: "Shown", top: true, input: "choice", choices: ["", "shown"],
    names: { "": "Always", shown: "When a rule shows it" },
    does: "Always there, or only once a rule in When shows it (on a kill, a key, a timer...).",
    range: "Always, or when shown." },
  { key: "shown_if", section: "Motion", label: "Shown while", input: "shown-if",
    does: "Draws it only while one of the look's settings has a value: an on/off, a choice or a variant. Whoever sets the look turns it on and off.",
    range: "One of the look's on/off, choice or variant settings and one of its values; empty draws it whatever the look." },
  { key: "life", section: "Motion", label: "Stays", top: true, needs: "visible", input: "number", min: 0, step: 0.1, unit: "s",
    does: "How long it stays once shown, then it fades out. Empty stays until a rule hides it.", range: "0 or more seconds." },
  { key: "fade", section: "Motion", label: "Fades out", top: true, needs: "visible", input: "number", min: 0, max: 2, step: 0.05,
    unit: "s", does: "How long it takes to fade when it's hidden.", range: "0 to 2 seconds." },
];

/**
 * A group at the top of the HUD can be a panel the player moves (runtime 1.8.0): its anchor, x and
 * y are where the panel starts.
 */
export const PANEL_FIELD = {
  key: "panel", section: "Place", label: "Player moves it", input: "panel",
  does: "Makes the group a HUD panel: the player can move it, resize it, hide it and put it back from the client's HUD menu, like the game's own HUD parts. " +
    "Its anchor and offset are where it asks to start; where a part of the client's own HUD or another panel is in the way, the client slides it to the nearest free place beside where it starts (or, in newer clients, the nearest free place anywhere); when it finds none, it stacks it in a corner: a bottom one if its anchor is on the bottom row (else a top one), on the left if its anchor is in the left column (else on the right). " +
    "The player can make it up to 4 times bigger (at most 1000 units), and what's in the group grows with it, from the group's anchor. " +
    "The panel keeps its name when you rename the group, so players keep their place for it. " +
    "The sketch's dotted box is where it asks, at its own size. Clients without panels draw it at its anchor.",
  range: "A size of 8 to 1000 units each way that holds everything in the group (the smallest the player can make it), and a box behind it or none.",
};

/** The fields an element shows, by its kind, layer and whether it's in a group. */
export function fieldsFor(e, layer) {
  const groupKeys = ["anchor", "x", "y", "visible", "shown_if", "life", "fade"];
  return FIELDS.filter((f) => {
    if (e.kind === "group" ? !groupKeys.includes(f.key) : f.kinds && !f.kinds.includes(e.kind)) return false;
    // A feed is always there; each of its lines comes and goes on its own.
    if (e.kind === "feed" && ["visible", "life", "fade"].includes(f.key)) return false;
    if (f.layers && !f.layers.includes(layer)) return false;
    return !(f.top && e.parent);
  });
}

export const fieldByKey = (key) => FIELDS.find((f) => f.key === key);

/** What a value is in Lua, as it's written in design.lua. */
export function luaValue(v) {
  if (v === undefined || v === null) return "nil";
  if (typeof v === "string") return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `{ ${v.map(luaValue).join(", ")} }`;
  return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${luaValue(x)}`).join(", ")} }`;
}

/** How other players see an element on this layer. */
export function othersSee(layer) {
  const none = "Players without the pack, classic clients and clients older than API 2 see nothing.";
  if (layer === "hud") return `Only on each player's own screen: everyone with the pack sees their own copy. ${none}`;
  return `Drawn by each player's own client on the map, so everyone with the pack sees it the same. ${none}`;
}

/**
 * The ⓘ note for a field: { title, does, range, others, lua, links }. `options` is api.json's
 * options list; without it (api.json didn't load) the range is ours.
 */
export function helpFor(field, { options = [], layer = "hud", value } = {}) {
  const opt = field.spec && options.find((o) => o.name === field.spec);
  const range = opt ? opt.values.replace(/`/g, "") : field.range || "";
  const name = field.key.startsWith("opts.") ? field.key.slice(5) : field.key;
  const shown = value === undefined ? exampleOf(field) : value;
  const lua = field.key.startsWith("opts.")
    ? `opts = { ${name} = ${luaValue(shown)} }`
    : `${name} = ${luaValue(shown)}`;
  const links = [];
  if (field.spec) links.push({ href: `${SPEC}#more-options`, text: `Reference: ${field.spec}` });
  if (field.section === "Motion" && field.spec) links.push({ href: `${SPEC}#motion`, text: "Motion" });
  if (field.key === "opts.font") links.push({ href: `${SPEC}#grid-fonts`, text: "Grid fonts" });
  return { title: field.label, does: field.does, range, others: othersSee(layer), lua, links };
}

function exampleOf(f) {
  switch (f.input) {
    case "number": case "range": return f.min !== undefined && f.min > 0 ? f.min : 1;
    case "colour": return f.hexOnly ? "#ffc94d" : "yellow";
    case "switch": return true;
    case "choice": return f.choices.find(Boolean);
    case "anchor": return "top";
    case "pivot": return [0.5, 0.5];
    case "comes-in": return COMES_IN.pop;
    case "pulse": return { rate: 1.5, scale: 1.08 };
    case "outline": return EFFECTS.outline;
    case "shadow": return EFFECTS.shadow;
    case "shake": return EFFECTS.shake;
    case "frame": return [0, 0, 32, 32];
    case "font": return "assets/digits.png";
    case "asset": return "assets/glow.png";
    default: return "Text";
  }
}

/** Why a value can't go in a field, or null. Numbers come as numbers, colours as text. */
export function fieldProblem(field, v) {
  if (v === undefined || v === null || v === "") return null;
  if (isBinding(v)) return null; // a value from the look: checked against it (bind.js)
  if (field.input === "number" || field.input === "range") {
    if (typeof v !== "number" || !Number.isFinite(v)) return "That isn't a number.";
    const ui = field.toUi ? field.toUi(v) : v;
    if (field.min !== undefined && ui < field.min) return `At least ${field.min}${field.unit ? " " + field.unit : ""}.`;
    if (field.max !== undefined && ui > field.max) return `At most ${field.max}${field.unit ? " " + field.unit : ""}.`;
    return null;
  }
  if (field.input === "colour") {
    if (/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) return null;
    if (!field.hexOnly && COLOUR_NAMES.includes(v)) return null;
    return field.hexOnly ? "A hex colour: #rrggbb or #rrggbbaa." : `A hex colour (#rrggbb or #rrggbbaa) or one of ${COLOUR_NAMES.join(", ")}.`;
  }
  if (field.input === "text" && field.max && String(v).length > field.max) return `At most ${field.max} characters.`;
  if (field.input === "pulse") {
    if (typeof v !== "object" || !(v.rate >= 0.05 && v.rate <= 20)) return "A pulse needs a rate of 0.05 to 20 swings a second.";
    if (v.alpha === undefined && v.scale === undefined) return "A pulse swings opacity, size or both.";
    if (v.alpha !== undefined && !(v.alpha >= 0 && v.alpha <= 1)) return "Pulse opacity is 0 to 1.";
    if (v.scale !== undefined && !(v.scale >= 0 && v.scale <= 16)) return "Pulse size is 0 to 16.";
  }
  if (field.input === "outline" || field.input === "shadow") {
    if (typeof v !== "object") return `${field.label}: a colour and ${field.input === "outline" ? "a width" : "an offset"}.`;
    if (!HEX.test(v.color ?? "")) return `${field.label} colour: a hex colour, #rrggbb or #rrggbbaa.`;
    if (field.input === "outline" && !(Number.isInteger(v.width) && v.width >= 1 && v.width <= 3)) return "Outline width is 1, 2 or 3.";
    if (field.input === "shadow") {
      if (!num(v.dx) || !num(v.dy) || Math.abs(v.dx) > 16 || Math.abs(v.dy) > 16) return "Shadow offset is −16 to 16 each way.";
      if (v.dx === 0 && v.dy === 0) return "A shadow right under the text can't be seen: move it a unit or more.";
    }
  }
  if (field.input === "panel") {
    if (typeof v !== "object" || Array.isArray(v)) return "A panel has a size.";
    if (![v.w, v.h].every((n) => Number.isInteger(n) && n >= 8 && n <= 1000)) return "A panel is 8 to 1000 units each way, in whole units.";
    if (v.frame !== undefined && v.frame !== "box") return "A panel has the client's box behind it, or nothing.";
    if (v.name !== undefined && !(typeof v.name === "string" && /^[a-z0-9_]{1,32}$/.test(v.name))) return "A panel's name is 1 to 32 lower-case letters, digits and _.";
  }
  if (field.input === "shake") {
    if (typeof v !== "object" || !num(v.amp) || v.amp < 1 || v.amp > 20) return "Shake distance is 1 to 20 units.";
    if (!num(v.rate) || v.rate < 0.5 || v.rate > 20) return "Shake speed is 0.5 to 20 jolts a second.";
  }
  return null;
}
