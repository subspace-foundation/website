# Asset policy

This repository holds the SubSpace Foundation website (the Hub). Its code is open source, but the
site also carries and serves artwork that is not the project's to license. This document says how
the project tells the two apart, what it knows and does not know about the rights in each asset,
and how a creator or rights holder can ask for credit, a correction or a removal.

The asset-by-asset record is [`assets/PROVENANCE.json`](assets/PROVENANCE.json), checked against
[`assets/provenance.schema.json`](assets/provenance.schema.json) by `tests/test_provenance.py`.

## Why the project carries this art

SubSpace (1997) and its continuation Continuum are a multiplayer game whose original publisher
ceased operating. Since then the game has been kept running by its players: volunteers host the
zones, maintain clients and servers, and make maps, tilesets and graphics. The SubSpace
Foundation is a noncommercial, community continuation of that work. It sells nothing, and it
carries historical art for two reasons only: to preserve the game as it was played, and so that
players and zone owners can keep using it.

That purpose does not give the project rights it does not have. Preservation and noncommercial
use are the reasons for this policy, not a licence.

## How community content was distributed

In the classic game a zone's own content reached players automatically. When a player entered an
arena, the client downloaded that arena's map (`.lvl`), which can carry its own tileset
(`tiles.bm2`), and its level files (`.lvz`, which can replace any of the game's graphics). Players
never chose or saw a licence: the files simply arrived and were cached. Map makers and artists
often signed their work inside it, as text drawn into a tileset or a level file, or in a map's
name, rather than in any separate notice. Collections of these files were later gathered from
players' caches and zone archives.

This is why historical community art usually has no licence attached, and why the person who made
it is often known only by a game alias, or not at all. Historical distribution is part of each
asset's record, but **the project does not treat it as evidence of a licence**, implied or
otherwise. That a file was downloaded by every player of a zone does not mean its creator agreed to
any other use.

## Six kinds of material

Every file in this repository, and every file the build copies in, is one of these. The registry
names the category of each entry.

| Category (registry value) | What it is | Licence |
|---|---|---|
| **Project source** (`project-source`) | The code, templates, tests, tools and documentation written for this project. | MIT, see [`LICENSE`](LICENSE). |
| **New or explicitly licensed assets** (`new-or-licensed`) | Art made for the project or for it under a stated licence: the generated tile themes (CC0), drawings made in code, the project's own icons, screenshots of the project's own pages. | The licence in its registry entry, and in a README beside it. |
| **AI-generated assets** (`ai-generated`) | Art produced by an image-generation service or model (for example PixelLab), including textures and marks generated for tilesets. Code-driven generators the project wrote itself, like the tile theme generator, are not in this category. | **Decided per service**, see below: PixelLab output is CC BY 4.0; any other service is unverified until decided. |
| **Third-party dependencies and assets** (`third-party`) | Work by others under a published licence: the self-hosted fonts (SIL OFL 1.1), the browser build of the game client (GPL-2.0-or-later), packs and feature bundles listed on the site (each under its own manifest's licence). | Their own licence, kept beside them or shown with them. |
| **Original game developer assets** (`original-developer`) | Art from the original SubSpace and Continuum games: `tiles.bm2`, the `over1.bm2`–`over5.bm2` map objects, `tallfont.bm2` and the other classic graphics, and anything converted from them. Also recordings of the game that show them. | **Not licensed to this project. Rights status unverified.** |
| **Historical community assets** (`historical-community`) | Maps, tilesets and graphics made by players and zone staff for the classic game. | **Unverified unless the registry records a documented permission.** |

**Classic art on the site, not in this repository** (the maintainer's decision, 2026-12-12).
The site is a personal tool site, and may show and serve original game developer assets and
historical community assets where a page needs them: My Armory shows the game's own graphics as each
sheet's Default, as the game does, and the map editor and Tileset tool show the classic tiles and
community tilesets. This repository commits none of those pixels. The build copies them into the
built site only (`dist/`), from where they already live: the game client's bundled graphics (the
pinned oss-client source carries them in `assets/classic/graphics/`, as upstream ships them), or
the private repository that holds the Classic community tilesets. The site credits the art as the
game's own and never presents it as open source or the project's own.

The repository's MIT licence covers only the first category and the project's own work in the
second. It does not cover any other asset, and nothing in this repository grants, implies or
changes a licence for one. [`NOTICE.md`](NOTICE.md) states this beside the licence.

## AI-generated art

Whether AI-generated art can be licensed at all, and by whom, depends on the generating service's
terms (which may assign the output to its user, keep rights, or restrict use) and on whether
copyright exists in the output at all, which differs between countries and is not settled. The
project therefore does not label AI-generated art CC0, MIT or anything else by default. Each
entry names the service and model, the date, and the terms that applied (`licence.evidence`), and
stays `unverified` until the maintainer records a decision on how that service's output is offered.
If the generation started from someone else's image (a reference, an input picture, a classic
sprite), the entry also says so, and that image's own status applies too.

### Decided services

Only the services listed here have a decision. Output from any other service stays `unverified`
until the maintainer adds it to this list.

- **PixelLab** (decided 2026-12-11, website#275). PixelLab's terms (section 3.3) assign the output
  to its user. The project offers what it makes with PixelLab under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with the credit **"SubSpace
  Foundation", made with PixelLab**. Copyright may not exist in AI-generated output in every
  country, so the licence applies as far as rights in the output exist, and grants nothing beyond
  them. Where the generation started from someone else's image, CC BY covers only the project's
  part; that image keeps its own status. In the registry such an entry is `licensed`, `spdx`
  `CC-BY-4.0`, with `licence.evidence` pointing at this section.

## What is known and what is not

Each registry entry has a licence status:

- **`project`**: made by or for this project, under the licence its entry gives.
- **`licensed`**: under a published licence or a written permission from the rights holder, which
  the entry identifies (`licence.evidence`).
- **`unverified`**: the rights holder is known or presumed (for example the original developer),
  or someone believes use is permitted, but no permission is documented.
- **`unknown`**: the rights holder has not been identified.

The project does not assume that publicly distributed art is in the public domain, does not assign
CC, MIT, GPL or any other licence to an asset without documented authorization from its rights
holder, and does not invent creators or attributions. Where something is uncertain, the registry
says so and the question goes to the maintainer; it is not settled by guessing.

## Respect for creators

- Historical filenames are kept, and so is anything a creator put inside their work: a signature,
  an alias, a zone name drawn into a tile, embedded text or metadata. Converted copies (for example
  a sprite strip made from a `.bm2`) say what they were made from.
- Credit goes to the alias a creator used, unless they ask for another name or for none.
- Art whose rights are unverified or unknown is not presented as open source, free to reuse, or the
  project's own, anywhere: in this repository, on the site, or in a build.
- Art is not copied in, converted or redistributed more widely than the project needs.

## Asking for credit, a correction or a removal

If you made something this project carries, hold rights in it, or know who did, the project wants
to hear from you, whether you want credit, a different credit, a correction to the record, or the
work taken down.

1. **Open an issue** on this repository titled "Asset: " and the file, collection or page. Say
   what you are asking for and, if you can, how you are connected to the work (for example the
   alias you used, or where it was first published). You do not need to prove ownership to ask for
   a correction or for credit.
   If you would rather not say this in public, open an issue saying only that you have a private
   asset request, and the maintainer will arrange a private way to talk.
2. **Credit and corrections** are made in the registry and in any README or page that shows the
   work.
3. **Removal:** while a reasonable request is looked into, the project normally stops serving the
   work from the site and the next build leaves it out. If the request is upheld it stays out, and
   the registry records that it was removed and why (without personal details). Copies already
   downloaded by players, and the history of this public repository, cannot be recalled; where git
   history must be rewritten, the maintainer decides how.
4. **Permission:** if you are willing to let the project use your work, say under what terms (a
   licence such as CC BY 4.0, or plain words). The registry then records it as `licensed`, with
   the issue as its evidence.

Every request gets an answer, and none is held against the person asking.

## Adding assets

See [`CONTRIBUTING.md`](CONTRIBUTING.md). In short: every new asset needs a registry entry, a
creator, a source and a licence the project can document. Art whose rights are unverified or unknown
does not go into this repository without the maintainer's explicit decision, recorded in its
registry entry.
