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

A set may also list **`motifs`**: pictures drawn across several tiles, for a reader to lay on wall
that is wall all round (mask `255`) in place of plain inside pieces.

```jsonc
"motifs": [ { "size": [2, 2], "tiles": [153, 154, 155, 19] } ]   // [w, h]; tiles row by row
```

- `size` is `[w, h]`, each 1–8, two tiles at least; `tiles` has `w × h` wall tiles, row by row.
- A motif's tiles are its own: in none of the set's pieces, no other motif and no other set.
- A motif's outermost pixels are the set's plain inside piece's, so it joins the rock round it with
  no seam.
- A reader that doesn't know `motifs` ignores it. One that does may leave a bad motif out and still
  use the set.

The map editor lays a set's first motif when its **Fill** is set to **with panels**. It uses an
aligned grid of `w × h` blocks, and picks a block by a hash of its corner, so the same map always
gets the same panels. It lays one only where every cell of the block is rock all round in that set.
When a block stops being rock all round, its cells go back to plain pieces as they're retiled.
Motif tiles placed by hand don't survive a retile of their own cells (Auto tile, drawing with Auto
tile on, or a change of tileset, wall set or Fill). The editor decides every retiled cell again, so
a hand-placed panel there becomes plain pieces unless the Fill is with panels and its block is one
the editor picks. After each retile, `unbreak` in `static/map/autotile.js` looks at the motif tiles
near the changed cells that weren't retiled. Where one's block isn't a whole panel on the grid (a
tile missing or out of place, or a cell that isn't rock all round), that block's motif tiles go back
to plain pieces, whatever the Fill. A whole panel outside the retiled cells is left as it is.

`checkLayout` in `static/tiles/tilegen.js` checks these rules.

### Generated tilesets: the bands

The Tileset tool and the built-in tilesets lay out **three sets** the same way, so a person can read
the sheet: each set is a block 6 tiles wide and 8 high, the three side by side in columns 1–18. Every
one of the 47 canonical masks has its own piece in every set. The block is in **bands**, the same in
every set, and the Tileset tool's **Show the key** names every slot and frames every band
(`tile-layout-key.png`).

```
 one set's block (columns 1-6 of it)                       row   band
 ┌──────┬──────┬──────┬──────┬──────┬──────┐
 │ box ┌│ box ┬│ box ┐│ bar ╷│ ┬ +SE│ ┬ +SW│  1   fold | edges with one inside corner:
 │ box ├│inside│ box ┤│ bar │ │ ├ +SE│ ├ +NE│  2   fold |   a top, a left, a bottom and a
 │ box └│ box ┴│ box ┘│ bar ╵│ ┴ +NE│ ┴ +NW│  3   fold |   right edge, the open inside
 │ bar ╶│ bar ─│ bar ╴│single│ ┤ +SW│ ┤ +NW│  4   fold |   corner named
 │ in NW│ in NE│line ┌│line ┐│cross │scuff │  5   inside corners, turns | the line cross, the inside scuff
 │ in SW│ in SE│line └│line ┘│NE+SW │SE+NW │  6   inside corners, turns | opposite double inside corners
 │tee ┬ │tee ┤ │tee ┴ │tee ├ │3 in, │3 in, │  7   tees, by their flat side | triple inside corners,
 │ in N │ in E │ in S │ in W │ NE   │ SE   │  8   double inside corners  |   by the one corner that's wall
 └──────┴──────┴──────┴──────┴──────┴──────┘
   (row 8, columns 5-6: the triples with SW and NW wall)
```

![The key: every slot named, every band framed](tile-layout-key.png)

