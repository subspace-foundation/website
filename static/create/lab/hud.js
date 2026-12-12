// Ship Lab: the game's screen and HUD graphics (the gradient, the energy bar, the item icons and their
// counts, the text font and the UI colours), recoloured in the browser.
//
//   HUD                          each sheet's stock size, what it is and where it shows
//   recolorHud(kind, template, seed)
//                                every colour of a loaded sheet turned to a new hue by the same amount,
//                                shapes, alpha and layout kept exactly, so the game reads it where the
//                                stock file was
//
// These sheets only recolour in the Dare generator too: they are fonts, icon sets and palettes the
// game cuts at fixed places, so new shapes would break them. The energy digits (engyfont) have a
// generator of their own: digits.js.
//
// Sizes are the stock sheets' (the game client's graphics); what each is comes from the maintainer's
// Dare zone (GameGraphics.cs). No art is copied: a template is a picture the user loads.

import { recolor } from "./graphics.js";

export const HUD = {
  gradient: { width: 14, height: 8, label: "Gradient", group: "Screen", hint: "Colour gradient." },
  hlthbar: { width: 232, height: 28, label: "Energy bar", group: "HUD", hint: "The frame over the middle of the energy bar: two halves, 116×28 each." },
  icons: { width: 234, height: 144, label: "Item icons", group: "HUD", hint: "The icons down the side for items you carry, 26×24 each, 9 to a row." },
  icondoor: { width: 132, height: 26, label: "Item counts", group: "HUD", hint: "The small numbers beside an item icon, 11×13 each." },
  tallfont: { width: 384, height: 192, label: "Text font", group: "HUD", hint: "The game's text: letters 8×12 from the space on, a row per text colour." },
  colors: { width: 128, height: 40, label: "UI colours", group: "HUD", hint: "The colours of panels and borders, a row each; read as colours, not drawn." },
};

/** Why a picture can't be recoloured as the HUD sheet `kind`, or null when it can. */
export function hudTemplateProblem(kind, pic) {
  const spec = HUD[kind];
  if (!spec) return `There is no HUD graphic called ${kind}.`;
  if (!pic || pic.width !== spec.width || pic.height !== spec.height)
    return `${spec.label} is ${spec.width}×${spec.height} pixels; this picture is ${pic ? `${pic.width}×${pic.height}` : "missing"}.`;
  return null;
}

/** The HUD sheet `kind` recoloured: `template` must be its stock size (see hudTemplateProblem). */
export function recolorHud(kind, template, seed) {
  const problem = hudTemplateProblem(kind, template);
  if (problem) throw new RangeError(problem);
  return recolor(template, seed);
}
