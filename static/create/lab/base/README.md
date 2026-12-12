# The Ship Lab's base set

Eight ships (`ship1.png` to `ship8.png`, 40 headings each, as the game reads them, each in a
palette of its own) and every stock-size sheet the Ship Lab can draw (`bullets.png`, `bombs.png`,
`explode1.png`, `over4.png`, `engyfont.png`, …), made by the lab's own generators
(`static/create/lab/`: procgen.js, graphics.js, bursts.js, digits.js, and looks.js for the map art,
which it makes from small drawings in the tool itself) from the fixed seeds listed in `index.json`.
Nothing here is copied or derived from the game's own graphics.

The screen and HUD tables (`gradient`, `hlthbar`, `icons`, `icondoor`, `tallfont`, `colors`) are
left out: the lab only recolours a sheet of those that a user loads, so there is nothing to draw
them from. `index.json` lists them under `left_out`.

The Ship Lab recolours these sheets when no sheet of the user's own is loaded.

These pictures are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): use them for anything, with or
without credit.

`tools/make-base-set.mjs` writes this folder. `tests/create/lab-base-set.test.mjs` checks that the
committed files are exactly what it writes, so after changing a generator or a seed, run
`node tools/make-base-set.mjs` and commit the result.
