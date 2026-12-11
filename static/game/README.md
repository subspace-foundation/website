# static/game — the client's font, for the pack demos

**This file is not this project's work and is not covered by this repository's licence.**

- `tallfont.png` is SubSpace/Continuum's 8×12 font (`tallfont.bm2`, as bundled in oss-client's
  `assets/classic/graphics/`): eight colour rows of 96 glyphs, black made transparent, the way the
  game draws text. Nothing else is changed. The pack demos on home and the pack pages draw each
  pack's `ui.text` and `ui.panel` with it, so they look as they do in game.

Rebuild it with `python3 -m tools.game_font <tallfont.bm2> static/game/tallfont.png`.

SubSpace and Continuum graphics belong to their authors. The site credits them in its footer.
Their rights are unverified: see `ASSET_POLICY.md`, and this file's entry (`game-font`) in
`assets/PROVENANCE.json`. Asking for credit, a correction or a removal is described there.
