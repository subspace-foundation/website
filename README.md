# Open SubSpace website

The website for [Open SubSpace](https://github.com/subspace-foundation): what it is, the list of
packs a zone can offer, and links to the docs for making them. It is a static site with no
tracking and no requests to other sites; its account pages call the site service on the same origin.

## Build

```sh
python3 build.py            # fetches the pinned pack sources, writes dist/
python3 -m http.server -d dist 8000
```

Python 3.11 or newer, standard library only. `--source DIR` reads the packs from a local checkout
instead of fetching them (for example `--source ../oss-client`).

## The Pack Manual

`/docs/manual/` is a manual for people who have never made a pack or written code, linked from Docs,
home and the pack creator. Its pages are Markdown in `docs/manual/` (its README says what the
Markdown may hold, and `manual.toml` lists the chapters). `build.py` builds them with the chapter
list, a static search index (`/docs/manual/search.json`, which `static/manual-search.js` reads) and
the Reference, generated from oss-pack's LuaLS stubs and the spec pages that `sources.toml`'s
`[manual_reference]` pins. The build checks the manual's links: a link to a page of the manual, or to
a section of one, must find it; a spec link must name a page and section the pinned spec has; and the
stubs and the spec must describe the same API versions. Links to the site's other pages get the
build's usual check. Tests:
`tests/test_manual_page.py`.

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
the revision `[oss_pack]` in `sources.toml` pins; locally, `OSS_PACK=path/to/oss-pack python3 -m
unittest discover -s tests/create-e2e`.

### The pack designer

The designer (pack creator 2) keeps what you draw as data, not code: `scripts/designer/design.lua`
is a plain Lua table (elements, counters, rules, keys) that `design.js` writes and reads back, and
refuses with a line number if someone has put code in it. `static/create/designer/runtime.lua`
(MIT, versioned) is copied into the pack as `scripts/designer/runtime.lua` and draws that table
with the client's Lua API 2; the pack's own `scripts/main.lua` connects the two with two lines
marked `-- designer`, so authors can keep writing their own Lua around a design.
Pack creator 2's Start page is built at `/create/2/`, linked from nowhere until the designer is
ready. It opens any pack zip: `unzip.js` (stored and deflated entries), `toml.js` (the manifest),
and `open.js`, which checks a pack as the client would and says how it opens (as a design, or as
files and Lua, with "add a design on top"). It also writes a pack back out, byte for byte when
nothing changed, otherwise keeping the author's manifest. `store.js` keeps opened packs in
IndexedDB; `start.js` is the page, and the gallery is `/packs/packs.json`.
The design editor ("Start a blank design", or "Open in the design editor" on a designer pack) is
`editor-page.js` over four DOM-free modules: `editor.js` (layers, elements, undo and redo),
`help.js` (the inspector's fields and their ⓘ help), `assets.js` (images, grid fonts, the sheet
slicer) and `layout.js` (where each element sits at each screen size, for the stage's still sketch
and the off-screen warning). The help's ranges come from the client API spec: the build reads its
"More options" table into `/create/api.json` (`options`). `tests/create/editor.test.mjs` tests them.
`tests/create/design.test.mjs` tests the format, `tests/create/open.test.mjs` the opening; `tests/create-e2e/make_designer_packs.mjs` and
`test_designer_runtime.py` run designer packs in `oss-pack run` and check what they draw, play
and print.

## Owner editors

On My zones' Owned arenas tab, an open arena you own has **Change <arena>**: `static/zone-owner.js`
reads it with `arena_content` and shows the editors the zone allows (zone_info's
`arenas.owner_writes`, spec zone-link 0.4.0 "Owner writes"):

- **Settings:** a box for each setting the zone's operator lists, checked as it is typed against
  its type; an empty box takes the arena's own value away (`set_arena_settings`).
- **Map:** a `.lvl` file, or one published from the map editor (`set_arena_map`). A map sent while
  players are in the arena is pending until it is empty, and the page says so.
- **Level files:** the arena's own `.lvz` files, with the zone's count and size limits; add or
  remove (`add_arena_file`, `remove_arena_file`).
- **Graphics:** one looks-only pack of art and sounds, no scripts (`set_arena_pack`).
- **Bundles:** the game modes and other bundles the zone's operator lists for owners
  (`static/zone-owner-features.js`). Adding one goes through the game mode wizard
  (`static/mode-wizard.js`). It asks "First time adding a game mode?": **Yes** walks through it one
  step at a time, **No** puts every step on one page, and **I know what I'm doing** is the full form.
  - **Mode:** a card per mode, its picture (`static/modes/`) and its one-line summary.
  - **Settings:** a step per group of the module's settings that owners may set.
  - **Map:** only when the mode has map-bound settings. They are placed on the arena's own map
    (`static/map-place.js`), and the map is checked before install: a base with no region and no
    rectangle, or a region the map lacks, is said with a way to fix it, and a route through walls
    is said where.
  - **Review:** a plain summary, then Install.

  Beside the bundles, the wizard sets up the classic modes an arena's own settings make, soccer
  and flag games (`static/classic-modes.js`), where the zone lets owners change settings from the
  site and set the number of balls or of flags. Their steps ask only what setting the mode up
  needs, each starting at the arena's own value, and Set up writes, with `set_arena_settings`, what
  the owner changed and what the arena had no value for, so a setting changed meanwhile elsewhere
  stays as it is. The goal layout (`Soccer:Mode`) waits for oss-server#572. Nothing is installed,
  and the rest of their settings, turf rewards included, stay in the arena's All settings.
  `static/mode-coverage.js` lists which server settings the wizard sets and where the rest are
  set.

  - **Look:** a bundle whose pack has a look (pack-format "Look") gets a Look button beside its
    settings, for an owner, a co-moderator and, in the zone's Bundles tab, its staff. It opens the
    Look editor (`static/look-editor.js`, `static/look-editor.css`, the layout in
    `docs/design/look-editor-1440.png` and `-390.png`): the pack's look settings by their group, as
    cards, swatches, sliders, switches, text with its tokens and a 3×3 anchor grid, beside a drawn
    sketch that follows them. An owner sets those `[owner]` names as `look.<key>`, within its limits;
    the rest show "Set by the zone". Save… reviews the change: staff get the zone's own preview
    (`configure_feature` with `preview`), and an owner the zone's dry run
    (`set_arena_feature_settings` with `dry_run`, zone-link 0.30.0; website#508), at most one every
    2 seconds, its refused keys marked on their controls. A zone too old for a dry run answers
    `bad_request`, and an owner then gets the editor's checks, the rules of `read_look_value` (the
    S1 vectors). Apply writes, and the zone's refusals show on their controls.

A file goes to the site first (`static/uploads.js`), and the zone fetches it by its address and
hash. Every refusal, the zone's and the site's (its limits and a full store included), has a plain
sentence. A zone that allows no owner writes gets a short note in place of the editors. Tests:
`node --test tests/zones/`, against a stubbed site service and zone.

`tests/owner-e2e/walkthrough.sh` runs an owner's whole path on a real local stack (site-service,
an oss-server zone, headless Chrome and clients): sign-up, bind, an arena, spawns, a game mode with
a HUD layout, install, and the layout reaching the game. It needs the programs built, so it runs by
hand, not in CI. See [its README](tests/owner-e2e/README.md).

