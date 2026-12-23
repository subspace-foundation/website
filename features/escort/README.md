# Escort

One team escorts a beacon along a fixed route; the other team holds it off. The beacon moves only
while attackers stay with it and no defender does, so each round is a running fight around a
slow-moving point. The attackers win the round by
bringing it to the end of the route; the defenders win by holding it off until time runs out.

- Draw the route, its checkpoints and each side's spawn on the arena's map when you configure it.
- An arena's owner can add it to their own arena from My zones, where the game mode wizard walks
  through the route, the checkpoints and both sides' spawns, stage by stage, on the arena's map.
- The HUD (beacon, checkpoints, progress, banners and sounds) comes with the bundle. Players
  without it still get every announcement as an arena message, and with the setting `CartAsFlag` on
  (the default) and no other module holding the arena's flags, they see the beacon as a flag they
  can't pick up.
- The HUD has three layouts, picked with the setting `layout`: **classic** (a panel at the top with
  the route's bar and its checkpoints under it; the default), **minimal** (one small line in the
  top right corner) and **big-progress** (the route's progress large at the top middle). An arena's
  owner picks one on My zones.
- **Match type** (under Matchmaking): leave empty for normal rounds. Set a queue's match type to
  play queued, rated matches: players join the queue, and each match is one round. It needs a zone
  that runs matchmaking.
- It keeps no saved data and uses no money or items.

The server module is `examples/lua/escort` in oss-server; the HUD pack is `examples/escort-hud`
in oss-client.
