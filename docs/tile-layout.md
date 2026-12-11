# Tile layouts (`subspace-tile-layout`)

A SubSpace tileset is a 304 × 160 BMP: 19 × 10 slots of 16 px, 8-bit, colour index 0 black and
see-through in the game. In a `.lvl` it sits at the start of the file; a `.bm2` is the same BMP. A map
tile value *t* uses slot *t* − 1 (column `(t−1) % 19`, row `(t−1) / 19`).

| Tiles | What |
|---|---|
| 1–161 | walls |
| 162–165, 166–169 | doors, vertical and horizontal (four frames each) |
| 170 | flag (the game draws it from its own sprite) |
| 171 | safe zone |
| 172 | goal |
| 173–175 | fly-over |
| 176–190 | fly-under |

Values above 190 (asteroids, the station, wormholes) don't use the tileset.

A **tile layout** says which wall tile is which piece of a wall, so the map editor can **auto tile**
walls (as they are drawn, or with its Auto tile tool): lines that turn and end properly, blocks with
outside and inside corners. Version 2
is what the Foundation's generated tilesets use; version 1 is still read.

## Version 2: pieces by neighbour mask

```jsonc
{
  "format": "subspace-tile-layout", "version": 2,
  "name": "Foundry",
  "licence": "CC0-1.0",                                   // optional
  "tileset": { "columns": 19, "rows": 10, "tileSize": 16 }, // optional
  "sets": [
    { "id": "steel", "name": "Steel plate",
      "pieces": { "<mask>": tile, "<mask>": [tile, tile, ...], ... } }
  ]
}
```

A **set** is one wall look. Its `pieces` give, for a wall cell, the tile to draw from which of its
eight neighbours are wall too:

- `<mask>` is a decimal number with the bits **N=1 E=2 S=4 W=8 NE=16 SE=32 SW=64 NW=128** (the map
  editor's own, `static/map/autotile.js`). A bit is set when that neighbour is wall (doors count as
  wall).
- Masks are **canonical**: a diagonal bit is kept only when both sides beside it are set, since an open
  corner only shows when the two walls beside it meet. 256 masks give 47 canonical ones, from `0` (a
  wall tile on its own) to `255` (wall all round).
- A list holds variants: a reader picks one by a stable hash of the cell, so the same map always looks
  the same. A tile may appear more than once in a list to make it more likely.
- Tiles are wall tiles, 1–161. No tile may be in two sets.
- A set need not list every mask. A reader falls back to the closest piece it has (for the map editor:
  its role rules, as for version 1).

`checkLayout` in `static/tiles/tilegen.js` checks these rules.

### Generated tilesets

The Tileset tool and the built-in tilesets lay out **four sets** the same way, so a person can read
the sheet: each set is a block 4 tiles wide and 8 high, the four side by side in columns 1–16.

```
 one set's block (columns 1-4 of it)        row
 ┌──────┬──────┬──────┬──────┐
 │ box ┌│ box ┬│ box ┐│ bar ╷│  1   the fold: a 3 x 3 box, the corners and edges
 │ box ├│inside│ box ┤│ bar │  2   round the inside piece; the vertical bar down
 │ box └│ box ┴│ box ┘│ bar ╵│  3   column 4; the flat bar along row 4; the single
 │ bar ╶│ bar ─│ bar ╴│single│  4   tile in the corner
 │ in SE│ in SW│line ┌│line ┐│  5   inside corners (open to that diagonal),
 │ in NE│ in NW│line └│line ┘│  6   drawn as a small hole; line turns as a loop
 │tee ┬ │tee ├ │tee ┤ │tee ┴ │  7   line tees (rare)
 │ in N │ in E │ in S │ in W │  8   double inside corners, open to that side (rare)
 └──────┴──────┴──────┴──────┘
```

| Tiles | What |
|---|---|
| columns 1–4, 5–8, 9–12, 13–16 of rows 1–8 | sets 1–4, each laid out as above |
| columns 17–18 of rows 7–8 | each set's line cross: set 1 at column 17 row 7, set 2 column 18 row 7, set 3 column 17 row 8, set 4 column 18 row 8 |
| columns 17–19 of rows 1–6, column 19 of rows 7–8, columns 1–9 of row 9 (tiles 153–161) | plain inside pieces with a small detail (vent, hatch, crack, lamp), as variants of mask `255`: in that order, the *k*-th of them belongs to set `k % 4` |
| 162–190 | the special tiles above, in set 1's colours (170 left empty) |

That is 33 drawn pieces a set. The layout file still lists all 47 masks for each set: the 14 not
drawn (a tee or an edge with one diagonal wall, two opposite inside corners, three inside corners)
point at the drawn piece with the same sides and the closest diagonals (`nearest` in
`static/tiles/tilegen.js`). They are rare in drawn and generated maps (`tests/tiles` checks that at
least 99.5% of wall edges in random maps get their own piece).

How pieces are drawn so they join: each pixel's colour comes from its distance to the wall's outline,
which way that outline faces, and its place in the tile. That carries on across tile edges exactly
as on one big picture (`tests/tiles` checks it against a distance transform of whole random maps).
Variants only change the middle of the inside piece, so they join it exactly too.

The built-in tilesets are in `static/tiles/themes/` (`<id>.bmp` and its `<id>.json` layout), written
by `node tools/tilesets.mjs`.

## Version 1: roles by open edges

Version 1 names up to 16 roles by their open edges (the sides where the wall carries on), and lists
**packs**, each a set of tiles for those roles:

```jsonc
{
  "format": "subspace-tile-layout", "version": 1, "name": "…",
  "roles": { "<role>": { "open": "NESW subset", "label": "…" } },
  "packs": [ { "id": "…", "name": "…",
               "tiles": { "<role>": tile },
               "interior": tile,                                   // optional: wall all round
               "calm": { "ESW": t, "NES": t, "NSW": t, "NEW": t },   // optional: edges of thick walls
               "inner": { "NE": t, "SE": t, "SW": t, "NW": t } } ] // optional: inside corners
}
```

Roles are matched by `open`, never by name. A role a pack lacks drops open edges until one exists
(most edges kept first, a straight bar before a turn), then `single`, then `fill`. Version 1 can't
tell a line's turn from a block's corner (both are open on the same two sides), which is why
generated tilesets use version 2. `TileLayout.parse` in `static/map/tiles.js` and
`Autotile.fromSpec` in `static/map/autotile.js` read it.
