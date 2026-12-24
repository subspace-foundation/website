# Capture the flag

Two teams, a flag each, standing in the team's base. Touch the other team's flag to pick it up,
and carry it into your own base while your own flag is at home to score a capture. A carrier who
dies passes the flag to the killer; one who changes ship or team, or leaves, drops it where they
were. Touching your own dropped flag sends it home, and so does the clock after a while. The first
team to the target captures wins the round, or the team ahead when time runs out (level is a draw).

- Draw each team's base on the arena's map when you configure it, or as a rectangle of tiles where
  the zone lets an arena's owner draw one.
- The HUD (both flags at home, taken and by whom, or dropped, the captures, the clock, banners and
  sounds) comes with the feature; players without it still get every announcement as an arena
  message, and `?ctf` gives the score.
- The HUD has three layouts, picked with the setting `layout`: **classic** (a panel at the top and
  a row for each flag under it; the default), **minimal** (one small line in the top right corner)
  and **big-score** (the captures large at the top middle, the flags' rows at the bottom).
- An arena's owner may install it in their own arena where the zone allows, and set the bases,
  captures to win, the round's length, how long a dropped flag waits, the pause between rounds
  and the HUD's layout.
  The teams' frequencies and names and the points a capture gives stay the zone's.
- It keeps no saved data and uses no money or items.

The server module is `examples/lua/ctf` in oss-server; the HUD pack is `examples/ctf-hud` in
oss-client.
