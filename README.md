# Open SubSpace website

The website for [Open SubSpace](https://github.com/subspace-foundation): what it is, the list of
packs a zone can offer, and links to the docs for making them. It is a static site with no
accounts, no tracking and no requests to other sites.

## Build

```sh
python3 build.py            # fetches the pinned pack sources, writes dist/
python3 -m http.server -d dist 8000
```

Python 3.11 or newer, standard library only. `--source DIR` reads the packs from a local checkout
instead of fetching them (for example `--source ../oss-client`).

## The pack creator

`/create/` builds a pack in the browser: a form for the manifest, a list of files (or a start
from oss-pack's own templates, fetched at build time), and Build, which hashes every file into
`[files]`, writes `manifest.toml` and zips it the way `oss-pack pack` does. Nothing is uploaded.
The code is plain ES modules in `static/create/`: `zip.js` (zip writer), `manifest.js` (the
pack-format rules with the spec's exact messages, and the TOML writer), `core.js` (`buildPack`,
no DOM), `ships.js` (ship sheets: load a sheet or turn one picture into 40 frames, pick the
frame that points up), `scripts.js` (the script editor, its API panel and its typo checks), `sounds.js` (WAV checks
that follow the client's decoder, playback, and generated tones) and
`page.js` (the page). The API panel's list, `/create/api.json`, is made at build time by
`tools/luals_api.py` from oss-pack's LuaLS stubs at the pinned revision (`luals` in
`sources.toml`). Tests: `node --test 'tests/create/*.test.mjs'` (node 22+),
and `tests/test_create.py` reads a creator-made zip back with Python's `zipfile` and the site's
own pack checks.
`tests/create-e2e/` puts the creator's packs to oss-pack itself: `make_packs.mjs` builds a blank
pack and packs with a script, a sound and a ship sheet (and broken ones the creator refuses),
and `test_oss_pack.py` runs `oss-pack validate` on each. CI builds oss-pack from oss-client at
the pinned revision; locally, `OSS_PACK=path/to/oss-pack python3 -m unittest discover -s
tests/create-e2e`.

## Design

Page and UI changes go through the design workflow in `.claude/skills/foundation-site-design/`:
direction and concepts, rendered screenshots, an independent review, and a review record that a
Stop hook asks for on substantial changes. Who the site is for and its fixed rules are in
`PRODUCT.md`; tokens, components and the lead's taste rules in `DESIGN.md`; the tools (Impeccable,
Apache-2.0, vendored with its licence and telemetry off; the Playwright plugin) in
`docs/design-tools.md`. The gate's tests: `node --test 'tests/design/*.test.mjs'`.

## How the pack list is made

`sources.toml` pins each source of packs to a commit. The build reads every pack zip there,
checks it the way a client does (manifest fields, every file listed in `[files]` with the right
SHA-256), and lists it with its name, description, version, size, contents, licence and hash.
The download is the exact zip, named `<pack_id>-<version>.zip` as the pack format says. A pack
that fails a check stops the build, so the site never offers a pack a client would refuse.
`/packs/packs.json` has the same list for tools.

## Layout

| Path | What |
|---|---|
| `build.py` | the whole build |
| `sources.toml` | where the packs come from, pinned |
| `templates/` | page templates (`$name` placeholders) |
| `static/` | stylesheet, icon and the pack creator's modules, copied as they are |
| `tools/` | build helpers (the LuaLS stub reader) |
| `tests/` | `python3 -m unittest discover -s tests` and `node --test 'tests/create/*.test.mjs' 'tests/design/*.test.mjs'` |
| `.claude/`, `PRODUCT.md`, `DESIGN.md`, `docs/design-*` | the design workflow, its brief and its tools |
| `deploy/` | Caddy snippet and runbook for serving it on a subdomain |

## Licence

MIT, see [LICENSE](LICENSE). Packs listed on the site keep their own licences, shown with each.
`.claude/skills/impeccable/` and the `.claude/agents/impeccable-*.md` agents are a vendored copy of
[Impeccable](https://github.com/pbakaus/impeccable) under the Apache License 2.0; see the `LICENSE`
and `NOTICE` in that folder.