## The map editor

`/create/map/` makes or changes a SubSpace map (`.lvl`) in the browser: open a file (or drop it on
the map), draw with the DCME-style tools (pencil, line, curve, spray, shapes, fill, replace, text,
selections with copy, paste, flip and turn, mirroring), start from a random map, and Download.
Random map makes a map for a game mode (`static/map/mapgen/`): Two-flag CTF, Base (the flag room at
the top), Base duel (one base mirrored end to end: a maze of corridors with straight bomb lines and
windows, one-tile slots that let shots through between corridors), Asteroid field (real asteroids,
tiles 216-218) or Escort run. A mode lays out a plan of
spawns, flag rooms, bases, battle points and routes, with deliberate 6-tile choke points; carves it;
mirrors it where the mode is mirrored; widens any narrow place the plan didn't ask for; and checks
that every route connects, nothing is too narrow to fly, every choke is a planned one, the teams'
journeys match, and so on (the list shows under Randomize). It writes the spawns, bases, flag spots,
Escort's stages and its route as game labels. Composed shapes from a small motif library
(`mapgen/motifs.js`: pillar arcs, broken rings, bracket pairs, broken arcs, small forts, crosses, gate
posts, asteroid clusters and rings) stand in plazas cut along the corridors and as centrepieces on the
mirror line, in pairs on mirrored maps, either exact mirror images or each side varied; their walls take
the tileset's next wall set, so they read as built pieces (only a shape that stands free of the cave
rock does, so the two sets never meet). The Walls slider runs from straight to curved
(`options.curve`, 0 to 1; the editor starts it at 0.2): below its middle every wall is horizontal,
vertical or 45 degrees (rooms are boxes and octagons, corridors straight runs with 45 degree turns,
the shapes their angular variants, and the rock's edge is cut at the tile step as clean one-by-one
staircases, `mapgen/tiles.js`), so shots and ships bounce predictably; curves come in past the middle,
and at 1 the shapes are as round as ever. At any setting the rock is tidied at the tile step: no
one-tile spurs or notches, and no walls that meet only at a corner. The older terrain layouts (caves, rooms, rings, spokes,
maze) are under "Shapes".
Walls auto tile: with a tileset that has wall sets, each wall drawn gets the piece that fits its
neighbours (ends, bars, turns, edges and inside corners), and the Auto tile tool (T) does the same
for walls you drag over. A map shows one of four tilesets (`tilesets.js`): its own, the Foundation's
generated Foundry tiles (`static/tiles/themes/`, CC0, the default), one handed over from the Tileset
tool (`/create/map/?tileset=handoff`, through `localStorage`), or Continuum's classic tiles. Download
puts the Foundry or handed-off tiles inside the map, since players see the classic tiles when a map
has none.
Nothing is uploaded unless you choose Publish to my arena: that sends the map to the site service
(`static/uploads.js`, `POST /api/me/uploads?kind=map`), for an owner to put in their arena from My
zones. A map's own tileset and eLVL data are kept byte for byte. The code in
`static/map/` comes from the Foundation zone's map editor, as plain ES modules: `lvl.js` (read, write,
draw), `tiles.js` (BMP tilesets, splitting a `.lvl`), `elvl.js` (eLVL regions), `autotile.js` (wall
pieces from a [tile layout](docs/tile-layout.md)), `tilesets.js` (which tileset a map shows and keeps),
`lvlgen.js` (random terrain, and the cells-to-tiles step), `mapgen/` (random maps by game mode), `drawtools.js` (the tools), `dialogs.js`, `names.js` and `page.js` (the
page). A map without a tileset shows Continuum's classic tiles: `classic_tiles` in `sources.toml`
names oss-client's `assets/classic/graphics/tiles.bm2`, which the build copies to
`/create/map/tiles.bm2`. It is not this project's work and is not kept in this repository; without
it the editor draws flat colours. Asteroids, the space station and the wormhole (tiles 216-220) are
animated sprites, drawn at their size in game and held still with "Still objects": the build copies
Continuum's classic `over1.bm2`-`over5.bm2` from the same folder (PNG inside) to
`/create/map/over1.png`-`over5.png`, likewise not kept here; without them the editor draws its own,
made in code by `objects.js` (CC0, this project's). Tests: `node --test 'tests/map/*.test.mjs'` and
`tests/test_map_page.py`.

## The Tileset tool

`/create/tiles/` makes the wall art for a map in the browser. Start from a theme (Foundry, Station,
Ruins, Crimson works), from words (a keyword table picks a material and colours; no AI), or from a
picture (made into a seamless surface; never uploaded); an AI tab is shown but not switched on, and
the page makes no requests. A tileset has three wall sets of 47 pieces, each with a material, four
colours and a texture amount, and every piece is drawn from each pixel's distance to the wall's
outline (`static/tiles/tilegen.js`), so pieces join with no seams. Preview it on a random arena or
your own `.lvl`, as the whole sheet, or as every kind of join; the Check panel shows size, colours,
pieces, black and special tiles. Take it away as an 8-bit `.bm2`, its tile layout (`.json`, see
[docs/tile-layout.md](docs/tile-layout.md)), inside a `.lvl` (the map's eLVL data and tiles kept byte
for byte), or into the map editor. `static/tiles/tileset-file.js` makes the files and the preview
arena, with no DOM; `page.js` is the page. The built-in themes are CC0 and are written by
`node tools/tilesets.mjs`; what a creator makes is theirs. Tests: `node --test 'tests/tiles/*.test.mjs'`
and `tests/test_tiles_page.py`.

## Accounts

The account pages are `/sign-up/`, `/sign-up/confirm/`, `/sign-in/`, `/sign-in/forgot/`,
`/sign-in/reset/` and `/settings/` (templates in `templates/account/`). They are static pages; their
forms talk to the site service ([site-service](https://github.com/subspace-foundation/site-service),
its `docs/api.md`) under `/api/` on the same origin, so the site's CSP (`connect-src 'self'`) needs
nothing new. `static/account.js` is their code, an ES module that `site.js` imports only on those
pages. Without scripts each page says it needs them, and no form can send a password in a URL.
Not under `/account/`: on the hosting site that prefix belongs to older pages. Tests:
`node --test 'tests/account/*.test.mjs'` and `tests/test_account_pages.py`.

To try them locally, run the site service (its README) and serve `dist/` and `/api/` from one
origin, for example with Caddy: `file_server` for `dist/` and `reverse_proxy /api/* 127.0.0.1:8480`.

## My zones

`/zones/` (`templates/account/zones.html`, code in `static/zones.js`, which `site.js` imports only
on that page) is where an account links the zones it runs and binds its players in zones linked
already, through the site service's zone link (its `docs/api.md` and `docs/design/zone-link.md`).
The page hands out claim and bind codes and says where to type them, lists the account's zones and
bindings (unbind; unlink for the owner), and opens a zone's arenas, an arena's settings and its map
and level files (the map drawn from its tiles by `static/lvl-view.js`), each a read relayed to the zone (`#zone=<id>&arena=<name>` in the address). The
zone decides what each player may read; its refusals are shown in words. Everything a zone sends is
shown as text, never as markup. Trying it locally needs the site service with `SITE_LINK_KEY` set
and `/link/*` proxied beside `/api/*`. Tests: `node --test 'tests/zones/*.test.mjs'` and
`tests/test_zones_page.py`.

A zone's Bundles tab (`#zone=<id>&tab=features`, code in `static/zone-features.js`) lists what the
zone has installed and how it runs in each arena, then the Foundation's catalogue as the zone sees
it (the site service's `/api/me/zones/<id>/catalogue`), with why a bundle cannot run rather than
hiding it. Adding one goes in four steps: what it does and may do, a settings form made from the
module's `[[setting]]` tables (which `features.json` carries as `settings`; values are checked as
they are typed, and map settings can be drawn on an arena's map, regions read by
`static/map/elvl.js`), where it runs (Required only in arenas that are not public), and Install.
Install runs the zone's `check_feature` first, then `install_feature` with its progress as
server-sent events. A failure shows the stage, the zone's words, and what was changed.

Each installed bundle can be configured, updated and removed there (`configure_feature`,
`update_feature`, `remove_feature`). Configure fills the same form with what the zone has now, asks
the zone for a preview of what would change and which arenas reload, then applies it. Update shows the
changelog entries since the installed version, what the bundle's `[migrate]` does to the zone's
settings (`features.json` carries both), and the zone's progress; the old version is shown running
until the new one has started. Remove says what stops and what is kept, needs the bundle's id typed,
and deletes its saved data only with a second, separate yes.
Older versions listed in `sources.toml` give their settings to `features.json` (`versions`), so
Configure uses the installed version's own settings and Update marks what is new, changed, renamed
or removed since it.

A zone that lets players own arenas (zone-link 0.3.0, scope `arenas`) has an Owned arenas tab
(`#zone=<id>&tab=owned`, code in `static/zone-arenas.js`): the zone's policy in sentences, a form
to ask for an arena (name rules checked as they are typed; the zone checks again, and whether the
name is reserved or taken), the player's own arenas (Reopen for one that was closed), the
zone's public arena log, and staff tools: the requests waiting (their pitches from `arena_status`),
approve, decline with a public reason, and suspend, close for now, give to another player and reopen
on each owned arena. The tab reads the zone's whole log once, then after each action only the
events after the newest it has (with pitches it hasn't seen yet), so a decision costs three relayed
requests; it shows the newest 50 events, with Show older. The page cannot know who the zone's staff are, so it offers the tools to anyone
and says "Only the zone's staff can do this" when the zone refuses. Every action is an op the site
service relays.

My arenas' Start an arena (`static/my-arenas.js`) has the same form, folded, for each zone where the
player has room for another arena. A zone without room says which arenas they own there and the
limit, and, where the zone lets its staff set a player's limit, that they can raise it. Since
zone-link 0.21.0 the limit is the player's own when staff set one (`list_my_arenas` `per_player`).
For staff it is `null`: neither the per-player nor the per-day limit applies, and the form says so.
Staff also get Make an arena, for themselves or another player (`create_arena`), and Players' arena limits
(`list_arena_limits`, `set_arena_limit`), each where the zone's `zone_info` lists the ops.

A zone whose link serves bots (zone-link 0.6.0: zone_info lists `list_bots` and `set_bots`) has a
Bots tab (`#zone=<id>&tab=bots`, code in `static/zone-bots.js`). An owner picks one of their open
arenas, when the zone's `owner_writes` includes `bots`; anyone can name another arena, which only
the zone's staff may open. The tab lists the arena's bots (ship, what each does, team, priority,
and whether it is playing, stepping aside or waiting for room), its match sizes and the limits, and
adds a bot (name rules checked as typed; a patrol's waypoints clicked on the map in tiles, a
guard's region picked from the map's regions), changes a bot's team and priority, removes one or
all, and sets or removes match sizes. Each is one `set_bots` change, and every refusal has a plain
sentence.

`/arenas/?zone=<id>` (`templates/account/arenas.html`, `static/arenas.js`) is public: a linked
zone's open owned arenas and its arena log, newest first and 50 at a time, from the site service's
`GET /api/zones/<id>/arenas` and `/arena-log`, with a link to the zone's Owned arenas tab. My zones
links each zone that allows arenas to it. Tests: `tests/zones/arenas.test.mjs` and
`tests/test_arenas_page.py`.

`/arenas/` with no zone is the arena directory (`static/arena-directory.js`): the open owned arenas
of every linked zone, most recently changed first, from `GET /api/arenas`. Each card shows the
arena, its zone (linked to that zone's arena page), owner, pitch, players when the zone counted them
lately, and when it last changed. A search box, a zone filter and More (the next page, by `after`)
read it again. A Join button appears only for an http or https `join` link, which is null until zones
report a play address. The home page's Start an arena goes to sign in and then My zones, or straight
to My zones for a browser that has signed in. Tests: `tests/zones/directory.test.mjs`.

## The roadmap

`/roadmap/` (`templates/roadmap.html`, `static/roadmap.js`, `static/roadmap.css`) is the milestone
path and the features board, ported from the Dare zone's features page. It reads and changes the
board through the site service's `/api/board` (site-service `docs/api.md`, "Features board"): anyone
reads it, signed-in pilots suggest and vote, and the site's admins move, merge and remove cards and
edit the path. Tests: `node --test 'tests/roadmap/*.test.mjs'` and `tests/test_roadmap_page.py`.

## Wormhole's live chat

Wormhole's page (`/zones/wormhole/`) shows the zone's live chat (`static/chat.js`,
`static/chat.css`), ported from the Dare zone's home page panel: an arena's public chat and who is
in it, with an arena picker, Hide, and a size dragged from its edges that the browser remembers. It
is read-only. It reads the zone's webstatus (oss-server `docs/webstatus.md`: `/arenas`, `/players`,
`/chat`) through the site: `deploy/Caddyfile.snippet` relays those three, GET only and without the
visitor's cookies, from `/live/wormhole/` to the zone's `/play/api/`, so the page keeps
`connect-src 'self'` and the zone needs no CORS. Talking from the site waits on a bridge in
oss-server. Tests: `node --test 'tests/chat/*.test.mjs'` and `tests/test_chat_panel.py`.

Where it differs from Dare's panel, on purpose:

- Dropped, because the panel is read-only: Chat, Leave and the talk box, clicking a name to message
  it privately, and the private and team line colours (webstatus keeps only public chat).
- Dropped for now: the link from a player to their profile; the site has no profile pages yet
  (website#340). Docked mode, which was the arena editor's.
- Changed: the panel sits in the page's flow, so it resizes from its right edge, bottom edge and
  their corner, not all eight; its smallest width is 420px (Dare's 580px made room for Dare's arena
  list beside it, which here is the picker in its head); and spectators are webstatus's ship 8
  (Dare's list had them as ship 0).

## The Download page

`/download/` links each program's files on GitHub's `releases/latest/download/<name>`, whose names
never change between releases (each repository's `release.yml` makes them), so the page needs no
edit for a new version. At build time `build.py` fetches each repository's latest
`SHA256SUMS.txt` the same way: a 404 means no release yet, and the page says so instead of showing
buttons; a release that lacks a platform's file gets no button for it. Any other answer stops the
build rather than guess. `--releases FILE` reads that answer from JSON instead, for building
offline. The page's own script (`static/download.js`) only picks the visitor's computer; with no
script every computer's downloads and steps show. Tests: `tests/test_download.py` and
`node --test 'tests/download/*.test.mjs'`.

## How the pack list is made

`sources.toml` pins each source of packs to a commit. The build reads every pack zip there (or only
the zips named in the source's `packs`, today the packs Wormhole serves),
checks it the way a client does (manifest fields, every file listed in `[files]` with the right
SHA-256), and lists it with its name, description, version, size, contents, licence and hash.
The download is the exact zip, named `<pack_id>-<version>.zip` as the pack format says. A pack
that fails a check stops the build, so the site never offers a pack a client would refuse.
`/packs/packs.json` has the same list for tools.

## How the Bundles list is made

A bundle is a server module and the pack that shows it, shipped as one file
(`<id>-<version>.feature.zip`, the feature bundle format in subspace-extensions, whose own term is
"feature"). Each `[[features]]`
entry in `sources.toml` pins a repository to a commit and names either a bundle folder (`folder`,
with `pack` for the pack's folder or zip) or a prebuilt bundle (`bundle`). The build makes each
bundle with `oss-pack feature build` from a copy of the folder (build fills in the pack's hash),
then runs `oss-pack feature check` on it with its signature and every key in
`[feature_catalogue] keys`. A bundle that fails, has no signature or is signed by another key stops
the build.

Signatures live in `features/<id>-<version>.feature.sig`, because the signing key never reaches
the build. Bundles are byte-for-byte repeatable, so the maintainer builds with `--unsigned`, signs
the bundle in `dist/features/files/` with `oss-pack feature sign`, and commits the `.sig` (see
`features/README.md`). A pack's own signature, `features/<pack id>-<version>.pack.sig`, goes into
each bundle that carries the pack and isn't signed yet (`feature build --pack-sig`). The site
publishes it beside the bundle's `.feature.sig`. One that doesn't verify against the pack's archive
with a key in `[feature_catalogue] keys` stops the build. The pack is signed before the bundle
(`build.py --sign` does it in that order), since carrying its signature changes the bundle.

Each bundle gets `/bundles/<id>/`: what it is, what players download (pack size, cosmetic or
not), what it may do in plain words from `[uses]`, what it needs, the checks and the download.
`/features/features.json` has the same list for tools and the site service, with each bundle's URL
under `[feature_catalogue] origin`. Each entry also carries the bundle's `[owner]` (`owner`: which
settings an arena's owner and co-moderators may set, within what limits; `null` for a bundle only
staff install) and its `[pack_settings]` (`pack_settings`: each pack choice with the pack's layouts as
its choices, the default first), for the owner editors on My zones.

With no `[[features]]` entries the build needs no oss-pack. With entries it needs oss-pack:
`--oss-pack PATH`, `OSS_PACK`, or `oss-pack` on the `PATH`. CI builds it at the `[oss_pack]` pin.
`tests/features-e2e/` puts invented bundles to the real oss-pack:
`OSS_PACK=path/to/oss-pack python3 -m unittest discover -s tests/features-e2e -v`.

## Layout

| Path | What |
|---|---|
| `build.py` | the whole build |
| `sources.toml` | where the packs come from, pinned |
| `templates/` | page templates (`$name` placeholders) |
| `static/` | stylesheet, icon and the pack creator's modules, copied as they are; `hero/` is the home page's recording, `shots/` pictures of packs recorded in game |
| `tools/` | build helpers (the LuaLS stub reader; `wormhole_sprite.py`, which makes `static/art/` from the game's art; `hero/make-hero.sh`, which cuts `static/hero/` from frame captures of the client) |
| `tests/` | `python3 -m unittest discover -s tests` |
| `assets/` | the asset provenance registry and its schema (not the assets themselves) |
| `deploy/` | Caddy snippet and runbook for serving it on a subdomain |

## Licence and assets

The code and the project's own files are MIT, see [LICENSE](LICENSE). **The licence does not cover
the art the site carries that is not the project's**: [NOTICE.md](NOTICE.md) lists it.

- The original SubSpace/Continuum graphics (`static/art/`, `static/game/`, and the classic tiles and
  map-object sprites the build copies from oss-client) and the recordings of play that show them
  (`static/hero/`, `static/shots/`) belong to their rights holders. Their rights are unverified;
  nothing here licenses them.
- The fonts in `static/fonts/` are under the SIL Open Font License (texts beside them). Packs and
  bundles listed on the site keep their own licences, shown with each.
- The built-in tile themes in `static/tiles/themes/` are generated by this project and are CC0.

[ASSET_POLICY.md](ASSET_POLICY.md) says how assets are recorded and how to ask for credit, a
correction or a removal; [`assets/PROVENANCE.json`](assets/PROVENANCE.json) records each one, and
`tests/test_provenance.py` fails for a committed picture, recording or font with no entry. Adding
an asset: see [CONTRIBUTING.md](CONTRIBUTING.md).
