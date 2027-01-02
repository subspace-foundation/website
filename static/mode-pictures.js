/* A game mode's picture, by the feature it is for: the mode wizard's and the Foundry's cards, and a
   pilot profile's Foundry tiles (website#640), which load it without the wizard. */

const PICTURES = {
  "foundation.ctf": "ctf",
  "foundation.duel": "duel",
  "foundation.hold-base": "hold-base",
  "foundation.escort": "escort",
  "classic.soccer": "soccer",
  "classic.flags": "flags",
};

/** The picture of a mode: a path under /static/modes/; the plain mode picture for a feature
    without one of its own. */
export function modePicture(id) {
  return `/static/modes/${PICTURES[id] || "mode"}.svg`;
}
