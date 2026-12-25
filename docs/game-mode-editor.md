# The game mode editor

An arena's owner makes a game mode of their own and applies it to the arena: what pilots try to
do, the teams, scoring, time and ships. It is the last card of the game mode wizard's first step,
**Make your own** (My arenas → an arena → Map and modes → Add).

The editor is a port of the Dare zone's Game mode tab. Its maths are Dare's modules, unchanged
apart from being ES modules:

| File | What it does |
|---|---|
| `static/gamemode-ships.js` | The Ships panel's answers (pace, items, upgrades, greens, starting items, a role and tweaks per ship) as `Section:Key` values. |
| `static/gamemode-rules.js` | The game panels' answers (objective, teams, scoring, time, flags and ball) as `Section:Key` values. |
| `static/gamemode-templates.js` | The starting points: Classic CTF, Rabbit, Turf, Powerball and a 4v4 lives duel. |
| `static/gamemode-locks.js` | What the zone lets the owner write, and what stays locked (below). |
| `static/gamemode-editor.js` | The editor itself. |

Their tests are in `tests/gamemode/`: Dare's own tests for the three ported modules, and tests for
the locks and the editor.

## Making a mode

A new mode starts from a starting point or blank, then asks "Is this your first time making a game
mode?":

- **Yes** walks through one panel at a time;
- **No** shows every panel on one page;
- **I know what I'm doing** shows the panels as tabs.

The panels are Objective, Teams, Scoring, Time, Flags / ball (only for an objective with flags or a
ball), Ships, Graphics and Review, plus Timers. Each panel lists the settings it changes, and the
foot lists every setting the mode sets.

## Applying a mode

**Apply** asks the zone with `set_arena_settings`. It sends a dry run first, which shows what would
change and what the zone would refuse. The write follows only when the owner confirms. Both go in
batches of at most 64 settings. A value the arena already holds isn't sent.

## Locked settings

A Foundation zone lets an arena's owner set only its owner settings: the ones `arena_content` lists.
With `OwnerSettings = all`, the owner may also set any setting the zone doesn't lock. How much more
an owner may set on a Foundation zone is still the maintainer's decision. Until then:

- every value the zone doesn't offer is **locked**: the editor still shows it, says why, and never
  sends it;
- a panel's list of settings marks each locked one, and a panel whose every setting is locked says
  so;
- a locked fine-tune row on a ship is disabled, with its reason;
- the Review counts what stays as it is.

Some objectives (capture the flag, hold the base, lives, King) write the Dare zone's own
`GameMode` settings. A zone that doesn't offer those shows them locked like any other.

## What a Foundation zone does differently from Dare

- **Where modes are kept.** Dare kept them in the account. Here they stay in this browser, at most
  25, until the Armory can keep this kind of game mode. Sharing to the Foundry waits for the same
  change.
- **Timers** belong to the arena. The Timers panel links to the arena's Timers tab, which saves them
  through the zone (owner timers).
- **Graphics.** On a Foundation zone a mode's pictures (the flag, the Escort beacon) are slots of
  its bundle, picked when the bundle is added. The Graphics panel says so and leads to the game
  modes list.
- **Escort** is a bundle here. Its card is disabled and says where to add it.
- **Settings sets** (Dare's "Save as settings set") don't exist on the site.
