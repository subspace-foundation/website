# Classic community tilesets

Wall styles from tilesets players made for zones' maps in the classic game, re-sorted into the band
layout (`tile-layout.md`) so the map editor can auto tile with them. **Their rights are unverified.**
The maintainer approved how they are offered (website#255): not CC0, no licence granted, credited,
removable on request (`ASSET_POLICY.md`).

- **Not kept in this repository.** The original sheets, and the sheets the tool makes from them, live
  in the private `subspace-foundation/classic-tilesets`. This repository holds only the tool
  (`tools/classic_tilesets.mjs`), the style list (`tools/classic-styles.json`: each source sheet's file
  name, year, SHA-256 and the zone or author text it carries, and where each style's pieces are) and
  tests on a synthetic sheet. No classic pixels.
- **Copied into `dist/` only.** `sources.toml`'s `[classic_tilesets]` pins that repository (repo, rev,
  and the folder of made sheets); `build.py --classic-tilesets <folder>` takes a local copy instead.
  The build checks and copies the folder to `dist/create/tiles/classic/` and marks the Tileset tool's
  and map editor's pages. With no pin, or when it can't be fetched (public CI has no access), the build
  skips them with a warning and the pickers show no such group. A folder that is there but malformed
  (a missing sheet, a layout without its credit or with a licence) stops the build.
  `--require-classic-tilesets` (the Hub's deploy) makes "no pin" or "can't be fetched" stop the build
  too, so a deploy never drops the sheets from the live site unnoticed.
- **Recorded in the registry.** `assets/PROVENANCE.json` has a public entry for each source sheet the
  style list uses (`classic-original-*`: its file name, year, SHA-256, size, duplicates and any text it
  carries, mirroring the private repository's own `PROVENANCE.json`) and for each sheet the build can
  copy (`classic-sheet-*`, made from those sources). `tests/test_provenance.py` checks they agree with
  `tools/classic-styles.json`, so a new style or source needs its entry.
- **Listed apart, with their notice and credits.** Both pickers list them under "Classic community
  tilesets (rights unverified)", below the CC0 themes, with each sheet's source sheets, years and any
  zone or author text, and an ⓘ that opens the approved notice (`static/tiles/classic.js`). Before a
  sheet leaves the page (download, into a .lvl, to the map editor, publish), a dialog shows its short
  credit. The Tileset tool shows them as they are: their colours can't be changed there.
- **Text on a sheet is credit.** The original sheets are never scrubbed. The made sheets leave text
  tiles out of their wall slots (they aren't walls), and the text goes into the credit of every sheet
  made from that source: Plates' credit names File0467's "Trench Wars".

## What the tool does

```
node tools/classic_tilesets.mjs <folder with the source sheets> <out folder> [styles.json] [--legacy <old collection>]
```

- A sheet holds three styles, each with all 47 pieces of the band layout (`docs/tile-layout.md`).

- It finds each source sheet by file name anywhere under the folder, and stops if its SHA-256 isn't the
  one the style list names, or if two different files have that name.
- Removing a style or sheet from the list (a takedown) and running it again leaves nothing derived from
  it: every piece of a sheet is made from that sheet's listed sources alone.
- From each source it reads only the listed tiles: each style's 3x3 box, bars and single, and tiles
  162–190 (doors, flag, safe zone, goal, fly-over and fly-under) of the sheet `specials` names. Zone
  names, map credits, logos and fonts elsewhere in a sheet never reach a sheet. File0467's row 10
  carries text, so its specials are never used.
- It fills every wall slot of the band layout and records where each came from in the layout file's
  `classic.tiles`:
  - **moved:** a classic piece as it is, with its source tile;
  - **derived:** made from the style's own art. Inside corners are cut from the rims of the pieces they
    run on into: a block's edge pieces, or the style's bars where a thin bar turns or meets a tee, so a
    bar's turn carries no stray bracket of the box's edge. The two rims meet on the corner's diagonal,
    each continuing its neighbour across the tile's edge, so the light still comes from the top-left.
    A missing bar or single is made from quarters of its box;
  - **placeholder:** the damage slots and the inside scuff hold the plain piece they go on until they
    are drawn. No layout piece points at them.
- **The plain inside piece (box-style styles):**
  - Most classic styles are box-style: every piece of the 3 × 3 box carries part of a stud or a pyramid,
    so a thick wall filled with the box's middle tiles as a waffle of little panels.
  - A style counts as box-style when its middle piece's brightness, averaged over 4 × 4 blocks, spreads
    (standard deviation) more than 10. Of the 24 styles of the Classic sheets, 23 do. Plates' blue,
    an even panel, measures 8.4 and is left as it is.
  - Such a style gets a plain inside piece (derived): its field colour, the commonest colour on the
    inner side of its four edge pieces, with a speck in a near shade at two points of every 8 × 8. It
    has no rim and no motif, uses only colours from the style's own pieces, never black, and repeats
    every 16 px.
  - Its other pieces become calm (derived): each keeps its rim and is plain further in, so it meets the
    plain inside piece with no step.
  - The box's middle moves to the inside scuff's slot as the inside variant (moved). The layout lists
    it with the inside piece, 12 to 1, as the built-in themes do.
  - Every box-style style takes the plain inside piece, whatever the join check says of it (website#332):
    a fill is flat, and "fill with details" in the map editor scatters the box's middle. The layout's
    `classic.styles[].inside` says which each style got (`plain` or `as drawn`).
- It writes `<id>.bmp` (8-bit, 304 × 160), `<id>.json` (a version 2 tile layout with `collection`,
  `credit`, `notice` and the `classic` record of sources and tiles, and no `licence`) and
  `index.json` for the pickers. Its output goes into the private repository, where it is reviewed.
- **Join check** (`tools/joins.mjs`): it auto tiles each sheet on 40 random straight-walled maps, one
  style to a third, and counts the joins whose step in brightness is over 1.6 times the steps inside
  the tiles plus 14. A sheet over its `maxBrokenJoins` stops the build; every sheet records 0.
- **`--legacy`:** given the collection as it was built with four styles a sheet, `index.json` also
  carries its `legacy` table: each old sheet's art fingerprint, and the new sheet and set each of its
  styles went to, found by its source sheet and box (ids repeat across sheets). The map editor uses it to move a map saved with an old sheet. A style
  in no new sheet stops the build.

`tests/tiles/classic.test.mjs` and `tests/test_classic_tilesets.py` test all of this on a small
synthetic sheet (`tests/tiles/classic-fixture.mjs`).

## The sheets

Eight sheets of three styles (website#366). Each of the first six kept its first three styles; their
fourth styles make Classic metals C and Classic extras. Every sheet breaks 0 joins over the 40 maps.

| Sheet | Styles |
|---|---|
| Classic metals A | File0009: orange, dark red, gold plate |
| Classic metals B | File0009: dark grey, white, lavender plate |
| Coloured pyramids | File0139: gold, green, blue pyramid |
| Greys | File0139: grey pyramid, grey pillow, rounded grey (specials from File0009) |
| Plates | File0467: grey pyramid, orange, blue plate (specials from File0009) |
| Blues A | File0417: blue pyramid, navy pillow, cyan pillow |
| Classic metals C | File0009: green-grey plate, beige plate, rounded pipe |
| Classic extras | File0139: red pyramid; File0467: green plate; File0417: navy grid (specials from File0139) |
