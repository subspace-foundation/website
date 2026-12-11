# HUD layout picker (plan, 2026-12-10)

**Status:** approved by the maintainer (2026-12-10), with Hub-recorded stills. Nothing is built yet.

**The decision (maintainer):** each game mode comes with a few ready-made HUD layouts, checked before
they reach the catalogue. An arena's owner picks one in My zones' arena editor. There is no layout
format to edit.

![The picker at 1440](hud-layout-picker-1440.png)
![The picker at 390](hud-layout-picker-390.png)

The mockup is `hud-layout-picker.html`. It uses the site's stylesheets, so it needs a built site to
serve it. Its pictures are drawn sketches; the real cards show stills recorded in game.

## What already works

Most of the path exists. Only the owner's page, the pictures and the layouts themselves are missing.

- **The pack names its layouts.** pack-format 0.4.0 `[[layout]]` gives each layout an id, a name and
  a description. There are 1–16 of them, and the first is the default. The pack's own scripts draw
  each one, so picking a layout can never change what is drawn beyond choosing among them.
- **The mode's bundle ties the layouts to the mode.** feature-bundle 0.5.0 has
  `[pack_settings.layout] = { type = "choice", from = "layouts" }` for the pack the mode brings.
  `[owner] settings.layout` lets owners pick, and it may name `choices` to offer only some layouts.
- **The zone keeps the choice per arena.** The zone link checks the value against the pack's
  layouts (`set_arena_feature_settings`, 0.9.0 pack choices). It writes `feature.layout` to that
  arena's pack settings store, and players in the arena get it at once. A co-moderator may change it
  too (0.10.0). If an update drops a layout, the arena falls back to the default and the zone says so.
- **The catalogue carries the choices.** `features.json` `pack_settings.layout.choices` lists the
  pack's layouts, `{id, name, description}`, with the default first.
- **The owner's page today** shows the choice as a plain "Layout" dropdown among the mode's settings
  (`zone-features.js` `packChoiceSettings`).
- **One mode has layouts so far.** Capture the flag 0.2.0's `ctf-hud` has three: Classic (the
  default), Minimal and Big score. The Escort and Hold the base HUD packs have none. Duel and Base
  duel have no HUD pack.

## Where layouts come from

Layouts come only from the HUD pack inside the mode's signed bundle. **"Vetted"** means two checks
before a bundle reaches the Hub's catalogue:

1. The maintainer reviews and signs the bundle: its pack, and so its layouts.
2. The Hub has a still of each layout, recorded in game. The site's build refuses a catalogued mode
   whose owner-pickable layouts lack one (see W2).

An Armory item or a Foundry share can't add a layout. A mode saved there keeps only *which* layout
it uses (the `layout` setting), like any other setting.

**Pictures.** Each layout's still is kept by the Hub at
`static/shots/layouts/<feature-id>/<layout-id>.jpg` (16:9), the way pack pages keep their stills
today. The build adds `preview` to each choice in `features.json`.
*Alternative, not proposed now:* the bundle carries its own previews, which would need a
feature-bundle change. That only matters once modes from other publishers reach the catalogue; it
can come then, with the Hub's stills as the fallback.

## How a layout is tied to a mode

Through the mode's bundle, as above. The picker appears for a mode installed in the arena when all
of these hold:

- the catalogue entry has `pack_settings.layout`;
- the owner may set it (`[owner] settings.layout`, limited to its `choices` when it names them);
- it offers at least two layouts.

The zone's own HUD (`[Lua] HudPack`, Round HUD by default) is the operator's. The owner's page
shows it as "added by the zone; its layout is the zone's", with no picker.

## What the owner sees

My zones → a zone → Your arenas → Edit *arena* → Features. Each installed mode with layouts gets a
**HUD layout** box under its line (see the mockup):

- **The cards:** one per layout, each with its still, name and description. They form a radio
  group: arrow keys move between them, and the selection has a cyan outline.
  - The first card has the tag **Default**. The arena's current layout has **In use**: the saved
    value, or the default when nothing is set.
  - At 390 the cards stack, with the still on the left and the text on the right.
- **Saving:** picking another card shows **Use *Name*** and "Not saved: players see *Current* until
  you do." Saving sends `set_arena_feature_settings {name, feature, settings: {layout}}`. Picking the
  default sends `null`, so the arena follows the pack's default if a later version changes it.
- **After saving:** "In use" moves, and the arena log says what changed. The zone's
  `bad_settings` / `invalid` error is said in words. A note says players see the change straight
  away, and players on a classic client get the game's arena messages instead.
- **A co-moderator** gets the same box and may save.
- **The mode wizard** gets a **HUD** step (after the settings, before Map) with the same cards,
  and the Review names the layout. Install sends it with the other settings, and Save to my Armory
  keeps it.
- **The mode's catalogue page** gets a **Layouts** row with the stills, so a zone sees them before
  it adds the mode.
- **The plain dropdown goes away** for `layout`. Its key stays in the full form ("I know what I'm
  doing"), where it is still a choice.

## What Wormhole needs

No new zone feature. The zone link has had pack choices since 0.9.0. What it needs is operator
config and installs:

- the mode versions whose packs carry layouts: Capture the flag 0.2.0 now, and Escort and Hold the
  base once they gain layouts (C1, C2, W4). Staff update the installed versions with
  `update_feature`, as usual;
- those modes on `[Features] OwnerList`, with `OwnerMay = listed`. Capture the flag may already be
  there; the operator should check;
- no change to `HudPack`: a mode's HUD pack goes with the mode, as an arena-only optional pack, in
  the arenas that install it.

## Non-goals

- Editing a layout, or any layout format.
- Layouts for the zone's own HUD, chosen by owners.
- Layouts a player picks for themselves: the layout is the arena's.

## Issue split

Filed as the issues below. Each can merge on its own.

| # | Repo | Task | Blocked by |
|---|---|---|---|
| W1, website#164 | website | The HUD layout box in the owner Features part, for owners and co-mods. A card shows no picture until W2 lands. | none |
| W2, website#165 | website | Layout stills in the catalogue: `preview` in `features.json`, the build check, a Layouts row on the mode's page, and the three Capture the flag stills. | none |
| W3, website#166 | website | The wizard's HUD step, its Review line and the Armory value. | W1 |
| C1, oss-client#356 | oss-client | `escort-hud` layouts: classic (today's look), minimal, big-progress. | none |
| C2, oss-client#357 | oss-client | `hold-base-hud` layouts: classic (today's look), minimal, big-score. | none |
| W4, website#167 | website | Escort and Hold the base bundles: new versions with `[pack_settings.layout]`, `[owner] layout`, and their stills. | C1, C2, W2 |

**Wormhole** installs the new versions and lists them for owners after W4. That is an operator
step, done through the release flow and not tracked as an issue.
