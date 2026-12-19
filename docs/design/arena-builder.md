# Arena builder: one page for an arena's map, game modes and everything else (website#473)

**Status:** approved by the maintainer (2026-12-18). Nothing is built yet; the build is split into
issues (below).

![Map and modes at 1440](arena-builder-1440.png)
![Map and modes at 390](arena-builder-390.png)

The mockup is `arena-builder.html` (Overview), `arena-builder-map.html` (Map and modes, where Place it
works), `arena-builder-editor.html` (the map editor) and `arena-builder-where.html` (where everything
lives). It uses the site's stylesheets, so it needs a built site to serve it. Its structure is the Dare
zone's arena editor (its `arena.html`, `map.html` and `staff.html`); its look is the current site.
Dashed outlines mark what is new for game modes.

## Why

From the play-test on Wormhole (2026-12-18): building an arena on the site is disjointed.
- The random map draws Escort's route and spawns, but adding the Escort mode asks for them again, drawn or typed.
- Map and game mode are separate tabs that don't link, so you can't switch between them or adjust both in one place.
- The whole buildout feels clunky.

The maintainer's direction:
- Map and game modes are tightly linked on one page.
- The frame is the Dare zone's arena editor: port its structure, layout, parts and flow. The look is the current site's (see The frame).
- Everything the site's arena pages do today is carried over, with nothing lost.
- The zone's sysop controls every arena from here, the public arena `0` included.

## Goals

1. **One frame for an arena,** ported from Dare's arena editor:
   - a side menu that stays in view;
   - an "Editing arena" bar with the arena picker, the arena's status, players, Enter arena, and Restart and enter;
   - a part per menu item.
2. **Map and modes, one part.**
   - The arena's map is shown with its labels.
   - Each game mode has a checklist of the spots it needs, filled from the map's labels.
   - A missing spot is placed in place (Place it).
   - Random map, the map editor, a .lvl drop and Your maps sit together.
3. **One set of spots.** The map maker and every mode share the spots on the map's labels: Escort's route and stages, CTF bases and flag spots, Hold bases, Duel spawns and team spawns. Choosing a mode never asks again for a spot the map has.
4. **Nothing lost.** Every current feature has a place (the table below).
5. **Staff and the sysop can open and edit any arena** from the same frame.

## Non-goals

- Rewriting the map editor (`/create/map/`). It stays its own page (option B). It gains a game modes checklist and a way back to the builder.
- New game modes, or new settings for them.
- Changing the zone side beyond the staff-writes gap (below).

## Anti-goals (a failure even if it works)

- A mode asks for a spot the map already has.
- A screen of its own for something that belongs inline. The maintainer rejected these: a "jump to missing spot" page and a "random map" page.
- A frame that drops or reshuffles Dare's layout, parts or flow, or one that brings in Dare's look instead of the site's.
- Losing any capability the arena pages have today.

## Approaches considered

- **A. The whole map editor inside the builder.** Truly one page, but it means reworking `static/map/page.js` to live inside another page, and the page gets heavy. Not chosen.
- **B. The builder shows the map with labels and modes; tile painting stays in the map editor.** The editor opens on the arena, and Put on returns you to the builder. **Chosen:** it covers every problem from the play-test and matches how Dare splits its hub from `/arena/map`.
- **The frame: the site's My zones pages vs Dare's arena editor.** The maintainer chose Dare's ("Dare's arena editor"). My arenas already reuses My zones' editors, which is the setup that felt disjointed.

## The frame (port, don't imitate)

