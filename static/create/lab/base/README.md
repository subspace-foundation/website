# The Ship Lab's base set

Eight ships (`ship1.png` to `ship8.png`, 40 headings each, as the game reads them) and the
stock-size sheets the Ship Lab can make (`bullets.png`, `bombs.png`, …), drawn by the lab's own
generators (`static/create/lab/procgen.js`, `static/create/lab/graphics.js`) from the fixed
seeds listed in `index.json`. Nothing here is copied or derived from the game's own graphics.

These pictures are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): use them for anything, with or
without credit.

`tools/make-base-set.mjs` writes this folder. `tests/create/lab-base-set.test.mjs` checks that the
committed files are exactly what it writes, so after changing a generator or a seed, run
`node tools/make-base-set.mjs` and commit the result.