| Tiles | Band | What |
|---|---|---|
| columns 1–6, 7–12, 13–18 of rows 1–8 | `fold`, `inside`, `turns`, `tees`, `double`, `edges`, `triple`, `extra` | sets 1–3, each laid out as above |
| in each block, row 5, columns 5–6 | `extra` | the set's line cross, then its inside scuff (a plain inside piece with a small mark, a variant of mask `255`) |
| row 9, columns 1–9 (three per set) | `damage` | a weathered span along a top edge (start, middle, end) |
| column 19, rows 1–6 (two per set) | `damage` | shot marks on a top and a left edge |
| column 19, rows 7–8 | `extra` | spares (set 1's inside piece) |
| 162–190 | | the special tiles above, in set 1's colours (170 left empty) |

Until the damage is drawn each damage slot holds the plain edge piece it goes on; no layout piece
points at them.

A sheet made with the Tileset tool's **Panels** option draws each set's 2 × 2 panel in four of
that set's damage slots: its span start, middle and end, and its shot on a top edge, as the
panel's top left, top right, bottom left and bottom right. It lists them as the set's motif. A 3 × 3
would need nine slots, more than a set has free. The shot on a left edge and the two spares stay as
above. The built-in themes have no panels.

A generated layout file also carries **`slots`**, the key: one entry per wall tile, `{ "tile": 5,
"set": "steel", "band": "edges", "label": "edge, inside SE" }`, with `set` null for the spares. It is
optional; readers that don't know it ignore it (Auto tile does), and `checkLayout` checks it when it
is there: each `tile` a wall tile, each `band` one of `fold`, `inside`, `turns`, `tees`, `double`,
`edges`, `triple`, `damage`, `extra`, `motif` (a panel's tile), each `set` one of the file's sets.

That is 47 drawn pieces a set, so the layout file points every mask at its own piece.

How pieces are drawn so they join: each pixel's colour comes from its distance to the wall's outline,
which way that outline faces, and its place in the tile. That carries on across tile edges exactly
as on one big picture (`tests/tiles` checks it against a distance transform of whole random maps).
Every pattern in a piece repeats in a period that divides the tile (16 px), so it runs on across a
join too. The inside scuff only changes the middle of the inside piece, so it joins it exactly too.

**The join check** (`tools/joins.mjs`) draws 40 random straight-walled maps, one set to each third,
from a sheet and measures every join of two wall tiles of one set: a missing or mismatched rim shows
as a jump in brightness. `node tools/tilesets.mjs` refuses to write a built-in tileset that breaks
any join, the Classic community tilesets' tool refuses a sheet that breaks more than it records (0
for every sheet), and `tests/tiles` checks the committed sheets break none.

The built-in tilesets are in `static/tiles/themes/` (`<id>.bmp` and its `<id>.json` layout), written
by `node tools/tilesets.mjs`.

#### Sheets from when a sheet held four sets

Until website#359 a generated sheet held four sets, each a 4 x 8 block in columns 1–16 with 33 drawn
pieces; the other 14 masks used the drawn piece closest to them. Maps saved with one of those sheets
still carry it. When the map editor opens one, it knows the old sheet by its art's fingerprint
(`artHash` in `static/map/tilesets.js`; the built-in themes' in `static/tiles/themes/legacy.json`, the
Classic community collection's in its `index.json`) and moves the map to the sheet that replaced it,
as one undo step:

- sets 1–3 keep their sets on the theme's new sheet, every wall retiled to its exact piece;
- a map that uses only set 4 moves to set 4's new home (the **Annex** sheet holds Foundry's Concrete,
  Station's White plate and Ruins' Mossy stone; Crimson works' Red lit is Ruins' Red lit);
- in a map that mixes set 4 with sets 1–3, set 4's walls take the set of the new sheet closest to it
  in colour, and the status line says so.

`static/tiles/legacy.js` holds the old layout.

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

### Tile Studio: roles kept in the tileset file

Tile Studio (on the Tileset page) edits version 1 roles. It shows a version 2 sheet (a built-in theme,
a Classic community sheet, the tileset made above it) with each set as a pack: a role's piece is the
set's piece for the role's open edges with no diagonal bits, `interior` its piece for 255, `calm` its
pieces for a thick wall's edges (`ESW` 110, `NES` 55, `NSW` 205, `NEW` 155) and `inner` its inside
corners (`NE` 239, `SE` 223, `SW` 191, `NW` 127). `packsOfV2` in `static/tiles/studio-data.js` does it.

A tileset kept in the Armory carries its roles in the file, since the Armory keeps a file and nothing
beside it: an eLVL block after the pixels, as in a `.lvl` (the BMP's reserved field at offset 6 says
where it starts, and the BMP's length at offset 2 covers it), holding one `TLAY` chunk of the version 1
layout as compact JSON. To the site, the map editor and the game it is still one 304 × 160, 8-bit
tileset; readers that don't know the chunk skip it. The file stays within the Armory's 64 KiB.
`withRoles` and `rolesOf` in `static/tiles/studio-data.js` write and read it.
