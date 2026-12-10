# Changes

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
