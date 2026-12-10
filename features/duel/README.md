# Duel

A one against one through the zone's matchmaking. Each player has a few lives; every death in the
match costs one, and the player left with lives wins. When the queue's time limit runs out, the
player with more lives wins, and level lives is a draw.

- **Rated, with records.** Every duel that finishes is rated (the zone's matchmaking ratings), and
  each player's duel record is kept: duels played, wins, losses, draws, kills and deaths, the best
  rating and the best run of wins. After each duel both players see a line such as
  `Duel: rating 1520 (+14), 12-5`, and `?duelstats [name]` shows a whole record. A duel cut short
  by a reload or an error is not rated and counts for nothing.
- **Needs matchmaking.** The zone needs matchmaking and a queue whose `Mode` is `duel`; players
  join with the queue's commands. `?duel` gives both players' lives.
- **Spawns.** Each player starts at, and comes back after every death to, their own spawn: a
  region of the map, or a rectangle of tiles an arena's owner draws where the zone allows.
- An arena's owner may install it in their own arena where the zone allows, and set the lives and
  the two spawns.
- The mode was called `lives-duel` before. A zone still using that name plays Duel, and its
  ratings carry on.

The server module is `examples/lua/duel` in oss-server. It has no HUD pack: the client's own match
display shows the lives as the two teams' scores.
