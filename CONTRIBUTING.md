# Contributing

Issues and pull requests are welcome. The [README](README.md) says how to build the site and run the
tests (`python3 -m unittest discover -s tests` and the `node --test` suites CI runs).

## Licences of what you contribute

- **Code and documentation** you contribute is under this repository's licence, MIT
  ([`LICENSE`](LICENSE)). There is no CLA and no copyright assignment.
- **Assets** (pictures, recordings, tilesets, maps, sounds, fonts) follow
  [`ASSET_POLICY.md`](ASSET_POLICY.md). A pull request that adds or changes one must:
  1. add or update its entry in [`assets/PROVENANCE.json`](assets/PROVENANCE.json) (the schema
     beside it says what each field means; `tests/test_provenance.py` fails for a committed asset
     with no entry): who made it (an alias is fine; leave it `null` if not known, never guess),
     where it came from, its category and its licence status;
  2. state its licence, with where that licence or permission is documented. Your own new work can
     be under MIT with the code, or CC0 / CC BY 4.0 if you say so in its entry. Work by someone else
     needs their published licence or their written permission (for example a comment on the pull
     request or an issue), linked as its evidence;
  3. keep any historical filename, signature, alias or embedded text the work carries.
- **Do not add** art whose rights are unverified or unknown: the original SubSpace/Continuum
  graphics, community maps and tilesets from the classic game, or anything taken from another game
  or site. Proposing that the project carry such art is welcome, as an issue, and the maintainer
  decides. "It was freely downloadable" or "everyone used it" is not a licence.
- **AI-generated art** gets category `ai-generated`. Name the service, model and date in
  `creator.note`, and say what image it started from, if any.
  - **PixelLab:** status `licensed`, `spdx` `CC-BY-4.0`, `licence.evidence`
    `ASSET_POLICY.md, "Decided services": PixelLab`; credit "SubSpace Foundation", made with
    PixelLab. That is the maintainer's decision for PixelLab output (ASSET_POLICY.md).
  - **Any other service:** status `unverified`, with the terms that applied as `licence.evidence`.
    Don't label it CC0, MIT, CC BY or anything else yourself; ask for a decision in an issue.
  - Art made by the project's own code generators is `new-or-licensed`, as before.
- Converting an asset (for example `.bm2` to `.png`) does not change whose it is or its status: the
  converted file's entry names what it came from (`derived_from`).

## Pull requests

Fill in the template's checklist. Keep a pull request to one change, with the tests that show it
works.

[`docs/requirements.md`](docs/requirements.md) lists behaviour the site's pages must keep, each with
the test that guards it or "needs test". A change to one of those behaviours updates its row and its
guard in the same pull request; never remove a row to make a change pass.
