# LVZ editor

> Copied from the Dare zone's `docs/lvz.md` (pioneermushrooms/dare-zone, commit f629806; the repository
> is archived). The editors it describes came here with the LVZ studio port (#336) and the map editor's
> LVZ layer (#337). Paths and page names are this site's; what the editors do is as the Dare zone had it,
> with files kept and published through the site (see Drafts and publishing).

An `.lvz` is an overlay package: files (images, replacement graphics, sounds) plus objects that
show images, either on the map (decoration at pixel coordinates; doesn't block ships) or on the
player's screen (placed from one of twelve HUD reference points).

## Where

- **Map editor** (`/create/map/`, panel "LVZ images", `static/map/lvz-layer.js`): where LVZ is placed.
  - Images come from the pilot's computer (PNG/BMP/GIF), their Armory's graphics and banners, the
    images of another `.lvz` (one of the arena's that has a copy here, or one of Your LVZ), or
    **Stock images** (the game creator's, `static/gamemode-art/index.js`: digits, countdowns, banners, team
    icons). A stock image picks On the screen or On the map when it's only for one; a countdown's
    objects get a display time covering every frame, so it shows once instead of looping.
    Select one, then click to place; drag to move, Alt+drag to copy, Del deletes, arrows nudge,
    Ctrl/Cmd+D copies; Esc, Done or picking any drawing tool or tile goes back to walls. Only one
    panel has map clicks at a time: starting to place stops Game labels' editing, and editing or
    adding a label stops placement (`static/map/page.js` hands the map over between them).
  - **On the map**: drawn at its layer (BelowAll and AfterBackground under the tiles, the rest
    over them), animated; snaps to tiles unless turned off.
  - **On the screen**: a mimic game screen (`static/lvz/lvz-screen.js`) replaces the map view: the pilot's
    own window size by default, or 640×480 to 1920×1080, with a faint HUD (energy bar, radar and its
    text, player list, item columns, chat). Drag an image from the palette onto it (or select one and
    click). Placing works like a design tool: pink **smart guides** line it up with the screen's
    centre and edges, the HUD's blocks, and other images' edges and centres, or space it evenly
    between images (within 6 screen pixels; Shift turns them off); otherwise it settles on whole
    pixels or the chosen grid (2–16 px). The game's reference point is picked for it afterwards: the
    HUD part it was lined up with (so it follows that part), else the nearest screen edge or centre
    by thirds, so it stays put at other window sizes. That shows only as a hint ("Stays put from the
    right at any window size") and a small pin; X and Y in the form are screen pixels at the size
    shown. New screen objects are always shown (layer AfterChat); "Shown" and "Seconds" can be
    changed per object.
  - **Show LVZ** hides them all to work on the map underneath; nothing is removed.
  - **Save LVZ** keeps the placements with the map (see below); the list under "Placed" shows
    every object, on the map and on the screen.
- **LVZ studio** (`/create/lvz/`, `static/lvz/studio.js`; in the Dare zone, the arena editor's
  LVZ (Advanced) tab): whole files.
  Open one of the arena's `.lvz` files, one of Your LVZ, an `.lvz` or a Toolkit `.ini` project
  (with its images) from disk, or start empty; images (frames as columns × rows, period in
  1/100 s), files, and every object's fields. Downloads: `.lvz` and `.ini`.

**Reference points** (`static/lvz/lvz-screen.js` `anchors(w, h)`, the order of `Lvz.REFS`) are our client's
own, ported from oss-client `crates/oss-client/src/game/hud.rs` `screen_refs()`, which was
measured against Continuum at 1888×1016 (tests: `tests/lvz/lvz-screen.test.mjs`, ported with it). Screen corners and
centre are exact everywhere; the item columns' height is exact only at that size, chat moves with
its line count, and the player list's corner is where it is in its default view (or the screen
origin when closed). Both our browser game and the native client are oss-client, so they agree.

## Ids kept for game modes

Object ids **2000–2999** belong to game modes: the game mode wizard builds them into the arena's
own `gamemode.lvz` and the server turns them on and off. The editors never give a new object an id
in that range (`Lvz.nextId` skips it), mark objects that have one ("set by the game mode", ⚙ in
the studio's list, a purple outline on the map), and the map editor's panel doesn't open
`gamemode.lvz` (or the Graphics page's `arena-graphics.lvz`) by itself. Keep pilots' own objects
in other files: publishing replaces an `.lvz` whole.

## Drafts and publishing

Save keeps the `.lvz` in the account's **Your LVZ** list: the Armory, kind `lvz`, 5 MB each. The Armory
doesn't change a file's bytes, so saving again keeps a new copy and removes the earlier draft (never
the copy of an arena's own file, nor one opened from Your LVZ). In the map editor, Save LVZ also notes it
(per arena, in the browser) as part of the picked arena's next **Put on**, which sends it along with the
map; with no arena picked it is only kept, and saving again once one is picked notes it for that arena. Nothing in the arena changes until then (or the studio's **Publish**): the
file is uploaded to the site, and the zone is asked through the zone link to fetch it (`add_arena_file`,
`POST /api/me/zones/{id}/ops`; site-service docs/api.md) with the hash and size of the bytes sent, under
the zone's usual rules for arena files (owner only; how many, safe names). Players get it when the arena
restarts; the studio offers the restart.

The zone link names an arena's files, with each one's size and SHA-256, but doesn't send their bytes
(`arena_content`). So an arena's `.lvz` opens here only from a copy in Your LVZ with the same hash:
a file saved and put on from here has one, and Save never removes the copy of an arena's own file
(only an earlier draft waiting for the arena). Any other is listed as "no copy kept here", to be opened from the
pilot's computer instead. (The Dare zone kept these files in its own server and read them directly:
`/arena/api/lvzlib` and `/arena/api/upload?kind=lvz`, 10 per pilot, 5 MB each.)

## The format (`static/lvz/lvz.js`)

`Lvz.read(bytes)` → `{ version, files, images, objects }`; `Lvz.write(model)` → bytes. Sections
nobody touched keep their original compressed bytes, so an `.lvz` read and written unchanged comes
out byte for byte the same. The Dare zone tested this with the stock `match.lvz` (135 files, 989
objects, 139 images); that file carries the classic game's art, so the test here uses an `.lvz` the
project may commit (ASSET_POLICY.md).

- Object words: id word = map flag (bit 0) + id; map x/y = signed pixels; CLV2 screen x/y = reference
  point (bits 0–3) + signed 12-bit offset; image; layer; time word = display time in 1/10 s
  (bits 0–11) + mode (bits 12–15).
- CLV1 screen objects use a different reading of the same words (measured against Continuum in
  oss-core's `oss-formats/src/lvz.rs`): the whole word as an i16 picks the view's top-left, the
  bottom-right of a 960-pixel box centred in the view, or the view's bottom-right; the low 12 bits
  are the offset. They are read into the CLV2 model (top-left, `C` + 480, or `B`) and saved as
  CLV2, which places them the same. A CLV1 section with only map objects stays CLV1.
- Several object sections are merged into one (image numbers shifted).
- `.ini` (BuildLevel projects): `Lvz.fromIni(text, files)` and `Lvz.toIni(model)`. Object display
  times in the `.ini` are 1/100 s and are divided by 10 (more than 409.5 s is reported and cut);
  image animation periods are kept as written. Errors come back with their line numbers.
- Pure black in LVZ images is see-through in game, and in the previews.

The HUD reference points in the screen preview are approximate (from the Toolkit's
`refpoints.gif`, a default HUD at 889 × 667); real positions move with each player's HUD settings.

Tests: `node --test tests/lvz/*.test.mjs` (`lvz.test.mjs`, `lvz-screen.test.mjs`), ported with the studio
(#336); the map editor's layer (what waits for Put on, what Save removes, putting files on an arena):
`node --test tests/map/lvz-layer.test.mjs` (#337).
