# Hold the base

Every team fights over one base. Each second a team's ships alone are inside, that second counts
for the team; when two teams have ships there the base is contested, and contested or empty it
counts for nobody. The first team to the target seconds wins the round, or the team that held it
longest when time runs out (level is a draw).

- Draw the base on the arena's map when you configure it, or as a rectangle of tiles where the zone
  lets an arena's owner draw one.
- The HUD (each team's seconds against the target, who holds the base, the clock, banners and
  sounds) comes with the feature; players without it still get every announcement as an arena
  message, and `?hold` gives the score.
- The HUD has three layouts, picked with the setting `layout`: **classic** (a panel at the top and
  a bar for each team's seconds under it; the default), **minimal** (one small line in the top
  right corner) and **big-score** (each team's seconds large at the top middle).
- An arena's owner may install it in their own arena where the zone allows, and set the base, the
  seconds to win, the round's length, the pause between rounds and the HUD's layout.
- It keeps no saved data and uses no money or items.

The server module is `examples/lua/hold-base` in oss-server; the HUD pack is
`examples/hold-base-hud` in oss-client.
