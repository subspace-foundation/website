# Changes

## 0.5.0

- The beacon as a flag for players without the HUD pack: the module takes one of the arena's flags
  and keeps it at the beacon, and refuses every pickup (oss-server#109). Its setting `CartAsFlag`,
  on by default, does this; an arena another module already runs the flags for runs Escort without
  the flag, and the module's README tells such an arena's zone to set `CartAsFlag = 0`. The HUD
  pack is unchanged from 0.4.0.
- Taking the flag replaces the arena's built-in flag game while Escort runs: a zone whose arena
  relies on that flag game sets `CartAsFlag = 0`. Whichever module takes the arena's flags first
  keeps them, and an arena's modules start in the order of their names, so a Lua flag module whose
  name sorts after "escort" loses the flags to Escort unless `CartAsFlag = 0`.
- An arena's owner may turn `CartAsFlag` off (or on again) on My zones.

## 0.4.0

- The HUD's layout: the Escort HUD 1.1.0 (oss-client#356) offers classic, minimal and
  big-progress, and the zone, or an arena's owner, picks one; unset, it is classic. The module is
  0.4.0, unchanged but for its version (oss-server#259).

## 0.3.0

- For arena owners: an owner may add Escort to their own arena and draw the route, its
  checkpoints and both sides' spawns on the arena's map, each spawn stage made of the map's
  regions or rectangles the owner drags, and set the setup time (up to 2 minutes) and the round
  length (1 to 30 minutes). Needs a zone that takes staged spawns from owners (zone link 0.13).
  The module's code is unchanged.

## 0.2.0

- Matchmaking: with the new Match type setting, an arena plays queued, rated matches, one round
  per match, through the zone's matchmaking. Left empty (the default), rounds run on their own as
  before. Needs a zone with lua-server-api 0.8.

## 0.1.0

- First release in the catalogue: the Escort module (lua-server-api 0.4) with its HUD pack.
