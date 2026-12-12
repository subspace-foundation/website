# static/tiles/themes — the built-in tilesets

**CC0 1.0 (public domain dedication):** these tilesets and their layouts may be used for anything,
with no credit needed. <https://creativecommons.org/publicdomain/zero/1.0/>

They are generated, not drawn: `node tools/tilesets.mjs` writes them from `static/tiles/tilegen.js`,
and `tests/tiles` fails if the committed files differ from what it writes.

| Theme | Wall sets |
|---|---|
| `foundry` | Steel plate, Green lit, Hazard |
| `station` | Navy plate, Cyan lit, Ice crystal |
| `ruins` | Stone, Bronze plate, Red lit |
| `crimson-works` | Iron inlay, Dark plate, Red hazard |
| `annex` | Concrete, White plate, Mossy stone |

The Annex holds the fourth sets of Foundry, Station and Ruins from when a sheet held four (website#359).
`legacy.json` knows those old four-set sheets by their art, so the map editor can move a map saved with
one to the sheets that replaced it (`docs/tile-layout.md`).

Each theme is `<id>.bmp` (304 × 160, 8-bit: the tileset a `.lvl` carries) and `<id>.json` (its
Foundation tile layout, version 2: see `docs/tile-layout.md`).

Nothing here is copied or derived from another tileset.
