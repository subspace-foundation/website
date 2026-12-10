# Base duel

Two teams, each starting in its own base. A countdown puts every pilot at their team's spawn, then
the round starts. A team wins the round when one of its pilots reaches its win point at the other
team's base, or, with respawn off, when the other team has nobody left. The first team to the
round wins it needs takes the match.

- **Spawns and win points.** Each team has a spawn, where it starts and comes back, and a win
  point at the other base. Each is a region of the map (a base, a safe zone, a flag spot), a
  rectangle an arena's owner draws where the zone allows, or a single tile by its coordinates. A
  win point the owner leaves unset is the other team's spawn as the owner drew it.
- **Touch or flag.** The win point is reached by being in it, or, set to `flag`, by touching the
  defenders' flag standing at its centre: on a flag spot's tile, that is the map's own flag.
- **Respawn.** On, the dead come back at their spawn and only a win point ends a round. Off, a
  dead pilot sits out the round as a spectator, and a team with nobody left loses it; the HUD shows
  how many each side has left.
- **Time.** A round that runs out of time is a draw, or goes to the team that got closest to its
  win point.
- `?baseduel` gives the round, the score and the time left. The round and the match are
  announced in the arena and as banners for players with the arena's HUD pack.
- An arena's owner may install it in their own arena where the zone allows, and set both spawns,
  both win points, how they are reached, respawn, the rounds for the match, the round's length and
  what time up means. The game mode wizard asks for the four map settings in its Map step.

The server module is `examples/lua/base-duel` in oss-server. It has no HUD pack of its own: it
draws on the game HUD the arena already has.
