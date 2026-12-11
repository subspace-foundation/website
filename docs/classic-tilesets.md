# Classic community tilesets

Wall styles from tilesets players made for zones' maps in the classic game, re-sorted into the band
layout (`tile-layout.md`) so the map editor can auto tile with them. **Their rights are unverified**
(website#255, `assets/PROVENANCE.json`: `classic-community-tilesets-2016`). So:

- **Not kept in this repository.** The source sheets live outside it. This repository holds only the
  style list (`tools/classic-styles.json`: each style's source file name, its SHA-256 and where its
  pieces are) and the tool that builds the sheets (`tools/classic_tilesets.mjs`).
- **Built into `dist/` only, when a source is named.** `sources.toml`'s `[classic_tilesets]` names a
  repository, a pinned rev and a folder (or `build.py --classic-tilesets <folder>` a local folder). The
  build then writes the sheets to `dist/create/tiles/classic/` and marks the Tileset tool's and map
  editor's pages. With neither, the build has none and the pickers show no such group.
- **Listed apart.** The Tileset tool and the map editor list them under "Classic community tilesets:
  rights unverified", with a notice (`static/tiles/classic.js`). They are never called CC0, and the
  Tileset tool shows them as they are (their colours can't be changed there).

## What the tool does

```
node tools/classic_tilesets.mjs <folder with the source sheets> <out folder> [styles.json]
```

- It finds each source sheet by file name anywhere under the folder, and stops if its SHA-256 isn't the
  one the style list names, or if two different files have that name.
- From each source it reads only the listed tiles: each style's 3x3 box, bars and single, and tiles
  162–190 (doors, flag, safe zone, goal, fly-over and fly-under) of the sheet `specials` names. Zone
  names, map credits, logos and fonts elsewhere in a sheet never reach a sheet. File0467's row 10
  carries text, so its specials are never used.
- It fills every wall slot of the band layout and records where each came from in the layout file's
  `classic.tiles`:
  - **moved:** a classic piece as it is, with its source tile;
  - **derived:** made from the style's own art. Inside corners are cut from its edge rims, so the light
    still comes from the top-left, and a missing bar or single is made from quarters of its box;
  - **placeholder:** the damage slots and the inside scuff hold the plain piece they go on until they
    are drawn. No layout piece points at them.
- It writes `<id>.bmp` (8-bit, 304 × 160), `<id>.json` (a version 2 tile layout with `collection`,
  `notice` and the `classic` record, and no `licence`) and `index.json` for the pickers.
- **Join check:** it auto tiles each sheet on a random straight-walled map, one style to a quarter, and
  counts the joins whose step in brightness is over 1.6 times the steps inside the tiles plus 14. A
  sheet over its `maxBrokenJoins` stops the build, so the counts can't rise. The first six sheets
  break 3, 13, 0, 1, 1 and 8 of 317 joins, where a classic box's middle is a quarter of one painting.

`tests/tiles/classic.test.mjs` and `tests/test_classic_tilesets.py` test all of this on a small
synthetic sheet (`tests/tiles/classic-fixture.mjs`).

## The first six sheets

| Sheet | Styles |
|---|---|
| Classic metals A | File0009: orange, dark red, gold, green-grey plate |
| Classic metals B | File0009: dark grey, white, lavender, beige plate |
| Coloured pyramids | File0139: gold, green, blue, red pyramid |
| Greys | File0139: grey pyramid, grey pillow, rounded grey; File0009: rounded pipe |
| Plates | File0467: grey pyramid, orange, blue, green plate (specials from File0009) |
| Blues A | File0417: blue pyramid, navy pillow, cyan pillow, navy grid |
