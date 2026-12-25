# Requirements and must-not-regress list

What the site's pages promise, and behaviour that must not break again. The rows come from the Dare
zone's list (`docs/requirements.md` in pioneermushrooms/dare-zone, commit 3914a95; the repository is
archived), for the pages this site has or is porting from it. The Dare zone's own rows (its plugin,
scripting, tutorial and client) stayed behind; the ship generator's rows go to site-service with its
ship service port.

Each row names the test that guards it here, or says "needs test". When you add or change required
behaviour, update its row and its guard in the same pull request. **Never remove a row to make a change
pass.** Only the maintainer removes or rewords one.

The guards run in CI on every pull request: the `node --test` suites (`tests/*/*.test.mjs`) and
`python3 -m unittest discover -s tests` (README.md).

## Must not regress

| # | Behaviour | Guard |
|---|---|---|
| NR6 | Imported `.lvl` maps show their real tiles, never solid placeholder blocks; maps without a tileset show the standard tiles. | needs test (#374); partial: `tests/map/tilesets.test.mjs` ("an opened map shows its own tileset…") |
| NR13 | The header is the same on every page and does not shift on navigation. | partial: one `build.NAV` list is rendered into every page (`tests/test_whats_new.py`, the tab in every page's nav); not shifting: needs test |

## Site

- Long-running drawing or generation shows one shared progress popup with Cancel. — needs test
- A public features page shows the roadmap and lets signed-in pilots suggest and vote. — needs test (with the port, #341)

## Accounts and profiles

- Public profiles: a grid by category with a small avatar; a wall with dated messages, replies and @mentions; direct messages. — needs test (with the port, #340)

## Map editor and tilesets

- The map editor shows real tile images and offers a full drawing tool set: shapes with automatic corners and caps, lines, text, wall thickness, selection, mirror. — `tests/map/drawtools.test.mjs` (tools, auto-tiling, mirror, text); real tile images: see NR6
- Tilesets follow a documented, machine-readable tile layout ([tile-layout.md](tile-layout.md)) that can be replaced without code changes; walls auto-join. — `tests/tiles/tilegen.test.mjs` (the v2 layout and its checker), `tests/map/tilesets.test.mjs` (wall sets by mask), `tests/tiles/joins.test.mjs` (no broken joins)
- A tile editor creates and saves tilesets and applies them to a map. Each tileset appears once, with only the colours it has. — `tests/tiles/page.test.mjs` (save as `.bm2`, put in a `.lvl`, the hand-off to the map editor), `tests/test_tiles_page.py`; Tile Studio, the pixel editor below it (drawing, roles kept in the tileset file, Your tilesets, putting it into a map in Your maps): `tests/tiles/studio.test.mjs`, `tests/tiles/studio-tiles.test.mjs`, `tests/test_tiles_page.py`, checked in a browser (website#335); each tileset once with only its colours: needs test
- LVZ overlays can be created, placed with snapping guides and saved with the map. Stock countdown and banner images are provided. — stock images: `tests/gamemode/gamemode-art.test.mjs`; the LVZ studio (`/create/lvz/`: make, open, keep in Your LVZ and publish to an arena): `tests/lvz/lvz.test.mjs`, `tests/lvz/lvz-screen.test.mjs`, `tests/lvz/studio-data.test.mjs`, `tests/test_lvz_page.py`; the map editor's LVZ layer (what is kept in Your LVZ and put on the arena with the map): `tests/map/lvz-layer.test.mjs`, `tests/test_map_page.py`; placing and moving images on the map: checked in a browser, needs test ([lvz.md](lvz.md))
- Ready-made maps and a random map generator are available. — the generator: `tests/map/mapgen.test.mjs` and the `mapgen-*` suites; ready-made maps: needs test

## Game modes

- Timers are programmable from game events and can be placed on the map or the player's screen through a screen designer. — needs test (the owner's HUD designer waits for the HUD layout manifest, subspace-extensions#269; the zone's map editor had one, not ported in #337 as it saved through the zone's own server)
- Game modes can be published and kept like other shared items. — `tests/foundry/foundry.test.mjs` (browse shared modes, keep a copy in the Armory)
- The wizard exposes every server game-design setting, or says where else it is set. — `tests/zones/mode-coverage.test.mjs` (#377); soccer and flag games set up step by step: `tests/zones/classic-modes.test.mjs`, `tests/zones/mode-wizard.test.mjs` (#436)
- The wizard checks the map's spawns and spots for the chosen mode, links to the map editor on the arena's map, and checks again on return; Put on warns before an arena on the zone's shared map gets its own. — `tests/map/spot-check.test.mjs`, `tests/zones/mode-wizard.test.mjs`, `tests/map/page.test.mjs`, `tests/map/library.test.mjs` (#240)

## Graphics, Armory and Foundry

- The Armory covers all game art, including HUD art. — partial: `tests/account/armory-icons.test.mjs` (item icons); every kind of art: needs test
- Generating does not require assigning the result first. Results can be added to the Armory without applying them. Groups of pictures can be saved as sets and applied together, with a warning that shows what will be replaced. — `tests/account/armory-sets.test.mjs` (sets, and the plan of what each picture replaces); generating without assigning: needs test
- Pictures across the site are a still frame that animates on hover, shown with their given name only, never the prompt. — needs test
- The shared gallery (Foundry) holds ships, graphics, maps, tilesets, banners and game modes, credits the contributor, and offers "Add to my Armory" only for items not already kept. — partial: `tests/foundry/foundry.test.mjs` (game modes, the maker's credit, keeping a copy: only the keep button changes, and keyboard focus moves to what replaced it), `tests/foundry/kinds.test.mjs` (graphics by Category and Kind, "✓ In your Armory" in place of the keep button for kept files, and keyboard focus moved to it after a keep); maps, tilesets and banners by kind: needs test
- A graphic in the Foundry is shown as the Dare zone shows it: its first frame, playing as the game plays it while the pointer is on its card or the card has focus (still with reduced motion), its sheet named on the card ("Bombs · by Lyra"), and a click on the picture shows the whole sheet bigger. The Category and Kind filters are kept in the address (?group=, ?kind=). — `tests/foundry/kinds.test.mjs`, `tests/test_foundry_page.py`
- Item icons can be edited by frame, background and contents separately. — needs test (#375)
- Slots the game has no use for are still offered as free images. — needs test (#376)

## Zone chat

- Wormhole's page shows an arena's live public chat and who is in it, for anyone, without signing in;
  the panel resizes from its edges and remembers its size, and Hide folds it away. — `tests/chat/chat.test.mjs`,
  `tests/test_chat_panel.py`
- A chat line is shown once, whatever the zone sends again, and chat from the zone is only ever
  text. — `tests/chat/chat.test.mjs`
- Talking from the site. — needs test (waits on a zone-side bridge in oss-server)

## Roadmap

- Anyone sees the milestone path and the board, five columns in order and best first; signed in, a
  pilot suggests a card and votes it up or down (one vote per account, taken back by pressing it
  again); voting closes once a card ships. — `tests/roadmap/roadmap.test.mjs`
- Staff (the site's admins) edit and move cards with a note, merge duplicates, remove spam, and edit
  the path; members see none of those controls. — `tests/roadmap/roadmap.test.mjs`
- What pilots type is only ever shown as text. — `tests/roadmap/roadmap.test.mjs` ("text from the
  service is only ever text")
