# static/art — game graphics

**These files are not this project's work and are not covered by this repository's licence.**

- `wormhole.png` is the wormhole map object from SubSpace/Continuum (`over5.bm2`, as bundled in
  oss-client's `assets/classic/graphics/`), rearranged into one strip of 24 frames of 80×80 with
  black made transparent, the way the game draws it. Nothing else is changed.
- `wormhole-still.png` is its first frame alone (80×80), for an `<img>` or a reduced-motion poster.
- `wormhole.css` is the mark's own stylesheet (class `wormhole-mark`), self-contained so other pages
  (Wormhole's play page) can copy this folder's three files and use it.

Rebuild both images with
`python3 tools/wormhole_sprite.py <over5.bm2> static/art/wormhole.png static/art/wormhole-still.png`.

SubSpace and Continuum graphics belong to their authors. The site credits them in its footer.
Their rights are unverified: see `ASSET_POLICY.md`, and this file's entry (`wormhole-mark`) in
`assets/PROVENANCE.json`. Asking for credit, a correction or a removal is described there.