- **Structure, not styling, from Dare.** Port from the Dare zone's `arena.html` its structure, layout, parts and flow: a side menu that stays in view, the Editing arena bar, one part per menu item, the Overview's map beside its name, buttons and facts, the Map part's current map / editor / drop / your maps, the dialogs (Enter arena, Restart, Publish), the Staff desk sections. Dare's `style.css` is **not** ported (the maintainer, 2026-12-18: "it should match the styling and colors and such of the newer foundation site").
- **The look is the current site's throughout**: `static/site.css` tokens, type and components (`.btn btn-primary/btn-secondary btn-sm`, `.btn-text`, `.badge badge-ok/warn`, `.ma-role-*`, `.select`, `.label`, `.notice`, `.link`, `.h1/.h2`, `.muted/.faint`), cards as My arenas and My zones draw them (`--surface`, `--line`, `--r-l`), and the map editor's own `static/map/map.css`. The only new CSS is layout for the frame (the menu column, the bar, the parts' grid), in `static/arena-page.css`, using the site's tokens; the mockup's `<style>` block is that CSS.
- **Behaviour.** Port from Dare's `app.js`:
  - the view switching by hash;
  - the arena picker;
  - the Enter-arena dialog, which offers to restart first;
  - the restart dialog: now or on a countdown, with an announcement;
  - the privacy switch, Discard, and the co-mods list.
- **What fills each part.** The site's existing modules: `zone-owner.js`, `arena-map.js`, `arena-look.js`, `arena-armory.js`, `owner-settings.js`, `arena-controls.js`, `zone-owner-features.js`, `mode-wizard.js`, `zone-bots.js`. Their behaviour is kept. Only where each sits and how it's laid out changes.
- **Address.** `My arenas` keeps its route (`#zone=…&arena=…&tab=…`, `arenaHash`/`parseArenaRoute` in `static/my-arenas.js`).
  - Menu keys: `overview`, `map` (Map and modes), `look`, `settings`, `bots`, `crew`, `make`.
  - Old keys alias: `mode`, `features` and `bundles` → `map`, with the Game modes section in view.
  - Links into the wizard (`&add=`, `&mode=`) keep working and open it inside Map and modes.

## Where everything lives

Every feature of website main (2026-12-18), placed in the frame:

| Part | What it holds | From (today) |
|---|---|---|
| Editing arena bar (every part) | Arena picker: Yours, then Zone arenas for staff (public `0`, owned, configured arenas marked "no owner"); role tag; status; players; Enter arena; Restart and enter | Dare's bar; #471 (config arenas); Play the arena #412/#437 (Enter offers Put on first for a draft); arena controls: restart now, with an announcement (a countdown needs a zone op; see Decisions, 5) |
| Overview | Map thumbnail with labels; facts (map, game modes ready or missing, look, bots, crew); who may enter (Dare's privacy switch); Discard; `?go`; a link to the owner walkthrough | arena-controls.js (who may enter); #434, #449 (walkthrough) |
| Map and modes: Map | Current map and any map pending; Open the map editor; Random map (for this arena's modes); drop a .lvl; From your maps (Armory); Your maps; Tile Studio | arena-map.js; #444; #455/#462 |
| Map and modes: Game modes | Each mode with its checklist from the map's labels; Place it, in place; Settings; Remove; Add a game mode (the wizard: modes the map fits first, coverage list, Graphics step, HUD layout, Save to my Armory, Share to the Foundry) | mode-wizard.js; #438; #465 (its spawn check becomes Place it); #472 |
| Map and modes: Bundles | Bundles and features running here: this arena's (Settings, Remove) and the zone's (Manage, staff) | zone-owner-features.js |
| Map editor (`/create/map/`) | As today, plus a Game modes checklist in its side column; label tools; LVZ images layer; Random map defaults to the arena's modes; Put on/Publish (restart now or later); Play; Save to my maps; Back to the arena builder | #381 #384 #393 #407 #412 #459 #460; map/labels.js |
| Look (Dare's Graphics) | Look editor: zone and arena look, a per-row "Use the zone's look"; this arena's armory (stock sheets through armory.lvz); level files (.lvz), drop and restart; LVZ studio; looks-only pack; from My Armory; Foundry graphics by kind; make art: Ship Lab, Tileset tool, Pack creator | #429 #435 #458; #463; #462; #457; arena-look.js; arena-armory.js; #448 |
| Settings (Dare's Rules) | All settings, with a filter; fill from a settings file (batches of 64, restart offer); the arena's messages; a read-only view where the role can't write | owner-settings.js; #461; arena-controls.js |
| Bots | The Bots window: this arena's bots, behaviours, route and waypoint editing on the map, touch-friendly; zone bots for staff | zone-bots.js; #410 #418 |
| Crew | Co-mods (add, remove); for staff, the owner, with Give and Transfer | co-mods (zone-link 0.10.0); `transfer_arena` |
| All my arenas (the list, no arena open) | My arenas' list as today: search and zone filter; rows grouped per zone (owned, then co-mod, then staff rows folded); each row's game modes, its state (Closed for an archived arena) and a join link; Zone arena rows with Open and Adopt; the no-zones and zone-offline messages. Opening a row opens the builder on that arena. The join link also sits on the Overview (beside `?go`) | `my-arenas.js` (search and zone filter, `readModes`, the Closed state, grouping, messages); `arena-directory.js` `joinHref`; #471/#483 (Zone arena rows) |
| Make an arena | Ask for or make an arena; at your limit, the no-room line | #403/#404 #425 #427 |
| Staff desk (Dare's staff.html) | Arena requests (stuck, approve, decline); make an arena for someone; set a player's limit; player-owned arenas; the zone's configured arenas, with Adopt | #403/#404 #406; #386; #471 |
| Guides | The owner guides; each part's heading links its guide | #439 |
| My Armory | Maps, modes and art the account keeps | #358 #433 |

Roles, as `roleNote` and `ROLES` in `my-arenas.js` do today:
- **Owner:** everything the zone's `OwnerWrites` allows.
- **Co-mod:** Settings and the controls their zone grants. The other parts are read-only, with the line saying why.
- **Staff and sysop:** every part, on every arena.
- **Read** (a public view): the map and the settings.

## One set of spots: the map maker and game modes

- **Source of truth.** The map's labels (eLVL regions with rDGM, `static/map/labels.js`). website#472 makes the wizard fill a mode's spot settings from them (route, stages, CTF flags and bases, Hold bases, Duel spawns, team spawns) and keep the two in step. That PR names which way the sync goes. The builder adds no second store.
- **Checklist.** A mode's checklist is its map-bound fields (`mapProblems`/`needsPlacing` in `mode-wizard.js` and `zone-owner-features.js`), checked against the map's labels. Each line reads ✓ (on the map, with what it is: "Route, 9 points") or ● (missing, with Place it).
- **Place it.** In Map and modes:
  - the map zooms in place to where the spot belongs, with the right label tool picked;
  - the other modes' labels fade;
  - a note says to click the map, with Done to stop;
  - for a route, you add points in order.

  The placed label goes in the map's draft, and Put on/Publish (Dare's dialog: restart now or later) puts it on the arena. The Overview and the bar show that a draft is waiting.
- **Add a game mode.** Modes the map already fits are listed first, with what each still needs ("needs 2 bases, 2 flag spots"). Picking one shows its spots as already placed, with Change on map, and asks only for the mode's own settings.
- **Random map.** In Map and modes, beside Open the map editor and the drop, not a screen of its own. It defaults to the modes on the arena (`static/map/mapgen/modes.js`), so a new map arrives with their spots placed. It opens as a draft.
- **The map editor** shows the same checklist. A tile edit that breaks a mode is flagged there, before anything goes on the arena; for example, Escort's route now crosses a wall (`pathWalls`).

## Staff and the sysop: every arena

- **Arena picker.** It lists the zone's arenas for staff: owned arenas, configured arenas (#471) and public arenas.
- **Configured arenas** with no record work today after **Adopt**: `adopt_arena` gives the arena a record, owned by the sysop or a player.
- **Public arena `0`** can't be adopted (`adopt_arena` step 1), and today the owner writes need a record. The maintainer decided the sysop controls everything, so:
  - subspace-foundation/subspace-extensions#305 (zone-link: staff may use the owner writes on any arena, record or not, public arenas included);
  - subspace-foundation/oss-server#443 (the zone side).

  Until those land, the builder shows `0`'s map and settings read-only and says why. Once they land, it edits `0` like any other arena.

## Constraints

- **Don't duplicate the queued writers.**
  - website#472 owns `static/mode-wizard.js`, `static/map/labels.js` and `static/arena-map.js`.
  - website#471 owns `static/my-arenas.js`.

  Build issues that touch those files start after they merge.
- **Text from a zone or the Armory is only ever set as textContent,** as the modules do today.
- **Tests run under `env -i`** (node tests in `tests/`).
- **Org text says "the maintainer".**

## Build order (issues #474–#481)

1. (#474) **The frame.** Port Dare's hub (menu, bar, Overview, dialogs) into My arenas' arena page. The parts are filled by today's modules as they are, with the tab keys aliased. After #471.
2. (#475) **Map and modes.** One part, with the checklists from the map's labels, Add a game mode in place, and the bundles list. After #472.
3. (#476) **Place it, in place.** Plus the draft and Publish on the builder's map. After 2.
4. (#477) **Random map for the arena's modes,** in Map and modes and in the map editor. After 2.
5. (#478) **The map editor's Game modes checklist** and Back to the arena builder. After #472.
6. (#479) **Look, Settings, Bots and Crew** moved into the frame's parts, with nothing dropped. After 1.
7. (#480) **Staff desk.** Requests, make for someone, limits, configured arenas with Adopt. After 1 and #471.
8. (#481) **Staff on public arenas,** once subspace-extensions#305 and oss-server#443 land.

## Left to the builder

- **Responsive layout below 860 px.** The frame's own layout CSS (`static/arena-page.css`, in the site's tokens) folds the menu into a row and stacks the parts, as the mockup does; the details are the builder's.
- **The exact zoom and highlight** for Place it.
- **How Add a game mode shows the wizard's steps inside the part** ("First time?" choices included).

## Decisions made in review (approved with the design)

1. **Place it reuses what the site already has. It doesn't extract the map editor.**
   - The builder's map is the arena page's `drawMap`, with the labels drawn by `labels.js` `drawLabels`.
   - Clicks and drags use `static/map-place.js`, which the wizard's Map step already uses to place tiles, regions, paths and stops on the arena's map.
   - The editor is not refactored, so step 3 stays a small issue.
2. **There is no new draft store.**
   - Place it, and a random map from the builder, end in the map editor's own Put on: the labelled map goes to the zone with `set_arena_map`, behind Dare's publish dialog (Put on and restart now, or Put on and restart later).
   - "Waiting" in the bar and on the Overview is the zone's `pending_map` (`arena_content`), which the Map part shows today.
   - Until Put on, the change lives in the page. Leaving with an unsaved spot asks first.
   - The editor's kept copy and Your maps work as today.
3. **The map's labels are the source of truth. The mode settings follow from them when the map is Put on.**
   - The checklist reads the labels of the map shown, which may be the page's unsaved one.
   - If #472 settles it the other way, the checklist reads whatever #472 exposes; the layout doesn't change.
4. **Staff desk, Guides and My Armory**
   - The Staff desk is a menu item shown only to staff: a view with no arena, `#zone=…&tab=staff`, like today's no-arena Bots view. It is Dare's `staff.html` sections, filled by today's code: Arena requests, make for someone, limits, and #471's configured arenas with Adopt.
   - Guides and My Armory are links to their existing pages, `/docs/` guides and `/armory/`.
5. **No new zone ops beyond #305/#443.**
   - The bar's status and players come from what the arena page reads today (`list_arenas`, `arena_content`).
   - Restart, who may enter and the messages come from `arena-controls.js`.
   - Dare's restart on a countdown has no zone-link op, so the bar offers restart now only. The countdown is a follow-up issue (spec plus zone), not a regression: the site never had it.
6. **"Ported" is checked as structure from Dare, look from the site.**
   - Structure: each part, menu item, bar control, dialog and flow in Dare's `arena.html`/`staff.html` has its counterpart (a checklist in the PR), and the layout matches Dare's at 1280 and 390 px wide (screenshots side by side).
   - Look: only site components and tokens are used (no Dare colours, fonts or class names); screenshots sit beside today's My arenas and My zones pages and match their buttons, cards, badges and type.
7. **No flag. Each step ships whole.**
   - Step 1 puts today's tab bodies, unchanged, into the new parts: Game mode and Map and spawns stacked in Map and modes, Look, All settings, Bots.
   - So every merge loses nothing. Steps 2–6 then rework a part at a time.
